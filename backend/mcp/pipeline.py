"""Central execution pipeline for MCP tool calls.

Every ``tools/call`` RPC lands here. The pipeline:

1. Looks up the tool in the registry.
2. Validates arguments against the tool's JSON Schema using
   ``jsonschema.Draft202012Validator``. Every registered tool must pin
   ``additionalProperties: false`` — the startup check enforced by
   :func:`assert_tool_schemas_locked_down` fails fast if any tool slips
   through without it.
3. For write-side tools, claims an :class:`IdempotentExecution` slot keyed
   by ``(user_id, idempotency_key)``. Replays return the stored outcome
   instead of re-executing.
4. Evaluates policy via the governance engine.
5. For ``requires_approval`` or ``escalated`` decisions, parks the
   idempotency row as ``pending_approval``, stashes the full call spec on
   the :class:`Escalation` row for later replay, records an audit entry,
   and returns ``action_required`` without executing.
6. Executes the adapter (raw, un-redacted args).
7. Records the final audit entry with **redacted** input + latency + outcome
   and stores the result on the idempotency row so future retries with the
   same key replay instead of executing.

The pipeline is the **only** caller of ``adapter.execute()``. Tools MUST NOT
bypass it. That guarantee is what lets us claim centralized governance.
"""

from __future__ import annotations

import hashlib
import json
import logging
import time
from dataclasses import dataclass, field
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import Escalation, User

import idempotency as idem
import budget_service

from . import attestations as attestations_mod
from . import audit as audit_mod
from . import policy as policy_mod
from . import registry as registry_mod
from .adapters.base import AdapterError

# jsonschema is now a hard dependency — see backend/requirements.txt. Raising
# at import time is fine: the audit/redaction story leans on this validator
# being present, so a missing dep is a deploy bug, not a runtime one.
from jsonschema import Draft202012Validator
from jsonschema import ValidationError as JSONSchemaValidationError

from redaction import redact_payload

logger = logging.getLogger(__name__)


