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

import asyncio
import hashlib
import json
import logging
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import select, desc
from sqlalchemy.ext.asyncio import AsyncSession

from models import AuditLog, Escalation, User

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


# ── Approval fingerprint (FinanceBot persona ask, 2026-04-23) ──
#
# The idempotency replay returns ``allow`` once a human has approved
# the escalation behind a prior ``escalate`` decision. Without a
# narrower binding, that ``allow`` laundered approval for any future
# args — the agent could reuse the idempotency key with a larger
# refund, different customer, etc. and silently receive the approved
# attestation.
#
# Fingerprint fix: at decision time we also compute a SHA-256 over
# only the *sensitive* subset of args (per-action-type taxonomy
# below). On replay we re-compute over the new args' sensitive
# subset; a mismatch flips the replay to ``escalate`` with reason
# ``approval_scope_violation`` instead of returning the prior allow.
# Non-sensitive fields (timestamps, request_ids, retry counters) are
# ignored so legitimate retries still replay cleanly.
#
# Keys are action_type strings matched case-insensitively by exact
# equality. Tool authors with a namespaced action_type the default
# taxonomy doesn't know about get a safe fallback: ALL top-level
# string/number fields are treated as sensitive. That's conservative
# — a stricter default would miss legit replays; a looser default
# would re-introduce the bug.
_SENSITIVE_FIELDS_BY_ACTION: dict[str, tuple[str, ...]] = {
    "payment_refund": ("order_id", "customer_id", "amount_usd", "amount_cents", "currency"),
    "payment_create": ("order_id", "customer_id", "amount_usd", "amount_cents", "currency"),
    "payment_transfer": ("source_account", "destination_account", "amount_usd", "amount_cents", "currency"),
    "payments.refund": ("order_id", "customer_id", "amount_usd", "amount_cents", "currency"),
    "payments.create": ("order_id", "customer_id", "amount_usd", "amount_cents", "currency"),
    "payments.transfer": ("source_account", "destination_account", "amount_usd", "amount_cents", "currency"),
    "email_send": ("to", "subject"),
    "crm_write": ("record_id", "entity_type"),
    "crm_delete": ("record_id", "entity_type"),
    "delete_account": ("account_id",),
    "delete_record": ("record_id", "table"),
    "database.drop_table": ("table", "schema"),
    "storage.revoke_key": ("key_id", "principal"),
}


def _sensitive_fingerprint(action_type: str, args: Any) -> str:
    """SHA-256 of the canonical-JSON projection of ``args`` restricted
    to the action_type's sensitive-fields list. Returns an empty-dict
    hash when args is empty or missing — every call produces a stable
    string for ledger / replay comparison.
    """
    fields = _SENSITIVE_FIELDS_BY_ACTION.get(action_type.lower())
    if not isinstance(args, dict):
        projected: dict = {}
    elif fields is None:
        # Unknown action_type — conservative fallback. Include every
        # top-level scalar value so we don't accidentally replay allow
        # after the important args changed.
        projected = {
            k: v
            for k, v in args.items()
            if isinstance(v, (str, int, float, bool)) or v is None
        }
    else:
        projected = {k: args[k] for k in fields if k in args}
    try:
        canonical = json.dumps(projected, sort_keys=True, separators=(",", ":"), default=str)
    except Exception:  # noqa: BLE001 — never fail the call over digesting
        canonical = str(projected)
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
    db: Optional[AsyncSession] = None,
) -> Optional[str]:
    """Append an ``action_decided`` / ``action_recorded`` audit row.

    F21: when called from inside the check_action handler's advisory-
    lock window, callers MUST pass the same ``db`` session that holds
    the lock — otherwise the audit-row write commits via a separate
    session that races with the next requester's prior-row scan.

    When ``db`` is None we fall back to a dedicated session — used by
    the record_outcome path which doesn't share the check_action lock.

    Returns the new row's id when the insert succeeds so callers can
    surface it as ``ledger_entry_id`` to the agent.
    """
    try:
        from routes_audit import log_audit

        if db is not None:
            # Same-session path (F21): the caller's transaction owns
            # the advisory lock; we write inside it so the row becomes
            # visible to the next lock acquirer in the right order.
            row = await log_audit(
                db=db,
                user_id=user_id,
                action=action,
                resource_type="mcp_action",
                resource_id=resource_id,
                resource_name=resource_name[:255],
                details=details,
            )
            await db.flush()  # makes the row visible inside the txn
            return getattr(row, "id", None) if row is not None else None

        # Dedicated-session fallback (legacy callers, record_outcome)
        from database import async_session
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
                return getattr(row, "id", None) if row is not None else None
            except Exception:
                await session.rollback()
                raise
    except Exception:  # noqa: BLE001 — governance audit failure logged, not raised
        logger.exception("Failed to write governance audit row %s:%s", action, resource_id)
        return None


