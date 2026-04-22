"""SDK enforcement surface — ``/api/v1/check-action`` + ``/api/v1/record-outcome``.

These endpoints back the ``stryda-sdk-js`` and ``stryda-sdk-python`` wrappers.
They are the **third** enforcement layer documented in
``docs/system-architecture.md``:

    Layer 1: MCP-native        — /api/mcp tools/call (full pipeline)
    Layer 2: Non-MCP webhook   — /api/governance/webhook/ingest (legacy
                                 Zapier/Make/n8n platforms)
    Layer 3: SDK wrapper       — /api/v1/check-action + /api/v1/record-outcome
                                 (agents we can't route through MCP at all,
                                 e.g. a custom Python script calling OpenAI
                                 directly that still wants governance on top)

Contract
--------
* ``POST /api/v1/check-action`` — pre-flight policy evaluation. Never runs a
  tool; returns ``authorized | escalated | denied``. The SDK's
  ``governed()`` helper calls this, executes the real tool client-side only
  if authorized, then calls ``record-outcome``.
* ``POST /api/v1/record-outcome`` — records the terminal state of the call
  the SDK ran locally. Writes an ``AuditLog`` row and returns an HMAC-signed
  attestation the caller can hand to an auditor for offline verification.

Both are auth'd via ``x-api-key`` (same channel as the rest of ``/api/v1``).
No surprises — a caller that already has an API key can reach these.

Why not reuse /api/mcp?
~~~~~~~~~~~~~~~~~~~~~~~
Because MCP tools/call *executes* the adapter on our side. For the SDK's
Layer 3 use case, we explicitly do NOT want to call the adapter — the user's
own process already has the credentials (they're calling OpenAI, Twilio, or
an internal API directly) and we're just sitting in front of the decision.
Split endpoints keep that honest.
"""

from __future__ import annotations

import hashlib
import json
import logging
import time
from datetime import datetime, timezone
from typing import Optional

import hashlib

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from mcp import attestations as attestations_mod
from models import PlatformApiKey, User


async def get_api_user(request: Request, db: AsyncSession = Depends(get_db)) -> User:
    """Authenticate via ``x-api-key`` header; return the owning ``User``.

    Formerly lived in the deleted ``routes_public_api`` module. Inlined here
    as the SDK routes are the only remaining consumer. Keys are stored as
    SHA-256 hashes on the ``PlatformApiKey`` table; comparison is constant-
    time via the database index lookup, and ``last_used_at`` is stamped on
    every successful verification.
    """
    api_key = request.headers.get("x-api-key", "")
    if not api_key:
        raise HTTPException(status_code=401, detail="Missing x-api-key header")
    key_hash = hashlib.sha256(api_key.encode()).hexdigest()
    result = await db.execute(
        select(PlatformApiKey).where(PlatformApiKey.key_hash == key_hash)
    )
    key_record = result.scalar_one_or_none()
    if key_record is not None:
        key_record.last_used_at = datetime.now(timezone.utc)
        await db.commit()
        user_result = await db.execute(select(User).where(User.id == key_record.user_id))
        user = user_result.scalar_one_or_none()
        if user is not None:
            return user
    raise HTTPException(status_code=401, detail="Invalid API key")

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1", tags=["sdk"])


# ── Attestation signing ─────────────────────────────────────────────────────
#
# We reuse the EdDSA JWT issuer in ``backend/mcp/attestations.py`` rather
# than invent a second format. That module owns the JWKS rotation story and
# is already the spec the public ``/api/.well-known/jwks.json`` endpoint
# advertises — SDK callers verify with off-the-shelf JWT libraries pointed
# at the same JWKS.
#
# The only SDK-specific bit is packaging: we stuff the audit row id and
# caller-supplied ``check_id`` into the JWT's ``extra`` claims so verifiers
# can correlate the attestation back to a Stryda row without an API call.


# ── Request shapes ──────────────────────────────────────────────────────────


