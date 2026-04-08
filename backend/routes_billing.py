"""
Billing API routes — Stripe checkout, portal, webhooks, subscription management.
"""

import os
import logging
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db, async_session
from models import User, Subscription, Invoice, new_id
from auth import get_current_user
import stripe_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/billing", tags=["billing"])

STRIPE_WEBHOOK_SECRET = os.getenv("STRIPE_WEBHOOK_SECRET", "")


# ── Authenticated routes ──


@router.get("/subscription")
async def get_subscription_status(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get current user's subscription status. Syncs from Stripe if needed."""
    import stripe

    # If user has a stripe_customer_id, always check Stripe for active subscriptions
    # This fixes cases where the webhook didn't fire or failed
    if user.stripe_customer_id and (not user.stripe_subscription_id or user.plan == "free"):
        try:
            stripe.api_key = os.getenv("STRIPE_SECRET_KEY", "")
            subs = stripe.Subscription.list(customer=user.stripe_customer_id, status="active", limit=1)
            if subs.data:
                active_sub = subs.data[0]
                price_id = active_sub.items.data[0].price.id if active_sub.items.data else ""
                plan = _plan_from_price_id(price_id)

                # Sync to local DB
                user.plan = plan
                user.stripe_subscription_id = active_sub.id

                # Create or update Subscription record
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
                sub_record.current_period_start = datetime.fromtimestamp(active_sub.current_period_start, tz=timezone.utc)
                sub_record.current_period_end = datetime.fromtimestamp(active_sub.current_period_end, tz=timezone.utc)
                sub_record.cancel_at_period_end = active_sub.cancel_at_period_end
                await db.commit()

                logger.info(f"Synced subscription for user {user.id}: plan={plan}")

                return {
                    "plan": plan,
                    "status": active_sub.status,
                    "current_period_end": datetime.fromtimestamp(active_sub.current_period_end, tz=timezone.utc).isoformat(),
                    "cancel_at_period_end": active_sub.cancel_at_period_end,
                    "stripe_customer_id": user.stripe_customer_id,
                }
        except Exception as e:
            logger.warning(f"Failed to sync subscription from Stripe: {e}")

    if not user.stripe_subscription_id or user.plan == "free":
        # Check if user is on a free trial
        trial_active = False
        trial_ends = None
        if user.trial_ends_at:
            trial_ends = user.trial_ends_at.isoformat() if user.trial_ends_at else None
            trial_active = user.trial_ends_at > datetime.now(timezone.utc)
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
    """Create a Stripe Checkout Session for subscribing to a plan."""
    plan = req.get("plan", "")
    interval = req.get("interval", "monthly")

    if plan not in ("starter", "pro", "team"):
        raise HTTPException(status_code=400, detail="Invalid plan. Must be starter, pro, or team.")
    if interval not in ("monthly", "annual"):
        raise HTTPException(status_code=400, detail="Invalid interval. Must be monthly or annual.")

    price_key = f"{plan}_{interval}"
    price_id = stripe_service.PRICE_IDS.get(price_key)
    if not price_id:
        raise HTTPException(
            status_code=400,
            detail=f"Price not configured for {plan} ({interval}). Contact support.",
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

        # Build success/cancel URLs
        base_url = req.get("base_url", "https://stryda.ai")
        success_url = f"{base_url}/settings/billing?session_id={{CHECKOUT_SESSION_ID}}"
        cancel_url = f"{base_url}/settings/billing?canceled=true"

        checkout_url = stripe_service.create_checkout_session(
            customer_id=customer_id,
            price_id=price_id,
            success_url=success_url,
            cancel_url=cancel_url,
        )
        return {"url": checkout_url}

    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))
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

    base_url = (req or {}).get("return_url", "https://stryda.ai/settings")

    try:
        portal_url = stripe_service.create_portal_session(
            customer_id=user.stripe_customer_id,
            return_url=base_url,
        )
        return {"url": portal_url}

    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))
    except Exception as e:
        logger.error(f"Portal creation failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to create portal session.")


