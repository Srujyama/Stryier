"""Stripe API wrapper service for billing operations.

Plan slugs are the canonical three-tier ladder pinned 2026-04-23 —
``starter`` / ``governance`` / ``compliance`` — at $79/$399/$899 annual
and $99/$499/$1,129 monthly (see marketing/src/content/pricing.ts).
Legacy slugs (``cloud``/``self_hosted``/``pro``/``team``) are retained
only so existing subscribers keep resolving; new checkouts MUST use the
canonical set.

All outbound calls read ``STRIPE_SECRET_KEY`` at call time rather than
at import time so the ECS task can inject the secret via
``valueFrom`` without a restart race.
"""

import os
import logging

import stripe

logger = logging.getLogger(__name__)


def _api_key() -> str:
    """Resolve the Stripe secret key at call time (not import time).

    The ECS task mounts ``STRIPE_SECRET_KEY`` from AWS Secrets Manager;
    reading at call time keeps the process resilient to a mid-session
    secret rotation and to test overrides.
    """
    return os.getenv("STRIPE_SECRET_KEY", "")


def _check_api_key() -> None:
    """Ensure ``stripe.api_key`` is set; refresh it from the env on each
    call so an ECS secret rotation doesn't need a restart.

    Tests use the ``mock_stripe_client`` fixture to replace the module's
    ``stripe`` reference with a MagicMock that presets ``api_key``, so
    we honour an already-set key on the module and only fall through to
    the env if nothing has been wired up.
    """
    current = getattr(stripe, "api_key", "") or ""
    if not current:
        env = _api_key()
        if env:
            stripe.api_key = env
            current = env
    if not current:
        raise RuntimeError("STRIPE_SECRET_KEY is not set. Cannot call Stripe API.")


# Canonical plan price IDs — one entry per (plan, interval) pair.
#
# IDs are populated by STRIPE_PRICE_* env vars and verified/rotated by
# ``backend/scripts/sync_stripe_prices.py`` against the live dashboard.
# Missing entries surface as a 400 on /checkout rather than a silent
# fallback to the wrong plan.
PRICE_IDS: dict[str, str] = {
    # Canonical (2026-04-23 ladder)
    "starter_monthly": os.getenv("STRIPE_PRICE_STARTER_MONTHLY", ""),
    "starter_annual": os.getenv("STRIPE_PRICE_STARTER_ANNUAL", ""),
    "governance_monthly": os.getenv("STRIPE_PRICE_GOVERNANCE_MONTHLY", ""),
    "governance_annual": os.getenv("STRIPE_PRICE_GOVERNANCE_ANNUAL", ""),
    "compliance_monthly": os.getenv("STRIPE_PRICE_COMPLIANCE_MONTHLY", ""),
    "compliance_annual": os.getenv("STRIPE_PRICE_COMPLIANCE_ANNUAL", ""),
    # Legacy — read-only for existing subscribers. Do NOT offer as checkout targets.
    "cloud_monthly": os.getenv("STRIPE_PRICE_CLOUD_MONTHLY", ""),
    "cloud_annual": os.getenv("STRIPE_PRICE_CLOUD_ANNUAL", ""),
    "self_hosted_monthly": os.getenv("STRIPE_PRICE_SELF_HOSTED_MONTHLY", ""),
    "self_hosted_annual": os.getenv("STRIPE_PRICE_SELF_HOSTED_ANNUAL", ""),
    "pro_monthly": os.getenv("STRIPE_PRICE_PRO_MONTHLY", ""),
    "pro_annual": os.getenv("STRIPE_PRICE_PRO_ANNUAL", ""),
    "team_monthly": os.getenv("STRIPE_PRICE_TEAM_MONTHLY", ""),
    "team_annual": os.getenv("STRIPE_PRICE_TEAM_ANNUAL", ""),
}

# Metered-usage price IDs — billed per 10K tool calls above the monthly
# include. One per plan (each plan's included volume is separate).
OVERAGE_PRICE_IDS: dict[str, str] = {
    "starter": os.getenv("STRIPE_PRICE_STARTER_OVERAGE", ""),
    "governance": os.getenv("STRIPE_PRICE_GOVERNANCE_OVERAGE", ""),
    "compliance": os.getenv("STRIPE_PRICE_COMPLIANCE_OVERAGE", ""),
}

# Canonical plan → {monthly_amount_cents, annual_amount_cents, included_tool_calls, overage_per_10k_cents}
# Mirrors marketing/src/content/pricing.ts — update both together.
CANONICAL_PLAN_SPEC: dict[str, dict] = {
    "starter": {
        "display_name": "Stryda Starter",
        "monthly_cents": 9900,
        "annual_cents": 94800,  # $79/mo billed yearly = $948/yr
        "included_tool_calls": 50_000,
        "overage_per_10k_cents": 200,  # $2 / 10K
    },
    "governance": {
        "display_name": "Stryda Governance",
        "monthly_cents": 49900,
        "annual_cents": 478800,  # $399/mo × 12
        "included_tool_calls": 500_000,
        "overage_per_10k_cents": 150,  # $1.50 / 10K
    },
    "compliance": {
        "display_name": "Stryda Compliance",
        "monthly_cents": 112900,
        "annual_cents": 1078800,  # $899/mo × 12
        "included_tool_calls": 5_000_000,
        "overage_per_10k_cents": 100,  # $1 / 10K
    },
}

