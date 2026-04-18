"""Central execution pipeline for MCP tool calls.

Every ``tools/call`` RPC lands here. The pipeline:

1. Looks up the tool in the registry.
2. Validates arguments against the tool's JSON Schema (best-effort — missing
   ``jsonschema`` dep falls back to shape checks the tool schema already
   expresses via ``required`` keys).
3. Evaluates policy via the governance engine.
4. For ``requires_approval`` or ``escalated`` decisions, records an audit
   entry and returns an ``action_required`` result without executing.
5. Executes the adapter.
6. Records the final audit entry with latency + outcome.

The pipeline is the **only** caller of ``adapter.execute()``. Tools MUST NOT
bypass it. That guarantee is what lets us claim centralized governance.
"""

from __future__ import annotations

import logging
import time
from dataclasses import dataclass
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from models import User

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

    # ── 2. Policy ──
    decision = await policy_mod.evaluate(
        user=ctx.user,
        tool_name=tool.name,
        action_type=tool.action_type,
        args=args,
        db=ctx.db,
        requires_approval=tool.requires_approval,
        source=ctx.source,
        client_id=ctx.client_id,
    )

    if decision.result == "denied":
        latency_ms = int((time.monotonic() - started) * 1000)
        await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
            user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
            input=args, decision="denied", outcome="error",
            latency_ms=latency_ms, error=decision.reason,
            extra={"action_type": tool.action_type, "risk": tool.risk},
        ))
        await ctx.db.commit()
        return {
            "ok": False,
            "status": "denied",
            "reason": decision.reason or "Policy denied this action.",
            "tool": tool.name,
        }

    if decision.result == "escalated":
        latency_ms = int((time.monotonic() - started) * 1000)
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
        return {
            "ok": False,
            "status": "action_required",
            "reason": decision.reason or "Approval required before this action can run.",
            "escalation_id": decision.escalation_id,
            "tool": tool.name,
        }

    # ── 3. Execute adapter ──
    try:
        result = await tool.handler(ctx.user, args, ctx.db, tool.adapter)
    except AdapterError as e:
        latency_ms = int((time.monotonic() - started) * 1000)
        await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
            user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
            input=args, decision="authorized", outcome="error",
            latency_ms=latency_ms, error=str(e),
            extra={"adapter_code": e.code, "action_type": tool.action_type},
        ))
        await ctx.db.commit()
        return {
            "ok": False,
            "status": "error",
            "reason": str(e),
            "code": e.code,
            "tool": tool.name,
        }
    except Exception as e:  # noqa: BLE001 — we want the audit row
        latency_ms = int((time.monotonic() - started) * 1000)
        logger.exception("MCP tool %s raised", tool.name)
        await audit_mod.record(ctx.db, audit_mod.ToolCallRecord(
            user_id=ctx.user.id, client_id=ctx.client_id, tool_name=tool.name,
            input=args, decision="authorized", outcome="error",
            latency_ms=latency_ms, error=str(e),
            extra={"action_type": tool.action_type},
        ))
        await ctx.db.commit()
        raise ToolCallError(-32000, f"Tool execution failed: {e}")

    # ── 4. Audit success ──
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
    await ctx.db.commit()

    return {
        "ok": True,
        "status": "success",
        "tool": tool.name,
        "result": clean,
        "latency_ms": latency_ms,
    }
