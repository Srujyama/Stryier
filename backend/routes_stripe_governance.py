"""
Governance Billing API — Stripe checkout, portal, webhooks for governance plans.

Plans:
  - starter:     $49/mo ($39 annual) — 5 agents, 30-day audit, email escalations
  - governance:  $199/mo ($159 annual) — unlimited agents, 1-year audit, Slack + email, PDF reports
  - compliance:  $499/mo ($399 annual) — 3-year audit, SOC 2-ready export, multi-approver, priority support
"""

import os
import logging
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db, async_session
from models import (
    User,
    GovernanceSubscription,
    AgencyApplication,
    PlatformConnection,
    DiscoveredAgent,
    AuthorizationScope,
    new_id,
)
from auth import get_current_user
from audit_helpers import audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/billing", tags=["governance-billing"])
agency_router = APIRouter(prefix="/api/governance/agencies", tags=["agency-applications"])

STRIPE_SECRET_KEY = os.getenv("STRIPE_SECRET_KEY", "")
STRIPE_WEBHOOK_SECRET = os.getenv("STRIPE_GOV_WEBHOOK_SECRET", "")

# ── Plan definitions ──

GOVERNANCE_PLANS = {
    "starter": {
        "id": "starter",
        "name": "Starter",
        "price_monthly": 49,
        "price_annual": 39,
        "interval": "month",
        "description": "For agencies and startups connecting their first agents.",
        "ai_system_limit": 5,
        "scope_limit": -1,  # unlimited scopes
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
        "ai_system_limit": -1,  # unlimited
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
        "audit_retention_days": 1095,  # 3 years
        "team_members": -1,  # unlimited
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
            "SOC 2-ready export format (not a certification)",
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

# Stripe price IDs — configured via environment variables
GOV_PRICE_IDS = {
    "starter_monthly": os.getenv("STRIPE_GOV_PRICE_STARTER_MONTHLY", ""),
    "starter_annual": os.getenv("STRIPE_GOV_PRICE_STARTER_ANNUAL", ""),
    "governance_monthly": os.getenv("STRIPE_GOV_PRICE_GOVERNANCE_MONTHLY", ""),
    "governance_annual": os.getenv("STRIPE_GOV_PRICE_GOVERNANCE_ANNUAL", ""),
    "compliance_monthly": os.getenv("STRIPE_GOV_PRICE_COMPLIANCE_MONTHLY", ""),
    "compliance_annual": os.getenv("STRIPE_GOV_PRICE_COMPLIANCE_ANNUAL", ""),
}

ALLOWED_REDIRECT_ORIGINS = {
    "https://stryda.ai",
    "https://www.stryda.ai",
    "http://localhost:5173",
    "http://localhost:3000",
}

VALID_PLANS = {"starter", "governance", "compliance"}


def _validate_redirect_url(url: str, field: str = "base_url") -> str:
    from urllib.parse import urlparse
    url = (url or "").strip().rstrip("/")
    if not url:
        return "https://stryda.ai"
    parsed = urlparse(url)
    origin = f"{parsed.scheme}://{parsed.netloc}"
    if origin not in ALLOWED_REDIRECT_ORIGINS:
        raise HTTPException(status_code=400, detail=f"Invalid {field}: only stryda.ai origins are allowed")
    return url


def _plan_limits(plan: str) -> dict:
    """Return limits for a governance plan."""
    defaults = {"ai_system_limit": 3, "scope_limit": 1, "audit_retention_days": 30}
    if plan in GOVERNANCE_PLANS:
        p = GOVERNANCE_PLANS[plan]
        return {
            "ai_system_limit": p["ai_system_limit"],
            "scope_limit": p["scope_limit"],
            "audit_retention_days": p["audit_retention_days"],
        }
    return defaults


def _plan_from_price_id(price_id: str) -> str:
    for plan_key, pid in GOV_PRICE_IDS.items():
        if pid and pid == price_id:
            return plan_key
    return "starter"


async def _get_or_create_gov_sub(db: AsyncSession, user_id: str) -> GovernanceSubscription:
    result = await db.execute(
        select(GovernanceSubscription).where(GovernanceSubscription.user_id == user_id)
    )
    sub = result.scalar_one_or_none()
    if not sub:
        sub = GovernanceSubscription(id=new_id(), user_id=user_id)
        db.add(sub)
        await db.commit()
        await db.refresh(sub)
    return sub


# ── Plan listing ──


@router.get("/plans")
async def list_plans():
    """List all governance plans with features and pricing."""
    plans = []
    for plan in GOVERNANCE_PLANS.values():
        plans.append(plan)
    return {"plans": plans}


# ── Checkout ──


class CheckoutBody(BaseModel):
    plan_id: str
    interval: str = "annual"
    base_url: str = "https://stryda.ai"


@router.post("/checkout")
async def create_checkout(
    body: CheckoutBody,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a Stripe Checkout Session for a governance plan."""
    if body.plan_id not in VALID_PLANS:
        raise HTTPException(status_code=400, detail=f"Invalid plan. Valid: {sorted(VALID_PLANS)}")
    if body.interval not in {"monthly", "annual"}:
        raise HTTPException(status_code=400, detail="Invalid interval. Valid: monthly, annual")

    base_url = _validate_redirect_url(body.base_url)

    # If Stripe is not configured, return a mock URL for frontend development
    if not STRIPE_SECRET_KEY:
        logger.warning("STRIPE_SECRET_KEY not set — returning mock checkout URL")
        # Still update the subscription in the DB for demo purposes
        sub = await _get_or_create_gov_sub(db, user.id)
        limits = _plan_limits(body.plan_id)
        sub.plan = body.plan_id
        sub.status = "active"
        sub.ai_system_limit = limits["ai_system_limit"]
        sub.scope_limit = limits["scope_limit"]
        sub.audit_retention_days = limits["audit_retention_days"]
        sub.features = GOVERNANCE_PLANS[body.plan_id].get("features", {})
        sub.updated_at = datetime.now(timezone.utc)
        await db.commit()
        return {
            "url": f"{base_url}/billing?session_id=mock_session&plan={body.plan_id}",
            "mock": True,
        }

    import stripe
    stripe.api_key = STRIPE_SECRET_KEY

    price_key = f"{body.plan_id}_{body.interval}"
    price_id = GOV_PRICE_IDS.get(price_key)
    if not price_id:
        raise HTTPException(
            status_code=400,
            detail=f"Stripe price not configured for governance plan '{body.plan_id}' ({body.interval}). Set STRIPE_GOV_PRICE_{body.plan_id.upper()}_{body.interval.upper()} env var.",
        )

    # Get or create Stripe customer
    sub = await _get_or_create_gov_sub(db, user.id)
    customer_id = sub.stripe_customer_id

    if not customer_id:
        customer = stripe.Customer.create(
            email=user.email,
            name=user.name or user.email,
            metadata={"stryda_user_id": user.id, "product": "governance"},
        )
        customer_id = customer.id
        sub.stripe_customer_id = customer_id
        await db.commit()

    success_url = f"{base_url}/billing?session_id={{CHECKOUT_SESSION_ID}}"
    cancel_url = f"{base_url}/billing?canceled=true"

    try:
        session = stripe.checkout.Session.create(
            customer=customer_id,
            mode="subscription",
            line_items=[{"price": price_id, "quantity": 1}],
            success_url=success_url,
            cancel_url=cancel_url,
            metadata={"product": "governance", "plan": body.plan_id, "user_id": user.id},
        )
        return {"url": session.url}
    except Exception as e:
        logger.error(f"Governance checkout failed: {e}", exc_info=True)
        raise HTTPException(status_code=500, detail="Failed to create checkout session.")


# ── Webhook ──


@router.post("/webhook")
async def stripe_governance_webhook(request: Request):
    """Handle Stripe webhook events for governance subscriptions."""
    payload = await request.body()
    sig_header = request.headers.get("stripe-signature", "")

    if not STRIPE_WEBHOOK_SECRET:
        logger.error("STRIPE_GOV_WEBHOOK_SECRET not set — cannot verify webhooks")
        raise HTTPException(status_code=500, detail="Webhook secret not configured.")

    try:
        import stripe
        stripe.api_key = STRIPE_SECRET_KEY
        event = stripe.Webhook.construct_event(payload, sig_header, STRIPE_WEBHOOK_SECRET)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid payload.")
    except Exception as e:
        logger.error(f"Webhook signature verification failed: {e}")
        raise HTTPException(status_code=400, detail="Invalid signature.")

    event_type = event["type"]
    data = event["data"]["object"]
    data = dict(data) if not isinstance(data, dict) else data
    logger.info(f"Governance webhook: {event_type}")

    async with async_session() as db:
        try:
            if event_type == "checkout.session.completed":
                await _handle_gov_checkout(db, data)
            elif event_type == "customer.subscription.updated":
                await _handle_gov_sub_updated(db, data)
            elif event_type == "customer.subscription.deleted":
                await _handle_gov_sub_deleted(db, data)
        except Exception as e:
            logger.error(f"Error handling governance webhook {event_type}: {e}", exc_info=True)

    return {"status": "ok"}


async def _handle_gov_checkout(db: AsyncSession, session: dict):
    customer_id = session.get("customer", "")
    subscription_id = session.get("subscription", "")
    metadata = session.get("metadata", {}) or {}
    plan = metadata.get("plan", "starter")

    if not customer_id:
        return

    result = await db.execute(
        select(GovernanceSubscription).where(GovernanceSubscription.stripe_customer_id == customer_id)
    )
    sub = result.scalar_one_or_none()
    if not sub:
        logger.warning(f"Governance checkout for unknown customer {customer_id}")
        return

    limits = _plan_limits(plan)
    sub.plan = plan
    sub.status = "active"
    sub.stripe_subscription_id = subscription_id
    sub.ai_system_limit = limits["ai_system_limit"]
    sub.scope_limit = limits["scope_limit"]
    sub.audit_retention_days = limits["audit_retention_days"]
    sub.features = GOVERNANCE_PLANS.get(plan, {}).get("features", {})
    sub.updated_at = datetime.now(timezone.utc)
    await db.commit()
    logger.info(f"Governance subscription activated: user={sub.user_id}, plan={plan}")


async def _handle_gov_sub_updated(db: AsyncSession, subscription: dict):
    subscription_id = subscription.get("id", "")
    status = subscription.get("status", "")

    result = await db.execute(
        select(GovernanceSubscription).where(
            GovernanceSubscription.stripe_subscription_id == subscription_id
        )
    )
    sub = result.scalar_one_or_none()
    if not sub:
        return

    sub.status = status
    period_end = subscription.get("current_period_end")
    if period_end:
        sub.current_period_end = datetime.fromtimestamp(period_end, tz=timezone.utc)

    items = subscription.get("items", {}).get("data", [])
    if items:
        price_id = items[0].get("price", {}).get("id", "")
        if price_id:
            new_plan = _plan_from_price_id(price_id)
            limits = _plan_limits(new_plan)
            sub.plan = new_plan
            sub.ai_system_limit = limits["ai_system_limit"]
            sub.scope_limit = limits["scope_limit"]
            sub.audit_retention_days = limits["audit_retention_days"]
            sub.features = GOVERNANCE_PLANS.get(new_plan, {}).get("features", {})

    sub.updated_at = datetime.now(timezone.utc)
    await db.commit()


async def _handle_gov_sub_deleted(db: AsyncSession, subscription: dict):
    subscription_id = subscription.get("id", "")

    result = await db.execute(
        select(GovernanceSubscription).where(
            GovernanceSubscription.stripe_subscription_id == subscription_id
        )
    )
    sub = result.scalar_one_or_none()
    if not sub:
        return

    sub.plan = "free"
    sub.status = "canceled"
    sub.ai_system_limit = 3
    sub.scope_limit = 1
    sub.audit_retention_days = 30
    sub.features = {}
    sub.updated_at = datetime.now(timezone.utc)
    await db.commit()
    logger.info(f"Governance subscription canceled: user={sub.user_id}")


# ── Subscription status ──


@router.get("/subscription")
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


# ── Portal ──


@router.post("/portal")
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
        return {"url": "https://stryda.ai/billing?mock_portal=true", "mock": True}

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


# ── Usage ──


@router.get("/usage")
async def get_governance_usage(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get current usage against governance plan limits."""
    sub = await _get_or_create_gov_sub(db, user.id)

    # Count AI systems (discovered agents)
    ai_count_result = await db.execute(
        select(func.count(DiscoveredAgent.id)).join(
            PlatformConnection, DiscoveredAgent.connection_id == PlatformConnection.id
        ).where(PlatformConnection.user_id == user.id)
    )
    ai_system_count = ai_count_result.scalar() or 0

    # Count scopes
    scope_count_result = await db.execute(
        select(func.count(AuthorizationScope.id)).where(AuthorizationScope.user_id == user.id)
    )
    scope_count = scope_count_result.scalar() or 0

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
        "audit_retention_days": sub.audit_retention_days,
    }


# ══════════════════════════════════════════════════════════════════════════════
# Agency Applications
# ══════════════════════════════════════════════════════════════════════════════


class AgencyApplyBody(BaseModel):
    agency_name: str = Field(..., min_length=1, max_length=255)
    website: str = Field(default="", max_length=500)
    platform: str = Field(default="", max_length=50)
    client_count: str = Field(default="", max_length=50)
    email: str = Field(..., min_length=3, max_length=255)
    message: str = Field(default="", max_length=5000)


@agency_router.post("/apply")
async def apply_as_agency(
    body: AgencyApplyBody,
    db: AsyncSession = Depends(get_db),
):
    """Public endpoint — no auth required. Stores agency partner application."""
    app = AgencyApplication(
        id=new_id(),
        agency_name=body.agency_name,
        website=body.website,
        platform=body.platform,
        client_count=body.client_count,
        email=body.email,
        message=body.message,
    )
    db.add(app)
    await db.commit()

    logger.info(f"New agency application: {body.agency_name} ({body.email})")

    # Fire-and-forget Slack notification (best-effort)
    try:
        from slack_integration import send_slack_notification
        await send_slack_notification(
            user_id=None,
            event_type="agency_application",
            title=f"New Agency Application: {body.agency_name}",
            message=f"Agency: {body.agency_name}\nEmail: {body.email}\nPlatform: {body.platform}\nClients: {body.client_count}",
            db=db,
        )
    except Exception:
        logger.debug("Slack notification for agency app skipped (not configured)")

    return {
        "status": "ok",
        "message": "Application received. We'll be in touch within 1 business day.",
        "id": app.id,
    }


# ── Connection setup instructions ──

setup_router = APIRouter(prefix="/api/governance/connections", tags=["connection-setup"])


SETUP_INSTRUCTIONS = {
    "zapier": {
        "platform": "zapier",
        "name": "Zapier",
        "steps": [
            {
                "title": "Create a new Zap or edit an existing one",
                "description": "Open the Zap you want to govern in the Zapier editor.",
            },
            {
                "title": "Add a Webhooks by Zapier action",
                "description": "Add a new action step and search for 'Webhooks by Zapier'. Choose 'POST' as the action event.",
            },
            {
                "title": "Configure the webhook",
                "description": "Set the URL to your Stryda webhook endpoint. Set the payload type to JSON and include the Zap name, action type, and any relevant data.",
            },
            {
                "title": "Add the webhook before each critical action",
                "description": "Place the webhook step before any action that modifies data (sending emails, updating CRM, etc). Stryda will evaluate the action and return an allow/deny decision.",
            },
        ],
        "code_snippet": """// Webhooks by Zapier - POST configuration
URL: {{webhook_url}}
Payload Type: JSON
Data:
  agent_name: {{zap_name}}
  action_type: {{action_type}}
  action_data: {{action_data}}
  platform: zapier""",
    },
    "make": {
        "platform": "make",
        "name": "Make (Integromat)",
        "steps": [
            {
                "title": "Open your scenario in Make",
                "description": "Navigate to the scenario you want to add governance to.",
            },
            {
                "title": "Add an HTTP module",
                "description": "Add a new module and search for 'HTTP'. Choose 'Make a request'.",
            },
            {
                "title": "Configure the HTTP request",
                "description": "Set the method to POST, enter your Stryda webhook URL, and configure the JSON body with the action details.",
            },
            {
                "title": "Add a Router for the response",
                "description": "After the HTTP module, add a Router. Create one path for 'allowed' responses (continue the scenario) and another for 'denied' (stop or notify).",
            },
        ],
        "code_snippet": """// Make HTTP Module configuration
Method: POST
URL: {{webhook_url}}
Headers:
  Content-Type: application/json
Body (JSON):
{
  "agent_name": "{{scenario_name}}",
  "action_type": "{{module_type}}",
  "action_data": {{module_data}},
  "platform": "make"
}""",
    },
    "n8n": {
        "platform": "n8n",
        "name": "n8n",
        "steps": [
            {
                "title": "Open your workflow in n8n",
                "description": "Navigate to the workflow you want to govern.",
            },
            {
                "title": "Add an HTTP Request node",
                "description": "Add a new node, search for 'HTTP Request', and place it before the action node you want to govern.",
            },
            {
                "title": "Configure the HTTP Request",
                "description": "Set the method to POST, enter your Stryda webhook URL, and configure the JSON body parameters.",
            },
            {
                "title": "Add an IF node for the response",
                "description": "After the HTTP Request, add an IF node to check the response. Route 'allowed' actions to continue and 'denied' actions to a notification or stop.",
            },
        ],
        "code_snippet": """// n8n HTTP Request Node
Method: POST
URL: {{webhook_url}}
Authentication: None
Headers:
  Content-Type: application/json
Body Parameters (JSON):
{
  "agent_name": "{{$workflow.name}}",
  "action_type": "{{$node.name}}",
  "action_data": "{{$json}}",
  "platform": "n8n"
}""",
    },
    "gumloop": {
        "platform": "gumloop",
        "name": "Gumloop",
        "steps": [
            {
                "title": "Open your flow in Gumloop",
                "description": "Navigate to the AI automation flow you want to govern.",
            },
            {
                "title": "Add an HTTP Request node",
                "description": "Add a new node, search for 'HTTP Request', and place it before the action you want to govern.",
            },
            {
                "title": "Configure the HTTP Request",
                "description": "Set the method to POST, enter your Stryda webhook URL, and configure the JSON body with agent name, action type, and action data.",
            },
            {
                "title": "Add a condition for the response",
                "description": "After the HTTP Request node, check the response. Route 'authorized' actions to continue and 'denied' actions to stop.",
            },
        ],
        "code_snippet": """// Gumloop HTTP Request node configuration
Method: POST
URL: {{webhook_url}}
Headers:
  Content-Type: application/json
Body (JSON):
{
  "agent_name": "{{flow_name}}",
  "action_type": "{{node_type}}",
  "action_data": {{node_data}},
  "platform": "gumloop"
}""",
    },
    "elevenlabs": {
        "platform": "elevenlabs",
        "name": "ElevenLabs",
        "steps": [
            {
                "title": "Go to your ElevenLabs agent settings",
                "description": "Open the ElevenLabs dashboard and navigate to your agent or voice configuration.",
            },
            {
                "title": "Configure a webhook endpoint",
                "description": "In your agent's settings, add your Stryda webhook URL as a pre-action webhook.",
            },
            {
                "title": "Set up the payload",
                "description": "Configure the webhook payload to include the action type (e.g. voice_synthesis, text_to_speech), voice ID, and input text preview.",
            },
            {
                "title": "Handle the governance response",
                "description": "Only proceed with voice generation if the Stryda response result is 'authorized'. Block on 'denied' or wait on 'escalated'.",
            },
        ],
        "code_snippet": """// ElevenLabs webhook payload configuration
Method: POST
URL: {{webhook_url}}
Headers:
  Content-Type: application/json
Body (JSON):
{
  "agent_name": "{{agent_name}}",
  "action_type": "voice_synthesis",
  "action_data": {
    "voice_id": "{{voice_id}}",
    "text_preview": "{{text_preview}}"
  },
  "platform": "elevenlabs"
}""",
    },
}


@setup_router.get("/setup/{platform}")
async def get_setup_instructions(
    platform: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get platform-specific setup instructions including the user's webhook URL."""
    platform = platform.lower()
    if platform not in SETUP_INSTRUCTIONS:
        raise HTTPException(status_code=400, detail=f"Unsupported platform. Valid: {sorted(SETUP_INSTRUCTIONS.keys())}")

    instructions = dict(SETUP_INSTRUCTIONS[platform])

    # Find or create a connection for this platform to get the webhook URL
    result = await db.execute(
        select(PlatformConnection).where(
            PlatformConnection.user_id == user.id,
            PlatformConnection.platform == platform,
        )
    )
    conn = result.scalar_one_or_none()

    if conn:
        webhook_url = conn.webhook_url or ""
    else:
        webhook_url = f"https://stryda.ai/api/governance/webhook/ingest?user={user.id}&platform={platform}"

    # Replace placeholder in code snippet
    instructions["code_snippet"] = instructions["code_snippet"].replace("{{webhook_url}}", webhook_url)
    instructions["webhook_url"] = webhook_url
    instructions["connection_id"] = conn.id if conn else None
    instructions["connected"] = conn is not None and conn.status == "active"

    return instructions