CANONICAL_PLAN_SLUGS = frozenset(CANONICAL_PLAN_SPEC.keys())

# Add-on price IDs — monthly recurring
ADDON_PRICE_IDS = {
    "advanced_memory": os.getenv("STRIPE_PRICE_ADDON_MEMORY", ""),          # $19/mo
    "audit_compliance": os.getenv("STRIPE_PRICE_ADDON_AUDIT", ""),          # $29/mo
    "advanced_analytics": os.getenv("STRIPE_PRICE_ADDON_ANALYTICS", ""),    # $19/mo
    "priority_support": os.getenv("STRIPE_PRICE_ADDON_SUPPORT", ""),        # $49/mo
    "white_label": os.getenv("STRIPE_PRICE_ADDON_WHITELABEL", ""),          # $29/mo
    "team_collab": os.getenv("STRIPE_PRICE_ADDON_TEAM", ""),                # $19/mo
}

ADDON_NAMES = {
    "advanced_memory": "Advanced Memory",
    "audit_compliance": "Audit Trail & Compliance",
    "advanced_analytics": "Advanced Analytics",
    "priority_support": "Priority Support",
    "white_label": "White-label",
    "team_collab": "Team & Collaboration",
}


def resolve_price_id(plan: str, interval: str) -> str:
    """Look up the price ID for a canonical (plan, interval) pair.

    Returns the empty string when no mapping is configured; the caller
    should surface a 400 rather than fall back.
    """
    return PRICE_IDS.get(f"{plan}_{interval}", "")


def resolve_overage_price_id(plan: str) -> str:
    return OVERAGE_PRICE_IDS.get(plan, "")


def plan_slug_from_price_id(price_id: str) -> str | None:
    """Reverse-lookup the canonical plan slug from a Stripe price ID.

    Returns ``None`` when ``price_id`` does not match any configured
    price; callers decide whether that's a fail-closed or fall-through.
    Legacy slugs map to themselves so old subscribers keep rendering.
    """
    if not price_id:
        return None
    for key, pid in PRICE_IDS.items():
        if pid and pid == price_id:
            for suffix in ("_monthly", "_annual"):
                if key.endswith(suffix):
                    return key[: -len(suffix)]
            return key
    return None


def get_or_create_customer(email: str, name: str, user_id: str) -> str:
    """Get existing Stripe customer or create one. Returns customer ID."""
    _check_api_key()
    try:
        # Search for existing customer by user_id in metadata
        customers = stripe.Customer.search(
            query=f'metadata["user_id"]:"{user_id}"',
            limit=1,
        )
        if customers.data:
            return customers.data[0].id

        # Create new customer
        customer = stripe.Customer.create(
            email=email,
            name=name,
            metadata={"user_id": user_id},
        )
        logger.info(f"Created Stripe customer {customer.id} for user {user_id}")
        return customer.id

    except stripe.StripeError as e:
        logger.error(f"Stripe error in get_or_create_customer: {e}")
        raise


def create_checkout_session(
    customer_id: str,
    price_id: str,
    success_url: str,
    cancel_url: str,
    metadata: dict[str, str] | None = None,
    subscription_metadata: dict[str, str] | None = None,
    trial_period_days: int | None = None,
) -> str:
    """Create a Stripe Checkout Session. Returns the session URL.

    ``metadata`` lands on the Checkout Session; ``subscription_metadata``
    lands on the resulting Subscription so our webhook handlers can
    identify the plan even when an event arrives before our DB write
    does.
    """
    _check_api_key()
    try:
        params: dict = {
            "customer": customer_id,
            "mode": "subscription",
            "line_items": [{"price": price_id, "quantity": 1}],
            "success_url": success_url,
            "cancel_url": cancel_url,
            "allow_promotion_codes": True,
        }
        if metadata:
            params["metadata"] = metadata
        if subscription_metadata or trial_period_days:
            sub_data: dict = {}
            if subscription_metadata:
                sub_data["metadata"] = subscription_metadata
            if trial_period_days:
                sub_data["trial_period_days"] = trial_period_days
            params["subscription_data"] = sub_data
            if trial_period_days:
                params["payment_method_collection"] = "if_required"
        session = stripe.checkout.Session.create(**params)
        return session.url

    except stripe.StripeError as e:
        logger.error(f"Stripe error in create_checkout_session: {e}")
        raise


def create_portal_session(customer_id: str, return_url: str) -> str:
    """Create a Stripe Customer Portal session for managing subscription. Returns URL."""
    _check_api_key()
    try:
        session = stripe.billing_portal.Session.create(
            customer=customer_id,
            return_url=return_url,
        )
        return session.url

    except stripe.StripeError as e:
        logger.error(f"Stripe error in create_portal_session: {e}")
        raise


