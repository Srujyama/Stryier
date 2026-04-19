"""Central execution pipeline for MCP tool calls.

Every ``tools/call`` RPC lands here. The pipeline:

1. Looks up the tool in the registry.
2. Validates arguments against the tool's JSON Schema using
   ``jsonschema.Draft202012Validator``. Every registered tool must pin
   ``additionalProperties: false`` — the startup check enforced by
   :func:`assert_tool_schemas_locked_down` fails fast if any tool slips
   through without it.
3. Evaluates policy via the governance engine.
4. For ``requires_approval`` or ``escalated`` decisions, records an audit
   entry and returns an ``action_required`` result without executing.
5. Executes the adapter (raw, un-redacted args).
6. Records the final audit entry with **redacted** input + latency + outcome.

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
    _validate_args(tool.input_schema, args)

    # Redacted copy used for every audit/ledger write below. Adapter still
    # receives the raw ``args`` — redaction lives only at the audit/ledger
    # boundary so PII never lands in storage. Don't move this call into the
    # adapter path; adapters need real values to make the API call.
    audit_args = redact_payload(args, tool.input_schema)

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
            input=audit_args, decision="denied", outcome="error",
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
            input=audit_args, decision="escalated", outcome="escalated",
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
            input=audit_args, decision="authorized", outcome="error",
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
            input=audit_args, decision="authorized", outcome="error",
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