class CheckActionRequest(BaseModel):
    """Pre-flight policy check. The agent has NOT run the tool yet."""
    # Required identifiers. ``tool`` is free-form — SDK users may be wrapping
    # a tool that has no counterpart in the MCP catalog at all. The only
    # requirement is it be stable so an auditor can trace a repeated call.
    tool: str = Field(min_length=1, max_length=200)
    action_type: str = Field(
        default="tool_call",
        max_length=100,
        description="Governance action_type — e.g. 'payment_refund', 'crm_write'. Used by policy rules.",
    )
    # ``args`` are the tool arguments. We hash-and-redact before storing, but
    # the raw values are used to evaluate policy (e.g. refund amount).
    args: dict = Field(default_factory=dict)
    # Optional hints the engine uses for cost caps.
    cost_estimate: float = Field(default=0.0, ge=0.0, le=10_000.0)
    model: str = Field(default="", max_length=100)
    tokens: int = Field(default=0, ge=0)
    # Stable agent identifier — any string the SDK user picks to tag their
    # process. Prefixed with ``sdk:`` server-side so ledger correlation with
    # MCP (``mcp:<client_id>``) stays unambiguous.
    agent_id: str = Field(default="default", min_length=1, max_length=64)
    # Idempotency: if the SDK retries check_action with the same key, we
    # return the same decision instead of re-escalating. Not required, but
    # strongly recommended for write-side actions.
    idempotency_key: Optional[str] = Field(default=None, max_length=200)

    @field_validator("tool", "action_type", "agent_id")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("must not be empty")
        return v


class RecordOutcomeRequest(BaseModel):
    """Record what actually happened after the SDK ran the tool client-side."""
    tool: str = Field(min_length=1, max_length=200)
    action_type: str = Field(default="tool_call", max_length=100)
    # Opaque reference the SDK stored from the previous check-action call;
    # lets us correlate check → execute → record without the caller having
    # to track ledger IDs.
    check_id: str = Field(default="", max_length=64)
    # Terminal state of the client-side execution.
    outcome: str = Field(..., pattern="^(success|error|cancelled)$")
    # Free-form per-provider reference (e.g. Stripe charge_id, Twilio SID).
    provider_ref: str = Field(default="", max_length=200)
    # Recorded cost so budget dashboards stay accurate.
    cost_usd: float = Field(default=0.0, ge=0.0, le=10_000.0)
    latency_ms: int = Field(default=0, ge=0, le=24 * 60 * 60 * 1000)
    # On error, the caller passes the message so audit rows carry context
    # without us inventing one.
    error: str = Field(default="", max_length=1000)
    agent_id: str = Field(default="default", min_length=1, max_length=64)

    @field_validator("tool", "action_type", "agent_id")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("must not be empty")
        return v


# ── Helpers ─────────────────────────────────────────────────────────────────


def _synthetic_agent_id(raw: str) -> str:
    """Prefix SDK-reported agent ids so ledger rows don't collide with
    real :class:`Agent` UUIDs or MCP client ids."""
    if raw.startswith("sdk:") or raw.startswith("mcp:"):
        return raw
    return f"sdk:{raw}"


def _request_ip(request: Request) -> str:
    fwd = request.headers.get("x-forwarded-for") or ""
    if fwd:
        return fwd.split(",")[0].strip()
    if request.client:
        return request.client.host or ""
    return ""


# ── Routes ──────────────────────────────────────────────────────────────────


@router.post("/check-action")
async def check_action(
    req: CheckActionRequest,
    request: Request,
    user: User = Depends(get_api_user),
    db: AsyncSession = Depends(get_db),
):
    """Pre-flight policy check. Returns a governance decision.

    Shape:
    ```
    {
      "decision": "authorized" | "escalated" | "denied",
      "reason": "…",
      "check_id": "<ledger_entry_id>",     # hand back on record-outcome
      "escalation_id": "esc_…" | null,
      "duration_ms": 42
    }
    ```

    The SDK's ``governed()`` helper uses ``decision`` to decide whether to
    actually call the tool locally. On ``escalated`` the helper surfaces the
    escalation id to the user / agent loop so they can request approval.
    """
    # The governance engine already does cost validation, scope matching,
    # policy rules, hard rules, and ledger writes. Reusing it is the whole
    # point — SDK callers get the same decisions as MCP callers.
    from governance_engine import evaluate_action

    started = time.monotonic()
    decision = await evaluate_action(
        agent_id=_synthetic_agent_id(req.agent_id),
        action_type=req.action_type,
        action_detail={
            "tool": req.tool,
            "source": "sdk",
            "args": _redact(req.args),
            "idempotency_key": req.idempotency_key or "",
        },
        cost_estimate=req.cost_estimate,
        user_id=user.id,
        db=db,
        model=req.model,
        tokens=req.tokens,
        source_platform="sdk",
        ip_address=_request_ip(request),
    )

    duration_ms = int((time.monotonic() - started) * 1000)

    return {
        "decision": decision.get("result", "denied"),
        "reason": decision.get("reason", ""),
        "check_id": decision.get("ledger_entry_id", ""),
        "escalation_id": decision.get("escalation_id"),
        "duration_ms": duration_ms,
    }


