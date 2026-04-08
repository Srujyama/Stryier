"""
Stripe API wrapper service for billing operations.
"""

import stripe
import os
import logging

logger = logging.getLogger(__name__)

stripe.api_key = os.getenv("STRIPE_SECRET_KEY", "")

# Plan price IDs — set these as env vars
PRICE_IDS = {
    "cloud_monthly": os.getenv("STRIPE_PRICE_CLOUD_MONTHLY", ""),
    "cloud_annual": os.getenv("STRIPE_PRICE_CLOUD_ANNUAL", ""),
    "self_hosted_monthly": os.getenv("STRIPE_PRICE_SELF_HOSTED_MONTHLY", ""),
    "self_hosted_annual": os.getenv("STRIPE_PRICE_SELF_HOSTED_ANNUAL", ""),
    # Legacy — keep for existing subscribers
    "starter_monthly": os.getenv("STRIPE_PRICE_STARTER_MONTHLY", ""),
    "starter_annual": os.getenv("STRIPE_PRICE_STARTER_ANNUAL", ""),
    "pro_monthly": os.getenv("STRIPE_PRICE_PRO_MONTHLY", ""),
    "pro_annual": os.getenv("STRIPE_PRICE_PRO_ANNUAL", ""),
    "team_monthly": os.getenv("STRIPE_PRICE_TEAM_MONTHLY", ""),
    "team_annual": os.getenv("STRIPE_PRICE_TEAM_ANNUAL", ""),
}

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


def _check_api_key():
    """Raise a clear error if the Stripe API key is not configured."""
    if not stripe.api_key:
        raise RuntimeError("STRIPE_SECRET_KEY is not set. Cannot call Stripe API.")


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
    customer_id: str, price_id: str, success_url: str, cancel_url: str
) -> str:
    """Create a Stripe Checkout Session. Returns the session URL."""
    _check_api_key()
    try:
        session = stripe.checkout.Session.create(
            customer=customer_id,
            mode="subscription",
            line_items=[{"price": price_id, "quantity": 1}],
            success_url=success_url,
            cancel_url=cancel_url,
            allow_promotion_codes=True,
        )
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
