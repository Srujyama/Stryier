"""SDK enforcement surface — ``/api/v1/check-action`` + ``/api/v1/record-outcome``.

These endpoints back the ``stryda-sdk-js`` and ``stryda-sdk-python`` wrappers.
They are the SDK enforcement layer documented in
``docs/system-architecture.md``:

    Layer 1: MCP-native    — /api/mcp tools/call (full pipeline)
    Layer 3: SDK wrapper   — /api/v1/check-action + /api/v1/record-outcome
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
    """Authenticate via ``x-api-key`` header (or ``Authorization: Bearer``);
    return the owning ``User``.

    Accepts THREE token shapes so the same SDK routes serve every client
    type without forcing buyers to mint a second token (F13):

      1. ``stryda_live_*`` PlatformApiKey — SHA-256 hashed, indexed lookup.
         The original SDK key shape from the v1 launch.
      2. ``stryda_*`` MCPClientToken (anything not ``stryda_live_``) —
         Argon2id verified via ``mcp_auth.resolve_token``. Lets a buyer
         with one MCP token reach both /api/mcp AND /api/v1/* without
         minting an extra key.
      3. Either of the above passed via ``Authorization: Bearer`` instead
         of ``x-api-key``. SDKs vary; we accept both.
    """
    raw_key = request.headers.get("x-api-key", "")
    if not raw_key:
        auth_header = request.headers.get("Authorization", "")
        if auth_header.startswith("Bearer "):
            raw_key = auth_header[7:]
    if not raw_key:
        raise HTTPException(
            status_code=401,
            detail="Missing x-api-key header (or Authorization: Bearer)",
        )

    # 1. PlatformApiKey path — only stryda_live_ prefixed keys are
    # SHA-256 hashed against this table. Lookup is fast on the indexed
    # key_hash column.
    if raw_key.startswith("stryda_live_"):
        key_hash = hashlib.sha256(raw_key.encode()).hexdigest()
        result = await db.execute(
            select(PlatformApiKey).where(PlatformApiKey.key_hash == key_hash)
        )
        key_record = result.scalar_one_or_none()
        if key_record is not None:
            key_record.last_used_at = datetime.now(timezone.utc)
            await db.commit()
            user_result = await db.execute(
                select(User).where(User.id == key_record.user_id)
            )
            user = user_result.scalar_one_or_none()
            if user is not None:
                return user
        raise HTTPException(status_code=401, detail="Invalid API key")

    # 2. MCPClientToken path — any other stryda_-prefixed token (e.g.
    # stryda_l8q2tz9h…). Argon2id verified, prefix-indexed.
    if raw_key.startswith("stryda_"):
        from mcp_auth import resolve_token

        try:
            token_row = await resolve_token(db, raw_key)
        except Exception:  # noqa: BLE001 — never 500 on a malformed bearer
            logger.warning("mcp_auth.resolve_token raised; treating as missing")
            token_row = None

        if token_row is not None:
            user_result = await db.execute(
                select(User).where(User.id == token_row.user_id)
            )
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
      "duration_ms": 42,
      "attestation": { "jwt": "…", "jti": "…", "kid": "…", "expires_at": "…" }
    }
    ```

    Every request is routed through :func:`backend.mcp.pipeline.run` for
    ``stryda.check_action``. There is no direct call to
    ``governance_engine.evaluate_action`` from this route — that would
    bypass pipeline-level idempotency, schema validation, attestation
    signing, and durable audit.
    """
    from mcp import pipeline as mcp_pipeline
    from mcp.pipeline import CallContext, ToolCallError

    ctx = CallContext(
        user=user,
        db=db,
        client_id=f"sdk:{_synthetic_agent_id(req.agent_id)}",
        source="sdk",
    )
    pipeline_args = {
        "tool": req.tool,
        "action_type": req.action_type,
        "args": _redact(req.args),
        "cost_estimate_usd": float(req.cost_estimate or 0.0),
        # Pass the SDK-supplied agent_id through to the meta-tool handler
        # so it can synthesize the engine-visible agent_id from it (rather
        # than fall back to the placeholder "check_action"). This is what
        # makes per-agent scope pinning work via the SDK route — see the
        # ``sdk_agent_id`` branch in mcp/tools/governance._check_action_handler.
        "agent_id": _synthetic_agent_id(req.agent_id),
    }
    if req.idempotency_key:
        pipeline_args["idempotency_key"] = req.idempotency_key

    started = time.monotonic()
    try:
        result = await mcp_pipeline.run("stryda.check_action", pipeline_args, ctx)
    except ToolCallError as exc:
        http_status = 400 if exc.code == -32602 else 500 if exc.code == -32000 else 404
        raise HTTPException(status_code=http_status, detail=exc.message)

    duration_ms = int((time.monotonic() - started) * 1000)
    # Pipeline payload envelope is {ok, status, tool, result, latency_ms, attestation}.
    # The governance decision + reason + ledger id live inside ``result`` — reading
    # them off the outer dict (as the pre-2026-04 route did) produces empty strings
    # and a mis-mapped ``denied`` verdict, which is why the SDK contract tests
    # failed assert-scope-in-reason.
    inner = result.get("result") or {}
    decision_map = {"allow": "authorized", "deny": "denied", "escalate": "escalated"}
    decision_out = decision_map.get(str(inner.get("decision")), "denied")

    return {
        "decision": decision_out,
        "reason": str(inner.get("reason") or ""),
        "check_id": str(inner.get("ledger_entry_id") or ""),
        "escalation_id": inner.get("escalation_id"),
        "duration_ms": duration_ms,
        "attestation": inner.get("attestation") or result.get("attestation"),
        # PLAN #1.5: matched-rule evidence flows back to the SDK so
        # forensics callers don't need a second DB hop. Pre-0006 chains
        # may return None on legacy rows; always present for new calls.
        "policy_evidence": inner.get("policy_evidence"),
    }


@router.post("/record-outcome")
async def record_outcome(
    req: RecordOutcomeRequest,
    request: Request,
    user: User = Depends(get_api_user),
    db: AsyncSession = Depends(get_db),
):
    """Record the outcome of an SDK-governed tool call.

    The SDK hands back the ``attestation_jti`` returned from
    ``/check-action``; we look it up through the pipeline's
    ``stryda.record_outcome`` handler, which writes the audit row and
    links it to the prior decision. The response shape is unchanged from
    the legacy attestation-minting implementation so existing SDK
    consumers do not break.
    """
    from mcp import pipeline as mcp_pipeline
    from mcp.pipeline import CallContext, ToolCallError

    # Map SDK outcome → record_outcome status contract.
    status_map = {"success": "succeeded", "failure": "failed", "cancelled": "skipped"}
    status = status_map.get(req.outcome, "failed")

    pipeline_args = {
        "attestation_jti": req.check_id,  # SDK stores JTI as check_id
        "status": status,
        "duration_ms": int(req.latency_ms or 0),
        "cost_usd": float(req.cost_usd or 0.0),
    }
    if req.provider_ref:
        pipeline_args["provider_ref"] = str(req.provider_ref)[:512]
    if req.error:
        pipeline_args["error_message"] = str(req.error)[:2000]

    # ``stryda.record_outcome`` is side_effects="write" and the MCP pipeline
    # mandates an idempotency_key for every write call. The SDK contract
    # doesn't surface one to callers, so we synthesize a stable one from
    # (user, check_id, outcome, provider_ref) — deterministic, so a safe
    # retry from the SDK replays instead of double-writing the audit row.
    idem_basis = json.dumps(
        {
            "user_id": user.id,
            "check_id": req.check_id,
            "outcome": req.outcome,
            "provider_ref": req.provider_ref or "",
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    synth_idem_key = "sdk-" + hashlib.sha256(idem_basis.encode("utf-8")).hexdigest()[:48]

    ctx = CallContext(
        user=user,
        db=db,
        client_id=f"sdk:{_synthetic_agent_id(req.agent_id)}",
        source="sdk",
        idempotency_key=synth_idem_key,
    )

    try:
        result = await mcp_pipeline.run("stryda.record_outcome", pipeline_args, ctx)
    except ToolCallError as exc:
        http_status = 400 if exc.code == -32602 else 500 if exc.code == -32000 else 404
        raise HTTPException(status_code=http_status, detail=exc.message)

    recorded_at = datetime.now(timezone.utc)

    # Preserve the legacy response shape: the SDK expects an ``attestation``
    # JWT on the record. Re-issue a short-lived attestation that binds the
    # outcome to the prior decision. Both the pipeline's inner attestation
    # (for stryda.record_outcome itself) and this outer one are valid; the
    # SDK README documents consuming the outer one.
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
    # ``ledger_entry_id`` lives in the pipeline's inner result dict, not at
    # the envelope top level — same gotcha as /check-action above. Falling
    # back to the outer keeps older pipeline revisions working.
    inner_rec = result.get("result") or {}
    pipeline_ledger_id = inner_rec.get("ledger_entry_id") or result.get("ledger_entry_id") or ""

    # ── SDK-owned AuditLog row ──
    # The pipeline writes an ``action_recorded`` row of its own, but the SDK
    # surface has a distinct contract: one ``sdk_tool_call:{outcome}`` row
    # per /record-outcome, carrying the SDK's redacted arg bag and its own
    # integrity hash. This row is what compliance exports cite when an
    # auditor asks "what did the SDK actually run?" — the pipeline row
    # captures the governance decision, this one captures the outcome.
    from routes_audit import log_audit as _log_audit
    from models import AuditLog as _AuditLog

    audit_details = {
        "tool": req.tool,
        "action_type": req.action_type,
        "outcome": req.outcome,
        "provider_ref": req.provider_ref or "",
        "cost_usd": float(req.cost_usd or 0.0),
        "latency_ms": int(req.latency_ms or 0),
        "check_id": req.check_id,
        "pipeline_ledger_entry_id": pipeline_ledger_id,
        "source": "sdk",
    }
    if req.error:
        audit_details["error"] = str(req.error)[:500]

    ip = _request_ip(request)
    ua = request.headers.get("user-agent", "")[:200]
    await _log_audit(
        db=db,
        user_id=user.id,
        action=f"sdk_tool_call:{req.outcome}",
        resource_type="mcp_action",
        resource_id=req.check_id or "",
        resource_name=req.tool,
        details=audit_details,
        ip_address=ip,
        user_agent=ua,
    )
    # log_audit only flushes — commit here so the row is durable before
    # we mint a JWT that references its id + integrity_hash. Without the
    # commit, get_db's session rolls back on exit and the attestation
    # carries a dangling audit_id/audit_integrity_hash that no fresh
    # session (compliance export, subsequent request) can resolve.
    await db.commit()
    sdk_audit_row = (
        await db.execute(
            select(_AuditLog)
            .where(
                _AuditLog.user_id == user.id,
                _AuditLog.action == f"sdk_tool_call:{req.outcome}",
                _AuditLog.resource_id == (req.check_id or ""),
            )
            .order_by(_AuditLog.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()
    audit_id = sdk_audit_row.id if sdk_audit_row else pipeline_ledger_id
    audit_integrity = (sdk_audit_row.integrity_hash if sdk_audit_row else "") or ""

    att = attestations_mod.issue_attestation(
        user_id=user.id,
        tool_name=req.tool,
        action_type=req.action_type,
        decision=decision,
        input_hash=input_hash,
        policy_reason=str(req.error)[:500] if req.error else "",
        extra={
            "source": "sdk",
            "pipeline_ledger_entry_id": pipeline_ledger_id,
            "audit_id": audit_id,
            "audit_integrity_hash": audit_integrity,
            "check_id": req.check_id,
            "cost_usd": req.cost_usd,
            "recorded_at": recorded_at.isoformat(),
        },
    )

    return {
        "audit_id": audit_id,
        "recorded_at": recorded_at.isoformat(),
        "attestation": att.jwt,
        "attestation_kid": att.kid,
        "attestation_jti": att.jti,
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