class ToolCallError(Exception):
    """Raised by pipeline for tool-level errors that should surface to the
    MCP client as a JSON-RPC error. ``code`` uses JSON-RPC reserved codes:

    * ``-32601`` method/tool not found
    * ``-32602`` invalid params
    * ``-32000`` generic server-side application error (policy denial,
      provider error, …)
    """

    def __init__(self, code: int, message: str, data: Any = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.data = data


@dataclass
class CallContext:
    user: User
    client_id: str              # bearer/connection id — correlates audit rows
    db: AsyncSession
    source: str = "mcp"         # "mcp" | "mcp-sse" — carried into audit
    # Caller-supplied idempotency key — required for write-side tools.
    # Threaded through from the MCP ``tools/call`` params under
    # ``_meta.idempotency_key``. We intentionally do not let the caller set
    # :data:`idempotency.RESUMING_ATTR` via params — the approval route sets
    # that attribute directly via :func:`idempotency.mark_resuming`, and the
    # JSON-RPC dispatcher strips any attempt to forge it (see
    # :func:`_scrub_client_supplied_marker`).
    idempotency_key: Optional[str] = None
    # Free-form MCP ``_meta`` passthrough — kept for future use, stored
    # verbatim on the escalation spec so a resume has all the context the
    # original call had.
    meta: dict = field(default_factory=dict)


# ── JSON Schema validation ──────────────────────────────────────────────────


def _validate_args(schema: dict, args: dict) -> None:
    """Validate ``args`` against ``schema`` using Draft 2020-12.

    The first error becomes a ``-32602`` invalid-params response, including
    the field path (``foo.bar[0].baz``) so the caller can fix the request
    without round-tripping for a stack trace.
    """
    if not isinstance(args, dict):
        raise ToolCallError(-32602, "Tool arguments must be an object")
    if not isinstance(schema, dict):
        # Should never happen — the registry has a dict schema for every tool.
        raise ToolCallError(-32602, "Tool schema is invalid")

    validator = Draft202012Validator(schema)
    errors = sorted(validator.iter_errors(args), key=lambda e: e.path)
    if not errors:
        return
    err = errors[0]
    path = ".".join(str(p) for p in err.absolute_path) or "<root>"
    raise ToolCallError(
        -32602,
        f"Invalid arguments at '{path}': {err.message}",
    )


def assert_tool_schemas_locked_down() -> None:
    """Boot-time check: every registered object schema sets
    ``additionalProperties: false``.

    Run from app startup so a tool author who forgets the lockdown gets a
    crash on `init_db` rather than a silently-permissive validator in prod.
    """
    bad: list[str] = []
    for tool in registry_mod.all_tools():
        schema = tool.input_schema or {}
        if not _is_locked_down(schema):
            bad.append(tool.name)
    if bad:
        raise RuntimeError(
            "MCP tool schemas missing additionalProperties=false: "
            + ", ".join(sorted(bad))
        )


def _is_locked_down(schema: dict) -> bool:
    """Return True when every nested object schema sets
    ``additionalProperties: false`` (or is not an object).

    A nested schema can opt out with ``x-pass-through: true`` — used for
    workflow forwarding payloads where the platform downstream accepts an
    arbitrary user-defined shape. The opt-out has to be explicit so it shows
    up in code review.
    """
    if not isinstance(schema, dict):
        return True
    if schema.get("x-pass-through") is True:
        return True
    t = schema.get("type")
    if t == "object" and schema.get("additionalProperties", True) is not False:
        return False
    for v in (schema.get("properties") or {}).values():
        if not _is_locked_down(v):
            return False
    items = schema.get("items")
    if isinstance(items, dict) and not _is_locked_down(items):
        return False
    return True


# ── Attestation helper ──────────────────────────────────────────────────────


def _input_fingerprint(args: dict) -> str:
    """SHA-256 of the *redacted* audit args.

    Used as the ``input_hash`` claim inside every attestation so an external
    auditor can check that a specific attestation references a specific
    stored audit row without exposing raw payloads.
    """
    try:
        canonical = json.dumps(args, sort_keys=True, separators=(",", ":"), default=str)
    except Exception:  # noqa: BLE001 — never let a stringification bug break a call
        canonical = str(args)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _issue_attestation_safe(
    *,
    user_id: str,
    tool_name: str,
    action_type: str,
    decision: str,
    input_hash: str,
    policy_reason: str = "",
    ledger_entry_id: Optional[str] = None,
    escalation_id: Optional[str] = None,
    client_id: str = "",
) -> Optional[attestations_mod.Attestation]:
    """Issue an attestation; never let signing failure break the tool call.

    Signing is CPU-only (Ed25519) with no external deps so it should not
    fail in practice; guarding anyway keeps governance pathways additive
    — a compliance feature should never take down an already-authorized
    execution.

    Persistence of the JWT is handled separately (see
    :func:`_persist_attestation_on_ctx`) so the attestation can land on
    the caller's transaction rather than a fire-and-forget background
    session. The two-step split keeps this function pure.
    """
    try:
        att = attestations_mod.issue_attestation(
            user_id=user_id,
            tool_name=tool_name,
            action_type=action_type,
            decision=decision,
            input_hash=input_hash,
            policy_reason=policy_reason,
            ledger_entry_id=ledger_entry_id,
            escalation_id=escalation_id,
            client_id=client_id,
        )
    except Exception:  # noqa: BLE001 — log and continue
        logger.exception("Failed to issue attestation for %s", tool_name)
        return None

    return att


async def _issue_and_persist_attestation(
    ctx: "CallContext",
    *,
    tool_name: str,
    action_type: str,
    decision: str,
    input_hash: str,
    policy_reason: str = "",
    ledger_entry_id: Optional[str] = None,
    escalation_id: Optional[str] = None,
    strict: bool = False,
) -> Optional[attestations_mod.Attestation]:
    """One-call helper: sign + persist on the caller's transaction.

    Every call site inside ``run()`` / ``resume()`` uses this so the
    attestation persistence stays consistent.

    ``strict=False`` (default — failure paths): persistence failures are
    swallowed inside ``_persist_attestation_on_ctx`` — a missing row
    downgrades the export to a ``missing_attestation_row_ids`` note
    rather than failing the tool call. The response is already
    ``ok=false``, so the contract isn't violated.

    ``strict=True`` (PLAN #5 — success path only): persistence failures
    raise :class:`AttestationPersistError`. The success-path caller
    catches it and downgrades the response to
    ``ok=false, status="commit_failed"``. A signing failure
    (``att is None``) also raises in strict mode. The ledger row
    remains durable (it committed earlier in
    ``governance_engine._finalize``); the re-issue endpoint can mint a
    fresh attestation for the recovered row.
    """
    att = _issue_attestation_safe(
        user_id=ctx.user.id,
        tool_name=tool_name,
        action_type=action_type,
        decision=decision,
        input_hash=input_hash,
        policy_reason=policy_reason,
        ledger_entry_id=ledger_entry_id,
        escalation_id=escalation_id,
        client_id=ctx.client_id,
    )
    if att is None:
        if strict:
            raise AttestationPersistError("attestation_sign_failed")
        return None
    await _persist_attestation_on_ctx(
        ctx.db,
        att,
        user_id=ctx.user.id,
        tool_name=tool_name,
        action_type=action_type,
        decision=decision,
        ledger_entry_id=ledger_entry_id,
        strict=strict,
    )
    return att


async def _persist_attestation_on_ctx(
    db: AsyncSession,
    att: attestations_mod.Attestation,
    *,
    user_id: str,
    tool_name: str,
    action_type: str,
    decision: str,
    ledger_entry_id: Optional[str],
    strict: bool = False,
) -> None:
    """Persist the JWT + its signing key using the caller's session.

    Runs in the same transaction as the caller so the write lands on the
    same DB a downstream export will read.

    ``strict=False`` (the default, used on failure paths): persistence
    failures are swallowed — this feeds compliance evidence, which we
    cannot let take down a tool call's authorization path if the new
    tables are missing or the session has already been rolled back.

    ``strict=True`` (used on the SUCCESS path, PLAN #5): persistence
    failures raise :class:`AttestationPersistError`. The success-path
    contract is ``ok=true`` ⇒ AttestationRecord exists, so the caller
    MUST roll back and downgrade the response to ``ok=false`` if this
    fails. The ledger row is still durable (it committed earlier in
    governance_engine._finalize); only the attestation row is missing,
    and the re-issue endpoint can recover it.
    """
    try:
        from models import AttestationRecord, JWKSArchiveKey
        from sqlalchemy import select as _select

        db.add(
            AttestationRecord(
                user_id=user_id,
                jti=att.jti,
                kid=att.kid,
                jwt=att.jwt,
                hash_sha256=att.hash_sha256,
                ledger_entry_id=ledger_entry_id or "",
                decision=decision,
                tool_name=tool_name,
                action_type=action_type,
            )
        )

        from mcp import attestation_keys as keys_mod

        key = keys_mod.find_key(att.kid)
        if key is not None:
            from cryptography.hazmat.primitives import serialization
            import base64 as _b64

            raw = key.public.public_bytes(
                encoding=serialization.Encoding.Raw,
                format=serialization.PublicFormat.Raw,
            )
            public_x = _b64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")
            existing = await db.execute(
                _select(JWKSArchiveKey).where(JWKSArchiveKey.kid == att.kid)
            )
            row = existing.scalar_one_or_none()
            if row is None:
                db.add(
                    JWKSArchiveKey(
                        kid=att.kid,
                        public_key_x=public_x,
                        jwk={
                            "kty": "OKP",
                            "crv": "Ed25519",
                            "alg": "EdDSA",
                            "use": "sig",
                            "kid": att.kid,
                            "x": public_x,
                        },
                    )
                )
            else:
                from datetime import datetime as _dt, timezone as _tz

                row.last_seen_at = _dt.now(_tz.utc)

        await db.flush()
    except Exception as exc:  # noqa: BLE001
        if strict:
            raise AttestationPersistError(
                f"attestation_persist_failed: {exc}"
            ) from exc
        logger.debug(
            "Attestation persistence skipped for %s (best-effort)",
            att.jti,
            exc_info=True,
        )


class AttestationPersistError(RuntimeError):
    """Strict-mode persistence failure. See :func:`_persist_attestation_on_ctx`.

    Caller (success path in :func:`run`) catches this and downgrades
    the response to ``ok=false, status="commit_failed"`` so the
    contract "ok=true ⇒ AttestationRecord exists" holds.
    """


def _attestation_extras(att: Optional[attestations_mod.Attestation]) -> dict:
    if att is None:
        return {}
    return {"attestation_hash": att.hash_sha256, "attestation_kid": att.kid, "attestation_jti": att.jti}


def _decorate_with_attestation(payload: dict, att: Optional[attestations_mod.Attestation]) -> dict:
    if att is None:
        return payload
    payload["attestation"] = {
        "jwt": att.jwt,
        "kid": att.kid,
        "jti": att.jti,
        "hash_sha256": att.hash_sha256,
        "jwks_url": "/api/.well-known/jwks.json",
    }
    return payload


# ── Pipeline entry point ────────────────────────────────────────────────────


async def run(name: str, args: dict, ctx: CallContext) -> dict:
    """Execute a tool call. Returns the structured result the MCP client will
    receive inside ``tools/call``'s ``structuredContent``.

    Raises ``ToolCallError`` for everything the MCP layer should convert to a
    JSON-RPC error (unknown tool, invalid params, server errors). Denials and
    escalations are NOT raised — they return a structured payload with
    ``ok=false`` so the agent can explain the outcome to the user without
    tripping its error handling."""
    tool = registry_mod.get(name)
    if not tool:
        raise ToolCallError(-32601, f"Tool '{name}' not found")

    args = dict(args or {})
    started = time.monotonic()

    # ── 0. Rate-limit gate (PLAN #2) ──
    # Per-tenant rate limit on the pipeline itself — webhook (L2) already
    # has one, but L1 (MCP) and L3 (SDK) callers were unbounded. Without
    # this gate, an agent that loses its mind and spams tools/call only
    # hits the wall at the budget layer, after spending CPU on validation
    # and policy and growing the ledger with each attempt.
    #
    # Governance meta-tools (stryda.check_action / stryda.record_outcome)
    # are exempt: rate-limiting THEM would mean compliance flows lock out
    # under load, which is the opposite of what a rate limit is for. The
    # action *they* govern is still rate-limited at its own pipeline call.
    if tool.category != "governance":
        from rate_limit import check_tenant_rate
        rl = check_tenant_rate(client_id=ctx.client_id, user_id=ctx.user.id)
        if not rl.allowed:
            latency_ms = int((time.monotonic() - started) * 1000)
            rl_evidence = {
                "schema_version": 1,
                "matched": True,
                "matched_by": "rate_limit",
                "rule_id": f"rate_limit:{rl.scope}",
                "rule_name": f"Pipeline rate limit — {rl.scope}",
                "expression": (
                    f"requests in window > limit ({rl.limit}); "
                    f"retry_after={rl.retry_after}s"
                ),
                "decision": "rate_limited",
                "decision_reason": f"Rate limit exceeded for {rl.scope}",
                "inspected_inputs": {
                    "scope": rl.scope,
                    "limit": rl.limit,
                    "retry_after_seconds": rl.retry_after,
                    "client_id": ctx.client_id,
                },
                "scope_id": None,
                "scope_name": "",
            }
            await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
                user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
                input={}, decision="rate_limited", outcome="error",
                latency_ms=latency_ms,
                error=f"Rate limit exceeded for {rl.scope}",
                extra={
                    "action_type": tool.action_type,
                    "policy_evidence": rl_evidence,
                    "rate_limit_scope": rl.scope,
                    "rate_limit_limit": rl.limit,
                    "retry_after_seconds": rl.retry_after,
                },
            ))
            await ctx.db.commit()
            return {
                "ok": False,
                "status": "rate_limited",
                "reason": f"Rate limit exceeded for {rl.scope}.",
                "tool": tool.name,
                "retry_after_seconds": rl.retry_after,
            }

    # ── 1. Validate input ──
    _validate_args(tool.input_schema, args)

    # Redacted copy used for every audit/ledger write below. Adapter still
    # receives the raw ``args`` — redaction lives only at the audit/ledger
    # boundary so PII never lands in storage. Don't move this call into the
    # adapter path; adapters need real values to make the API call.
    audit_args = redact_payload(args, tool.input_schema)

    # Fingerprint the redacted input so the attestation can bind a
    # decision to a specific audit row without exposing raw payloads.
    input_fp = _input_fingerprint(audit_args)

    # ── 2. Idempotency gate (write-side tools only) ──
    # Read-only tools are free to run without a key — there is nothing to
    # replay. For writes, the key is mandatory and we either claim a fresh
    # slot or replay the stored outcome.
    resuming_escalation_id = idem.is_resuming_trusted(ctx)
    claim: Optional[idem.Claim] = None
    if tool.side_effects != "readonly":
        try:
            claim = await idem.claim(
                ctx.db,
                user_id=ctx.user.id,
                client_id=ctx.client_id,
                idempotency_key=ctx.idempotency_key or "",
                tool_name=tool.name,
                args=args,
                resuming=bool(resuming_escalation_id),
            )
        except idem.IdempotencyError as e:
            raise ToolCallError(e.code, e.message, e.data)

        if not claim.proceed:
            # Replay — hand back the stored outcome verbatim.
            await ctx.db.commit()
            return claim.result or {}

    # ── 3. Resume-from-escalation: flip the parked row pending→running ──
    if resuming_escalation_id and claim is not None and claim.row.status == "pending_approval":
        won = await idem.transition_pending_to_running(ctx.db, claim.row)
        if not won:
            # Someone else (another approver, a retried approval) already
            # started or finished this run. Replay whatever ended up stored.
            await ctx.db.rollback()
            from models import IdempotentExecution as _IE
            fresh = await ctx.db.execute(
                select(_IE).where(_IE.id == claim.row.id)
            )
            row = fresh.scalar_one()
            if row.status == "succeeded":
                payload = dict(row.result_json or {})
                payload["replayed"] = True
                return payload
            if row.status == "failed":
                payload = dict(row.result_json or {})
                payload.setdefault("ok", False)
                payload["replayed"] = True
                return payload
            # Still running — tell the caller to wait.
            raise ToolCallError(
                -32000,
                "Escalation resume is already in flight for this idempotency_key",
                {"reason": "idempotency_key_in_flight"},
            )

    # ── 4. Policy ──
    # Meta-governance tools (category="governance" — the stryda.check_action /
    # stryda.record_outcome pair) are NOT subject to per-user scope rules.
    # The whole point of check_action is to EVALUATE a user-supplied
    # action_type against the scope; running policy on the tool's own
    # action_type (governance_decision/governance_record) would either
    # require every scope to whitelist those, or would deny every call
    # before the inner handler ever ran. Short-circuit to authorized so
    # the handler can do its own policy check on the user's real
    # action_type (the `action_type` argument, not the tool's own one).
    if tool.category == "governance":
        from .policy import PolicyDecision
        decision = PolicyDecision(
            allow=True,
            result="authorized",
            reason="governance meta-tool — scope-check delegated to inner handler",
        )
    else:
        decision = await policy_mod.evaluate(
            user=ctx.user,
            tool_name=tool.name,
            action_type=tool.action_type,
            args=args,
            db=ctx.db,
            requires_approval=tool.requires_approval,
            source=ctx.source,
            client_id=ctx.client_id,
            resuming_from_escalation=resuming_escalation_id,
        )

    if decision.result == "denied":
        latency_ms = int((time.monotonic() - started) * 1000)
        att = await _issue_and_persist_attestation(
            ctx,
            tool_name=tool.name,
            action_type=tool.action_type,
            decision="denied",
            input_hash=input_fp,
            policy_reason=decision.reason or "",
            ledger_entry_id=decision.ledger_entry_id,
        )
        await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
            user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
            input=audit_args, decision="denied", outcome="error",
            latency_ms=latency_ms, error=decision.reason,
            extra={
                "action_type": tool.action_type,
                "risk": tool.risk,
                # PLAN #1.5: matched-rule evidence so the audit row is
                # self-explaining without re-running the engine.
                "policy_evidence": decision.policy_evidence,
                **_attestation_extras(att),
            },
        ))
        payload = {
            "ok": False,
            "status": "denied",
            "reason": decision.reason or "Policy denied this action.",
            "tool": tool.name,
        }
        _decorate_with_attestation(payload, att)
        if claim is not None:
            await idem.mark_failed(ctx.db, claim.row, payload)
        await ctx.db.commit()
        return payload

    if decision.result == "escalated":
        latency_ms = int((time.monotonic() - started) * 1000)
        # Stash the full call spec on the escalation row so the approval
        # route can re-enter the pipeline with the exact original arguments.
        # The raw ``args`` are required for a faithful replay — a redacted
        # copy would turn a refund into "refund [REDACTED]" on execute.
        # The UI never sees this blob directly: ``routes_escalations.py``
        # serves an ``_safe_execution_spec`` projection that strips
        # secret-ish keys before the approver reads the row. The audit
        # and ledger writes below already carry ``audit_args`` (redacted).
        spec = {
            "tool_name": tool.name,
            "args": args,
            "idempotency_key": ctx.idempotency_key,
            "client_id": ctx.client_id,
            "source": ctx.source,
            "meta": dict(ctx.meta or {}),
        }
        await _attach_execution_state(ctx.db, decision.escalation_id, spec)

        att = await _issue_and_persist_attestation(
            ctx,
            tool_name=tool.name,
            action_type=tool.action_type,
            decision="escalated",
            input_hash=input_fp,
            policy_reason=decision.reason or "",
            ledger_entry_id=decision.ledger_entry_id,
            escalation_id=decision.escalation_id,
        )
        payload = {
            "ok": False,
            "status": "action_required",
            "reason": decision.reason or "Approval required before this action can run.",
            "escalation_id": decision.escalation_id,
            "tool": tool.name,
        }
        _decorate_with_attestation(payload, att)
        if claim is not None:
            await idem.park_for_approval(
                ctx.db,
                claim.row,
                escalation_id=decision.escalation_id or "",
                payload=payload,
            )
        await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
            user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
            input=audit_args, decision="escalated", outcome="escalated",
            latency_ms=latency_ms,
            extra={
                "escalation_id": decision.escalation_id,
                "action_type": tool.action_type,
                "risk": tool.risk,
                "policy_evidence": decision.policy_evidence,
                **_attestation_extras(att),
            },
        ))
        await ctx.db.commit()
        return payload

    # ── 5. Budget reservation (write-side tools only) ──
    # Policy authorized the call. Reserve the estimated cost so concurrent
    # callers can't blow through the cap while this adapter runs. The
    # reservation is keyed on ``idempotency_key`` — a replay after approval
    # re-uses the same row instead of double-holding. Escalated calls
    # never reach this point, so human-approval wait times don't burn TTL.
    #
    # Readonly tools skip entirely: they never incur cost and the account
    # row doesn't need to exist for a first-time caller who only does
    # read-side queries.
    reservation = None
    if tool.side_effects != "readonly":
        estimated_cost = float(getattr(tool, "cost_estimate", 0.0) or 0.0)
        try:
            account_budget = await budget_service.get_or_create_account_budget(
                ctx.db, ctx.user.id
            )
            reservation = await budget_service.reserve(
                ctx.db,
                user_id=ctx.user.id,
                budget=account_budget,
                estimated_cost=estimated_cost,
                idempotency_key=ctx.idempotency_key,
            )
        except budget_service.BudgetExceeded as e:
            latency_ms = int((time.monotonic() - started) * 1000)
            att = await _issue_and_persist_attestation(
                ctx,
                tool_name=tool.name,
                action_type=tool.action_type,
                decision="denied",
                input_hash=input_fp,
                policy_reason=f"budget_exceeded: {e.reason}"[:500],
                ledger_entry_id=decision.ledger_entry_id,
            )
            payload = {
                "ok": False,
                "status": "denied",
                "reason": f"Budget exceeded: {e.reason}",
                "tool": tool.name,
                "scope": e.scope,
                "action": e.action,
            }
            _decorate_with_attestation(payload, att)
            if claim is not None:
                await idem.mark_failed(ctx.db, claim.row, payload)
            await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
                user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
                input=audit_args, decision="denied", outcome="error",
                latency_ms=latency_ms, error=e.reason,
                extra={
                    "gate": "budget",
                    "scope": e.scope,
                    "cap": e.cap,
                    "would_be_spend": e.amount,
                    "action_type": tool.action_type,
                    "risk": tool.risk,
                    # Budget rejection happens *after* policy authorized — record
                    # both the policy evidence and a synthetic budget-gate
                    # evidence stub so the audit row explains both gates.
                    "policy_evidence": decision.policy_evidence,
                    "budget_evidence": {
                        "schema_version": 1,
                        "matched": True,
                        "matched_by": "budget",
                        "rule_id": f"budget:{e.scope}",
                        "rule_name": f"Budget cap — {e.scope}",
                        "expression": (
                            f"would_be_spend > cap ({e.amount} > {e.cap})"
                        ),
                        "decision": "denied",
                        "decision_reason": e.reason,
                        "inspected_inputs": {
                            "scope": e.scope,
                            "cap": e.cap,
                            "amount": e.amount,
                        },
                    },
                    **_attestation_extras(att),
                },
            ))
            await ctx.db.commit()
            return payload

    # ── 6. Execute adapter ──
    # Stash the call-context source on the user so handlers (specifically
    # _check_action_handler, which routes through governance_engine again
    # for the user-supplied inner action) can pass the right
    # source_platform when they re-evaluate. Without this, a check_action
    # invoked via /api/v1/check-action (ctx.source="sdk") writes a ledger
    # row tagged source_platform="mcp" because the handler used to
    # hard-code that string. Verifiable proxy: AccountabilityLedger row
    # source matches the JWT's source claim. We use object.__setattr__ so
    # the User SQLAlchemy model accepts the synthetic attribute.
    object.__setattr__(ctx.user, "_stryda_source", ctx.source or "mcp")
    try:
        result = await tool.handler(ctx.user, args, ctx.db, tool.adapter)
    except AdapterError as e:
        latency_ms = int((time.monotonic() - started) * 1000)
        if reservation is not None:
            # Adapter failed — free the hold so a retry (same key) can
            # claim fresh cap instead of double-counting the estimate.
            await _safe_release(ctx.db, reservation.id)
        att = await _issue_and_persist_attestation(
            ctx,
            tool_name=tool.name,
            action_type=tool.action_type,
            decision="authorized",
            input_hash=input_fp,
            policy_reason=f"adapter_error: {e.code}",
            ledger_entry_id=decision.ledger_entry_id,
        )
        payload = {
            "ok": False,
            "status": "error",
            "reason": str(e),
            "code": e.code,
            "tool": tool.name,
        }
        _decorate_with_attestation(payload, att)
        if claim is not None:
            await idem.mark_failed(ctx.db, claim.row, payload)
        await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
            user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
            input=audit_args, decision="authorized", outcome="error",
            latency_ms=latency_ms, error=str(e),
            extra={
                "adapter_code": e.code,
                "action_type": tool.action_type,
                "policy_evidence": decision.policy_evidence,
                **_attestation_extras(att),
            },
        ))
        await ctx.db.commit()
        return payload
    except Exception as e:  # noqa: BLE001 — we want the audit row
        latency_ms = int((time.monotonic() - started) * 1000)
        logger.exception("MCP tool %s raised", tool.name)
        if reservation is not None:
            await _safe_release(ctx.db, reservation.id)
        att = await _issue_and_persist_attestation(
            ctx,
            tool_name=tool.name,
            action_type=tool.action_type,
            decision="authorized",
            input_hash=input_fp,
            policy_reason="adapter_exception",
            ledger_entry_id=decision.ledger_entry_id,
        )
        payload = {
            "ok": False,
            "status": "error",
            "reason": f"Tool execution failed: {e}",
            "tool": tool.name,
        }
        _decorate_with_attestation(payload, att)
        if claim is not None:
            await idem.mark_failed(ctx.db, claim.row, payload)
        await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
            user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
            input=audit_args, decision="authorized", outcome="error",
            latency_ms=latency_ms, error=str(e),
            extra={
                "action_type": tool.action_type,
                "policy_evidence": decision.policy_evidence,
                **_attestation_extras(att),
            },
        ))
        await ctx.db.commit()
        raise ToolCallError(-32000, f"Tool execution failed: {e}")

    # ── 7. Audit success + settle reservation ──
    latency_ms = int((time.monotonic() - started) * 1000)
    cost = float(result.get("_cost_usd") or 0.0)
    provider_ref = str(result.get("_provider_ref") or "")
    # Strip our internal markers from the payload we hand back to the MCP
    # client — they're audit metadata, not tool output.
    clean = {k: v for k, v in result.items() if not k.startswith("_")}

    if reservation is not None:
        await _safe_settle(ctx.db, reservation.id, cost)

    # ── PLAN #5: atomic post-adapter writes ──
    #
    # The success path is the only path that returns ``ok=true``. Every
    # downstream consumer (compliance export, replay tool, dashboard)
    # treats ``ok=true`` as an implicit promise that the audit row +
    # attestation row + idempotency state are ALL durable in the DB by
    # the time the response is sent. Without atomicity, this promise was
    # honored on the happy path but quietly broken on the
    # audit-write-fails or attestation-persist-fails paths — exactly the
    # gap the 2026-04-25 forensics flagged.
    #
    # The fix: use strict-mode attestation persistence + atomic audit
    # write. If either fails, raise, downgrade the response to
    # ``status="commit_failed"`` (carrying the persisted ledger_entry_id
    # so the caller can re-fetch a fresh attestation), and let the
    # request transaction roll back the idempotency mutation.
    #
    # The ledger row stays durable — it committed earlier in
    # ``governance_engine._finalize`` and is the authoritative record of
    # the decision. The attestation is just a portable receipt; the
    # re-issue endpoint can mint a fresh one against the same row.
    try:
        att = await _issue_and_persist_attestation(
            ctx,
            tool_name=tool.name,
            action_type=tool.action_type,
            decision="authorized",
            input_hash=input_fp,
            policy_reason=decision.reason or "",
            ledger_entry_id=decision.ledger_entry_id,
            strict=True,
        )
        await audit_mod.record_atomic(ctx.db, audit_mod.ToolCallRecord(
            user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
            input=audit_args, decision="authorized", outcome="success",
            latency_ms=latency_ms, provider_ref=provider_ref, cost_usd=cost,
            extra={
                "action_type": tool.action_type,
                "risk": tool.risk,
                "policy_evidence": decision.policy_evidence,
                **_attestation_extras(att),
            },
        ))
    except (AttestationPersistError, audit_mod.AuditAtomicWriteError) as exc:
        logger.error(
            "Success-path commit aborted (ledger_entry=%s): %s",
            decision.ledger_entry_id, exc,
        )
        # Roll back the in-memory idempotency + attestation staging so
        # the request transaction is clean. Settle is already committed
        # (budget_service.settle commits independently); ledger row is
        # already committed (governance_engine._finalize). Both are
        # intentional: the decision IS recorded, only the audit/attest
        # row didn't make it. The caller can recover via the re-issue
        # endpoint with the ledger_entry_id we hand back.
        try:
            await ctx.db.rollback()
        except Exception:  # noqa: BLE001 — rollback failure is a hard problem; log + continue
            logger.exception(
                "Failed to roll back request session after commit_failed; downstream state may be partial"
            )
        commit_failed_payload = {
            "ok": False,
            "status": "commit_failed",
            "reason": (
                "Decision was recorded but the audit/attestation write failed. "
                "Re-fetch the attestation via the ledger entry id."
            ),
            "tool": tool.name,
            "ledger_entry_id": decision.ledger_entry_id,
            "latency_ms": latency_ms,
        }
        # Idempotency row was claimed earlier; mark it failed so a retry
        # with the same key gets a clean re-execution rather than
        # replaying this commit_failed payload forever. We use a fresh
        # session for this — the request session was just rolled back.
        if claim is not None:
            try:
                from database import async_session as _async_session
                async with _async_session() as _recovery_session:
                    from models import IdempotentExecution as _IE
                    _row = (await _recovery_session.execute(
                        select(_IE).where(_IE.id == claim.row.id)
                    )).scalar_one_or_none()
                    if _row is not None:
                        _row.status = "failed"
                        _row.result_json = commit_failed_payload
                        await _recovery_session.commit()
            except Exception:  # noqa: BLE001 — last-resort
                logger.exception(
                    "Failed to mark idempotency row failed after commit_failed"
                )
        return commit_failed_payload

    final_payload = {
        "ok": True,
        "status": "success",
        "tool": tool.name,
        "result": clean,
        "latency_ms": latency_ms,
    }
    _decorate_with_attestation(final_payload, att)
    if claim is not None:
        await idem.mark_succeeded(ctx.db, claim.row, final_payload)
    await ctx.db.commit()

    return final_payload


