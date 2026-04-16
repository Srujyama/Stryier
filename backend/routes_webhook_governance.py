"""Webhook Ingestion Endpoint — public-facing webhook for external tools.

External tools (Zapier, Make, n8n, Gumloop, ElevenLabs) call POST /api/governance/webhook/ingest
to evaluate agent actions against authorization scopes before execution.
"""

import hashlib
import hmac
import logging
import os
import time
import collections
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import select, and_, func
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import User, Agent, PlatformApiKey, AccountabilityLedger, AuthorizationScope, new_id
from auth import get_current_user_or_api_key, verify_api_key
from governance_engine import evaluate_action

logger = logging.getLogger(__name__)

# ── HMAC webhook secret ──
WEBHOOK_SECRET = os.environ.get("STRYDA_WEBHOOK_SECRET", "")

# ── In-memory rate limiter ──
# Structure: { agent_id: { "count": int, "window_start": float } }
_rate_limit_store: dict[str, dict] = {}
RATE_LIMIT_MAX = 100  # requests per window
RATE_LIMIT_WINDOW = 60  # seconds


def _check_rate_limit(agent_id: str) -> bool:
    """Check if agent_id has exceeded rate limit. Returns True if allowed, False if exceeded."""
    now = time.monotonic()
    entry = _rate_limit_store.get(agent_id)

    if entry is None or (now - entry["window_start"]) > RATE_LIMIT_WINDOW:
        _rate_limit_store[agent_id] = {"count": 1, "window_start": now}
        return True

    if entry["count"] >= RATE_LIMIT_MAX:
        return False

    entry["count"] += 1
    return True


# ── Idempotency cache ──
# Prevents duplicate processing when the same webhook fires twice.
# Stores: { idempotency_key: { "result": dict, "expires": float } }
_IDEMPOTENCY_TTL = 300  # 5 minutes
_idempotency_cache: collections.OrderedDict = collections.OrderedDict()


def _check_idempotency(key: Optional[str]) -> Optional[dict]:
    """Return cached result if key exists and hasn't expired, else None."""
    if not key:
        return None
    now = time.monotonic()
    entry = _idempotency_cache.get(key)
    if entry and entry["expires"] > now:
        return entry["result"]
    # Expired — remove it
    _idempotency_cache.pop(key, None)
    return None


def _store_idempotency(key: Optional[str], result: dict):
    """Cache a result for the given idempotency key."""
    if not key:
        return
    _idempotency_cache[key] = {"result": result, "expires": time.monotonic() + _IDEMPOTENCY_TTL}
    # Evict old entries (keep max 10k)
    while len(_idempotency_cache) > 10_000:
        _idempotency_cache.popitem(last=False)


async def _verify_webhook_signature(request: Request, body_bytes: bytes):
    """Verify HMAC-SHA256 signature and timestamp if headers are present.

    - X-Stryda-Signature: HMAC-SHA256(secret, body) hex digest
    - X-Stryda-Timestamp: Unix epoch seconds; reject if older than 5 minutes
    """
    # Timestamp validation (replay protection)
    timestamp_header = request.headers.get("X-Stryda-Timestamp")
    if timestamp_header:
        try:
            request_ts = float(timestamp_header)
        except (ValueError, TypeError):
            raise HTTPException(status_code=401, detail="Invalid timestamp header")
        now_ts = datetime.now(timezone.utc).timestamp()
        if abs(now_ts - request_ts) > 300:  # 5 minutes
            raise HTTPException(status_code=401, detail="Request timestamp expired (replay protection)")

    # HMAC signature verification
    signature_header = request.headers.get("X-Stryda-Signature")
    if signature_header:
        if not WEBHOOK_SECRET:
            logger.warning("X-Stryda-Signature provided but STRYDA_WEBHOOK_SECRET not configured")
            raise HTTPException(status_code=500, detail="Webhook signature verification not configured")
        expected = hmac.new(
            WEBHOOK_SECRET.encode(),
            body_bytes,
            hashlib.sha256,
        ).hexdigest()
        if not hmac.compare_digest(expected, signature_header):
            raise HTTPException(status_code=401, detail="Invalid webhook signature")

