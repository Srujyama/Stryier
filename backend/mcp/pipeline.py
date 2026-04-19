"""Central execution pipeline for MCP tool calls.

Every ``tools/call`` RPC lands here. The pipeline:

1. Looks up the tool in the registry.
2. Validates arguments against the tool's JSON Schema (best-effort — missing
   ``jsonschema`` dep falls back to shape checks the tool schema already
   expresses via ``required`` keys).
3. For write-side tools, claims an :class:`IdempotentExecution` slot keyed
   by ``(user_id, idempotency_key)``. Replays return the stored outcome
   instead of re-executing.
4. Evaluates policy via the governance engine.
5. For ``requires_approval`` or ``escalated`` decisions, parks the
   idempotency row as ``pending_approval``, stashes the full call spec on
   the :class:`Escalation` row for later replay, records an audit entry,
   and returns ``action_required`` without executing.
6. Executes the adapter.
7. Records the final audit entry with latency + outcome and stores the
   result on the idempotency row so future retries with the same key replay
   instead of executing.

The pipeline is the **only** caller of ``adapter.execute()``. Tools MUST NOT
bypass it. That guarantee is what lets us claim centralized governance.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass, field
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import Escalation, User

import idempotency as idem

from . import audit as audit_mod
from . import policy as policy_mod
from . import registry as registry_mod
from .adapters.base import AdapterError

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


# ── JSON-Schema-lite validation ─────────────────────────────────────────────


def _basic_validate(schema: dict, args: dict) -> None:
    """Minimal validator: check ``required`` keys, type hints on scalars, and
    ``enum``. Good enough to catch the common client bugs without pulling in
    ``jsonschema`` at import time.
    """
    if not isinstance(args, dict):
        raise ToolCallError(-32602, "Tool arguments must be an object")

    props = (schema or {}).get("properties") or {}
    required = (schema or {}).get("required") or []
    for k in required:
        if k not in args:
            raise ToolCallError(-32602, f"Missing required parameter: {k}")

    for key, value in args.items():
        spec = props.get(key)
        if not isinstance(spec, dict):
            continue
        expected = spec.get("type")
        if expected and not _matches_type(value, expected):
            raise ToolCallError(
                -32602, f"Parameter '{key}' must be of type '{expected}'"
            )
        enum = spec.get("enum")
        if enum and value not in enum:
            raise ToolCallError(
                -32602, f"Parameter '{key}' must be one of {enum}"
            )


def _matches_type(value: Any, expected: str) -> bool:
    mapping = {
        "string": str,
        "integer": int,
        "number": (int, float),
        "boolean": bool,
        "array": list,
        "object": dict,
    }
    py = mapping.get(expected)
    if py is None:
        return True
    # Booleans are ints in Python; reject that case explicitly for "integer".
    if expected == "integer" and isinstance(value, bool):
        return False
    if expected == "number" and isinstance(value, bool):
        return False
    return isinstance(value, py)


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

    # ── 1. Validate input ──
    _basic_validate(tool.input_schema, args)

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
        await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
            user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
            input=args, decision="denied", outcome="error",
            latency_ms=latency_ms, error=decision.reason,
            extra={"action_type": tool.action_type, "risk": tool.risk},
        ))
        payload = {
            "ok": False,
            "status": "denied",
            "reason": decision.reason or "Policy denied this action.",
            "tool": tool.name,
        }
        if claim is not None:
            await idem.mark_failed(ctx.db, claim.row, payload)
        await ctx.db.commit()
        return payload

    if decision.result == "escalated":
        latency_ms = int((time.monotonic() - started) * 1000)
        # Stash the full call spec on the escalation row so the approval
        # route can re-enter the pipeline with the exact original arguments.
        # ``args`` may carry sensitive fields — redaction is S4's concern; we
        # store as-is today so the resume is faithful, and let the ledger
        # side of the audit pick up redacted copies.
        spec = {
            "tool_name": tool.name,
            "args": args,
            "idempotency_key": ctx.idempotency_key,
            "client_id": ctx.client_id,
            "source": ctx.source,
            "meta": dict(ctx.meta or {}),
        }
        await _attach_execution_state(ctx.db, decision.escalation_id, spec)

        payload = {
            "ok": False,
            "status": "action_required",
            "reason": decision.reason or "Approval required before this action can run.",
            "escalation_id": decision.escalation_id,
            "tool": tool.name,
        }
        if claim is not None:
            await idem.park_for_approval(
                ctx.db,
                claim.row,
                escalation_id=decision.escalation_id or "",
                payload=payload,
            )
        await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
            user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
            input=args, decision="escalated", outcome="escalated",
            latency_ms=latency_ms,
            extra={
                "escalation_id": decision.escalation_id,
                "action_type": tool.action_type,
                "risk": tool.risk,
            },
        ))
        await ctx.db.commit()
        return payload

    # ── 5. Execute adapter ──
    try:
        result = await tool.handler(ctx.user, args, ctx.db, tool.adapter)
    except AdapterError as e:
        latency_ms = int((time.monotonic() - started) * 1000)
        payload = {
            "ok": False,
            "status": "error",
            "reason": str(e),
            "code": e.code,
            "tool": tool.name,
        }
        if claim is not None:
            await idem.mark_failed(ctx.db, claim.row, payload)
        await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
            user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
            input=args, decision="authorized", outcome="error",
            latency_ms=latency_ms, error=str(e),
            extra={"adapter_code": e.code, "action_type": tool.action_type},
        ))
        await ctx.db.commit()
        return payload
    except Exception as e:  # noqa: BLE001 — we want the audit row
        latency_ms = int((time.monotonic() - started) * 1000)
        logger.exception("MCP tool %s raised", tool.name)
        payload = {
            "ok": False,
            "status": "error",
            "reason": f"Tool execution failed: {e}",
            "tool": tool.name,
        }
        if claim is not None:
            await idem.mark_failed(ctx.db, claim.row, payload)
        await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
            user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
            input=args, decision="authorized", outcome="error",
            latency_ms=latency_ms, error=str(e),
            extra={"action_type": tool.action_type},
        ))
        await ctx.db.commit()
        raise ToolCallError(-32000, f"Tool execution failed: {e}")

    # ── 6. Audit success ──
    latency_ms = int((time.monotonic() - started) * 1000)
    cost = float(result.get("_cost_usd") or 0.0)
    provider_ref = str(result.get("_provider_ref") or "")
    # Strip our internal markers from the payload we hand back to the MCP
    # client — they're audit metadata, not tool output.
    clean = {k: v for k, v in result.items() if not k.startswith("_")}

    await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
        user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
        input=args, decision="authorized", outcome="success",
        latency_ms=latency_ms, provider_ref=provider_ref, cost_usd=cost,
        extra={"action_type": tool.action_type, "risk": tool.risk},
    ))

    final_payload = {
        "ok": True,
        "status": "success",
        "tool": tool.name,
        "result": clean,
        "latency_ms": latency_ms,
    }
    if claim is not None:
        await idem.mark_succeeded(ctx.db, claim.row, final_payload)
    await ctx.db.commit()

    return final_payload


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
