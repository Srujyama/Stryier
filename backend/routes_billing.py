"""Billing API routes — Stripe checkout, portal, webhooks, subscription management.

Canonical checkout path is ``POST /api/billing/checkout`` backed by the
2026-04-23 ladder ($79 / $399 / $899 annual-billed). The
``/api/governance/billing`` sub-router still exists for two read endpoints
the SPA calls (``GET /subscription`` and ``GET /usage``) but its
purchase + webhook routes were removed 2026-04-23 when the duplicate
Stripe product family was retired.

The formerly-colocated agency-applications sub-router was removed
2026-04-22 after the agency ICP was killed in MISSION.md.
"""

import os
import logging
from datetime import datetime, timezone
from typing import Any, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db, async_session
from models import (
    User,
    Subscription,
    Invoice,
    UserAddon,
    GovernanceSubscription,
    PlatformConnection,
    DiscoveredAgent,
    AuthorizationScope,
    AccountabilityLedger,
    StripeWebhookEvent,
    new_id,
)
from auth import get_current_user
import stripe_service
from audit_helpers import audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/billing", tags=["billing"])
gov_router = APIRouter(prefix="/api/governance/billing", tags=["governance-billing"])
# agency_router removed 2026-04-22 — agency ICP killed in MISSION.md.
# The AgencyApplication model in backend/models.py is retained as a
# harmless table definition; only the HTTP route was zero-caller dead
# code.

STRIPE_WEBHOOK_SECRET = os.getenv("STRIPE_WEBHOOK_SECRET", "")
STRIPE_SECRET_KEY = os.getenv("STRIPE_SECRET_KEY", "")

# ── Validation constants ──
#
# Canonical slugs are the 2026-04-23 ladder (see
# ``marketing/src/content/pricing.ts`` and
# ``stripe_service.CANONICAL_PLAN_SPEC``). Legacy slugs are kept in
# ``VALID_PLANS`` only so a renewal webhook for an existing subscriber
# keeps resolving; ``CANONICAL_PLANS`` is the allowlist that
# ``/checkout`` exposes to new signups.
CANONICAL_PLANS = {"starter", "governance", "compliance"}
VALID_PLANS = CANONICAL_PLANS | {"cloud", "self_hosted", "pro", "team"}
VALID_INTERVALS = {"monthly", "annual"}
ALLOWED_REDIRECT_ORIGINS = {"https://stryda.ai", "https://www.stryda.ai", "http://localhost:5173", "http://localhost:3000"}
MAX_WEBHOOK_PAYLOAD_BYTES = 1_048_576  # 1 MB
MAX_INVOICES_LIMIT = 50
MAX_ADDON_KEY_LENGTH = 100


