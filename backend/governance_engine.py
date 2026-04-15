"""Governance Engine — evaluates every AI agent action against authorization scopes.

This is the core decision engine for Stryda. It receives action requests from
external tools (Zapier, Make, n8n) via webhook, evaluates them against
authorization scopes, checks cost caps, logs to the accountability ledger,
and returns AUTHORIZED / ESCALATED / DENIED.

Target: sub-100ms for the authorization check path.
"""

import hashlib
import json
import logging
import time
import fnmatch
from datetime import datetime, timezone, timedelta
from typing import Optional

from sqlalchemy import select, func, and_
from sqlalchemy.ext.asyncio import AsyncSession

from models import (
    AccountabilityLedger,
    AuthorizationScope,
    Escalation,
    Agent,
    new_id,
)

logger = logging.getLogger(__name__)


# ── Integrity hashing ──


def compute_integrity_hash(entry: dict) -> str:
    """Compute SHA-256 integrity hash for a ledger entry (tamper detection)."""
    canonical = json.dumps(
        {
            "id": entry["id"],
            "agent_id": entry["agent_id"],
            "action_type": entry["action_type"],
            "action_detail": entry["action_detail"],
            "authorization_result": entry["authorization_result"],
            "cost_usd": entry["cost_usd"],
            "created_at": str(entry["created_at"]),
        },
        sort_keys=True,
    )
    return hashlib.sha256(canonical.encode()).hexdigest()


def compute_input_hash(action_detail: dict) -> str:
    """SHA-256 of the action input for deduplication and audit."""
    return hashlib.sha256(
        json.dumps(action_detail, sort_keys=True, default=str).encode()
    ).hexdigest()


def verify_integrity(entry: dict) -> bool:
    """Verify that a ledger entry has not been tampered with."""
    expected = compute_integrity_hash(entry)
    return expected == entry.get("integrity_hash", "")


# ── Cost cap checking ──


async def get_agent_spend(
    db: AsyncSession,
    agent_id: str,
    user_id: str,
    period: str,
) -> float:
    """Get total spend for an agent in the given period (daily/monthly)."""
    now = datetime.now(timezone.utc)

    if period == "daily":
        start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    elif period == "monthly":
        start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    else:
        return 0.0

    result = await db.execute(
        select(func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0.0)).where(
            and_(
                AccountabilityLedger.agent_id == agent_id,
                AccountabilityLedger.user_id == user_id,
                AccountabilityLedger.authorization_result == "authorized",
                AccountabilityLedger.created_at >= start,
            )
        )
    )
    return float(result.scalar() or 0.0)


# ── Permission matching ──


def match_action_type(rule_pattern: str, action_type: str) -> bool:
    """Match an action type against a rule pattern (supports wildcards).

    Examples:
        match_action_type("crm_read", "crm_read") -> True
        match_action_type("delete_*", "delete_contact") -> True
        match_action_type("*", "anything") -> True
    """
    return fnmatch.fnmatch(action_type, rule_pattern)


def find_matching_rule(rules: list[dict], action_type: str) -> Optional[dict]:
    """Find the first rule that matches the given action type.

    Rules are evaluated in order — first match wins. This lets users put
    specific rules before wildcard rules for fine-grained control.
    """
    for rule in rules:
        if match_action_type(rule.get("action_type", ""), action_type):
            return rule
    return None


# ── Core evaluation ──


