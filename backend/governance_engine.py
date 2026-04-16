"""Governance Engine — evaluates every AI agent action against authorization scopes.

This is the core decision engine for Stryda. It receives action requests from
external tools (Zapier, Make, n8n, Gumloop, ElevenLabs) via webhook, evaluates them against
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
    User,
    GovernancePolicy,
    PolicyViolation,
    new_id,
)

logger = logging.getLogger(__name__)

# ── Hard rule constants (non-overridable) ──

SELF_MODIFY_ACTIONS = {"modify_own_scope", "modify_scope", "update_scope"}

FINANCIAL_KEYWORDS = {"payment", "refund", "transfer", "payout", "charge", "subscription"}

AGENT_SPAWN_KEYWORDS = {"create_agent", "spawn_agent"}


# ── Agent reputation ──


def compute_reputation_tier(agent) -> str:
    """Compute an agent's reputation tier based on compliance_score and total_actions."""
    score = getattr(agent, "compliance_score", 100)
    actions = getattr(agent, "total_actions", 0)
    if actions < 50:
        return "new"
    if actions < 200 and score >= 90:
        return "established"
    if actions < 500 and score >= 95:
        return "trusted"
    if actions < 1000 and score >= 98:
        return "verified"
    if actions >= 1000 and score >= 99:
        return "certified"
    # Degraded tiers if score drops
    if score < 70:
        return "new"  # reset if too many violations
    if score < 85:
        return "established"
    return "trusted"


async def _update_agent_reputation(db: AsyncSession, agent, result: str):
    """Update agent compliance_score, total_actions, total_violations, and reputation_tier."""
    if not agent:
        return

    agent.total_actions = (agent.total_actions or 0) + 1

    score = agent.compliance_score if agent.compliance_score is not None else 100
    if result in ("authorized", "auto_approved"):
        score = min(100, score + 0.1)
    elif result == "escalated":
        pass  # no change
    elif result == "denied":
        score -= 1
        agent.total_violations = (agent.total_violations or 0) + 1
    elif result == "scope_violation":
        score -= 5
        agent.total_violations = (agent.total_violations or 0) + 1
    elif result == "budget_exceeded":
        score -= 3
        agent.total_violations = (agent.total_violations or 0) + 1

    agent.compliance_score = max(0, int(score)) if score == int(score) else max(0, round(score, 1))
    agent.reputation_tier = compute_reputation_tier(agent)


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


# ── Policy enforcement ──


