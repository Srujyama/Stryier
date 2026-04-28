"""COMPATIBILITY LAYER — not the primary flow.

The hero entry is /api/mcp (see backend/mcp_server.py). This webhook
route exists so non-MCP orchestrators (Zapier/n8n/Make/Gumloop) can
still reach the governance pipeline. Do not feature it in marketing,
do not extend it without confirming against MISSION.md, and do not
add per-platform adapters here.

Every request is translated into a ``stryda.check_action`` tool call and
executed through :func:`backend.mcp.pipeline.run` — the same enforcement
path every Claude Desktop / Cursor agent uses. No code path ever calls
``governance_engine.evaluate_action`` directly from here: that would
bypass the pipeline's schema validation, idempotency, budget, attestation,
and audit guarantees.
"""

import hashlib
import hmac
import logging
import time
import collections
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import select, and_, func
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import User, Agent, PlatformApiKey, AccountabilityLedger, AuthorizationScope, new_id
from auth import get_current_user_or_api_key, verify_api_key
from rate_limit import check_tenant_rate

from mcp import pipeline as mcp_pipeline
from mcp.pipeline import CallContext, ToolCallError
# Single source of truth — config.validate_config() refuses to boot in prod
# when STRYDA_WEBHOOK_SECRET is unset, so by the time a request arrives here
# we're guaranteed either a real secret or a dev environment.
from config import (
    STRYDA_WEBHOOK_SECRET as WEBHOOK_SECRET,
    STRYDA_WEBHOOK_PREVIOUS_SECRET as WEBHOOK_PREVIOUS_SECRET,
)

logger = logging.getLogger(__name__)

# ── Limits ──
# Webhook ingest payloads are validated JSON describing one action — a
# generous cap that still prevents memory exhaustion.
MAX_INGEST_BODY_BYTES = 256 * 1024  # 256 KiB

# ── In-memory rate limiter ──
# Structure: { agent_id: { "count": int, "window_start": float } }
# Bounded so an attacker cycling through agent_ids can't exhaust memory.
_rate_limit_store: dict[str, dict] = {}
RATE_LIMIT_MAX = 100  # requests per window
RATE_LIMIT_WINDOW = 60  # seconds
RATE_LIMIT_MAX_AGENTS = 50_000  # hard cap on tracked agent_ids


def _check_rate_limit(agent_id: str) -> bool:
    """Check if agent_id has exceeded rate limit. Returns True if allowed, False if exceeded."""
    now = time.monotonic()
    entry = _rate_limit_store.get(agent_id)

    if entry is None or (now - entry["window_start"]) > RATE_LIMIT_WINDOW:
        # Bound the dict so a malicious caller cycling agent_ids cannot
        # OOM the worker. We sweep expired entries first; if still over the
        # cap, drop the oldest insertion. Both operations are O(n) only on
        # overflow, which is rare.
        if len(_rate_limit_store) >= RATE_LIMIT_MAX_AGENTS:
            cutoff = now - RATE_LIMIT_WINDOW
            stale = [k for k, v in _rate_limit_store.items() if v["window_start"] < cutoff]
            for k in stale:
                _rate_limit_store.pop(k, None)
            while len(_rate_limit_store) >= RATE_LIMIT_MAX_AGENTS:
                # popitem with last=False drops the oldest insertion when the
                # dict preserves insertion order (CPython 3.7+).
                try:
                    next_key = next(iter(_rate_limit_store))
                except StopIteration:
                    break
                _rate_limit_store.pop(next_key, None)
        _rate_limit_store[agent_id] = {"count": 1, "window_start": now}
        return True

    if entry["count"] >= RATE_LIMIT_MAX:
        return False

    entry["count"] += 1
    return True


# ── Idempotency cache ──
# Prevents duplicate processing when the same webhook fires twice.
# Stores: { (user_id, idempotency_key): { "result": dict, "expires": float } }
#
# CRITICAL: keys are scoped to (user_id, idempotency_key). Earlier versions
# keyed on idempotency_key alone, which let tenant A poison a key value and
# return tenant A's response to tenant B's later request — a cross-tenant
# data leak. Always scope cache lookups to the authenticated user.
_IDEMPOTENCY_TTL = 300  # 5 minutes
_IDEMPOTENCY_MAX_ENTRIES = 10_000
_idempotency_cache: collections.OrderedDict = collections.OrderedDict()


def _idem_cache_key(user_id: str, key: str) -> tuple[str, str]:
    return (user_id, key)


def _check_idempotency(user_id: Optional[str], key: Optional[str]) -> Optional[dict]:
    """Return cached result if (user_id, key) exists and hasn't expired."""
    if not key or not user_id:
        return None
    now = time.monotonic()
    cache_key = _idem_cache_key(user_id, key)
    entry = _idempotency_cache.get(cache_key)
    if entry and entry["expires"] > now:
        return entry["result"]
    # Expired — remove it
    _idempotency_cache.pop(cache_key, None)
    return None