router = APIRouter(prefix="/api/governance/webhook", tags=["governance-webhook"])


# ── Schemas ──


class WebhookIngestRequest(BaseModel):
    agent_id: str = Field(..., min_length=1, description="ID of the agent performing the action")
    action_type: str = Field(..., min_length=1, description="Action type (e.g., crm_read, email_send, delete_contact)")
    action_detail: dict = Field(default_factory=dict, description="Structured detail about the action")
    cost_estimate: float = Field(default=0.0, ge=0, le=10000, description="Estimated cost in USD (max $10,000 per action)")
    model: str = Field(default="", description="AI model being used")
    tokens: int = Field(default=0, ge=0, description="Estimated token count")
    idempotency_key: Optional[str] = Field(default=None, description="Unique key to prevent duplicate processing. Same key returns cached result.")


class WebhookIngestResponse(BaseModel):
    result: str  # authorized, escalated, denied
    reason: str
    ledger_entry_id: str
    escalation_id: Optional[str] = None
    duration_ms: int = 0


# ── Auth helper for webhook (supports x-api-key header and Bearer token) ──


async def _authenticate_webhook(request: Request, db: AsyncSession) -> User:
    """Authenticate a webhook request via x-api-key header or Bearer token."""
    # Try x-api-key header first
    api_key_header = request.headers.get("x-api-key", "")
    if api_key_header and api_key_header.startswith("stryda_live_"):
        result = await db.execute(select(PlatformApiKey))
        for api_key in result.scalars().all():
            if verify_api_key(api_key_header, api_key.key_hash):
                from datetime import datetime, timezone
                api_key.last_used_at = datetime.now(timezone.utc)
                await db.commit()
                user_result = await db.execute(select(User).where(User.id == api_key.user_id))
                user = user_result.scalar_one_or_none()
                if user:
                    return user
        raise HTTPException(status_code=401, detail="Invalid API key")

    # Fall back to Bearer token (standard auth)
    return await get_current_user_or_api_key(request, db)


# ── Detect source platform from headers ──


def _detect_platform(request: Request) -> str:
    """Detect the source platform from request headers."""
    ua = (request.headers.get("user-agent", "") or "").lower()
    custom = (request.headers.get("x-source-platform", "") or "").lower()

    if custom:
        return custom

    if "zapier" in ua:
        return "zapier"
    if "make" in ua or "integromat" in ua:
        return "make"
    if "n8n" in ua:
        return "n8n"

    return "api"


# ── Endpoints ──


