"""Policy evaluation for MCP tool calls.

We already have a battle-tested governance engine in
``backend/governance_engine.py`` — it implements scope matching, cost caps,
hard rules, and escalation creation. Re-implementing that here would just
create drift. This module is a thin adapter that:

1. Packages the MCP tool invocation into the shape ``evaluate_action()``
   expects.
2. Returns a ``PolicyDecision`` dataclass the pipeline consumes.
3. Short-circuits when the tool is flagged ``requires_approval=True`` in the
   registry — those always escalate regardless of scope.

Tools that are hard-wired to require approval (e.g. ``payments.create_refund``)
will still route through the governance engine so the accountability ledger
captures the decision, but we force the outcome to "escalated".
"""

from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Optional

from sqlalchemy.ext.asyncio import AsyncSession

from models import User

logger = logging.getLogger(__name__)


@dataclass
class PolicyDecision:
    allow: bool
    result: str            # "authorized" | "escalated" | "denied"
    reason: str = ""
    escalation_id: Optional[str] = None
    ledger_entry_id: Optional[str] = None
    details: dict = field(default_factory=dict)


async def evaluate(
    *,
    user: User,
    tool_name: str,
    action_type: str,
    args: dict,
    db: AsyncSession,
    requires_approval: bool = False,
    source: str = "mcp",
    client_id: str = "",
    cost_estimate: float = 0.0,
) -> PolicyDecision:
    """Run policy evaluation through the governance engine.

    The MCP bearer maps 1:1 to a user. We do not yet have a per-client
    ``Agent`` row, so policy is evaluated at the user level — the agent_id
    passed to the engine is synthesised from the client_id so the ledger
    row still carries a stable identifier.
    """

    # Lazy import — governance_engine pulls heavy deps and is only needed on
    # the hot path for authenticated tool calls.
    from governance_engine import evaluate_action

    synthetic_agent_id = f"mcp:{client_id or tool_name}"

    decision = await evaluate_action(
        agent_id=synthetic_agent_id,
        action_type=action_type,
        action_detail={
            "tool": tool_name,
            "source": source,
            "args": _redact(args),
        },
        cost_estimate=cost_estimate,
        user_id=user.id,
        db=db,
        source_platform=source,
    )

    # Registry-flagged "always needs approval" overrides anything softer.
    # We preserve the ledger entry the engine just wrote; the pipeline will
    # add its own audit log on top.
    result = decision.get("result", "denied")
    if requires_approval and result == "authorized":
        result = "escalated"
        decision["reason"] = decision.get("reason") or "Tool requires explicit approval."

    return PolicyDecision(
        allow=result == "authorized",
        result=result,
        reason=decision.get("reason", ""),
        escalation_id=decision.get("escalation_id"),
        ledger_entry_id=decision.get("ledger_entry_id"),
        details={k: v for k, v in decision.items() if k not in {"result", "reason", "escalation_id", "ledger_entry_id"}},
    )


def _redact(args: dict) -> dict:
    """Strip obvious secrets before they reach the ledger. The governance
    engine hashes the detail blob for integrity, so we want the hash to be
    stable across runs with identical semantic payloads but redacted secrets.
    """
    redacted: dict = {}
    for k, v in (args or {}).items():
        lk = k.lower()
        if any(s in lk for s in ("token", "secret", "password", "authorization")):
            redacted[k] = "[REDACTED]"
            continue
        if isinstance(v, str) and len(v) > 2000:
            redacted[k] = v[:2000] + "…"
        else:
            redacted[k] = v
    return redacted