def _validate_redirect_url(url: str, field: str = "base_url") -> str:
    """Validate redirect URL against allowed origins to prevent open redirect attacks."""
    from urllib.parse import urlparse
    url = (url or "").strip().rstrip("/")
    if not url:
        return "https://stryda.ai"
    parsed = urlparse(url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    if origin not in ALLOWED_REDIRECT_ORIGINS:
        raise HTTPException(status_code=400, detail=f"Invalid {field}: only stryda.ai origins are allowed")
    return url


# ── Authenticated routes ──


async def _reconcile_user_from_stripe(
    user: User, db: AsyncSession
) -> Optional[Any]:
    """Pull the user's current subscription from Stripe and write it back
    to ``users.plan`` + ``subscriptions``. Backstop for webhook failure.

    Returns the chosen Stripe subscription object (or ``None`` if there
    was nothing to reconcile). Safe to call repeatedly — only fires when
    we have a customer ID but no synced sub or the user is still on
    ``plan=free``.
    """
    import stripe
    if not user.stripe_customer_id:
        return None
    if user.stripe_subscription_id and user.plan != "free":
        return None
    try:
        stripe.api_key = os.getenv("STRIPE_SECRET_KEY", "")
        subs = stripe.Subscription.list(
            customer=user.stripe_customer_id, status="all", limit=10
        )
        active_sub = next(
            (s for s in subs.data if s.status in ("active", "trialing", "past_due")),
            None,
        )
        if not active_sub:
            return None
        price_id = active_sub.items.data[0].price.id if active_sub.items.data else ""
        plan = _plan_from_price_id(price_id)
        user.plan = plan
        user.stripe_subscription_id = active_sub.id
        existing = await db.execute(
            select(Subscription).where(Subscription.stripe_subscription_id == active_sub.id)
        )
        sub_record = existing.scalar_one_or_none()
        if not sub_record:
            sub_record = Subscription(
                id=new_id(), user_id=user.id, plan=plan, status="active",
                stripe_subscription_id=active_sub.id, stripe_price_id=price_id,
            )
            db.add(sub_record)
        sub_record.plan = plan
        sub_record.status = active_sub.status
        sub_record.current_period_start = datetime.fromtimestamp(
            active_sub.current_period_start, tz=timezone.utc
        )
        sub_record.current_period_end = datetime.fromtimestamp(
            active_sub.current_period_end, tz=timezone.utc
        )
        sub_record.cancel_at_period_end = active_sub.cancel_at_period_end
        await db.commit()
        logger.info(f"Reconciled subscription for user {user.id}: plan={plan}")
        return active_sub
    except Exception as e:
        logger.warning(f"Failed to reconcile subscription from Stripe: {e}")
        return None


@router.get("/subscription")
async def get_subscription_status(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get current user's subscription status. Syncs from Stripe if needed."""
    active_sub = await _reconcile_user_from_stripe(user, db)
    if active_sub:
        return {
            "plan": user.plan,
            "status": active_sub.status,
            "current_period_end": datetime.fromtimestamp(
                active_sub.current_period_end, tz=timezone.utc
            ).isoformat(),
            "cancel_at_period_end": active_sub.cancel_at_period_end,
            "stripe_customer_id": user.stripe_customer_id,
        }

    if not user.stripe_subscription_id or user.plan == "free":
        # Check if user is on a free trial
        trial_active = False
        trial_ends = None
        if user.trial_ends_at:
            trial_dt = user.trial_ends_at if user.trial_ends_at.tzinfo else user.trial_ends_at.replace(tzinfo=timezone.utc)
            trial_ends = trial_dt.isoformat()
            trial_active = trial_dt > datetime.now(timezone.utc)
        return {
            "plan": "free",
            "status": "trialing" if trial_active else "active",
            "current_period_end": trial_ends,
            "cancel_at_period_end": False,
            "trial_active": trial_active,
            "trial_ends_at": trial_ends,
            "stripe_customer_id": user.stripe_customer_id or None,
        }

    # Check local DB
    result = await db.execute(
        select(Subscription)
        .where(Subscription.stripe_subscription_id == user.stripe_subscription_id)
        .order_by(Subscription.updated_at.desc())
    )
    sub = result.scalar_one_or_none()

    if sub:
        return {
            "plan": sub.plan,
            "status": sub.status,
            "current_period_end": sub.current_period_end.isoformat() if sub.current_period_end else None,
            "cancel_at_period_end": sub.cancel_at_period_end,
            "stripe_customer_id": user.stripe_customer_id,
        }

    return {
        "plan": user.plan or "free",
        "status": "active",
        "current_period_end": None,
        "cancel_at_period_end": False,
        "stripe_customer_id": user.stripe_customer_id or None,
    }


@router.post("/checkout")
async def create_checkout(
    req: dict,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a Stripe Checkout Session for subscribing to a plan.

    Accepts only the canonical ladder (``starter``/``governance``/
    ``compliance`` × ``monthly``/``annual``). Legacy slugs are read-only
    in the webhook handler but cannot be purchased through /checkout —
    removing them here prevents a stale frontend from silently
    provisioning a $49 "Starter" that maps to the old price list.

    Starter gets a 14-day free trial (``trial_period_days=14``,
    ``payment_method_collection=if_required``) per the marketing site.
    """
    plan = req.get("plan", "")
    interval = req.get("interval", "monthly")

    if plan not in CANONICAL_PLANS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid plan. Valid: {sorted(CANONICAL_PLANS)}",
        )
    if interval not in VALID_INTERVALS:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid interval. Valid: {sorted(VALID_INTERVALS)}",
        )

    price_id = stripe_service.resolve_price_id(plan, interval)
    if not price_id:
        raise HTTPException(
            status_code=400,
            detail=(
                f"Stripe price not configured for {plan} ({interval}). "
                f"Set STRIPE_PRICE_{plan.upper()}_{interval.upper()} in "
                "the task environment."
            ),
        )

    try:
        # Get or create Stripe customer
        customer_id = stripe_service.get_or_create_customer(
            email=user.email,
            name=user.name or user.email,
            user_id=user.id,
        )

        # Persist customer ID on user if not already set
        if user.stripe_customer_id != customer_id:
            user.stripe_customer_id = customer_id
            await db.commit()

        # Build success/cancel URLs (validated against allowed origins)
        base_url = _validate_redirect_url(req.get("base_url", "https://stryda.ai"))
        success_url = f"{base_url}/billing?session_id={{CHECKOUT_SESSION_ID}}"
        cancel_url = f"{base_url}/billing?canceled=true"

        metadata = {
            "product": "stryda",
            "plan": plan,
            "interval": interval,
            "user_id": user.id,
        }
        # Sub-metadata mirrors the session metadata so webhook handlers
        # can identify the plan even when the subscription event lands
        # before the checkout.session.completed event does.
        trial_days = 14 if plan == "starter" else None
        checkout_url = stripe_service.create_checkout_session(
            customer_id=customer_id,
            price_id=price_id,
            success_url=success_url,
            cancel_url=cancel_url,
            metadata=metadata,
            subscription_metadata=metadata,
            trial_period_days=trial_days,
        )
        return {"url": checkout_url}

    except RuntimeError as e:
        # Our own service-config errors (e.g. "STRIPE_SECRET_KEY is not set",
        # "No Stripe price configured for ..."). Safe to surface — they
        # name the config gap, not provider internals or user PII.
        logger.error("billing config error: %s", e)
        raise HTTPException(
            status_code=500,
            detail="Billing configuration error. Please contact support.",
        )
    except Exception as e:
        logger.error(f"Checkout creation failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to create checkout session.")


@router.post("/portal")
async def create_portal(
    req: dict | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a Stripe Customer Portal session for managing subscription."""
    if not user.stripe_customer_id:
        raise HTTPException(status_code=400, detail="No billing account found. Subscribe to a plan first.")

    base_url = _validate_redirect_url((req or {}).get("return_url", "https://stryda.ai/settings"), "return_url")

    try:
        portal_url = stripe_service.create_portal_session(
            customer_id=user.stripe_customer_id,
            return_url=base_url,
        )
        return {"url": portal_url}

    except RuntimeError as e:
        # Our own service-config errors (e.g. "STRIPE_SECRET_KEY is not set",
        # "No Stripe price configured for ..."). Safe to surface — they
        # name the config gap, not provider internals or user PII.
        logger.error("billing config error: %s", e)
        raise HTTPException(
            status_code=500,
            detail="Billing configuration error. Please contact support.",
        )
    except Exception as e:
        logger.error(f"Portal creation failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to create portal session.")


@router.post("/cancel")
async def cancel_subscription(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Cancel subscription at period end."""
    if not user.stripe_subscription_id:
        raise HTTPException(status_code=400, detail="No active subscription to cancel.")

    try:
        result = stripe_service.cancel_subscription(user.stripe_subscription_id)

        # Update local DB
        sub_result = await db.execute(
            select(Subscription).where(
                Subscription.stripe_subscription_id == user.stripe_subscription_id
            )
        )
        sub = sub_result.scalar_one_or_none()
        if sub:
            sub.cancel_at_period_end = True
            await db.commit()

        await audit_log(db, user.id, "subscription_cancel", "subscription", user.stripe_subscription_id or "", {"plan": user.plan}, request)
        await db.commit()

        return result

    except RuntimeError as e:
        # Our own service-config errors (e.g. "STRIPE_SECRET_KEY is not set",
        # "No Stripe price configured for ..."). Safe to surface — they
        # name the config gap, not provider internals or user PII.
        logger.error("billing config error: %s", e)
        raise HTTPException(
            status_code=500,
            detail="Billing configuration error. Please contact support.",
        )
    except Exception as e:
        logger.error(f"Cancellation failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to cancel subscription.")


@router.get("/invoices")
async def list_invoices(
    status: str | None = Query(None, description="Filter by status (paid, failed, refunded)"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List invoices for the current user with optional status filter and pagination."""
    # Resolve the Stripe customer id. Governance subscribers have it on
    # governance_subscriptions, not on users — check both so refund/charge
    # invoices render in Billing History regardless of which product they
    # bought.
    customer_id = user.stripe_customer_id or ""
    if not customer_id:
        gov_result = await db.execute(
            select(GovernanceSubscription.stripe_customer_id)
            .where(GovernanceSubscription.user_id == user.id)
        )
        customer_id = gov_result.scalar() or ""

    # Try Stripe first if customer exists and no filters applied
    if customer_id and not status and offset == 0:
        try:
            invoices = stripe_service.get_invoices(customer_id, limit=limit)
            return {"items": invoices, "total": len(invoices)}
        except Exception as e:
            logger.warning(f"Failed to fetch invoices from Stripe: {e}")

    # Fallback to local DB with filtering + pagination
    q = select(Invoice).where(Invoice.user_id == user.id)
    count_q = select(func.count(Invoice.id)).where(Invoice.user_id == user.id)

    if status:
        q = q.where(Invoice.status == status)
        count_q = count_q.where(Invoice.status == status)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(
        q.order_by(Invoice.created_at.desc()).limit(limit).offset(offset)
    )
    invoices = result.scalars().all()
    return {
        "items": [
            {
                "id": inv.stripe_invoice_id or inv.id,
                "amount": inv.amount_cents,
                "currency": inv.currency,
                "status": inv.status,
                "date": int(inv.created_at.timestamp()) if inv.created_at else None,
                "url": inv.invoice_url,
            }
            for inv in invoices
        ],
        "total": total,
    }


# ── Add-on routes ──


@router.get("/addons")
async def list_active_addons(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List user's active add-on subscriptions."""
    addon_filter = UserAddon.user_id == user.id, UserAddon.status.in_(["active", "trialing"])
    total = (await db.execute(select(func.count(UserAddon.id)).where(*addon_filter))).scalar() or 0
    result = await db.execute(
        select(UserAddon).where(*addon_filter)
    )
    addons = result.scalars().all()
    return {"addons": [
        {
            "addon_key": a.addon_key,
            "status": a.status,
            "cancel_at_period_end": a.cancel_at_period_end,
            "current_period_end": a.current_period_end.isoformat() if a.current_period_end else None,
            "stripe_subscription_id": a.stripe_subscription_id,
        }
        for a in addons
    ], "total": total}


@router.post("/addons/checkout")
async def create_addon_checkout(
    req: dict,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a Stripe Checkout Session for an add-on."""
    addon_key = req.get("addon_key", "")
    if addon_key not in stripe_service.ADDON_PRICE_IDS:
        raise HTTPException(status_code=400, detail=f"Unknown add-on: {addon_key}")

    # Check if already subscribed
    existing = await db.execute(
        select(UserAddon).where(
            UserAddon.user_id == user.id,
            UserAddon.addon_key == addon_key,
            UserAddon.status.in_(["active", "trialing"]),
        )
    )
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="You already have this add-on active.")

    try:
        customer_id = stripe_service.get_or_create_customer(
            email=user.email, name=user.name or user.email, user_id=user.id,
        )
        if user.stripe_customer_id != customer_id:
            user.stripe_customer_id = customer_id
            await db.commit()

        base_url = _validate_redirect_url(req.get("base_url", "https://stryda.ai"))
        checkout_url = stripe_service.create_addon_checkout(
            customer_id=customer_id,
            addon_key=addon_key,
            success_url=f"{base_url}/billing?addon_success={addon_key}",
            cancel_url=f"{base_url}/billing?addon_canceled=true",
        )
        await audit_log(db, user.id, "addon_activate", "addon", addon_key, {"addon_key": addon_key}, request)
        await db.commit()
        return {"url": checkout_url}

    except RuntimeError as e:
        # Our own service-config errors (e.g. "STRIPE_SECRET_KEY is not set",
        # "No Stripe price configured for ..."). Safe to surface — they
        # name the config gap, not provider internals or user PII.
        logger.error("billing config error: %s", e)
        raise HTTPException(
            status_code=500,
            detail="Billing configuration error. Please contact support.",
        )
    except Exception as e:
        logger.error(f"Addon checkout failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to create addon checkout.")


@router.post("/addons/{addon_key}/cancel")
async def cancel_addon(
    addon_key: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Cancel an add-on subscription at period end."""
    if len(addon_key) > MAX_ADDON_KEY_LENGTH:
        raise HTTPException(status_code=400, detail=f"Add-on key too long (max {MAX_ADDON_KEY_LENGTH} chars)")
    if addon_key not in stripe_service.ADDON_PRICE_IDS:
        raise HTTPException(status_code=400, detail=f"Unknown add-on: {addon_key}")

    result = await db.execute(
        select(UserAddon).where(
            UserAddon.user_id == user.id,
            UserAddon.addon_key == addon_key,
            UserAddon.status == "active",
        )
    )
    addon = result.scalar_one_or_none()
    if not addon:
        raise HTTPException(status_code=404, detail="Add-on not found or not active.")

    if addon.stripe_subscription_id:
        try:
            stripe_service.cancel_addon_subscription(addon.stripe_subscription_id)
        except Exception as e:
            logger.error(f"Failed to cancel addon in Stripe: {e}")

    addon.cancel_at_period_end = True
    await db.commit()
    await audit_log(db, user.id, "addon_cancel", "addon", addon_key, {"addon_key": addon_key}, request)
    await db.commit()
    return {"status": "ok", "cancel_at_period_end": True}


# ── Webhook (public, no auth) ──


async def _claim_event_id(db: AsyncSession, event_id: str, event_type: str) -> bool:
    """Record ``event_id`` as processed; return True if we won the race.

    Stripe delivers at-least-once. Without this table a retried
    ``checkout.session.completed`` would insert a second Subscription
    row and a retried ``invoice.payment_failed`` would double-flip
    ``past_due``. The PK on ``stripe_webhook_events.id`` raises
    IntegrityError on the second insert; we interpret that as "already
    processed" and return False so the dispatcher short-circuits.
    """
    if not event_id:
        return True  # pre-2026-04 fixtures pass an empty id; treat as first-seen
    from sqlalchemy.exc import IntegrityError

    db.add(StripeWebhookEvent(id=event_id, event_type=event_type))
    try:
        await db.commit()
        return True
    except IntegrityError:
        await db.rollback()
        logger.info("Stripe webhook %s (%s) already processed; skipping", event_id, event_type)
        return False


async def _dispatch_stripe_event(event_type: str, data: dict, event_id: str = "") -> None:
    """Route a verified Stripe event to the right handler.

    Both ``/api/billing/webhook`` and ``/api/governance/billing/webhook`` flow
    through here. The handlers themselves decide whether a given event targets
    a standard plan, a governance plan, or an add-on by inspecting
    ``metadata.addon_key`` / ``metadata.product`` on the payload.

    ``event_id`` gates the dispatch through ``_claim_event_id`` so a
    retried delivery from Stripe is processed exactly once.
    """
    async with async_session() as db:
        if not await _claim_event_id(db, event_id, event_type):
            return
        try:
            if event_type == "checkout.session.completed":
                await _handle_checkout_completed(db, data)
            elif event_type in (
                "customer.subscription.created",
                "customer.subscription.updated",
            ):
                await _handle_subscription_updated(db, data)
            elif event_type in ("customer.subscription.deleted", "customer.subscription.paused"):
                await _handle_subscription_deleted(db, data)
            elif event_type in ("invoice.paid", "invoice.payment_succeeded"):
                # invoice.paid + invoice.payment_succeeded arrive in that
                # order on a successful charge. Both carry the same row;
                # _existing_invoice() dedups at insert time so either
                # landing first is fine.
                await _handle_invoice_payment_succeeded(db, data)
            elif event_type == "invoice.payment_failed":
                await _handle_invoice_payment_failed(db, data)
            elif event_type == "charge.refunded":
                await _handle_charge_refunded(db, data)
            else:
                logger.debug(f"Unhandled Stripe event: {event_type}")
        except Exception as e:
            logger.error(f"Error handling webhook {event_type}: {e}", exc_info=True)


async def _verify_and_read_event(request: Request, secret: str) -> tuple[str, dict, str]:
    """Read request body, verify Stripe signature, return (event_type, data_dict, event_id)."""
    try:
        content_length = int(request.headers.get("content-length", 0))
    except (ValueError, TypeError):
        content_length = 0
    if content_length > MAX_WEBHOOK_PAYLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Webhook payload too large")

    payload = await request.body()
    sig_header = request.headers.get("stripe-signature", "")
    logger.info(f"Webhook received: sig={sig_header[:20]}..., payload_len={len(payload)}")

    try:
        import stripe
        event = stripe.Webhook.construct_event(payload, sig_header, secret)
    except ValueError as e:
        logger.error(f"Webhook invalid payload: {e}")
        raise HTTPException(status_code=400, detail="Invalid payload.")
    except stripe.SignatureVerificationError as e:
        logger.error(f"Webhook signature verification failed: {e}")
        raise HTTPException(status_code=400, detail="Invalid signature.")

    event_type = event["type"]
    event_id = str(event.get("id", ""))
    raw_data = event["data"]["object"]
    data = dict(raw_data) if not isinstance(raw_data, dict) else raw_data
    logger.info(f"Stripe webhook received: {event_type} (id={event_id})")
    return event_type, data, event_id


@router.post("/webhook")
async def stripe_webhook(request: Request):
    """Handle Stripe webhook events for standard plans and add-ons.

    Separate from ``/api/governance/billing/webhook`` only because each Stripe
    endpoint has its own signing secret — both share the same dispatcher.
    """
    if not STRIPE_WEBHOOK_SECRET:
        raise HTTPException(status_code=410, detail="Webhook endpoint retired; use /api/governance/billing/webhook")

    event_type, data, event_id = await _verify_and_read_event(request, STRIPE_WEBHOOK_SECRET)
    await _dispatch_stripe_event(event_type, data, event_id)
    return {"status": "ok"}


# ── Webhook handlers ──


def _plan_from_price_id(price_id: str) -> str:
    """Reverse-lookup plan name from Stripe price ID.

    Prefers the canonical lookup from ``stripe_service``. Defaults to
    ``starter`` when a price is unmapped so a mid-migration webhook
    doesn't accidentally promote the user to a higher paid tier.
    """
    slug = stripe_service.plan_slug_from_price_id(price_id)
    return slug or "starter"


async def _handle_checkout_completed(db: AsyncSession, session: dict):
    """checkout.session.completed — user just subscribed (plan or add-on)."""
    customer_id = session.get("customer", "")
    subscription_id = session.get("subscription", "")

    if not customer_id or not subscription_id:
        return

    # Find user by stripe_customer_id
    result = await db.execute(
        select(User).where(User.stripe_customer_id == customer_id)
    )
    user = result.scalar_one_or_none()
    if not user:
        logger.warning(f"Checkout completed for unknown customer {customer_id}")
        return

    # Check if this is an add-on checkout
    metadata = session.get("metadata", {}) or {}
    addon_key = metadata.get("addon_key")

    if addon_key and addon_key in stripe_service.ADDON_PRICE_IDS:
        # ── Add-on subscription ──
        sub_details = stripe_service.get_subscription(subscription_id)
        price_id = sub_details.get("plan", "") if sub_details else ""

        # Create or update UserAddon record
        existing = await db.execute(
            select(UserAddon).where(UserAddon.user_id == user.id, UserAddon.addon_key == addon_key)
        )
        addon_record = existing.scalar_one_or_none()
        if addon_record:
            addon_record.status = "active"
            addon_record.stripe_subscription_id = subscription_id
            addon_record.stripe_price_id = price_id
            addon_record.cancel_at_period_end = False
        else:
            addon_record = UserAddon(
                id=new_id(), user_id=user.id, addon_key=addon_key,
                stripe_subscription_id=subscription_id, stripe_price_id=price_id, status="active",
            )
            db.add(addon_record)

        if sub_details and sub_details.get("current_period_end"):
            addon_record.current_period_end = datetime.fromtimestamp(sub_details["current_period_end"], tz=timezone.utc)

        await db.commit()
        logger.info(f"User {user.id} activated add-on: {addon_key} (sub: {subscription_id})")
        return

    # ── Regular plan subscription ──
    sub_details = stripe_service.get_subscription(subscription_id)
    price_id = sub_details.get("plan", "") if sub_details else ""
    plan = _plan_from_price_id(price_id)

    # Update user
    user.plan = plan
    user.stripe_subscription_id = subscription_id

    # Create or update Subscription record
    existing = await db.execute(
        select(Subscription).where(Subscription.stripe_subscription_id == subscription_id)
    )
    sub = existing.scalar_one_or_none()
    if not sub:
        sub = Subscription(
            id=new_id(),
            user_id=user.id,
            plan=plan,
            status="active",
            stripe_subscription_id=subscription_id,
            stripe_price_id=price_id,
        )
        db.add(sub)

    if sub_details:
        sub.current_period_start = datetime.fromtimestamp(
            sub_details["current_period_start"], tz=timezone.utc
        ) if sub_details.get("current_period_start") else None
        sub.current_period_end = datetime.fromtimestamp(
            sub_details["current_period_end"], tz=timezone.utc
        ) if sub_details.get("current_period_end") else None

    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="created", resource_type="subscription", resource_id=subscription_id, resource_name=plan, details={"plan": plan, "stripe_customer_id": customer_id})
        await db.commit()
    except Exception:
        logger.warning("Failed to log audit for subscription creation %s", subscription_id, exc_info=True)

    logger.info(f"User {user.id} subscribed to {plan} (sub: {subscription_id})")


async def _handle_subscription_updated(db: AsyncSession, subscription: dict):
    """customer.subscription.updated — plan change, renewal, etc."""
    subscription_id = subscription.get("id", "")
    status = subscription.get("status", "")
    cancel_at_period_end = subscription.get("cancel_at_period_end", False)

    result = await db.execute(
        select(Subscription).where(Subscription.stripe_subscription_id == subscription_id)
    )
    sub = result.scalar_one_or_none()
    if not sub:
        logger.warning(f"Subscription updated for unknown sub {subscription_id}")
        return

    sub.status = status
    sub.cancel_at_period_end = cancel_at_period_end

    period_start = subscription.get("current_period_start")
    period_end = subscription.get("current_period_end")
    if period_start:
        sub.current_period_start = datetime.fromtimestamp(period_start, tz=timezone.utc)
    if period_end:
        sub.current_period_end = datetime.fromtimestamp(period_end, tz=timezone.utc)

    # Update price/plan if changed
    items = subscription.get("items", {}).get("data", [])
    if items:
        new_price_id = items[0].get("price", {}).get("id", "")
        if new_price_id:
            sub.stripe_price_id = new_price_id
            sub.plan = _plan_from_price_id(new_price_id)

            # Sync plan to user
            user_result = await db.execute(
                select(User).where(User.id == sub.user_id)
            )
            user = user_result.scalar_one_or_none()
            if user:
                user.plan = sub.plan

    await db.commit()

    try:
        from routes_audit import log_audit
        if sub:
            await log_audit(db=db, user_id=sub.user_id, action="updated", resource_type="subscription", resource_id=subscription_id, resource_name=sub.plan, details={"status": status, "cancel_at_period_end": cancel_at_period_end})
            await db.commit()
    except Exception:
        logger.warning("Failed to log audit for subscription update %s", subscription_id, exc_info=True)

    logger.info(f"Subscription {subscription_id} updated: status={status}")


async def _handle_subscription_deleted(db: AsyncSession, subscription: dict):
    """customer.subscription.deleted — subscription canceled/expired (plan or add-on)."""
    subscription_id = subscription.get("id", "")

    # Check if this is an add-on subscription
    metadata = subscription.get("metadata", {}) or {}
    addon_key = metadata.get("addon_key")

    if addon_key:
        # ── Add-on canceled ──
        addon_result = await db.execute(
            select(UserAddon).where(UserAddon.stripe_subscription_id == subscription_id)
        )
        addon = addon_result.scalar_one_or_none()
        if addon:
            addon.status = "canceled"
            addon.cancel_at_period_end = False
            await db.commit()
            logger.info(f"Add-on {addon_key} canceled (sub: {subscription_id})")
        return

    # ── Regular plan subscription ──
    result = await db.execute(
        select(Subscription).where(Subscription.stripe_subscription_id == subscription_id)
    )
    sub = result.scalar_one_or_none()
    if not sub:
        # Maybe it's an addon without metadata — check UserAddon table
        addon_result = await db.execute(
            select(UserAddon).where(UserAddon.stripe_subscription_id == subscription_id)
        )
        addon = addon_result.scalar_one_or_none()
        if addon:
            addon.status = "canceled"
            addon.cancel_at_period_end = False
            await db.commit()
            logger.info(f"Add-on {addon.addon_key} canceled (sub: {subscription_id})")
        return

    sub.status = "canceled"
    sub.cancel_at_period_end = False

    # Revert user to free plan
    user_result = await db.execute(
        select(User).where(User.id == sub.user_id)
    )
    user = user_result.scalar_one_or_none()
    if user:
        user.plan = "free"
        user.stripe_subscription_id = ""

    await db.commit()
    logger.info(f"Subscription {subscription_id} deleted — user reverted to free plan")


async def _existing_invoice(db: AsyncSession, stripe_id: str, status: str | None = None) -> Invoice | None:
    """Return the Invoice row already written for ``stripe_id`` (with optional ``status``).

    Stripe webhooks are at-least-once: the same event id can arrive multiple
    times if our handler timed out, our 200 was lost, or Stripe retried for
    any other reason. Without dedup we'd insert one Invoice row per delivery
    — that means inflated paid totals on /api/billing/invoices and, for
    refunds, a phantom negative-amount row that doubles the apparent refund.
    Keying on ``stripe_invoice_id`` (set to ``invoice.id`` or ``charge.id``)
    makes every handler safely replayable.
    """
    if not stripe_id:
        return None
    q = select(Invoice).where(Invoice.stripe_invoice_id == stripe_id)
    if status is not None:
        q = q.where(Invoice.status == status)
    return (await db.execute(q)).scalar_one_or_none()


async def _handle_invoice_payment_succeeded(db: AsyncSession, invoice: dict):
    """invoice.payment_succeeded — record successful payment."""
    customer_id = invoice.get("customer", "")
    stripe_id = invoice.get("id", "")

    user_result = await db.execute(
        select(User).where(User.stripe_customer_id == customer_id)
    )
    user = user_result.scalar_one_or_none()
    if not user:
        return

    # Idempotent: if a paid Invoice already exists for this Stripe invoice id,
    # this is a retry from Stripe — do nothing.
    if await _existing_invoice(db, stripe_id, status="paid"):
        logger.info(f"invoice.payment_succeeded duplicate for {stripe_id}; skipping insert")
        return

    inv = Invoice(
        id=new_id(),
        user_id=user.id,
        stripe_invoice_id=stripe_id,
        amount_cents=invoice.get("amount_due", 0),
        currency=invoice.get("currency", "usd"),
        status="paid",
        description=invoice.get("description", "") or f"Payment for {user.plan} plan",
        invoice_url=invoice.get("hosted_invoice_url", ""),
        paid_at=datetime.now(timezone.utc),
    )
    db.add(inv)
    await db.commit()
    logger.info(f"Invoice paid: {inv.stripe_invoice_id} for user {user.id}")


async def _handle_invoice_payment_failed(db: AsyncSession, invoice: dict):
    """invoice.payment_failed — record failed payment, mark subscription past_due."""
    customer_id = invoice.get("customer", "")
    stripe_id = invoice.get("id", "")

    user_result = await db.execute(
        select(User).where(User.stripe_customer_id == customer_id)
    )
    user = user_result.scalar_one_or_none()
    if not user:
        return

    # Skip duplicate insert on Stripe webhook retry.
    already = await _existing_invoice(db, stripe_id, status="failed")
    if not already:
        inv = Invoice(
            id=new_id(),
            user_id=user.id,
            stripe_invoice_id=stripe_id,
            amount_cents=invoice.get("amount_due", 0),
            currency=invoice.get("currency", "usd"),
            status="failed",
            description=invoice.get("description", "") or "Payment failed",
            invoice_url=invoice.get("hosted_invoice_url", ""),
        )
        db.add(inv)

    # Mark subscription as past_due (idempotent SET).
    if user.stripe_subscription_id:
        sub_result = await db.execute(
            select(Subscription).where(
                Subscription.stripe_subscription_id == user.stripe_subscription_id
            )
        )
        sub = sub_result.scalar_one_or_none()
        if sub:
            sub.status = "past_due"

    await db.commit()
    if already:
        logger.info(f"invoice.payment_failed duplicate for {stripe_id}; insert skipped")
    else:
        logger.info(f"Invoice payment failed: {stripe_id} for user {user.id}")


async def _handle_charge_refunded(db: AsyncSession, charge: dict):
    """charge.refunded — a payment was refunded. Downgrade user to free immediately."""
    customer_id = charge.get("customer", "")
    if not customer_id:
        return

    user_result = await db.execute(
        select(User).where(User.stripe_customer_id == customer_id)
    )
    user = user_result.scalar_one_or_none()
    if not user:
        return

    charge_id = charge.get("id", "")
    refund_amount = charge.get("amount_refunded", 0)

    # Idempotent: a duplicate charge.refunded webhook from Stripe must not
    # double-record the negative-amount refund row (which would make the
    # apparent refund total grow with each retry) and must not re-enter the
    # subscription-cancel/audit-log code (which would emit a phantom
    # ``subscription.refunded`` audit per delivery).
    if await _existing_invoice(db, charge_id, status="refunded"):
        logger.info(
            f"charge.refunded duplicate for {charge_id} (user {user.id}); skipping"
        )
        return

    logger.info(f"Charge refunded for customer {customer_id} (user {user.id}): ${refund_amount / 100:.2f}")

    # Cancel the subscription in our DB (before clearing the ID)
    sub_result = await db.execute(
        select(Subscription).where(Subscription.user_id == user.id, Subscription.status == "active")
    )
    sub = sub_result.scalar_one_or_none()
    if sub:
        sub.status = "refunded"
        sub.cancel_at_period_end = False

    # Downgrade to free
    user.plan = "free"
    user.stripe_subscription_id = ""

    # Record the refund as an invoice
    inv = Invoice(
        id=new_id(),
        user_id=user.id,
        stripe_invoice_id=charge_id,
        amount_cents=-refund_amount,  # Negative = refund
        currency=charge.get("currency", "usd"),
        status="refunded",
        description=f"Refund: ${refund_amount / 100:.2f}",
    )
    db.add(inv)

    # Audit log
    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="refunded", resource_type="subscription",
            resource_id=customer_id, resource_name="Subscription refunded",
            details={"amount_refunded_cents": refund_amount, "customer_id": customer_id},
        )
    except Exception:
        logger.warning("Failed to log audit for subscription refund, customer %s", customer_id, exc_info=True)

    await db.commit()
    logger.info(f"User {user.id} downgraded to free after refund")


# ═══════════════════════════════════════════════════════════════════════
#  Governance plans  (formerly routes_stripe_governance.py)
#  Mounted at /api/governance/billing  and  /api/governance/agencies
# ═══════════════════════════════════════════════════════════════════════

GOVERNANCE_PLANS = {
    "starter": {
        "id": "starter",
        "name": "Starter",
        "price_monthly": 49,
        "price_annual": 39,
        "interval": "month",
        "description": "For agencies and startups connecting their first agents.",
        "ai_system_limit": 5,
        "scope_limit": -1,
        "audit_retention_days": 30,
        "team_members": 1,
        "features": {
            "authorization_scopes": True,
            "email_escalations": True,
            "slack_escalations": False,
            "pdf_compliance_report": False,
            "byok": False,
            "scope_certificates": False,
            "soc2_ready_export": False,
            "agent_registry": False,
            "multi_approver": False,
            "priority_support": False,
            "cost_caps": "basic",
            "support": "email",
        },
        "feature_list": [
            "5 connected agents",
            "Authorization scopes",
            "30-day audit log",
            "Email escalations",
            "Per-run and daily cost caps",
            "CSV export of action log",
            "1 team member",
        ],
    },
    "governance": {
        "id": "governance",
        "name": "Governance",
        "price_monthly": 199,
        "price_annual": 159,
        "interval": "month",
        "description": "For teams closing enterprise deals and managing active client deployments.",
        "ai_system_limit": -1,
        "scope_limit": -1,
        "audit_retention_days": 365,
        "team_members": 10,
        "features": {
            "authorization_scopes": True,
            "email_escalations": True,
            "slack_escalations": True,
            "pdf_compliance_report": True,
            "byok": True,
            "scope_certificates": True,
            "soc2_ready_export": False,
            "agent_registry": False,
            "multi_approver": False,
            "priority_support": False,
            "cost_caps": "full",
            "support": "priority",
        },
        "feature_list": [
            "Unlimited connected agents",
            "Authorization scopes with full version history",
            "1-year audit log retention",
            "PDF compliance report",
            "Slack + email escalations with severity routing",
            "Three-layer cost caps",
            "Bring your own API key",
            "Authorization scope certificates",
            "Up to 10 team members with role-based access",
            "Run Explorer",
        ],
    },
    "compliance": {
        "id": "compliance",
        "name": "Compliance",
        "price_monthly": 499,
        "price_annual": 399,
        "interval": "month",
        "description": "For regulated industries and teams with legal deadlines. Healthcare, financial services, legal, insurance.",
        "ai_system_limit": -1,
        "scope_limit": -1,
        "audit_retention_days": 1095,
        "team_members": -1,
        "features": {
            "authorization_scopes": True,
            "email_escalations": True,
            "slack_escalations": True,
            "pdf_compliance_report": True,
            "byok": True,
            "scope_certificates": True,
            "soc2_ready_export": True,
            "agent_registry": True,
            "multi_approver": True,
            "priority_support": True,
            "cost_caps": "full",
            "support": "priority_4hr",
        },
        "feature_list": [
            "Everything in Governance",
            "SOC 2-aligned audit export format",
            "Agent identity registry",
            "3-year audit log retention",
            "Multi-approver escalations",
            "Unlimited team members",
            "Priority support — 4-hour response SLA",
            "Early access to insurance infrastructure tier",
            "Custom scope templates per industry",
            "Destructive actions with mandatory approval",
        ],
    },
}

def _gov_plan_limits(plan: str) -> dict:
    """Return limits for a plan. Mirrors the canonical 2026-04-23 ladder
    in ``marketing/src/content/pricing.ts`` and ``src/lib/pricing.ts`` —
    1 / 5 / unlimited MCP clients for starter / governance / compliance.

    The legacy ``GOVERNANCE_PLANS`` dict still ships the old $49/$199/$499
    Starter that allowed 5 connections; we deliberately ignore it here so
    a buyer of the new $79 Starter sees the marketing-page limit, not the
    legacy one. Purchase flow moved to ``/api/billing/checkout`` on the
    pivot — this function is read-only."""
    # Free has zero — visible in the empty-state on /billing.
    ladder = {
        "free":       {"ai_system_limit": 0,  "scope_limit": 1,  "audit_retention_days": 0},
        "starter":    {"ai_system_limit": 1,  "scope_limit": -1, "audit_retention_days": 30},
        "governance": {"ai_system_limit": 5,  "scope_limit": -1, "audit_retention_days": 365},
        "compliance": {"ai_system_limit": -1, "scope_limit": -1, "audit_retention_days": 1095},
    }
    return ladder.get(plan, ladder["free"])


async def _get_or_create_gov_sub(db: AsyncSession, user_id: str) -> GovernanceSubscription:
    """Read (or create) the user's GovernanceSubscription row, mirrored
    from ``users.plan`` so the SPA's billing dashboard (which reads
    ``/api/governance/billing/{subscription,usage}``) reflects whatever
    the canonical Stripe-driven user plan currently is.

    Before mirroring, we run :func:`_reconcile_user_from_stripe` so a
    user whose webhook never landed sees their plan in this dashboard
    after at most one extra page load.
    """
    user_result = await db.execute(select(User).where(User.id == user_id))
    user = user_result.scalar_one_or_none()
    if user is not None:
        await _reconcile_user_from_stripe(user, db)

    result = await db.execute(
        select(GovernanceSubscription).where(GovernanceSubscription.user_id == user_id)
    )
    sub = result.scalar_one_or_none()
    if not sub:
        sub = GovernanceSubscription(id=new_id(), user_id=user_id)
        db.add(sub)
        await db.flush()

    # Mirror canonical plan + limits from the user record (post-pivot
    # source of truth). Stripe webhook + GET /api/billing/subscription
    # update users.plan; we project that onto GovernanceSubscription so
    # the legacy SPA endpoints don't drift.
    if user is not None:
        canonical_plan = (user.plan or "free").lower()
        # Map legacy "professional" -> "governance" so the plan name
        # rendered on the SPA always matches the new ladder.
        if canonical_plan == "professional":
            canonical_plan = "governance"
        if sub.plan != canonical_plan:
            sub.plan = canonical_plan
        limits = _gov_plan_limits(canonical_plan)
        sub.ai_system_limit = limits["ai_system_limit"]
        sub.scope_limit = limits["scope_limit"]
        sub.audit_retention_days = limits["audit_retention_days"]
        if user.stripe_customer_id and not sub.stripe_customer_id:
            sub.stripe_customer_id = user.stripe_customer_id
        if user.stripe_subscription_id and not sub.stripe_subscription_id:
            sub.stripe_subscription_id = user.stripe_subscription_id

    await db.commit()
    await db.refresh(sub)
    return sub


# ── Governance plan listing ──


# Governance purchase + webhook path removed 2026-04-23 — the canonical
# ladder checkout lives at /api/billing/checkout. The GET /subscription
# and GET /usage endpoints below still read GovernanceSubscription rows
# that the standard-billing webhook populates as a side effect, so the
# SPA's per-plan dashboard keeps rendering. The rows are read-only from
# this point on.


# ── Governance subscription status ──


@gov_router.get("/subscription")
async def get_governance_subscription(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get current governance subscription status."""
    sub = await _get_or_create_gov_sub(db, user.id)
    return {
        "plan": sub.plan,
        "status": sub.status,
        "ai_system_limit": sub.ai_system_limit,
        "scope_limit": sub.scope_limit,
        "audit_retention_days": sub.audit_retention_days,
        "features": sub.features or {},
        "current_period_end": sub.current_period_end.isoformat() if sub.current_period_end else None,
        "stripe_customer_id": sub.stripe_customer_id or None,
    }


# ── Governance portal ──


@gov_router.post("/portal")
async def create_governance_portal(
    req: dict | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a Stripe Customer Portal session for managing governance subscription."""
    sub = await _get_or_create_gov_sub(db, user.id)

    if not sub.stripe_customer_id:
        raise HTTPException(status_code=400, detail="No billing account found. Subscribe to a governance plan first.")

    if not STRIPE_SECRET_KEY:
        raise HTTPException(status_code=500, detail="Stripe is not configured. Set STRIPE_SECRET_KEY env var.")

    import stripe
    stripe.api_key = STRIPE_SECRET_KEY

    return_url = _validate_redirect_url((req or {}).get("return_url", "https://stryda.ai/billing"), "return_url")

    try:
        session = stripe.billing_portal.Session.create(
            customer=sub.stripe_customer_id,
            return_url=return_url,
        )
        return {"url": session.url}
    except Exception as e:
        logger.error(f"Governance portal creation failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to create portal session.")


# ── Governance usage ──


@gov_router.get("/usage")
async def get_governance_usage(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get current usage against governance plan limits."""
    sub = await _get_or_create_gov_sub(db, user.id)

    ai_count_result = await db.execute(
        select(func.count(DiscoveredAgent.id)).join(
            PlatformConnection, DiscoveredAgent.connection_id == PlatformConnection.id
        ).where(PlatformConnection.user_id == user.id)
    )
    ai_system_count = ai_count_result.scalar() or 0

    scope_count_result = await db.execute(
        select(func.count(AuthorizationScope.id)).where(AuthorizationScope.user_id == user.id)
    )
    scope_count = scope_count_result.scalar() or 0

    # MCP client count — PlatformConnection rows whose config carries an
    # mcp_client_kind. Treated as the real billing unit for MCP-native buyers;
    # the legacy "connected agents" number is workflow-era and unhelpful here.
    mcp_rows = (await db.execute(
        select(PlatformConnection).where(
            PlatformConnection.user_id == user.id,
            PlatformConnection.status != "disconnected",
        )
    )).scalars().all()
    mcp_clients_count = sum(
        1
        for r in mcp_rows
        if isinstance(r.config, dict) and r.config.get("mcp_client_kind")
    )

    # Tool calls month-to-date — ledger rows for this user since the first
    # of the current month, regardless of authorization_result. Empty-state
    # honesty: zero on a fresh account.
    now = datetime.now(timezone.utc)
    mtd_cutoff = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    mtd_result = await db.execute(
        select(func.count(AccountabilityLedger.id)).where(
            AccountabilityLedger.user_id == user.id,
            AccountabilityLedger.created_at >= mtd_cutoff,
        )
    )
    tool_calls_mtd = mtd_result.scalar() or 0

    return {
        "plan": sub.plan,
        "ai_systems": {
            "used": ai_system_count,
            "limit": sub.ai_system_limit,
            "unlimited": sub.ai_system_limit == -1,
        },
        "scopes": {
            "used": scope_count,
            "limit": sub.scope_limit,
            "unlimited": sub.scope_limit == -1,
        },
        "mcp_clients": {
            "used": mcp_clients_count,
            "limit": sub.ai_system_limit,
            "unlimited": sub.ai_system_limit == -1,
        },
        "tool_calls_mtd": tool_calls_mtd,
        "audit_retention_days": sub.audit_retention_days,
    }