def _store_idempotency(user_id: Optional[str], key: Optional[str], result: dict):
    """Cache a result for (user_id, idempotency_key)."""
    if not key or not user_id:
        return
    cache_key = _idem_cache_key(user_id, key)
    _idempotency_cache[cache_key] = {
        "result": result,
        "expires": time.monotonic() + _IDEMPOTENCY_TTL,
    }
    # Evict old entries (LRU bound)
    while len(_idempotency_cache) > _IDEMPOTENCY_MAX_ENTRIES:
        _idempotency_cache.popitem(last=False)


async def _verify_webhook_signature(request: Request, body_bytes: bytes):
    """Verify HMAC-SHA256 signature and timestamp.

    - X-Stryda-Signature: HMAC-SHA256(secret, body) hex digest
    - X-Stryda-Timestamp: Unix epoch seconds; reject if older than 5 minutes

    When ``STRYDA_WEBHOOK_SECRET`` is configured (production) BOTH headers
    are MANDATORY. The previous "verify only if header present" pattern let
    an unauthenticated caller bypass signature verification entirely just by
    omitting the header — turning the verifier into a no-op.

    In dev (no secret configured) we still enforce timestamp shape if the
    header is sent, but skip HMAC because there's no key to check against.
    """
    timestamp_header = request.headers.get("X-Stryda-Timestamp")
    signature_header = request.headers.get("X-Stryda-Signature")

    # In production, both headers are required so that a missing-header bypass
    # is impossible. Dev environments (no secret configured) skip the check.
    if WEBHOOK_SECRET:
        if not signature_header:
            raise HTTPException(status_code=401, detail="Missing X-Stryda-Signature header")
        if not timestamp_header:
            raise HTTPException(status_code=401, detail="Missing X-Stryda-Timestamp header")

    # Timestamp validation (replay protection) — enforced whenever a timestamp
    # header is supplied, regardless of whether HMAC is configured.
    if timestamp_header:
        try:
            request_ts = float(timestamp_header)
        except (ValueError, TypeError):
            raise HTTPException(status_code=401, detail="Invalid timestamp header")
        now_ts = datetime.now(timezone.utc).timestamp()
        if abs(now_ts - request_ts) > 300:  # 5 minutes
            raise HTTPException(status_code=401, detail="Request timestamp expired (replay protection)")

    # HMAC signature verification
    if signature_header:
        if not WEBHOOK_SECRET:
            logger.warning("X-Stryda-Signature provided but STRYDA_WEBHOOK_SECRET not configured")
            raise HTTPException(status_code=500, detail="Webhook signature verification not configured")
        expected_current = hmac.new(
            WEBHOOK_SECRET.encode(),
            body_bytes,
            hashlib.sha256,
        ).hexdigest()
        if hmac.compare_digest(expected_current, signature_header):
            pass
        elif WEBHOOK_PREVIOUS_SECRET and hmac.compare_digest(
            hmac.new(WEBHOOK_PREVIOUS_SECRET.encode(), body_bytes, hashlib.sha256).hexdigest(),
            signature_header,
        ):
            # Caller has not cut over yet. Accept, but log so we can see who.
            logger.warning(
                "webhook.signature.using_previous_secret",
                extra={
                    "client_ip": getattr(request.client, "host", "unknown"),
                    "user_agent": request.headers.get("User-Agent", ""),
                },
            )
        else:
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
    """Authenticate a webhook request via x-api-key header or Bearer token.

    The previous implementation iterated every PlatformApiKey row and ran
    verify_api_key against each — O(n) per request, a side-channel timing
    leak (hash compute time scaled with table size), and a trivial DoS
    surface. We hash the candidate key once and look up by ``key_hash``
    using the unique index instead. compare_digest is still applied because
    SHA-256 hex strings are constant length but we want a constant-time
    comparison anyway.
    """
    api_key_header = request.headers.get("x-api-key", "")
    if api_key_header and api_key_header.startswith("stryda_live_"):
        candidate_hash = hashlib.sha256(api_key_header.encode()).hexdigest()
        result = await db.execute(
            select(PlatformApiKey).where(PlatformApiKey.key_hash == candidate_hash)
        )
        api_key = result.scalar_one_or_none()
        if api_key is None or not verify_api_key(api_key_header, api_key.key_hash):
            raise HTTPException(status_code=401, detail="Invalid API key")

        api_key.last_used_at = datetime.now(timezone.utc)
        await db.commit()
        user_result = await db.execute(select(User).where(User.id == api_key.user_id))
        user = user_result.scalar_one_or_none()
        if user is None:
            raise HTTPException(status_code=401, detail="Invalid API key")
        return user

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
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Ingest an agent action and route it through the MCP pipeline.

    This endpoint is the HTTP/JSON face of ``stryda.check_action``. After
    HMAC + auth + rate-limit checks it synthesises a ``tools/call`` for
    ``stryda.check_action`` and runs it through ``mcp.pipeline.run``. The
    pipeline itself handles schema validation, idempotency, policy
    evaluation, budget reservation, Ed25519 attestation issuance, and
    durable audit — this endpoint must never call ``evaluate_action``
    directly because that would bypass those guarantees.

    Auth-before-parse ordering (MA-07, 2026-04-27):

    The Pydantic body parameter was previously declared at the function
    signature, which made FastAPI run schema validation BEFORE this
    handler executed. An unsigned + malformed POST got 422 with the
    expected schema in the ``detail`` field, telling an attacker which
    fields are required before they had to demonstrate a valid HMAC
    signature. We now read the raw body, verify HMAC, then parse — so
    an unsigned request never learns the schema.
    """
    # Reject oversized request bodies before reading them in. FastAPI does not
    # cap body size by default and an attacker can stream gigabytes if we ask
    # for ``await request.body()`` without bounds.
    try:
        content_length = int(request.headers.get("content-length", 0) or 0)
    except (ValueError, TypeError):
        content_length = 0
    if content_length > MAX_INGEST_BODY_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Request body too large (max {MAX_INGEST_BODY_BYTES} bytes)",
        )

    body_bytes = await request.body()
    if len(body_bytes) > MAX_INGEST_BODY_BYTES:
        raise HTTPException(
            status_code=413,
            detail=f"Request body too large (max {MAX_INGEST_BODY_BYTES} bytes)",
        )
    # HMAC verification must run before any structural parse — see the
    # MA-07 note in the docstring above.
    await _verify_webhook_signature(request, body_bytes)

    # Parse Pydantic body manually now that HMAC has passed. Validation
    # errors at this point only reach attackers who already proved they
    # have the webhook secret, so leaking schema details to them is fine.
    try:
        body = WebhookIngestRequest.model_validate_json(body_bytes)
    except ValidationError as e:
        raise HTTPException(status_code=422, detail=e.errors())

    user = await _authenticate_webhook(request, db)

    # Best-effort in-process reply cache — pipeline idempotency is authoritative
    # and DB-backed; this just avoids a round-trip when the same key replays
    # within 5 minutes from the same tenant.
    cached = _check_idempotency(user.id, body.idempotency_key)
    if cached is not None:
        return cached

    check_tenant_rate(user_id=user.id, client_id=None).raise_if_blocked()

    if not _check_rate_limit(body.agent_id):
        raise HTTPException(
            status_code=429,
            detail=(
                f"Rate limit exceeded for agent {body.agent_id}. Max "
                f"{RATE_LIMIT_MAX} requests per {RATE_LIMIT_WINDOW}s."
            ),
        )

    source_platform = _detect_platform(request)

    # Synthesise the MCP call. ``agent_id`` and ``model``/``tokens`` are kept
    # under ``args`` so the governance engine can read them via existing
    # policy conditions; they do not widen the ``stryda.check_action`` schema.
    pipeline_args = {
        "tool": body.action_type,
        "action_type": body.action_type,
        "args": {
            "agent_id": body.agent_id,
            "model": body.model or None,
            "tokens": body.tokens or None,
            "source_platform": source_platform,
            **(body.action_detail or {}),
        },
        "cost_estimate_usd": float(body.cost_estimate or 0.0),
    }
    if body.idempotency_key:
        pipeline_args["idempotency_key"] = body.idempotency_key

    ctx = CallContext(
        user=user,
        db=db,
        client_id=f"webhook:{source_platform}",
        source="webhook",
    )

    try:
        result = await mcp_pipeline.run("stryda.check_action", pipeline_args, ctx)
    except ToolCallError as exc:
        # -32602 = schema validation; -32601 = tool not found; -32000 = server.
        http_status = 400 if exc.code == -32602 else 500 if exc.code == -32000 else 404
        raise HTTPException(status_code=http_status, detail=exc.message)

    # Map the pipeline's structured response back onto the legacy webhook
    # envelope so existing integrations keep working unchanged.
    decision_map = {"allow": "authorized", "deny": "denied", "escalate": "escalated"}
    engine_result = decision_map.get(str(result.get("decision")), str(result.get("decision") or ""))
    response = WebhookIngestResponse(
        result=engine_result,
        reason=str(result.get("reason") or ""),
        ledger_entry_id=str(result.get("ledger_entry_id") or ""),
        escalation_id=result.get("escalation_id"),
        duration_ms=int(result.get("duration_ms") or 0),
    )

    _store_idempotency(user.id, body.idempotency_key, response.model_dump())
    return response


@router.get("/test")
async def test_webhook(
    request: Request,
    db: AsyncSession = Depends(get_db),
):
    """Liveness check for the governance webhook. Authenticated to prevent
    unauthenticated callers from enumerating the signature contract.

    Returns only ``{status: ok}`` — no request-shape documentation. The shape
    lives in the OpenAPI schema at /_api-docs and in the public docs site.
    """
    await _authenticate_webhook(request, db)
    return {"status": "ok"}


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
