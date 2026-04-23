"""Governance plane MCP tools — ``stryda.check_action`` and
``stryda.record_outcome``.

This module is the entire Stryda tool surface (see
``docs/session1-contract.md``). The registry holds exactly these two tools;
no SaaS adapters, no workflow middleware. Every agent host drives its own
actions and uses Stryda for the authorize/record handshake.

[SESSION-2] The attestation stubs carved out in session 1 are replaced
here with real EdDSA JWTs issued via :mod:`mcp.attestations`. The JWKS
public half is served at ``/api/.well-known/jwks.json``.
"""

from __future__ import annotations

import hashlib
import json
import logging
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import AuditLog, User

from .. import attestations as attestations_mod
from .. import policy as policy_mod
from ..adapters.base import Adapter, AdapterResult
from ..registry import ToolDef, register

logger = logging.getLogger(__name__)


# ── No-op adapter ──────────────────────────────────────────────────────
# The pipeline's ToolDef requires an adapter reference, but the governance
# tools fully resolve inside their own handler. Never called; raising from
# ``execute`` would surface a useful traceback if a future refactor
# accidentally routes a governance tool through the normal adapter path.


class _NoopAdapter:
    name = "governance"

    async def execute(  # pragma: no cover — intentionally unreachable
        self, user: User, action: str, args: dict, db: AsyncSession
    ) -> AdapterResult:
        raise RuntimeError("governance tools do not call adapter.execute")


_noop_adapter = _NoopAdapter()


# ── Helpers ────────────────────────────────────────────────────────────


def _args_hash(args: Any) -> str:
    """Canonical JSON SHA-256 of the agent's planned arguments.

    Sorted, separator-stable JSON so an auditor can reproduce the digest
    from a stored payload independently. The ``sha256:`` prefix matches
    the contract in ``docs/session1-contract.md``.
    """
    try:
        canonical = json.dumps(args or {}, sort_keys=True, separators=(",", ":"), default=str)
    except Exception:  # noqa: BLE001 — never fail the call over digesting
        canonical = str(args)
    return "sha256:" + hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _map_decision(engine_result: str) -> tuple[str, str]:
    """Map governance-engine result → contract decision + ``next.action``.

    ``authorized → allow / execute``, ``denied → deny / abort``,
    ``escalated → escalate / wait_for_approval``. Anything else fails
    closed so a future engine state never silently converts to allow.
    """
    if engine_result == "authorized":
        return "allow", "execute"
    if engine_result == "denied":
        return "deny", "abort"
    if engine_result == "escalated":
        return "escalate", "wait_for_approval"
    return "deny", "abort"


async def _write_audit_row(
    *,
    user_id: str,
    action: str,
    resource_id: str,
    resource_name: str,
    details: dict,
) -> Optional[str]:
    """Append an ``action_decided`` / ``action_recorded`` audit row.

    Uses a dedicated session so a pipeline-level rollback (shouldn't
    happen for a governance tool, but cheap insurance) never erases the
    governance record. Returns the new row's id when the insert succeeds
    so callers can surface it as ``ledger_entry_id`` to the agent."""
    try:
        from database import async_session
        from routes_audit import log_audit

        async with async_session() as session:
            try:
                row = await log_audit(
                    db=session,
                    user_id=user_id,
                    action=action,
                    resource_type="mcp_action",
                    resource_id=resource_id,
                    resource_name=resource_name[:255],
                    details=details,
                )
                await session.commit()
                # log_audit returns the AuditLog row; older revisions
                # returned None, so guard against that shape too.
                return getattr(row, "id", None) if row is not None else None
            except Exception:
                await session.rollback()
                raise
    except Exception:  # noqa: BLE001 — governance audit failure logged, not raised
        logger.exception("Failed to write governance audit row %s:%s", action, resource_id)
        return None


# ── stryda.check_action ────────────────────────────────────────────────


_CHECK_ACTION_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["tool", "action_type"],
    "properties": {
        "tool": {
            "type": "string",
            "description": (
                "Fully qualified tool name the agent intends to call on its host "
                "(e.g. 'google_calendar.create_event'). Stryda does not execute "
                "this; the agent does. Max 200 chars."
            ),
            "maxLength": 200,
        },
        "action_type": {
            "type": "string",
            "description": (
                "Canonical action category matched against the scope rules. "
                "Must match /^[a-z][a-z0-9_.]{0,63}$/."
            ),
            "pattern": "^[a-z][a-z0-9_.]{0,63}$",
        },
        "args": {
            "type": "object",
            "description": (
                "Arguments the agent plans to call its tool with. Stryda hashes a "
                "canonical JSON form into the attestation so evidence can prove "
                "the decision was for these exact inputs."
            ),
            "x-pass-through": True,
        },
        "cost_estimate_usd": {
            "type": "number",
            "minimum": 0,
            "maximum": 1_000_000,
            "description": "Optional USD cost estimate used by budget policies.",
        },
        "idempotency_key": {
            "type": "string",
            "maxLength": 128,
            "description": (
                "Optional client-generated idempotency key. Re-checks with the "
                "same key replay the prior outcome instead of re-evaluating."
            ),
        },
    },
}