async def _persist_inner_attestation(
    db: AsyncSession,
    attestation: attestations_mod.Attestation,
    *,
    user_id: str,
    tool_name: str,
    action_type: str,
    decision: str,
    ledger_entry_id: Optional[str],
) -> None:
    """Persist the inner attestation issued from inside a check_action call.

    The check_action meta-tool signs an EdDSA JWT and returns it to the
    SDK caller in the response payload. Pre-2026-04-25, that JWT was
    never written to ``AttestationRecord`` — only the OUTER pipeline-
    level attestation (issued for the meta-tool itself, with empty
    ledger_entry_id) was persisted. Compliance exports were therefore
    missing the rows that bind to the actual governance decisions.

    This helper runs after every ``issue_attestation`` call site in
    check_action so the inner JWT lands in the DB with its real
    ledger_entry_id. We use ``strict=False`` because the response is
    already committed by the outer pipeline by the time this runs;
    the persistence is best-effort and a missing row downgrades to a
    compliance note rather than failing the SDK call. The Phase 2 #5
    re-issue endpoint can backfill on demand if the persistence ever
    misses.

    Lazy-imported because ``mcp.pipeline`` itself imports the tools
    registry at module-load time, which would create a cycle if we
    pulled the helper in at the top of this file.
    """
    try:
        from ..pipeline import _persist_attestation_on_ctx
        await _persist_attestation_on_ctx(
            db,
            attestation,
            user_id=user_id,
            tool_name=tool_name,
            action_type=action_type,
            decision=decision,
            ledger_entry_id=ledger_entry_id,
            strict=False,
        )
    except Exception:  # noqa: BLE001 — best-effort, never fails the meta-tool
        logger.debug(
            "Inner attestation persistence skipped for %s",
            attestation.jti,
            exc_info=True,
        )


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
            "description": "USD cost estimate used by budget policies. Alias of cost_estimate.",
        },
        # F14: api-reference.astro and the SDK clients send `cost_estimate`
        # (no _usd suffix), `agent_id`, `model`, and `tokens`. We accept
        # them all in the schema so well-behaved SDK clients don't 400 on
        # additionalProperties. The handler maps `cost_estimate` →
        # `cost_estimate_usd` and records the rest on the receipt.
        "cost_estimate": {
            "type": "number",
            "minimum": 0,
            "maximum": 1_000_000,
            "description": "USD cost estimate (SDK alias of cost_estimate_usd).",
        },
        "agent_id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 64,
            "description": "Caller-supplied agent identifier; recorded on the receipt.",
        },
        "model": {
            "type": "string",
            "maxLength": 128,
            "description": "Optional model name — recorded on the receipt for audit.",
        },
        "tokens": {
            "type": "integer",
            "minimum": 0,
            "description": "Optional token count — recorded on the receipt for audit.",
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


async def _replay_prior_decision(
    db: AsyncSession,
    user_id: str,
    idempotency_key: str,
    tool_name: str,
    action_type: str,
    args_hash: str,
    sensitive_fp: str,
) -> Optional[dict]:
    """Replay a previously-decided check_action for this idempotency_key.

    Contract:
      * Same (user_id, idempotency_key, tool, action_type, sensitive_fp)
        replays the prior decision. Sensitive-fields fingerprint, not
        full args_hash, so legitimate retries where only non-sensitive
        fields (timestamps, request_ids) differ still replay cleanly.
      * A sensitive-fields mismatch on a replay of an APPROVED
        escalation returns a fresh ``escalate`` with reason
        ``approval_scope_violation`` — approval doesn't laundry the key
        for a materially different action.
      * A tool/action_type mismatch fails closed (evaluate fresh).
      * Returns ``None`` when no matching prior decision exists.
    """
    result = await db.execute(
        select(AuditLog)
        .where(
            AuditLog.user_id == user_id,
            AuditLog.action == "action_decided",
        )
        .order_by(desc(AuditLog.created_at))
        .limit(50)
    )
    for prior in result.scalars():
        details = prior.details if isinstance(prior.details, dict) else {}
        if details.get("idempotency_key") != idempotency_key:
            continue

        # Tool / action_type conflicts are always a hard mismatch — even
        # if someone approved an escalation for tool X, they did not
        # approve the same key being reused for a different tool Y.
        if details.get("tool") != tool_name or details.get("action_type") != action_type:
            logger.warning(
                "idempotency_key %s reused for a different tool/action_type; evaluating fresh",
                idempotency_key,
            )
            return None

        prior_decision = details.get("decision")
        prior_sensitive_fp = details.get("sensitive_fp")
        escalation_id = details.get("escalation_id")

        # Sensitive-fields fingerprint check. Only rows written after
        # fingerprint was introduced carry ``sensitive_fp``; older rows
        # pre-fingerprint are treated as a match to avoid a flag-day
        # break. This is safe because the worst a pre-fingerprint row
        # can do is replay its own allow — which is the old behavior.
        fp_mismatch = bool(prior_sensitive_fp) and prior_sensitive_fp != sensitive_fp

        # If the prior decision was escalate AND the escalation has since
        # been approved, promote to allow — UNLESS the caller has changed
        # a sensitive field, in which case a new approval cycle is
        # required. That's the FinanceBot persona fix: approval binds to
        # the specific action, not to the key.
        if prior_decision == "escalate" and escalation_id:
            esc_row = (await db.execute(
                select(Escalation).where(Escalation.id == escalation_id)
            )).scalar_one_or_none()
            if esc_row and esc_row.status == "approved":
                if fp_mismatch:
                    return {
                        "replayed": True,
                        "decision": "escalate",
                        "next_action": "wait_for_approval",
                        "reason": (
                            "approval_scope_violation: sensitive fields on this "
                            "check_action differ from the approved escalation. "
                            "A fresh approval is required."
                        ),
                        "policy_id": details.get("policy_id"),
                        "scope_id": details.get("scope_id"),
                        "escalation_id": None,  # force a new escalation to be created
                        "engine_ledger_entry_id": None,
                        "prior_attestation_jti": details.get("attestation_jti"),
                        "args_hash": args_hash,
                        "force_new_escalation": True,
                    }
                return {
                    "replayed": True,
                    "decision": "allow",
                    "next_action": "execute",
                    "reason": f"idempotent replay: escalation {escalation_id} approved",
                    "policy_id": details.get("policy_id"),
                    "scope_id": details.get("scope_id"),
                    "escalation_id": escalation_id,
                    "engine_ledger_entry_id": details.get("engine_ledger_entry_id"),
                    "prior_attestation_jti": details.get("attestation_jti"),
                    "args_hash": args_hash,
                }
            if esc_row and esc_row.status == "rejected":
                return {
                    "replayed": True,
                    "decision": "deny",
                    "next_action": "abort",
                    "reason": f"idempotent replay: escalation {escalation_id} rejected",
                    "policy_id": details.get("policy_id"),
                    "scope_id": details.get("scope_id"),
                    "escalation_id": escalation_id,
                    "engine_ledger_entry_id": details.get("engine_ledger_entry_id"),
                    "prior_attestation_jti": details.get("attestation_jti"),
                    "args_hash": args_hash,
                }
            # pending / expired / unknown → replay the original escalate

        # Prior decision was allow/deny OR escalate with unresolved
        # escalation. Sensitive-fields mismatch on a prior allow is a
        # violation — F18: the previous behavior was to silently
        # evaluate fresh (writing a new ledger row), defeating the
        # idempotency promise. Now we surface it as an explicit
        # idempotency_key_conflict so callers know they reused a key
        # for a materially-different action.
        if prior_decision == "allow" and fp_mismatch:
            logger.warning(
                "idempotency_key %s reused with different sensitive fields on a "
                "prior allow; returning key_conflict (F18)",
                idempotency_key,
            )
            return {
                "replayed": True,
                "decision": "deny",
                "next_action": "abort",
                "reason": (
                    f"idempotency_key_conflict: '{idempotency_key}' was previously "
                    "used with materially-different sensitive fields. Use a "
                    "fresh key for a different call."
                ),
                "policy_id": None,
                "scope_id": None,
                "escalation_id": None,
                "engine_ledger_entry_id": None,
                "prior_attestation_jti": details.get("attestation_jti"),
                "args_hash": args_hash,
                "conflict": True,
            }

        return {
            "replayed": True,
            "decision": prior_decision,
            "next_action": _next_action_for(prior_decision),
            "reason": details.get("reason") or "",
            "policy_id": details.get("policy_id"),
            "scope_id": details.get("scope_id"),
            "escalation_id": escalation_id,
            "engine_ledger_entry_id": details.get("engine_ledger_entry_id"),
            "prior_attestation_jti": details.get("attestation_jti"),
            "args_hash": args_hash,
        }
    return None


def _next_action_for(decision: Optional[str]) -> str:
    if decision == "allow":
        return "execute"
    if decision == "escalate":
        return "wait_for_approval"
    return "abort"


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
    # F14: accept cost_estimate as an alias of cost_estimate_usd. The
    # SDK and api-reference docs use the unsuffixed name; the L1 schema
    # historically required the _usd suffix. Both now work; if both are
    # supplied, prefer the unambiguous _usd form.
    cost_estimate = float(
        args.get("cost_estimate_usd")
        if args.get("cost_estimate_usd") is not None
        else (args.get("cost_estimate") or 0.0)
    )
    idempotency_key = (args.get("idempotency_key") or "").strip()

    # Synthesize the engine-visible client_id, preferring the most
    # specific identifier the caller supplied:
    #   1. user._mcp_client_id  → MCP transport (set by _resolve_bearer)
    #   2. args["agent_id"]     → SDK route (passed through pipeline_args)
    #   3. "check_action"       → fallback when neither is present
    # This is the load-bearing fix for per-agent scopes (PLAN #0012):
    # before this, every SDK call landed on the engine with
    # agent_id="mcp:check_action" regardless of which agent was calling,
    # so AuthorizationScope.agent_id binding never took effect on the
    # SDK surface. With the SDK's agent_id flowing through, the engine
    # can match a scope pinned to "billing-bot" / "sdk:billing-bot" /
    # "mcp:sdk:billing-bot" (the prefix-stripped lookup in
    # governance_engine handles all three).
    sdk_agent_id = str(args.get("agent_id") or "").strip()
    real_client_id = (
        str(getattr(user, "_mcp_client_id", "") or "")
        or sdk_agent_id
        or "check_action"
    )

    args_hash = _args_hash(inner_args)
    sensitive_fp = _sensitive_fingerprint(action_type, inner_args)

    # 2026-04-29 — Auto-derived idempotency_key.
    #
    # When a caller (Claude Desktop, Cursor, our own SDK adapters before
    # the inline-key fix shipped, raw HTTP users) doesn't supply an
    # idempotency_key, the replay path below has nothing to key on and
    # every retry of "the same agent action" creates a fresh escalation.
    # The user-visible bug: approve a draft-email escalation on the
    # Stryda dashboard, re-run the agent, and the agent escalates AGAIN
    # because the backend can't tell the two calls apart.
    #
    # Fix: when no key is supplied, derive a deterministic one from the
    # caller + the inner action. Identical (client, agent, tool,
    # action_type, args) ⇒ identical key ⇒ replay logic below promotes
    # an approved escalation to ``allow`` on the next call. The ``auto-``
    # prefix is provenance for log greps and lets us distinguish derived
    # keys from caller-supplied ones in a future migration.
    #
    # Why include real_client_id (and agent_id when present): two
    # different agents (or two different MCP clients owned by the same
    # user) deciding to draft "the same email" should not laundromat
    # one approval into another. The sensitive-fields fingerprint check
    # in _replay_prior_decision is the per-action safety net; this is
    # the per-caller boundary.
    #
    # Why we don't break compatibility: caller-supplied keys still win
    # (the `or` falls through only when the caller passed nothing).
    # Existing tests and docs continue to work unchanged.
    if not idempotency_key:
        agent_id_val = str(args.get("agent_id") or "")
        idempotency_key = "auto-" + hashlib.sha256(
            f"{real_client_id}|{agent_id_val}|{tool_name}|{action_type}|{args_hash}".encode("utf-8")
        ).hexdigest()[:32]

    # F21: Postgres advisory lock keyed on hash(user_id, idempotency_key)
    # serialises the replay+evaluate path under concurrent retries.
    # Without it, parallel callers each see "no prior row" and each
    # commit their own ledger row, defeating the dedup contract.
    # Use pg_advisory_xact_lock so it auto-releases on transaction end.
    # No-op on SQLite tests (different driver doesn't expose advisory
    # locks; the unique-constraint conflict path in idempotency.py
    # remains the second line of defense).
    if idempotency_key:
        try:
            from sqlalchemy import text as _sa_text
            # Two-int signature: (classid, objid). hash() is process-stable
            # for fixed strings inside one Python instance; we want a
            # cross-process stable digest, so use SHA-256 → 8 bytes →
            # signed int64. Truncating to int32 each side is safe under
            # advisory-lock semantics (collision = serialisation, not
            # correctness violation).
            digest = hashlib.sha256(
                f"{user.id}:{idempotency_key}".encode("utf-8")
            ).digest()
            lock_a = int.from_bytes(digest[0:4], "big", signed=True)
            lock_b = int.from_bytes(digest[4:8], "big", signed=True)
            await db.execute(
                _sa_text("SELECT pg_advisory_xact_lock(:a, :b)"),
                {"a": lock_a, "b": lock_b},
            )
        except Exception:
            # SQLite + non-Postgres drivers don't have advisory locks.
            # The replay path's prior-row scan + the unique-constraint
            # conflict in idempotency.claim are the second line of
            # defense — race is harder but not impossible without the
            # lock. Logged for visibility.
            logger.debug(
                "advisory lock not available; falling back to "
                "scan+constraint-conflict for idempotency",
                exc_info=True,
            )

    # Idempotent recheck: same (user, idempotency_key, tool, action_type,
    # sensitive-fields fingerprint) always returns the same decision —
    # and promotes escalate→allow once the escalation has been approved.
    # Without this, a well-behaved agent calling check_action after
    # approval would loop on a new escalation row every time. With
    # sensitive_fp on top of that, an agent that reuses the key with a
    # materially different action gets a fresh escalate instead of
    # replaying an approval it didn't earn (FinanceBot persona ask).
    if idempotency_key:
        replayed = await _replay_prior_decision(
            db,
            user_id=user.id,
            idempotency_key=idempotency_key,
            tool_name=tool_name,
            action_type=action_type,
            args_hash=args_hash,
            sensitive_fp=sensitive_fp,
        )
        if replayed is not None:
            attestation = attestations_mod.issue_attestation(
                user_id=user.id,
                tool_name=tool_name,
                action_type=action_type,
                decision=replayed["decision"],
                input_hash=args_hash,
                policy_reason=replayed["reason"] or "",
                ledger_entry_id=replayed.get("engine_ledger_entry_id"),
                escalation_id=replayed.get("escalation_id"),
                client_id=real_client_id,
            )
            # Persist the inner attestation so compliance exports
            # see the JWT bound to the engine's ledger row, not just
            # the outer meta-tool attestation with empty
            # ledger_entry_id. Best-effort — the response is already
            # produced; the re-issue endpoint can backfill misses.
            await _persist_inner_attestation(
                db,
                attestation,
                user_id=user.id,
                tool_name=tool_name,
                action_type=action_type,
                decision=replayed["decision"],
                ledger_entry_id=replayed.get("engine_ledger_entry_id"),
            )
            signed_at = datetime.fromtimestamp(
                int(attestation.claims["iat"]), tz=timezone.utc
            ).isoformat()
            expires_at = datetime.fromtimestamp(
                int(attestation.claims["exp"]), tz=timezone.utc
            ).isoformat()

            # Record an idempotent-replay audit row so the chain reflects
            # reality — don't overwrite the original decision.
            await _write_audit_row(
                user_id=user.id,
                action="action_decided",
                resource_id=attestation.jti,
                resource_name=tool_name,
                details={
                    "decision": replayed["decision"],
                    "tool": tool_name,
                    "action_type": action_type,
                    "reason": replayed["reason"],
                    "policy_id": replayed.get("policy_id"),
                    "scope_id": replayed.get("scope_id"),
                    "escalation_id": replayed.get("escalation_id"),
                    "args_hash": args_hash,
                    "sensitive_fp": sensitive_fp,
                    "cost_estimate": cost_estimate or None,
                    "attestation_jti": attestation.jti,
                    "attestation_exp": expires_at,
                    "attestation_hash": attestation.hash_sha256,
                    "attestation_kid": attestation.kid,
                    "engine_ledger_entry_id": replayed.get("engine_ledger_entry_id"),
                    "idempotency_key": idempotency_key,
                    "replayed_from_jti": replayed.get("prior_attestation_jti"),
                    "client_id": real_client_id,
                    "source": "mcp",
                },
                db=db,  # F21: same session as the advisory lock
            )

            approval_poll_url: Optional[str] = None
            if replayed["next_action"] == "wait_for_approval" and replayed.get("escalation_id"):
                approval_poll_url = f"/api/governance/escalations/{replayed['escalation_id']}"

            return {
                "decision": replayed["decision"],
                "reason": replayed["reason"],
                "policy_id": replayed.get("policy_id"),
                "scope_id": replayed.get("scope_id"),
                "escalation_id": replayed.get("escalation_id"),
                "ledger_entry_id": replayed.get("engine_ledger_entry_id") or "",
                "attestation": {
                    "jwt": attestation.jwt,
                    "jti": attestation.jti,
                    "signed_at": signed_at,
                    "expires_at": expires_at,
                    "algorithm": "EdDSA",
                    "kid": attestation.kid,
                },
                "next": {
                    "action": replayed["next_action"],
                    "approval_poll_url": approval_poll_url,
                },
                "_provider_ref": attestation.jti,
                "_cost_usd": 0.0,
            }

    # Source platform follows the call's enforcement layer so audit
    # filters (e.g. "show me all SDK denials") work. The pipeline stashes
    # this on the user before invoking the handler; default to "mcp"
    # for direct callers that bypassed the pipeline (test paths only).
    inner_source = str(getattr(user, "_stryda_source", "") or "mcp")
    decision = await policy_mod.evaluate(
        user=user,
        tool_name=tool_name,
        action_type=action_type,
        args=inner_args,
        db=db,
        requires_approval=False,
        source=inner_source,
        client_id=real_client_id,
        cost_estimate=cost_estimate,
    )

    contract_decision, next_action = _map_decision(decision.result)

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
    # Persist the inner attestation in-band — see _persist_inner_attestation
    # docstring. Without this, AttestationRecord rows for SDK-issued
    # decisions had empty ledger_entry_id and compliance exports were
    # missing the binding.
    await _persist_inner_attestation(
        db,
        attestation,
        user_id=user.id,
        tool_name=tool_name,
        action_type=action_type,
        decision=contract_decision,
        ledger_entry_id=decision.ledger_entry_id,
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
            "sensitive_fp": sensitive_fp,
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
            # Stored so a subsequent recheck with the same key can find
            # this row via _replay_prior_decision above. Empty when the
            # caller didn't pass one (idempotency is opt-in on read-only
            # check_action, mandatory only for writes via the pipeline).
            "idempotency_key": idempotency_key or None,
            "client_id": real_client_id,
            "source": "mcp",
        },
        db=db,  # F21: same session as the advisory lock
    )

    approval_poll_url: Optional[str] = None
    if next_action == "wait_for_approval" and decision.escalation_id:
        # Canonical escalation route is under governance (see routes_escalations.py).
        # Previously pointed at /api/escalations which doesn't exist — callers got
        # 404 when they polled.
        approval_poll_url = f"/api/governance/escalations/{decision.escalation_id}"

    # ── LLM advisor (advisory-only, never on the binding path) ────────
    #
    # 2026-04-30 — gives Stryda an "AI-augmented governance" signal
    # comparable to prompt-firewall vendors without putting an LLM in
    # the decision path. The deterministic decision above is final;
    # this only writes a reviewer note / risk score onto the escalation
    # / ledger row in the background. See backend/llm_advisor.py for
    # the design constraints (Stryda-pays, rate-limited, fail-silent).
    _dispatch_advisor_tasks(
        user_id=user.id,
        tool=tool_name,
        action_type=action_type,
        args=inner_args,
        decision=contract_decision,
        reason=decision.reason or "",
        escalation_id=decision.escalation_id,
        ledger_entry_id=decision.ledger_entry_id,
        scope_id=scope_id,
    )

    # Pipeline strips leading-underscore keys from the outer payload,
    # so ``_provider_ref`` / ``_cost_usd`` stay as internal audit metadata.
    return {
        "decision": contract_decision,
        "reason": decision.reason or "",
        "policy_id": policy_id,
        "scope_id": scope_id,
        "escalation_id": decision.escalation_id,
        "ledger_entry_id": decision.ledger_entry_id or "",
        # PLAN #1.5: matched-rule evidence so SDK callers (Layer 3) can
        # log/forensics-replay the decision without an extra round-trip
        # to /api/governance/ledger. Always present from this version on.
        "policy_evidence": decision.policy_evidence,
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


def _dispatch_advisor_tasks(
    *,
    user_id: str,
    tool: str,
    action_type: str,
    args: dict,
    decision: str,
    reason: str,
    escalation_id: Optional[str],
    ledger_entry_id: Optional[str],
    scope_id: Optional[str],
) -> None:
    """Fire-and-forget the LLM advisor calls.

    Two independent tasks:
      * Reviewer note — only when the deterministic decision was
        ``escalate`` AND we have an escalation_id to attach the note
        to. Always on (no per-scope flag); the cost is bounded by the
        rate-limiter in llm_advisor.py.
      * Risk score — only when the scope's cost_caps JSON includes
        ``"llm_risk_scoring": true``. We piggy-back on the existing
        cost_caps column (already a JSON blob on AuthorizationScope)
        to avoid an Alembic migration; a future column can be added
        when the feature graduates from preview. The scope row is
        fetched inside the background task to keep this dispatcher
        synchronous and side-effect-free on the binding path.

    Tasks are detached via ``asyncio.create_task``. If we're called
    outside a running event loop (synchronous test paths), we silently
    skip — the deterministic ledger row is already correct without
    the advisory signal.
    """
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return

    try:
        from llm_advisor import (
            fire_reviewer_note,
            fire_risk_score,
            is_enabled as advisor_is_enabled,
        )
    except ImportError:
        return

    if not advisor_is_enabled():
        return

    if decision == "escalate" and escalation_id:
        loop.create_task(
            fire_reviewer_note(
                user_id=user_id,
                escalation_id=escalation_id,
                tool=tool,
                action_type=action_type,
                args=args,
                decision=decision,
                reason=reason,
            )
        )

    if scope_id and ledger_entry_id:
        # Resolve the per-scope opt-in inside a small background task so
        # the binding-path code stays free of DB reads beyond what it
        # already does.
        loop.create_task(
            _maybe_fire_risk_score(
                user_id=user_id,
                scope_id=scope_id,
                ledger_entry_id=ledger_entry_id,
                tool=tool,
                action_type=action_type,
                args=args,
                decision=decision,
                reason=reason,
            )
        )


async def _maybe_fire_risk_score(
    *,
    user_id: str,
    scope_id: str,
    ledger_entry_id: str,
    tool: str,
    action_type: str,
    args: dict,
    decision: str,
    reason: str,
) -> None:
    """Read the scope's opt-in flag and fire the risk-score task if enabled."""
    try:
        from database import async_session
        from models import AuthorizationScope
        from llm_advisor import fire_risk_score
        async with async_session() as db:
            scope = (await db.execute(
                select(AuthorizationScope).where(AuthorizationScope.id == scope_id)
            )).scalar_one_or_none()
            if scope is None:
                return
            caps = scope.cost_caps if isinstance(scope.cost_caps, dict) else {}
            if not caps.get("llm_risk_scoring"):
                return
        await fire_risk_score(
            user_id=user_id,
            ledger_entry_id=ledger_entry_id,
            tool=tool,
            action_type=action_type,
            args=args,
            decision=decision,
            reason=reason,
        )
    except Exception:  # noqa: BLE001 — detached task; never propagate
        logger.exception("_maybe_fire_risk_score crashed for scope=%s", scope_id)


register(ToolDef(
    # Renamed from "stryda.check_action" 2026-04-28: Anthropic's MCP tool-name
    # pattern ^[a-zA-Z0-9_-]{1,64}$ rejects dots, so Claude Desktop refused
    # to load the server. The dotted name is preserved as an alias for
    # back-compat with internal call sites and any customer agents already
    # wired up to it.
    name="stryda_check_action",
    aliases=["stryda.check_action"],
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


# F19/F20/F22: this schema deliberately accepts both the canonical
# fields and the docs/SDK aliases. The runtime requires either an
# `idempotency_key` in the arguments (preferred path) OR via the
# JSON-RPC envelope's `_meta.idempotency_key` (legacy path; kept for
# backward-compat with existing MCP clients). Either is acceptable;
# the handler reads from arguments first then falls back to _meta.
_RECORD_OUTCOME_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    # Either attestation_jti OR check_id must be supplied, AND either
    # status OR outcome must be supplied. JSON Schema can't express
    # "one-of-pair-A" combined with "one-of-pair-B" cleanly across
    # additionalProperties:false, so the handler enforces both
    # imperatively with structured 400 errors. Leaving 'required'
    # empty here means we don't reject calls that use the docs aliases.
    "required": [],
    "properties": {
        "attestation_jti": {
            "type": "string",
            "description": (
                "The attestation.jti returned from the prior check_action call."
            ),
        },
        # F19/F22: api-reference.astro promises `check_id` as the linker
        # field. Accept it as an alias of attestation_jti.
        "check_id": {
            "type": "string",
            "description": (
                "Alias of attestation_jti — the identifier returned by "
                "the prior check_action call."
            ),
        },
        "status": {
            "type": "string",
            "enum": [
                # Canonical past-tense forms.
                "succeeded", "failed", "skipped",
                # F19: api-reference.astro promised present-tense forms.
                # Accept both so SDK clients written against either spec
                # version still work; the handler normalises to past-tense.
                "success", "failure", "cancelled",
            ],
            "description": (
                "Did the action actually happen on the agent's host? "
                "Accepts succeeded/failed/skipped (canonical) or "
                "success/failure/cancelled (SDK alias)."
            ),
        },
        # F19: SDK + docs use `outcome` for this field; keep `status` as
        # the canonical name and accept `outcome` as the alias.
        "outcome": {
            "type": "string",
            "enum": [
                "succeeded", "failed", "skipped",
                "success", "failure", "cancelled",
            ],
            "description": "Alias of status (SDK convention).",
        },
        "duration_ms": {
            "type": "integer",
            "minimum": 0,
            "maximum": 86_400_000,
            "description": "Wall-clock ms spent executing the action on the agent host.",
        },
        # SDK alias of duration_ms.
        "latency_ms": {
            "type": "integer",
            "minimum": 0,
            "maximum": 86_400_000,
            "description": "Alias of duration_ms (SDK convention).",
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
        # SDK alias of error_message.
        "error": {
            "type": "string",
            "maxLength": 2_000,
            "description": "Alias of error_message (SDK convention).",
        },
        # F20: idempotency_key is now accepted in arguments (the runtime
        # used to require it via _meta only, which contradicted the
        # published schema). Keeping _meta as a backward-compat path
        # in the handler, but new clients should pass it here.
        "idempotency_key": {
            "type": "string",
            "maxLength": 128,
            "description": (
                "Optional client-generated idempotency key for retry "
                "deduplication. Same key returns the prior recorded "
                "outcome instead of writing a second row."
            ),
        },
        # SDK passes these on record_outcome too (per api-reference); we
        # don't need them functionally because the prior decision row is
        # the source of truth, but accepting them avoids 400 on
        # well-behaved clients.
        "tool": {
            "type": "string",
            "maxLength": 200,
            "description": "Tool name (informational; resolved from prior decision).",
        },
        "action_type": {
            "type": "string",
            "pattern": "^[a-z][a-z0-9_.]{0,63}$",
            "description": "Action type (informational; resolved from prior decision).",
        },
        "agent_id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 64,
            "description": "Agent identifier (informational; recorded on the receipt).",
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
    # F19/F22: accept docs/SDK aliases. attestation_jti and check_id
    # are interchangeable; status and outcome are interchangeable;
    # the legacy past-tense enum and the docs-promised present-tense
    # enum both normalise to the past-tense form for storage.
    jti_raw = args.get("attestation_jti") or args.get("check_id")
    if not jti_raw:
        raise ValueError(
            "record_outcome requires either 'attestation_jti' or 'check_id'"
        )
    jti = str(jti_raw)

    status_raw = args.get("status") or args.get("outcome")
    if not status_raw:
        raise ValueError(
            "record_outcome requires either 'status' or 'outcome'"
        )
    # Normalise present-tense (success/failure/cancelled) to canonical
    # past-tense (succeeded/failed/skipped) for storage.
    _STATUS_ALIASES = {
        "success": "succeeded",
        "failure": "failed",
        "cancelled": "skipped",
    }
    status = _STATUS_ALIASES.get(str(status_raw), str(status_raw))

    duration_ms = args.get("duration_ms")
    if duration_ms is None:
        duration_ms = args.get("latency_ms")
    cost_usd = float(args.get("cost_usd") or 0.0)
    provider_ref = args.get("provider_ref") or ""
    error_message = (args.get("error_message") or args.get("error") or "")[:2_000]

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
    # Renamed from "stryda.record_outcome" 2026-04-28; same reason as
    # stryda_check_action above. Dotted alias preserved for back-compat.
    name="stryda_record_outcome",
    aliases=["stryda.record_outcome"],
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