async def evaluate_policies(
    db: AsyncSession,
    user_id: str,
    agent_id: str,
    action_type: str,
    action_detail: dict,
    cost_estimate: float,
) -> dict | None:
    """Evaluate active governance policies against the action.

    Returns None if all policies pass, or a dict with:
        {"result": "denied"|"escalated", "reason": str, "policy_id": str, "policy_name": str}
    """
    result = await db.execute(
        select(GovernancePolicy).where(
            and_(
                GovernancePolicy.user_id == user_id,
                GovernancePolicy.status == "active",
            )
        )
    )
    policies = result.scalars().all()

    for policy in policies:
        # Check if policy scope applies (all, agents, workflows, chatbots)
        if policy.scope not in ("all", "agents"):
            continue

        config = policy.config if isinstance(policy.config, dict) else {}
        violation_reason = None

        if policy.policy_type == "cost_limit":
            max_cost = config.get("max_cost_per_action")
            if max_cost is not None and cost_estimate > float(max_cost):
                violation_reason = f"Action cost ${cost_estimate:.2f} exceeds policy limit ${float(max_cost):.2f}"

        elif policy.policy_type == "rate_limit":
            max_actions = config.get("max_actions_per_hour")
            if max_actions is not None:
                one_hour_ago = datetime.now(timezone.utc) - timedelta(hours=1)
                count_result = await db.execute(
                    select(func.count()).select_from(AccountabilityLedger).where(
                        and_(
                            AccountabilityLedger.user_id == user_id,
                            AccountabilityLedger.agent_id == agent_id,
                            AccountabilityLedger.created_at >= one_hour_ago,
                        )
                    )
                )
                recent_count = count_result.scalar() or 0
                if recent_count >= int(max_actions):
                    violation_reason = f"Rate limit exceeded: {recent_count} actions in last hour (limit: {max_actions})"

        elif policy.policy_type == "pii_handling":
            # Check if action detail contains PII patterns
            detail_str = json.dumps(action_detail, default=str).lower()
            pii_patterns = config.get("blocked_patterns", [])
            for pattern in pii_patterns:
                if pattern.lower() in detail_str:
                    violation_reason = f"PII pattern detected: '{pattern}' found in action data"
                    break

        elif policy.policy_type == "content_filter":
            blocked_keywords = config.get("blocked_keywords", [])
            detail_str = json.dumps(action_detail, default=str).lower()
            for keyword in blocked_keywords:
                if keyword.lower() in detail_str:
                    violation_reason = f"Content filter violation: blocked keyword '{keyword}'"
                    break

        elif policy.policy_type == "timeout":
            # Timeout policies are enforced at execution time, not authorization
            pass

        elif policy.policy_type == "approval":
            # Check if action type matches the approval policy pattern
            action_patterns = config.get("action_patterns", [])
            for pattern in action_patterns:
                if match_action_type(pattern, action_type):
                    violation_reason = f"Policy '{policy.name}' requires approval for '{action_type}'"
                    break

        if violation_reason:
            # Record the violation
            policy.violation_count = (policy.violation_count or 0) + 1
            policy.last_triggered_at = datetime.now(timezone.utc)

            violation = PolicyViolation(
                id=new_id(),
                user_id=user_id,
                policy_id=policy.id,
                policy_name=policy.name,
                system_type="agent",
                system_id=agent_id,
                violation_details={
                    "action_type": action_type,
                    "action_detail": action_detail,
                    "cost_estimate": cost_estimate,
                    "reason": violation_reason,
                },
                action_taken=policy.enforcement_action,
            )
            db.add(violation)

            enforcement = policy.enforcement_action or "block"
            if enforcement == "block":
                return {
                    "result": "denied",
                    "reason": violation_reason,
                    "policy_id": policy.id,
                    "policy_name": policy.name,
                }
            elif enforcement == "pause":
                return {
                    "result": "escalated",
                    "reason": violation_reason,
                    "policy_id": policy.id,
                    "policy_name": policy.name,
                }
            elif enforcement == "alert":
                # Log but don't block — violation already recorded above
                logger.warning(f"Policy alert: {violation_reason} (policy={policy.name})")
            # "log" enforcement — just record, continue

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
    run_id: str = "",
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
                agent=agent, run_id=run_id,
            )

    # ── 1b. Hard rules (non-overridable, checked BEFORE scope evaluation) ──

    # Hard rule 1: Agents cannot modify their own scope
    if action_type in SELF_MODIFY_ACTIONS:
        result, reason = "denied", "An agent cannot modify its own authorization scope. This is a permanent architectural constraint."
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
            agent=agent,
        )

    # Hard rule 2: Financial money-movement always requires human approval
    action_category = action_detail.get("category", "").lower() if isinstance(action_detail, dict) else ""
    action_type_lower = action_type.lower()
    is_financial = action_category == "financial"
    has_money_keyword = any(kw in action_type_lower for kw in FINANCIAL_KEYWORDS)
    force_financial_escalation = is_financial and has_money_keyword

    # Hard rule 3: Delete actions blocked on non-enterprise plans
    if "delete" in action_type_lower:
        # Look up user plan
        user_result = await db.execute(select(User).where(User.id == user_id))
        user_obj = user_result.scalar_one_or_none()
        user_plan = (user_obj.plan or "free").lower() if user_obj else "free"
        if user_plan not in ("enterprise", "compliance"):
            result, reason = "denied", "Destructive actions require Compliance tier or higher."
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
                agent=agent, run_id=run_id,
            )

    # Hard rule 4: Agent self-spawning requires approval
    force_spawn_escalation = any(kw in action_type_lower for kw in AGENT_SPAWN_KEYWORDS)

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
            agent=agent,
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
            agent=agent, scope_rules=rules, scope_cost_caps=cost_caps,
        )

    permission = matched_rule.get("permission", "deny")

    if permission == "deny":
        result, reason = "denied", f"Action '{action_type}' is denied by scope rule"
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
            agent=agent, scope_rules=rules, scope_cost_caps=cost_caps,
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
            agent=agent, scope_rules=rules, scope_cost_caps=cost_caps,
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
            agent=agent, scope_rules=rules, scope_cost_caps=cost_caps,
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
                agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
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
                agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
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
            agent=agent, scope_rules=rules, scope_cost_caps=cost_caps,
        )

    # ── 6b. Apply hard rule escalation overrides ──
    if force_financial_escalation or force_spawn_escalation:
        if force_financial_escalation:
            result = "escalated"
            reason = f"Financial money-movement action '{action_type}' always requires human approval"
        else:
            result = "escalated"
            reason = f"Agent spawning action '{action_type}' requires human approval"
        escalation_id = await _create_escalation(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            reason, new_id(),
        )
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
            agent=agent, scope_rules=rules, scope_cost_caps=cost_caps,
        )

    # ── 7. Evaluate governance policies ──
    policy_result = await evaluate_policies(
        db, user_id, agent_id, action_type, action_detail, cost_estimate,
    )
    if policy_result is not None:
        policy_id = policy_result.get("policy_id")
        if policy_result["result"] == "denied":
            result, reason = "denied", policy_result["reason"]
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
                agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
            )
        if policy_result["result"] == "escalated":
            result = "escalated"
            reason = policy_result["reason"]
            escalation_id = await _create_escalation(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                reason, new_id(),
            )
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
                agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
            )

    # auto_approve — action is authorized (passed scope rules + all policies)
    result, reason = "authorized", "Action approved by scope rule"
    return await _finalize(
        db, user_id, agent_id, agent_name, action_type, action_detail,
        result, reason, scope_id, policy_id, cost_estimate, tokens,
        model, source_platform, ip_address, start_time, escalation_id,
        agent=agent, scope_rules=rules, scope_cost_caps=cost_caps,
    )