async def evaluate_action(
    agent_id: str,
    action_type: str,
    action_detail: dict,
    cost_estimate: float,
    user_id: str,
    db: AsyncSession,
    *,
    model: str = "",
    tokens: int = 0,
    source_platform: str = "",
    ip_address: str = "",
) -> dict:
    """Evaluate an agent action against authorization scopes and cost caps.

    Returns:
        {
            "result": "authorized" | "escalated" | "denied",
            "reason": str,
            "ledger_entry_id": str,
            "escalation_id": str | None,
            "duration_ms": int,
        }
    """
    start_time = time.monotonic()
    escalation_id = None
    scope_id = None
    policy_id = None

    # ── 1. Look up agent ──
    agent_name = ""
    agent_scope_id = None
    result_obj = await db.execute(
        select(Agent).where(
            and_(Agent.id == agent_id, Agent.user_id == user_id)
        )
    )
    agent = result_obj.scalar_one_or_none()
    if agent:
        agent_name = agent.name or ""
        # Check kill switch
        if getattr(agent, "kill_switch", False):
            result, reason = "denied", "Agent kill switch is active"
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
            )

    # ── 2. Find the agent's assigned scope (or user's default scope) ──
    scope = None

    # First try to find a scope explicitly linked via agent's permission_scopes
    if agent and agent.permission_scopes:
        scopes_list = agent.permission_scopes
        if isinstance(scopes_list, list) and scopes_list:
            # permission_scopes may contain scope IDs
            for sid in scopes_list:
                if isinstance(sid, str) and len(sid) == 36:
                    res = await db.execute(
                        select(AuthorizationScope).where(AuthorizationScope.id == sid)
                    )
                    scope = res.scalar_one_or_none()
                    if scope:
                        break

    # Fall back to user's default scope
    if not scope:
        res = await db.execute(
            select(AuthorizationScope).where(
                and_(
                    AuthorizationScope.user_id == user_id,
                    AuthorizationScope.is_default == True,
                )
            )
        )
        scope = res.scalar_one_or_none()

    # No scope at all — deny by default (secure-by-default)
    if not scope:
        result, reason = "denied", "No authorization scope configured for this agent"
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
        )

    scope_id = scope.id
    rules = scope.rules if isinstance(scope.rules, list) else []
    cost_caps = scope.cost_caps if isinstance(scope.cost_caps, dict) else {}

    # ── 3. Check action_type against scope permissions ──
    matched_rule = find_matching_rule(rules, action_type)

    if not matched_rule:
        # No rule matches — deny by default
        result, reason = "denied", f"No rule found for action type '{action_type}'"
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
        )

    permission = matched_rule.get("permission", "deny")

    if permission == "deny":
        result, reason = "denied", f"Action '{action_type}' is denied by scope rule"
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
        )

    # ── 4. Check per-rule cost limit ──
    rule_cost_limit = matched_rule.get("cost_limit")
    if rule_cost_limit is not None and cost_estimate > float(rule_cost_limit):
        result = "escalated"
        reason = (
            f"Cost estimate ${cost_estimate:.2f} exceeds rule limit "
            f"${float(rule_cost_limit):.2f} for '{action_type}'"
        )
        escalation_id = await _create_escalation(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            reason, new_id(),
        )
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
        )

    # ── 5. Check cost caps (per-run, daily, monthly) ──
    per_run_cap = cost_caps.get("per_run")
    if per_run_cap is not None and cost_estimate > float(per_run_cap):
        result = "escalated"
        reason = f"Cost ${cost_estimate:.2f} exceeds per-run cap ${float(per_run_cap):.2f}"
        escalation_id = await _create_escalation(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            reason, new_id(),
        )
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
        )

    daily_cap = cost_caps.get("daily")
    if daily_cap is not None:
        daily_spend = await get_agent_spend(db, agent_id, user_id, "daily")
        if daily_spend + cost_estimate > float(daily_cap):
            result = "escalated"
            reason = (
                f"Daily spend ${daily_spend + cost_estimate:.2f} would exceed "
                f"daily cap ${float(daily_cap):.2f}"
            )
            escalation_id = await _create_escalation(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                reason, new_id(),
            )
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
            )

    monthly_cap = cost_caps.get("monthly")
    if monthly_cap is not None:
        monthly_spend = await get_agent_spend(db, agent_id, user_id, "monthly")
        if monthly_spend + cost_estimate > float(monthly_cap):
            result = "escalated"
            reason = (
                f"Monthly spend ${monthly_spend + cost_estimate:.2f} would exceed "
                f"monthly cap ${float(monthly_cap):.2f}"
            )
            escalation_id = await _create_escalation(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                reason, new_id(),
            )
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
            )

    # ── 6. Apply permission decision ──
    if permission == "require_approval":
        result = "escalated"
        reason = f"Action '{action_type}' requires human approval per scope rule"
        escalation_id = await _create_escalation(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            reason, new_id(),
        )
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
        )

    # auto_approve — action is authorized
    result, reason = "authorized", "Action approved by scope rule"
    return await _finalize(
        db, user_id, agent_id, agent_name, action_type, action_detail,
        result, reason, scope_id, policy_id, cost_estimate, tokens,
        model, source_platform, ip_address, start_time, escalation_id,
    )