async def _check_action_handler(
    user: User,
    args: dict,
    db: AsyncSession,
    adapter: Adapter,
) -> dict:
    """Evaluate policy for a hypothetical agent action and sign an attestation.

    The pipeline wrapping this handler also attaches its own outer
    attestation for the ``stryda.check_action`` call itself (every MCP
    tool response carries one). The attestation produced *inside* this
    handler is the one the agent keeps as proof of the decision for its
    own downstream action — bound to the agent's ``tool`` +
    ``action_type`` + ``args_hash``.
    """
    tool_name = str(args["tool"])
    action_type = str(args["action_type"])
    inner_args = args.get("args") or {}
    cost_estimate = float(args.get("cost_estimate_usd") or 0.0)

    # Use the real MCP client_id (stashed on the user by _resolve_bearer)
    # instead of the legacy "check_action" placeholder — that way the
    # synthesized ``agent_id`` on the ledger/escalation row is
    # ``mcp:<real_client_id>``, which governance_engine can then resolve
    # to the human-friendly PlatformConnection.config['mcp_client_name'].
    # Falls back to "check_action" only when we can't read the real id.
    real_client_id = str(getattr(user, "_mcp_client_id", "") or "check_action")

    decision = await policy_mod.evaluate(
        user=user,
        tool_name=tool_name,
        action_type=action_type,
        args=inner_args,
        db=db,
        requires_approval=False,
        source="mcp",
        client_id=real_client_id,
        cost_estimate=cost_estimate,
    )

    contract_decision, next_action = _map_decision(decision.result)
    args_hash = _args_hash(inner_args)

    attestation = attestations_mod.issue_attestation(
        user_id=user.id,
        tool_name=tool_name,
        action_type=action_type,
        decision=contract_decision,
        input_hash=args_hash,
        policy_reason=decision.reason or "",
        ledger_entry_id=decision.ledger_entry_id,
        escalation_id=decision.escalation_id,
        client_id=real_client_id,
    )

    signed_at = datetime.fromtimestamp(
        int(attestation.claims["iat"]), tz=timezone.utc
    ).isoformat()
    expires_at = datetime.fromtimestamp(
        int(attestation.claims["exp"]), tz=timezone.utc
    ).isoformat()

    policy_id = (decision.details or {}).get("policy_id")
    scope_id = (decision.details or {}).get("scope_id")

    decided_ledger_id = await _write_audit_row(
        user_id=user.id,
        action="action_decided",
        resource_id=attestation.jti,
        resource_name=tool_name,
        details={
            "decision": contract_decision,
            "tool": tool_name,
            "action_type": action_type,
            "reason": decision.reason or "",
            "policy_id": policy_id,
            "scope_id": scope_id,
            "escalation_id": decision.escalation_id,
            "args_hash": args_hash,
            "cost_estimate": cost_estimate or None,
            "attestation_jti": attestation.jti,
            "attestation_exp": expires_at,
            # [SESSION-2] Store the JWT hash + kid, not the JWT itself —
            # rotated keys still verify historical rows via JWKS.
            "attestation_hash": attestation.hash_sha256,
            "attestation_kid": attestation.kid,
            # Governance-engine ledger row (separate from the audit row).
            # Present when the engine wrote a row for this decision.
            "engine_ledger_entry_id": decision.ledger_entry_id,
            "client_id": real_client_id,
            "source": "mcp",
        },
    )

    approval_poll_url: Optional[str] = None
    if next_action == "wait_for_approval" and decision.escalation_id:
        # Canonical escalation route is under governance (see routes_escalations.py).
        # Previously pointed at /api/escalations which doesn't exist — callers got
        # 404 when they polled.
        approval_poll_url = f"/api/governance/escalations/{decision.escalation_id}"

    # Pipeline strips leading-underscore keys from the outer payload,
    # so ``_provider_ref`` / ``_cost_usd`` stay as internal audit metadata.
    return {
        "decision": contract_decision,
        "reason": decision.reason or "",
        "policy_id": policy_id,
        "scope_id": scope_id,
        "escalation_id": decision.escalation_id,
        "ledger_entry_id": decision.ledger_entry_id or "",
        "attestation": {
            "jwt": attestation.jwt,
            "jti": attestation.jti,
            "signed_at": signed_at,
            "expires_at": expires_at,
            "algorithm": "EdDSA",
            "kid": attestation.kid,
        },
        "next": {
            "action": next_action,
            "approval_poll_url": approval_poll_url,
        },
        "_provider_ref": attestation.jti,
        "_cost_usd": 0.0,
    }