def cancel_subscription(subscription_id: str) -> dict:
    """Cancel subscription at period end."""
    _check_api_key()
    try:
        sub = stripe.Subscription.modify(
            subscription_id,
            cancel_at_period_end=True,
        )
        return {
            "id": sub.id,
            "status": sub.status,
            "cancel_at_period_end": sub.cancel_at_period_end,
            "current_period_end": sub.current_period_end,
        }

    except stripe.StripeError as e:
        logger.error(f"Stripe error in cancel_subscription: {e}")
        raise


def get_subscription(subscription_id: str) -> dict | None:
    """Get subscription details from Stripe."""
    _check_api_key()
    try:
        sub = stripe.Subscription.retrieve(subscription_id)
        return {
            "id": sub.id,
            "status": sub.status,
            "cancel_at_period_end": sub.cancel_at_period_end,
            "current_period_start": sub.current_period_start,
            "current_period_end": sub.current_period_end,
            "plan": sub.items.data[0].price.id if sub.items.data else None,
        }

    except stripe.InvalidRequestError:
        logger.warning(f"Subscription {subscription_id} not found in Stripe")
        return None
    except stripe.StripeError as e:
        logger.error(f"Stripe error in get_subscription: {e}")
        raise


def find_subscription_item(subscription_id: str, price_id: str) -> str | None:
    """Return the subscription item id matching ``price_id`` on ``subscription_id``.

    Used by the overage-billing cron to discover which line item to stamp
    with usage. Returns ``None`` if no such line item exists (plan has
    no overage rider, or the rider wasn't attached at checkout time).
    """
    _check_api_key()
    try:
        sub = stripe.Subscription.retrieve(subscription_id)
        for item in sub.items.data:
            if item.price.id == price_id:
                return item.id
    except stripe.StripeError as e:
        logger.warning("find_subscription_item failed for %s: %s", subscription_id, e)
    return None


def record_usage(
    subscription_item_id: str,
    quantity: int,
    timestamp_epoch: int,
    idempotency_key: str,
    action: str = "set",
) -> dict | None:
    """Post a usage record against a metered subscription item.

    ``idempotency_key`` must be stable per (user, month, plan) so a
    retried cron tick doesn't double-bill. Stripe's
    ``UsageRecord.create`` accepts it via the ``idempotency_key`` kwarg.

    ``action='set'`` overwrites any prior usage for the period; 'increment'
    adds. Our cron writes the full period total each run, so ``set`` is
    the right choice — a retry lands the same row without doubling.
    """
    _check_api_key()
    try:
        rec = stripe.SubscriptionItem.create_usage_record(
            subscription_item_id,
            quantity=quantity,
            timestamp=timestamp_epoch,
            action=action,
            idempotency_key=idempotency_key,
        )
        return {"id": rec.id, "quantity": rec.quantity, "timestamp": rec.timestamp}
    except stripe.StripeError as e:
        logger.error("record_usage failed (sub_item=%s): %s", subscription_item_id, e)
        raise


def get_invoices(customer_id: str, limit: int = 10) -> list[dict]:
    """Get recent invoices for a customer."""
    _check_api_key()
    try:
        invoices = stripe.Invoice.list(customer=customer_id, limit=limit)
        return [
            {
                "id": inv.id,
                "amount": inv.amount_due,
                "currency": inv.currency,
                "status": inv.status,
                "date": inv.created,
                "url": inv.hosted_invoice_url,
            }
            for inv in invoices.data
        ]

    except stripe.StripeError as e:
        logger.error(f"Stripe error in get_invoices: {e}")
        raise


def create_addon_checkout(
    customer_id: str, addon_key: str, success_url: str, cancel_url: str
) -> str:
    """Create a Stripe Checkout Session for an add-on subscription."""
    _check_api_key()
    price_id = ADDON_PRICE_IDS.get(addon_key)
    if not price_id:
        raise RuntimeError(f"No Stripe price configured for add-on: {addon_key}")

    try:
        session = stripe.checkout.Session.create(
            customer=customer_id,
            mode="subscription",
            line_items=[{"price": price_id, "quantity": 1}],
            success_url=success_url,
            cancel_url=cancel_url,
            metadata={"addon_key": addon_key},
            subscription_data={"metadata": {"addon_key": addon_key}},
        )
        return session.url
    except stripe.StripeError as e:
        logger.error(f"Stripe error creating addon checkout: {e}")
        raise


def cancel_addon_subscription(subscription_id: str) -> dict:
    """Cancel an add-on subscription at period end."""
    _check_api_key()
    try:
        sub = stripe.Subscription.modify(subscription_id, cancel_at_period_end=True)
        return {
            "id": sub.id,
            "status": sub.status,
            "cancel_at_period_end": sub.cancel_at_period_end,
        }
    except stripe.StripeError as e:
        logger.error(f"Stripe error canceling addon: {e}")
        raise


def addon_key_from_price_id(price_id: str) -> str | None:
    """Reverse-lookup addon key from Stripe price ID."""
    for key, pid in ADDON_PRICE_IDS.items():
        if pid == price_id:
            return key
    return None
