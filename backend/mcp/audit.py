"""Structured audit logging for MCP tool calls.

Every call — authorized, escalated, denied, or errored — emits one AuditLog
row with a consistent shape so analytics, exports, and the ``/audit`` UI can
render them uniformly. This is orthogonal to the governance engine's own
``AccountabilityLedger`` write: that captures *policy* decisions, while this
captures the *tool call* lifecycle end-to-end (input → decision → outcome →
latency).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any, Optional

from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)


@dataclass
class ToolCallRecord:
    user_id: str
    client_id: str              # which MCP client (e.g. Claude Desktop bearer) made the call
    tool_name: str
    input: dict
    decision: str               # "authorized" | "escalated" | "denied"
    outcome: str                # "success" | "error" | "escalated"
    latency_ms: int
    error: Optional[str] = None
    provider_ref: str = ""
    cost_usd: float = 0.0
    extra: dict = field(default_factory=dict)


async def record(db: AsyncSession, rec: ToolCallRecord) -> None:
    """Persist a tool-call audit entry. Best-effort — never raises."""
    # Import lazily so audit has no import cycle with mcp_server → mcp.*.
    from routes_audit import log_audit

    details: dict[str, Any] = {
        "client_id": rec.client_id,
        "tool": rec.tool_name,
        "input": rec.input,
        "decision": rec.decision,
        "outcome": rec.outcome,
        "latency_ms": rec.latency_ms,
        "cost_usd": rec.cost_usd,
        "provider_ref": rec.provider_ref,
    }
    if rec.error:
        details["error"] = rec.error[:1000]
    if rec.extra:
        # Avoid clobbering core keys.
        for k, v in rec.extra.items():
            details.setdefault(k, v)

    try:
        await log_audit(
            db=db,
            user_id=rec.user_id,
            action=f"mcp_tool_call:{rec.decision}",
            resource_type="mcp_tool",
            resource_id=rec.tool_name,
            resource_name=rec.tool_name,
            details=details,
        )
    except Exception as e:  # noqa: BLE001 — audit is best-effort
        logger.warning("MCP audit write failed for %s: %s", rec.tool_name, e)

    # Always emit a structured log line even if the DB write failed so there
    # is still a trail in CloudWatch / the in-memory log buffer.
    logger.info(
        "mcp_tool_call tool=%s user=%s client=%s decision=%s outcome=%s latency_ms=%d cost=%.4f",
        rec.tool_name, rec.user_id, rec.client_id, rec.decision,
        rec.outcome, rec.latency_ms, rec.cost_usd,
    )