@router.post("/record-outcome")
async def record_outcome(
    req: RecordOutcomeRequest,
    request: Request,
    user: User = Depends(get_api_user),
    db: AsyncSession = Depends(get_db),
):
    """Persist the terminal state of an SDK-governed tool call + return a
    signed attestation.

    The returned ``attestation`` token is verifiable offline with just the
    Stryda signing secret — see ``packages/stryda-sdk-js/README.md`` for the
    20-line verifier. Auditors who have access to the secret (typically via
    a SOC-2 engagement) can confirm the row reached Stryda without calling
    back into the API.
    """
    from routes_audit import log_audit

    recorded_at = datetime.now(timezone.utc)
    audit_row = await log_audit(
        db=db,
        user_id=user.id,
        action=f"sdk_tool_call:{req.outcome}",
        resource_type="sdk_tool",
        resource_id=req.tool,
        resource_name=req.tool,
        details={
            "tool": req.tool,
            "action_type": req.action_type,
            "agent_id": _synthetic_agent_id(req.agent_id),
            "check_id": req.check_id,
            "outcome": req.outcome,
            "provider_ref": req.provider_ref,
            "cost_usd": req.cost_usd,
            "latency_ms": req.latency_ms,
            "error": req.error[:1000] if req.error else "",
            "source": "sdk",
        },
        ip_address=_request_ip(request),
        user_agent=request.headers.get("user-agent", ""),
    )
    await db.commit()

    # Bind the audit row to an EdDSA JWT attestation. Verifiers fetch the
    # public key from ``/api/.well-known/jwks.json`` — the same JWKS the
    # MCP pipeline uses — and the ``kid`` in the JWT header tells them
    # which key signed it, so rotations don't break historical verifies.
    decision = "authorized" if req.outcome == "success" else "denied" if req.outcome == "cancelled" else "error"
    input_hash = hashlib.sha256(
        json.dumps(
            {
                "tool": req.tool,
                "check_id": req.check_id,
                "outcome": req.outcome,
                "provider_ref": req.provider_ref,
            },
            sort_keys=True,
            separators=(",", ":"),
        ).encode("utf-8"),
    ).hexdigest()

    att = attestations_mod.issue_attestation(
        user_id=user.id,
        tool_name=req.tool,
        action_type=req.action_type,
        decision=decision,
        input_hash=input_hash,
        policy_reason=req.error[:500] if req.error else "",
        extra={
            "source": "sdk",
            "audit_id": audit_row.id,
            "check_id": req.check_id,
            "cost_usd": req.cost_usd,
            "recorded_at": recorded_at.isoformat(),
            "audit_integrity_hash": audit_row.integrity_hash or "",
        },
    )

    return {
        "audit_id": audit_row.id,
        "recorded_at": recorded_at.isoformat(),
        # JWT — verify offline with the JWKS at /api/.well-known/jwks.json.
        "attestation": att.jwt,
        "attestation_kid": att.kid,
        "attestation_jti": att.jti,
        # Decoded claims for callers that don't want to parse the JWT.
        "attestation_claims": att.claims,
    }


# ── Redaction (shared with mcp.policy._redact but intentionally local) ──────


def _redact(args: dict) -> dict:
    """Strip obvious secrets from ``args`` before ledger storage.

    Mirrors the shape of :func:`mcp.policy._redact` so ledger rows written
    from the SDK path and the MCP path look identical to analytics. Kept as
    a local function rather than imported so a future MCP-side change to
    redaction rules doesn't silently reshape SDK audit rows.
    """
    redacted: dict = {}
    for k, v in (args or {}).items():
        lk = k.lower()
        if any(s in lk for s in ("token", "secret", "password", "authorization", "api_key", "apikey")):
            redacted[k] = "[REDACTED]"
            continue
        if isinstance(v, str) and len(v) > 2000:
            redacted[k] = v[:2000] + "…"
        else:
            redacted[k] = v
    return redacted