async def _safe_release(db: AsyncSession, reservation_id: str) -> None:
    """Best-effort reservation release on adapter failure.

    A failure to release is logged but never re-raised — the reservation
    will time out on its TTL and the sweeper will clean it up, so the
    only consequence is a brief apparent over-hold. The caller's real
    error (AdapterError / Exception) must propagate unchanged.
    """
    try:
        await budget_service.release(db, reservation_id)
    except Exception:
        logger.exception("Failed to release budget reservation %s", reservation_id)


async def _safe_settle(db: AsyncSession, reservation_id: str, actual_cost: float) -> None:
    """Best-effort reservation settle on adapter success.

    Same reasoning as :func:`_safe_release` — the adapter already did
    its work; a bookkeeping hiccup should not shadow the successful
    result payload we're about to return. The sweeper reconciles.
    """
    try:
        await budget_service.settle(db, reservation_id, actual_cost)
    except Exception:
        logger.exception("Failed to settle budget reservation %s", reservation_id)


async def _attach_execution_state(
    db: AsyncSession, escalation_id: Optional[str], spec: dict
) -> None:
    """Persist the original call spec on the escalation so approval can
    faithfully re-run the pipeline. Best-effort — if the escalation row is
    not findable, log and skip; the idempotency row still carries the
    parked-approval status, so the caller will see a consistent replay."""
    if not escalation_id:
        return
    try:
        result = await db.execute(
            select(Escalation).where(Escalation.id == escalation_id)
        )
        escalation = result.scalar_one_or_none()
        if escalation is None:
            logger.warning(
                "Escalation %s not found when attaching execution_state", escalation_id
            )
            return
        escalation.execution_state = spec
    except Exception:  # noqa: BLE001
        logger.exception("Failed to attach execution_state to escalation %s", escalation_id)