# ── Internal helpers ──


async def _get_required_approvals(db: AsyncSession, user_id: str) -> int:
    """Return how many approvers are required based on the user's governance plan.

    Compliance plan gets multi-approver (2 required).
    All other plans default to single approver.
    """
    from models import GovernanceSubscription
    result = await db.execute(
        select(GovernanceSubscription).where(GovernanceSubscription.user_id == user_id)
    )
    gov_sub = result.scalar_one_or_none()
    if gov_sub and gov_sub.features and isinstance(gov_sub.features, dict):
        if gov_sub.features.get("multi_approver"):
            return 2
    return 1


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
    """Create an escalation record, send email notification, and return its ID."""
    esc_id = new_id()
    required_approvals = await _get_required_approvals(db, user_id)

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
        required_approvals=required_approvals,
        current_approvals=0,
        approval_chain=[],
        expires_at=datetime.now(timezone.utc) + timedelta(hours=24),
    )
    db.add(escalation)

    # Send escalation email notification (fire-and-forget, don't block governance decision)
    try:
        user_result = await db.execute(select(User).where(User.id == user_id))
        user_obj = user_result.scalar_one_or_none()
        if user_obj and user_obj.email:
            import asyncio
            from governance_emails import send_escalation_email
            action_summary = json.dumps(action_detail, default=str)[:200] if action_detail else reason
            base_url = "https://stryda.ai"
            asyncio.create_task(
                send_escalation_email(
                    to_emails=[user_obj.email],
                    agent_name=agent_name or agent_id,
                    action_type=action_type,
                    action_summary=action_summary,
                    escalation_id=esc_id,
                    approve_url=f"{base_url}/approvals?escalation={esc_id}",
                    reject_url=f"{base_url}/approvals?escalation={esc_id}&action=reject",
                )
            )
    except Exception as e:
        logger.warning(f"Failed to send escalation email: {e}")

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
    *,
    agent=None,
    scope_rules: Optional[list] = None,
    scope_cost_caps: Optional[dict] = None,
    run_id: str = "",
) -> dict:
    """Write the ledger entry, compute integrity hash, update reputation, commit, and return."""
    duration_ms = int((time.monotonic() - start_time) * 1000)
    entry_id = new_id()

    input_hash = compute_input_hash(action_detail)

    # Build scope snapshot for audit integrity
    scope_snapshot = {}
    if scope_rules is not None or scope_cost_caps is not None:
        scope_snapshot = {
            "scope_id": scope_id,
            "rules": scope_rules or [],
            "cost_caps": scope_cost_caps or {},
            "captured_at": datetime.now(timezone.utc).isoformat(),
        }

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
        run_id=run_id,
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
        scope_snapshot=scope_snapshot,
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

    # Update agent reputation
    await _update_agent_reputation(db, agent, result)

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