@router.post("/cancel")
async def cancel_subscription(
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

        return result

    except RuntimeError as e:
        raise HTTPException(status_code=500, detail=str(e))
    except Exception as e:
        logger.error(f"Cancellation failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to cancel subscription.")


@router.get("/invoices")
async def list_invoices(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List recent invoices for the current user."""
    # Try Stripe first if customer exists
    if user.stripe_customer_id:
        try:
            invoices = stripe_service.get_invoices(user.stripe_customer_id, limit=10)
            return invoices
        except Exception as e:
            logger.warning(f"Failed to fetch invoices from Stripe: {e}")

    # Fallback to local DB
    result = await db.execute(
        select(Invoice)
        .where(Invoice.user_id == user.id)
        .order_by(Invoice.created_at.desc())
        .limit(10)
    )
    invoices = result.scalars().all()
    return [
        {
            "id": inv.stripe_invoice_id or inv.id,
            "amount": inv.amount_cents,
            "currency": inv.currency,
            "status": inv.status,
            "date": int(inv.created_at.timestamp()) if inv.created_at else None,
            "url": inv.invoice_url,
        }
        for inv in invoices
    ]


# ── Webhook (public, no auth) ──


@router.post("/webhook")
async def stripe_webhook(request: Request):
    """Handle Stripe webhook events. No auth — verified by Stripe signature."""
    payload = await request.body()
    sig_header = request.headers.get("stripe-signature", "")

    if not STRIPE_WEBHOOK_SECRET:
        logger.error("STRIPE_WEBHOOK_SECRET is not set — cannot verify webhooks")
        raise HTTPException(status_code=500, detail="Webhook secret not configured.")

    logger.info(f"Webhook received: sig={sig_header[:20]}..., secret_prefix={STRIPE_WEBHOOK_SECRET[:10]}..., payload_len={len(payload)}")

    try:
        import stripe
        event = stripe.Webhook.construct_event(payload, sig_header, STRIPE_WEBHOOK_SECRET)
    except ValueError as e:
        logger.error(f"Webhook invalid payload: {e}")
        raise HTTPException(status_code=400, detail="Invalid payload.")
    except stripe.SignatureVerificationError as e:
        logger.error(f"Webhook signature verification failed: {e}")
        raise HTTPException(status_code=400, detail="Invalid signature.")

    event_type = event["type"]
    data = event["data"]["object"]
    logger.info(f"Stripe webhook received: {event_type}")

    async with async_session() as db:
        try:
            if event_type == "checkout.session.completed":
                await _handle_checkout_completed(db, data)
            elif event_type == "customer.subscription.updated":
                await _handle_subscription_updated(db, data)
            elif event_type == "customer.subscription.deleted":
                await _handle_subscription_deleted(db, data)
            elif event_type == "invoice.payment_succeeded":
                await _handle_invoice_payment_succeeded(db, data)
            elif event_type == "invoice.payment_failed":
                await _handle_invoice_payment_failed(db, data)
            else:
                logger.debug(f"Unhandled Stripe event: {event_type}")
        except Exception as e:
            logger.error(f"Error handling webhook {event_type}: {e}", exc_info=True)

    return {"status": "ok"}


# ── Webhook handlers ──


def _plan_from_price_id(price_id: str) -> str:
    """Reverse-lookup plan name from Stripe price ID."""
    for key, pid in stripe_service.PRICE_IDS.items():
        if pid == price_id:
            # key is like "pro_monthly" — return "pro"
            return key.split("_")[0]
    return "starter"  # fallback


async def _handle_checkout_completed(db: AsyncSession, session: dict):
    """checkout.session.completed — user just subscribed."""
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

    # Get subscription details from Stripe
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
        pass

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
        pass

    logger.info(f"Subscription {subscription_id} updated: status={status}")


async def _handle_subscription_deleted(db: AsyncSession, subscription: dict):
    """customer.subscription.deleted — subscription canceled/expired."""
    subscription_id = subscription.get("id", "")

    result = await db.execute(
        select(Subscription).where(Subscription.stripe_subscription_id == subscription_id)
    )
    sub = result.scalar_one_or_none()
    if not sub:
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


async def _handle_invoice_payment_succeeded(db: AsyncSession, invoice: dict):
    """invoice.payment_succeeded — record successful payment."""
    customer_id = invoice.get("customer", "")

    user_result = await db.execute(
        select(User).where(User.stripe_customer_id == customer_id)
    )
    user = user_result.scalar_one_or_none()
    if not user:
        return

    inv = Invoice(
        id=new_id(),
        user_id=user.id,
        stripe_invoice_id=invoice.get("id", ""),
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

    user_result = await db.execute(
        select(User).where(User.stripe_customer_id == customer_id)
    )
    user = user_result.scalar_one_or_none()
    if not user:
        return

    inv = Invoice(
        id=new_id(),
        user_id=user.id,
        stripe_invoice_id=invoice.get("id", ""),
        amount_cents=invoice.get("amount_due", 0),
        currency=invoice.get("currency", "usd"),
        status="failed",
        description=invoice.get("description", "") or "Payment failed",
        invoice_url=invoice.get("hosted_invoice_url", ""),
    )
    db.add(inv)

    # Mark subscription as past_due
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
    logger.info(f"Invoice payment failed: {inv.stripe_invoice_id} for user {user.id}")