@router.post("/ingest", response_model=WebhookIngestResponse)
async def ingest_action(
    body: WebhookIngestRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Ingest an agent action for governance evaluation.

    This is the primary endpoint that external tools call before executing
    any agent action. Returns AUTHORIZED, ESCALATED, or DENIED.
    """
    # HMAC signature and timestamp verification
    body_bytes = await request.body()
    await _verify_webhook_signature(request, body_bytes)

    # Idempotency check — return cached result for duplicate requests
    cached = _check_idempotency(body.idempotency_key)
    if cached is not None:
        return cached

    # Rate limiting per agent
    if not _check_rate_limit(body.agent_id):
        raise HTTPException(
            status_code=429,
            detail=f"Rate limit exceeded for agent {body.agent_id}. Max {RATE_LIMIT_MAX} requests per {RATE_LIMIT_WINDOW}s.",
        )

    user = await _authenticate_webhook(request, db)
    source_platform = _detect_platform(request)
    ip_address = request.client.host if request.client else ""

    result = await evaluate_action(
        agent_id=body.agent_id,
        action_type=body.action_type,
        action_detail=body.action_detail,
        cost_estimate=body.cost_estimate,
        user_id=user.id,
        db=db,
        model=body.model,
        tokens=body.tokens,
        source_platform=source_platform,
        ip_address=ip_address,
    )

    response = WebhookIngestResponse(
        result=result["result"],
        reason=result["reason"],
        ledger_entry_id=result["ledger_entry_id"],
        escalation_id=result.get("escalation_id"),
        duration_ms=result.get("duration_ms", 0),
    )

    # Cache result for idempotency
    _store_idempotency(body.idempotency_key, response.model_dump())

    return response


@router.get("/test")
async def test_webhook(request: Request):
    """Test endpoint to verify the webhook is reachable and working."""
    return {
        "status": "ok",
        "message": "Stryda governance webhook is operational",
        "endpoint": "/api/governance/webhook/ingest",
        "method": "POST",
        "required_headers": ["x-api-key or Authorization: Bearer <token>"],
        "required_body": {
            "agent_id": "string (required)",
            "action_type": "string (required)",
            "action_detail": "object (optional)",
            "cost_estimate": "number (optional, default 0)",
            "model": "string (optional)",
            "tokens": "integer (optional, default 0)",
        },
    }


@router.get("/status")
async def webhook_status(
    request: Request,
    agent_id: Optional[str] = None,
    db: AsyncSession = Depends(get_db),
):
    """Returns agent status, current caps, and recent activity.

    If agent_id is provided, returns details for that specific agent.
    Requires authentication.
    """
    user = await _authenticate_webhook(request, db)

    response: dict = {"user_id": user.id, "status": "active"}

    if agent_id:
        # Look up agent
        result = await db.execute(
            select(Agent).where(and_(Agent.id == agent_id, Agent.user_id == user.id))
        )
        agent = result.scalar_one_or_none()
        if not agent:
            raise HTTPException(status_code=404, detail="Agent not found")

        response["agent"] = {
            "id": agent.id,
            "name": agent.name,
            "is_active": agent.is_active,
            "kill_switch": getattr(agent, "kill_switch", False),
        }

        # Find assigned scope
        scope = None
        scopes_list = getattr(agent, "permission_scopes", []) or []
        if isinstance(scopes_list, list):
            for sid in scopes_list:
                if isinstance(sid, str) and len(sid) == 36:
                    res = await db.execute(
                        select(AuthorizationScope).where(AuthorizationScope.id == sid)
                    )
                    scope = res.scalar_one_or_none()
                    if scope:
                        break

        if not scope:
            res = await db.execute(
                select(AuthorizationScope).where(
                    and_(
                        AuthorizationScope.user_id == user.id,
                        AuthorizationScope.is_default == True,
                    )
                )
            )
            scope = res.scalar_one_or_none()

        if scope:
            response["scope"] = {
                "id": scope.id,
                "name": scope.name,
                "cost_caps": scope.cost_caps or {},
                "rules_count": len(scope.rules) if isinstance(scope.rules, list) else 0,
            }

        # Recent activity counts
        from datetime import datetime, timezone
        now = datetime.now(timezone.utc)
        today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)

        today_count = await db.execute(
            select(func.count(AccountabilityLedger.id)).where(
                and_(
                    AccountabilityLedger.agent_id == agent_id,
                    AccountabilityLedger.user_id == user.id,
                    AccountabilityLedger.created_at >= today_start,
                )
            )
        )
        today_spend = await db.execute(
            select(func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0.0)).where(
                and_(
                    AccountabilityLedger.agent_id == agent_id,
                    AccountabilityLedger.user_id == user.id,
                    AccountabilityLedger.authorization_result == "authorized",
                    AccountabilityLedger.created_at >= today_start,
                )
            )
        )

        response["today"] = {
            "actions": today_count.scalar() or 0,
            "spend_usd": round(float(today_spend.scalar() or 0.0), 4),
        }

    return response
