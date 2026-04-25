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

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import Escalation, User

logger = logging.getLogger(__name__)


@dataclass
class PolicyDecision:
    allow: bool
    result: str            # "authorized" | "escalated" | "denied"
    reason: str = ""
    escalation_id: Optional[str] = None
    ledger_entry_id: Optional[str] = None
    details: dict = field(default_factory=dict)
    # PLAN #1.5: matched-rule evidence as serialized by
    # ``governance_engine._serialize_policy_evidence``. None when no
    # evaluation ran (e.g. resume-marker rejected before engine call).
    policy_evidence: Optional[dict] = None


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
    resuming_from_escalation: Optional[str] = None,
) -> PolicyDecision:
    """Run policy evaluation through the governance engine.

    The MCP bearer maps 1:1 to a user. We do not yet have a per-client
    ``Agent`` row, so policy is evaluated at the user level — the agent_id
    passed to the engine is synthesised from the client_id so the ledger
    row still carries a stable identifier.

    When ``resuming_from_escalation`` is set, the pipeline is replaying an
    approved escalation. We verify the escalation is real, owned by this
    user, in ``approved`` status, and short-circuit to ``authorized``
    without re-running the governance engine — re-running would either
    re-escalate (looping forever) or, worse, re-deny on a transient policy
    change since approval. The marker is trusted only when set server-side
    by the approval route (see :func:`idempotency.mark_resuming`).
    """

    # ── Approval-replay short-circuit ──
    if resuming_from_escalation:
        ok, reason, escalation = await _validate_resume(
            db, user_id=user.id, escalation_id=resuming_from_escalation
        )
        if ok and escalation is not None:
            evidence = {
                "schema_version": 1,
                "matched": True,
                "matched_by": "approval_replay",
                "rule_id": f"escalation:{escalation.id}",
                "rule_name": "Approved escalation replay",
                "expression": "escalation.status == 'approved' AND owner_match",
                "decision": "authorized",
                "decision_reason": f"Resumed by approval {escalation.id}",
                "inspected_inputs": {
                    "escalation_id": escalation.id,
                    "decided_by": escalation.decided_by or "",
                },
                "scope_id": None,
                "scope_name": "",
            }
            return PolicyDecision(
                allow=True,
                result="authorized",
                reason=f"Resumed by approval {escalation.id}",
                escalation_id=escalation.id,
                ledger_entry_id=escalation.ledger_entry_id or None,
                details={"resumed": True, "decided_by": escalation.decided_by or ""},
                policy_evidence=evidence,
            )
        # Marker present but invalid — refuse rather than fall through to
        # normal evaluation. Falling through could escalate again, looping;
        # denying is the safe failure mode for a marker that should always
        # match a real approval.
        logger.warning(
            "Resume marker %s rejected: %s", resuming_from_escalation, reason
        )
        return PolicyDecision(
            allow=False,
            result="denied",
            reason=f"Escalation resume rejected: {reason}",
            policy_evidence={
                "schema_version": 1,
                "matched": True,
                "matched_by": "approval_replay",
                "rule_id": f"escalation:{resuming_from_escalation}",
                "rule_name": "Approved escalation replay — rejected",
                "expression": "escalation invalid or unauthorized",
                "decision": "denied",
                "decision_reason": reason,
                "inspected_inputs": {
                    "escalation_id": resuming_from_escalation,
                    "rejection_reason": reason,
                },
                "scope_id": None,
                "scope_name": "",
            },
        )

    # ── Per-user tool grant re-check (defense in depth) ──
    # The MCP dispatcher already enforces UserToolGrant before calling the
    # pipeline, but we re-check here so every non-dispatcher entry point
    # (workflow retrofits, approval-driven replays from background jobs,
    # future internal callers) is covered by the same gate. A leaked
    # bypass in one caller can no longer produce an unaudited execution.
    import tool_grants as _tool_grants
    grant_mode = await _tool_grants.get_grant_mode(db, user.id, tool_name)
    if grant_mode == "deny":
        return PolicyDecision(
            allow=False,
            result="denied",
            reason="Tool is denied for this user by user_tool_grant.",
            details={"gate": "user_tool_grant", "mode": "deny"},
            policy_evidence={
                "schema_version": 1,
                "matched": True,
                "matched_by": "user_tool_grant",
                "rule_id": f"grant:{user.id}:{tool_name}",
                "rule_name": "User tool grant — deny",
                "expression": "user_tool_grant.mode == 'deny'",
                "decision": "denied",
                "decision_reason": "Tool is denied for this user by user_tool_grant.",
                "inspected_inputs": {
                    "user_id": user.id,
                    "tool_name": tool_name,
                    "grant_mode": "deny",
                },
                "scope_id": None,
                "scope_name": "",
            },
        )
    if grant_mode == "require_approval":
        # Force escalation — the governance engine below would otherwise
        # authorize a safe tool without human review. Falling through to
        # requires_approval flag is not enough because a user-level grant
        # overrides the tool's own risk classification.
        requires_approval = True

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
        details={
            k: v for k, v in decision.items()
            if k not in {"result", "reason", "escalation_id", "ledger_entry_id", "policy_evidence"}
        },
        policy_evidence=decision.get("policy_evidence"),
    )


async def _validate_resume(
    db: AsyncSession, *, user_id: str, escalation_id: str
) -> tuple[bool, str, Optional[Escalation]]:
    """Confirm the escalation exists, is owned by this user, and is approved.

    Returns ``(ok, reason, escalation_or_none)``. Used by :func:`evaluate`
    when the pipeline carries a server-set resume marker.
    """
    result = await db.execute(
        select(Escalation).where(Escalation.id == escalation_id)
    )
    escalation = result.scalar_one_or_none()
    if escalation is None:
        return False, "escalation not found", None
    if escalation.user_id != user_id:
        return False, "escalation belongs to a different user", None
    if escalation.status != "approved":
        return False, f"escalation status is {escalation.status!r}", escalation
    return True, "", escalation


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