# ── Internal helpers ──


async def _create_escalation(
    db: AsyncSession,
    user_id: str,
    agent_id: str,
    agent_name: str,
    action_type: str,
    action_detail: dict,
    reason: str,
    ledger_entry_id: str,
) -> str:
    """Create an escalation record and return its ID."""
    esc_id = new_id()
    escalation = Escalation(
        id=esc_id,
        user_id=user_id,
        ledger_entry_id=ledger_entry_id,
        agent_id=agent_id,
        agent_name=agent_name,
        action_type=action_type,
        action_detail=action_detail,
        reason=reason,
        status="pending",
        expires_at=datetime.now(timezone.utc) + timedelta(hours=24),
    )
    db.add(escalation)
    return esc_id


async def _finalize(
    db: AsyncSession,
    user_id: str,
    agent_id: str,
    agent_name: str,
    action_type: str,
    action_detail: dict,
    result: str,
    reason: str,
    scope_id: Optional[str],
    policy_id: Optional[str],
    cost_usd: float,
    tokens: int,
    model: str,
    source_platform: str,
    ip_address: str,
    start_time: float,
    escalation_id: Optional[str],
) -> dict:
    """Write the ledger entry, compute integrity hash, commit, and return."""
    duration_ms = int((time.monotonic() - start_time) * 1000)
    entry_id = new_id()

    input_hash = compute_input_hash(action_detail)

    # Build entry dict for integrity hash computation
    entry_dict = {
        "id": entry_id,
        "agent_id": agent_id,
        "action_type": action_type,
        "action_detail": action_detail,
        "authorization_result": result,
        "cost_usd": cost_usd,
        "created_at": datetime.now(timezone.utc),
    }
    integrity_hash = compute_integrity_hash(entry_dict)

    ledger_entry = AccountabilityLedger(
        id=entry_id,
        user_id=user_id,
        agent_id=agent_id,
        agent_name=agent_name,
        action_type=action_type,
        action_detail=action_detail,
        authorization_result=result,
        authorization_reason=reason,
        scope_id=scope_id,
        policy_id=policy_id,
        cost_usd=cost_usd,
        tokens_used=tokens,
        model_used=model,
        duration_ms=duration_ms,
        input_hash=input_hash,
        integrity_hash=integrity_hash,
        source_platform=source_platform,
        ip_address=ip_address,
        created_at=entry_dict["created_at"],
    )
    db.add(ledger_entry)

    # If we created an escalation, update its ledger_entry_id
    # (it was set to new_id() placeholder — now set the real one)
    if escalation_id:
        from sqlalchemy import update
        await db.execute(
            update(Escalation)
            .where(Escalation.id == escalation_id)
            .values(ledger_entry_id=entry_id)
        )

    await db.commit()

    logger.info(
        "Governance decision: agent=%s action=%s result=%s reason=%s (%.0fms)",
        agent_id[:8], action_type, result, reason, duration_ms,
    )

    return {
        "result": result,
        "reason": reason,
        "ledger_entry_id": entry_id,
        "escalation_id": escalation_id,
        "duration_ms": duration_ms,
    }