register(ToolDef(
    name="stryda.check_action",
    description=(
        "Ask Stryda whether an action is authorized. Returns allow / deny / "
        "escalate plus a signed Ed25519 JWT attestation the agent can present "
        "as compliance evidence. Does NOT execute the action."
    ),
    input_schema=_CHECK_ACTION_SCHEMA,
    handler=_check_action_handler,
    adapter=_noop_adapter,
    category="governance",
    risk="low",
    action_type="governance_decision",
    side_effects="readonly",
    tags=["governance", "check", "authorize", "attestation"],
))


# ── stryda.record_outcome ──────────────────────────────────────────────


_RECORD_OUTCOME_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "required": ["attestation_jti", "status"],
    "properties": {
        "attestation_jti": {
            "type": "string",
            "format": "uuid",
            "description": (
                "The attestation.jti returned from the prior check_action call."
            ),
        },
        "status": {
            "type": "string",
            "enum": ["succeeded", "failed", "skipped"],
            "description": "Did the action actually happen on the agent's host?",
        },
        "duration_ms": {
            "type": "integer",
            "minimum": 0,
            "maximum": 86_400_000,
            "description": "Wall-clock ms spent executing the action on the agent host.",
        },
        "cost_usd": {
            "type": "number",
            "minimum": 0,
            "maximum": 1_000_000,
            "description": "Actual USD cost incurred. Updates the agent's budget consumption.",
        },
        "provider_ref": {
            "type": "string",
            "maxLength": 512,
            "description": "Provider-side identifier (e.g. Stripe refund id).",
        },
        "error_message": {
            "type": "string",
            "maxLength": 2_000,
            "description": "Populated when status=='failed'. Truncated to 2000 chars.",
        },
    },
}


async def _find_prior_decision(db: AsyncSession, user_id: str, jti: str) -> Optional[AuditLog]:
    """Best-effort lookup of the matching ``action_decided`` row.

    Keyed on ``(user_id, resource_id, action)`` — resource_id is the
    attestation jti and every row is scoped to the user. A missing row
    isn't an error; we still record the orphan outcome so audits reflect
    reality (``linked=False``).
    """
    result = await db.execute(
        select(AuditLog).where(
            AuditLog.user_id == user_id,
            AuditLog.resource_id == jti,
            AuditLog.action == "action_decided",
        ).limit(1)
    )
    return result.scalar_one_or_none()


async def _record_outcome_handler(
    user: User,
    args: dict,
    db: AsyncSession,
    adapter: Adapter,
) -> dict:
    jti = str(args["attestation_jti"])
    status = str(args["status"])
    duration_ms = args.get("duration_ms")
    cost_usd = float(args.get("cost_usd") or 0.0)
    provider_ref = args.get("provider_ref") or ""
    error_message = (args.get("error_message") or "")[:2_000]

    prior = await _find_prior_decision(db, user_id=user.id, jti=jti)
    linked = prior is not None
    resource_name = "unknown"
    decision_ledger_id: Optional[str] = None
    if prior is not None:
        prior_details = prior.details if isinstance(prior.details, dict) else {}
        resource_name = str(prior_details.get("tool") or "unknown")[:255]
        decision_ledger_id = prior.id

    # ledger_entry_id in the response is the id of THIS new action_recorded
    # row, per the contract — not the id of the prior decision. The prior
    # decision id is embedded in details.decision_ledger_id so a single row
    # can still pivot to the linked decision.
    new_ledger_id = await _write_audit_row(
        user_id=user.id,
        action="action_recorded",
        resource_id=jti,
        resource_name=resource_name,
        details={
            "status": status,
            "attestation_jti": jti,
            "linked": linked,
            "duration_ms": duration_ms if duration_ms is not None else None,
            "cost_usd": cost_usd,
            "provider_ref": provider_ref or None,
            "error_message": error_message or None,
            "decision_ledger_id": decision_ledger_id,
        },
    )

    return {
        "ok": True,
        "attestation_jti": jti,
        "ledger_entry_id": new_ledger_id or "",
        "linked": linked,
        "_provider_ref": jti,
        "_cost_usd": cost_usd,
    }


register(ToolDef(
    name="stryda.record_outcome",
    description=(
        "Report the result of an action Stryda previously authorized. Ties an "
        "execution outcome back to a prior check_action attestation so the "
        "audit ledger reflects what actually happened downstream."
    ),
    input_schema=_RECORD_OUTCOME_SCHEMA,
    handler=_record_outcome_handler,
    adapter=_noop_adapter,
    category="governance",
    risk="low",
    action_type="governance_record",
    side_effects="write",
    tags=["governance", "record", "audit"],
))
