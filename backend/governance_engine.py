"""Governance Engine — evaluates every AI agent action against authorization scopes.

This is the core decision engine for Stryda. It receives action requests from
the MCP transport (``backend/mcp_server.py``) and the SDK wrapper
(``backend/routes_sdk.py``), evaluates them against authorization scopes,
checks cost caps, logs to the accountability ledger, and returns
AUTHORIZED / ESCALATED / DENIED.

Target: sub-100ms for the authorization check path.
"""

import asyncio
import fnmatch
import hashlib
import json
import logging
import os
import time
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

# Server-default destructive action_type patterns. Any match forces
# escalation with a multi-approver quorum on Compliance + Enterprise
# plans, regardless of cost estimate or scope allow. Catches the class
# of "one forgotten scope rule = one DROP TABLE with a valid
# attestation" failures the MaliciousAgent persona flagged in the
# 2026-04-23 interview.
#
# Matching uses a substring check (not an exact set) so tool-provided
# action_type strings like "database.drop_table" or "storage.revoke_key"
# both fire the rule. Keep patterns lowercase; action_type is normalised
# to lowercase before comparison.
DESTRUCTIVE_ACTION_KEYWORDS = {
    "delete",
    "drop",
    "destroy",
    "revoke",
    "purge",
    "wipe",
    "truncate",
    "terminate",
    "transfer",
}

# How many approvers a destructive escalation requires on any plan
# that has seen the MaliciousAgent ask shipped. Marketing pricing.ts
# promises "Multi-approver workflows" on Compliance (line 107/154);
# this is the enforcement.
DESTRUCTIVE_MIN_APPROVERS = 2


# ── Policy evidence (PLAN #1.1) ────────────────────────────────────────
#
# Every governance decision must record *why* it fired so an auditor (or
# the Phase 2 #7 replay tool) can reconstruct the decision without
# re-running the engine against a possibly-mutated current policy.
#
# Each decision branch in evaluate_action() builds an evidence dict via
# this serializer and threads it through _finalize() onto the ledger row.
# The dict lands in AccountabilityLedger.policy_evidence and is committed
# to the per-user hash chain at payload_version=2.

POLICY_EVIDENCE_SCHEMA_VERSION = 1


def _serialize_policy_evidence(
    *,
    decision: str,
    decision_reason: str,
    matched_by: str,
    rule_id: str = "",
    rule_name: str = "",
    expression: str = "",
    inspected_inputs: Optional[dict] = None,
    scope_id: Optional[str] = None,
    scope_name: str = "",
) -> dict:
    """Build the canonical policy_evidence dict for one ledger row.

    Pure function — no DB, no side effects. The caller passes in the
    rule's identifying fields and the inputs it actually inspected so the
    replay tool can re-evaluate the rule against the stored snapshot.

    Field meanings:
      * ``rule_id`` — GovernancePolicy.id, scope-rule synthetic id
        ("scope:<scope_id>:<action_type>"), or hard-rule constant name
        ("hard:DESTRUCTIVE", "hard:FINANCIAL", etc.). Stable across
        time so the replay tool can dedupe.
      * ``rule_name`` — human-readable label for dashboards.
      * ``matched`` — always True for the rule that drove the decision.
        (Future: may carry a list of all-evaluated rules; today, just
        the one that fired.)
      * ``expression`` — string form of the condition. For scope rules,
        ``"<action_type_pattern> => <permission>"``. For hard rules, the
        keyword set or substring rule. For policy-engine rules, the
        violation_reason text. Human-readable; AST form is Phase 2 #7.
      * ``decision`` — "authorized" | "escalated" | "denied". Mirrors
        the row's ``authorization_result`` so the evidence is self-
        consistent under inspection.
      * ``decision_reason`` — same string as ``authorization_reason``.
      * ``inspected_inputs`` — flat dict of fields the rule actually
        looked at. Lets the replay tool re-evaluate without needing
        the original action_detail (which may be redacted differently
        at replay time).
      * ``scope_id`` / ``scope_name`` — context, may be empty for hard
        rules that fire before scope lookup.
      * ``matched_by`` — taxonomy: "scope_rule" | "hard_rule" |
        "policy_engine" | "cost_cap" | "reputation" | "no_scope" |
        "no_rule" | "kill_switch" | "approval_replay". Tells the
        replay tool which evaluator path to re-run.
    """
    return {
        "schema_version": POLICY_EVIDENCE_SCHEMA_VERSION,
        "matched": True,
        "matched_by": matched_by,
        "rule_id": rule_id,
        "rule_name": rule_name,
        "expression": expression,
        "decision": decision,
        "decision_reason": decision_reason,
        "inspected_inputs": inspected_inputs or {},
        "scope_id": scope_id,
        "scope_name": scope_name,
    }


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
    """Compute SHA-256 integrity hash for a ledger entry (tamper detection).

    Legacy single-row canonical — kept for back-compat with callers that
    check a single row's shape without chain context. [SESSION-2] The
    per-user hash chain stored in ``AccountabilityLedger.integrity_hash``
    uses ``ledger_verify.compute_chain_hash`` instead.
    """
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
    """Verify a ledger-entry shape against the legacy single-row canonical.

    [SESSION-2] New rows persist a chain-aware hash that this helper cannot
    validate; for that, use ``ledger_verify.verify_user_chain`` or the
    ``GET /api/ledger/verify`` endpoint.
    """
    if not entry.get("integrity_hash"):
        return False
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
    *,
    system_type: str = "agent",
) -> dict | None:
    """Evaluate active governance policies against the action.

    Covers all policy types: cost_limit, rate_limit, pii_handling,
    content_filter, approval, timeout, and compliance. Integrates real
    PII detection from guardrails engine, risk assessment checks,
    agent reputation gating, and auto-kill-switch on repeated violations.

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
    policies = list(result.scalars().all())

    # Stable evaluation order: critical → high → medium → low, then by
    # created_at. Without this, two overlapping policies (e.g. "refund >
    # $5000 deny" and "refund > $500 escalate") fire in arbitrary order
    # and the outcome races. Severity-first makes the seeded starter
    # bundle deterministic — deny beats escalate beats alert.
    _SEVERITY_WEIGHT = {"critical": 3, "high": 2, "medium": 1, "low": 0}
    policies.sort(
        key=lambda p: (
            -_SEVERITY_WEIGHT.get((p.severity or "medium").lower(), 1),
            p.created_at or datetime.min,
        )
    )

    for policy in policies:
        # Check if policy scope applies
        if policy.scope not in ("all", system_type + "s", system_type):
            # Also accept exact match (e.g. scope="agents" matches system_type="agent")
            if policy.scope != "all" and not policy.scope.startswith(system_type):
                continue

        config = policy.config if isinstance(policy.config, dict) else {}
        violation_reason = None

        # Optional action_patterns filter — when set, the policy only fires
        # for actions whose ``action_type`` matches one of the fnmatch
        # patterns. Lets starter policies target a single action
        # (``payments.refund``) without applying to unrelated calls.
        patterns = config.get("action_patterns")
        if patterns:
            if not any(match_action_type(p, action_type) for p in patterns):
                continue

        # ── cost_limit ──
        if policy.policy_type == "cost_limit":
            max_cost = config.get("max_cost_per_action") or config.get("default_per_run_cap")
            if max_cost is not None and cost_estimate > float(max_cost):
                violation_reason = f"Action cost ${cost_estimate:.2f} exceeds policy limit ${float(max_cost):.2f}"

        # ── rate_limit ──
        elif policy.policy_type == "rate_limit":
            max_per_hour = config.get("max_actions_per_hour")
            max_per_minute = config.get("max_actions_per_minute")
            if max_per_minute is not None:
                one_min_ago = datetime.now(timezone.utc) - timedelta(minutes=1)
                count = (await db.execute(
                    select(func.count()).select_from(AccountabilityLedger).where(and_(
                        AccountabilityLedger.user_id == user_id,
                        AccountabilityLedger.agent_id == agent_id,
                        AccountabilityLedger.created_at >= one_min_ago,
                    ))
                )).scalar() or 0
                if count >= int(max_per_minute):
                    violation_reason = f"Rate limit exceeded: {count} actions in last minute (limit: {max_per_minute})"
            if not violation_reason and max_per_hour is not None:
                one_hour_ago = datetime.now(timezone.utc) - timedelta(hours=1)
                count = (await db.execute(
                    select(func.count()).select_from(AccountabilityLedger).where(and_(
                        AccountabilityLedger.user_id == user_id,
                        AccountabilityLedger.agent_id == agent_id,
                        AccountabilityLedger.created_at >= one_hour_ago,
                    ))
                )).scalar() or 0
                if count >= int(max_per_hour):
                    violation_reason = f"Rate limit exceeded: {count} actions in last hour (limit: {max_per_hour})"

        # ── pii_handling — real PII detection via guardrails engine ──
        elif policy.policy_type == "pii_handling":
            from guardrails import detect_pii
            detail_str = json.dumps(action_detail, default=str)
            pii_matches = detect_pii(detail_str)
            if pii_matches:
                # Filter by configured PII types if specified
                pii_types = config.get("pii_types")
                if pii_types:
                    pii_matches = [m for m in pii_matches if m.type in pii_types]
                if pii_matches:
                    detected_types = list(set(m.type for m in pii_matches))
                    violation_reason = f"PII detected in action data: {detected_types}"
            # Also check legacy blocked_patterns for backward compatibility
            if not violation_reason:
                blocked_patterns = config.get("blocked_patterns", [])
                detail_lower = detail_str.lower()
                for pattern in blocked_patterns:
                    if pattern.lower() in detail_lower:
                        violation_reason = f"PII pattern detected: '{pattern}' found in action data"
                        break

        # ── content_filter ──
        elif policy.policy_type == "content_filter":
            detail_str = json.dumps(action_detail, default=str).lower()
            blocked_keywords = config.get("blocked_keywords", [])
            for keyword in blocked_keywords:
                if keyword.lower() in detail_str:
                    violation_reason = f"Content filter violation: blocked keyword '{keyword}'"
                    break
            # Also check blocked_categories (maps to action metadata)
            if not violation_reason:
                blocked_cats = config.get("blocked_categories", [])
                action_cat = action_detail.get("category", "").lower() if isinstance(action_detail, dict) else ""
                if action_cat and action_cat in [c.lower() for c in blocked_cats]:
                    violation_reason = f"Blocked category: '{action_cat}'"

        # ── timeout — enforce max execution duration ──
        elif policy.policy_type == "timeout":
            max_actions = config.get("max_actions_per_run")
            if max_actions is not None:
                # Count actions for this agent in the current "session" (last 30 min)
                session_start = datetime.now(timezone.utc) - timedelta(minutes=30)
                count = (await db.execute(
                    select(func.count()).select_from(AccountabilityLedger).where(and_(
                        AccountabilityLedger.user_id == user_id,
                        AccountabilityLedger.agent_id == agent_id,
                        AccountabilityLedger.created_at >= session_start,
                    ))
                )).scalar() or 0
                if count >= int(max_actions):
                    violation_reason = f"Agent exceeded max actions per run ({count} >= {max_actions})"
            # Check cost-based kill
            # F23: only count settled record_outcome rows, NOT planning
            # estimates from check_action.
            max_cost_run = config.get("max_cost_per_run")
            if not violation_reason and max_cost_run is not None:
                session_start = datetime.now(timezone.utc) - timedelta(minutes=30)
                session_cost = (await db.execute(
                    select(func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0.0)).where(and_(
                        AccountabilityLedger.user_id == user_id,
                        AccountabilityLedger.agent_id == agent_id,
                        AccountabilityLedger.created_at >= session_start,
                        AccountabilityLedger.action_type == "governance_record",
                    ))
                )).scalar() or 0.0
                if float(session_cost) > float(max_cost_run):
                    violation_reason = f"Agent exceeded max cost per run (${float(session_cost):.2f} > ${float(max_cost_run):.2f})"
            # Auto-kill on scope/content violations
            if not violation_reason and config.get("kill_on_scope_violation"):
                recent_violations = (await db.execute(
                    select(func.count()).select_from(PolicyViolation).where(and_(
                        PolicyViolation.user_id == user_id,
                        PolicyViolation.system_id == agent_id,
                        PolicyViolation.created_at >= datetime.now(timezone.utc) - timedelta(hours=1),
                    ))
                )).scalar() or 0
                if recent_violations >= 3:
                    violation_reason = f"Auto-kill: agent has {recent_violations} policy violations in the last hour"
                    # Trigger kill switch
                    agent_result = await db.execute(select(Agent).where(Agent.id == agent_id))
                    agent_obj = agent_result.scalar_one_or_none()
                    if agent_obj:
                        agent_obj.kill_switch = True
                        logger.warning(f"Auto-kill triggered for agent {agent_id}: {recent_violations} violations")

        # ── approval — pattern-based human approval ──
        elif policy.policy_type == "approval":
            action_patterns = config.get("action_patterns", [])
            require_for = config.get("require_approval_for", [])
            blocked_actions = config.get("blocked_actions", [])
            # Check pattern match
            for pattern in action_patterns:
                if match_action_type(pattern, action_type):
                    violation_reason = f"Policy '{policy.name}' requires approval for '{action_type}'"
                    break
            # Check blocked_actions (destructive action prevention)
            if not violation_reason:
                action_lower = action_type.lower()
                for blocked in blocked_actions:
                    if blocked.lower() in action_lower:
                        violation_reason = f"Policy '{policy.name}' blocks destructive action '{action_type}'"
                        break
            # Check require_approval_for categories
            if not violation_reason and require_for:
                action_cat = action_detail.get("category", "").lower() if isinstance(action_detail, dict) else ""
                if action_cat in [r.lower() for r in require_for]:
                    violation_reason = f"Policy '{policy.name}' requires approval for category '{action_cat}'"

        # ── compliance — risk assessment, scope, and registration checks ──
        elif policy.policy_type == "compliance":
            if config.get("require_scope") or config.get("block_unscoped"):
                # Check if agent has authorization scopes
                if agent_id:
                    agent_result = await db.execute(select(Agent).where(Agent.id == agent_id))
                    agent_obj = agent_result.scalar_one_or_none()
                    if agent_obj and not agent_obj.permission_scopes:
                        violation_reason = f"Policy '{policy.name}' requires an authorization scope — agent has none"
            if not violation_reason and config.get("require_risk_assessment"):
                # Check if a risk assessment exists for this system
                from models import RiskAssessment
                ra = (await db.execute(
                    select(RiskAssessment).where(and_(
                        RiskAssessment.user_id == user_id,
                        RiskAssessment.system_id == agent_id,
                    ))
                )).scalar_one_or_none()
                if not ra and config.get("block_unassessed"):
                    violation_reason = f"Policy '{policy.name}' requires risk assessment before execution"
            if not violation_reason and config.get("require_approval_below"):
                # Reputation-based approval gating
                threshold = int(config["require_approval_below"])
                if agent_id:
                    agent_result = await db.execute(select(Agent).where(Agent.id == agent_id))
                    agent_obj = agent_result.scalar_one_or_none()
                    if agent_obj and (agent_obj.compliance_score or 100) < threshold:
                        violation_reason = (
                            f"Agent compliance score {agent_obj.compliance_score} is below "
                            f"policy threshold {threshold} — requires approval"
                        )

        if violation_reason:
            # Record the violation
            policy.violation_count = (policy.violation_count or 0) + 1
            policy.last_triggered_at = datetime.now(timezone.utc)

            # F26: PolicyViolation.system_id is String(36); the MCP-
            # synthesized agent_id "mcp:<uuid>" is 40 chars. Truncate
            # so we don't 500 the entire request when a policy denies
            # an MCP-driven action. The full agent_id is still in the
            # accountability ledger row; this column is for display.
            truncated_system_id = (agent_id or "")[:36]
            violation = PolicyViolation(
                id=new_id(),
                user_id=user_id,
                policy_id=policy.id,
                policy_name=policy.name,
                system_type=system_type,
                system_id=truncated_system_id,
                violation_details={
                    "action_type": action_type,
                    "action_detail": action_detail,
                    "cost_estimate": cost_estimate,
                    "reason": violation_reason,
                    "full_agent_id": agent_id,  # full id preserved here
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

    # ── 0. Server-side cost validation ──
    # If caller provides tokens but zero cost, compute a floor estimate.
    # Prevents malicious callers from bypassing cost caps by sending cost_estimate=0.
    # Reject negative costs — prevents bypassing budget caps
    if cost_estimate < 0:
        cost_estimate = 0.0
    if cost_estimate == 0.0 and tokens > 0:
        # Conservative estimate: $0.003 per 1K tokens (avg across models)
        cost_estimate = (tokens / 1000) * 0.003
        logger.debug(f"Cost estimate was 0 with {tokens} tokens — set floor to ${cost_estimate:.4f}")
    # Hard cap: no single action can exceed $10,000
    if cost_estimate > 10_000:
        cost_estimate = 10_000.0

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
    elif agent_id.startswith("mcp:"):
        # MCP pipeline passes synthetic agent_ids of the form "mcp:<client_id>".
        # No Agent row exists for these, so the escalation ends up with a blank
        # "Agent" label in the UI. Fall back to the MCP client's display name
        # so reviewers can tell which agent is asking for approval.
        from models import PlatformConnection
        client_id = agent_id.split(":", 1)[1]
        pc = await db.execute(
            select(PlatformConnection).where(
                and_(
                    PlatformConnection.id == client_id,
                    PlatformConnection.user_id == user_id,
                )
            )
        )
        conn = pc.scalar_one_or_none()
        if conn and isinstance(conn.config, dict):
            agent_name = str(conn.config.get("mcp_client_name") or "").strip() or agent_id
        # Check kill switch
        if getattr(agent, "kill_switch", False):
            result, reason = "denied", "Agent kill switch is active"
            evidence = _serialize_policy_evidence(
                decision=result,
                decision_reason=reason,
                matched_by="kill_switch",
                rule_id="hard:KILL_SWITCH",
                rule_name="Agent kill switch",
                expression="agent.kill_switch == True",
                inspected_inputs={
                    "agent_id": agent_id,
                    "kill_switch": True,
                },
            )
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
                agent=agent, run_id=run_id, policy_evidence=evidence,
            )

    # ── 1b. Hard rules (non-overridable, checked BEFORE scope evaluation) ──

    # Hard rule 1: Agents cannot modify their own scope
    if action_type in SELF_MODIFY_ACTIONS:
        result, reason = "denied", "An agent cannot modify its own authorization scope. This is a permanent architectural constraint."
        evidence = _serialize_policy_evidence(
            decision=result,
            decision_reason=reason,
            matched_by="hard_rule",
            rule_id="hard:SELF_MODIFY",
            rule_name="Agent self-modification block",
            expression=f"action_type in {sorted(SELF_MODIFY_ACTIONS)}",
            inspected_inputs={"action_type": action_type},
        )
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
            agent=agent, run_id=run_id, policy_evidence=evidence,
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
            evidence = _serialize_policy_evidence(
                decision=result,
                decision_reason=reason,
                matched_by="hard_rule",
                rule_id="hard:DELETE_PLAN_GATE",
                rule_name="Destructive action — plan gate",
                expression=(
                    "'delete' in action_type and user.plan not in "
                    "('enterprise', 'compliance')"
                ),
                inspected_inputs={
                    "action_type": action_type,
                    "user_plan": user_plan,
                },
            )
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
                agent=agent, run_id=run_id, policy_evidence=evidence,
            )

    # Hard rule 4: Agent self-spawning requires approval
    force_spawn_escalation = any(kw in action_type_lower for kw in AGENT_SPAWN_KEYWORDS)

    # Hard rule 5: Destructive actions always escalate with a quorum.
    # This fires AFTER rule 3 (which already denies destructive calls
    # on non-Compliance plans) so it only applies to Compliance +
    # Enterprise users whose action was allowed to reach this point.
    # Rule 3's "delete"-only check misses drop/revoke/truncate/etc;
    # this rule catches the broader class flagged by the MaliciousAgent
    # persona. The required-approvals count on the escalation is set
    # by _get_required_approvals, which returns
    # DESTRUCTIVE_MIN_APPROVERS for destructive action_types regardless
    # of plan features.
    force_destructive_escalation = is_destructive_action(action_type)

    # ── 2. Find the agent's assigned scope (or user's default scope) ──
    scope = None

    # First try a scope pinned directly to this agent_id (per-agent scope
    # binding from migration 0012). This takes precedence over the
    # legacy permission_scopes list and the user-wide default. Without
    # this lookup, an account running multiple agents has no way to
    # express "billing-bot auto-approves refunds, support-bot does not"
    # — every agent ends up under the same default scope.
    #
    # Match on multiple forms of the agent_id so users can pin against
    # whichever shape they think in. The engine receives a synthetic
    # form like ``mcp:sdk:billing-bot`` (MCP wraps the SDK's
    # ``sdk:<agent_id>`` client_id) but the user typed ``billing-bot``
    # in the scope's agent_id field. Trying every prefix-stripped
    # variant means the scope binds correctly regardless of which form
    # the user pinned. Order doesn't matter — only one will match per
    # agent because (user_id, agent_id) is effectively unique per-bind.
    candidates: list[str] = []
    if agent_id:
        candidates.append(agent_id)
        # Strip synthetic prefixes one layer at a time. Walk through
        # known prefixes (``mcp:``, ``sdk:``) so e.g.
        # "mcp:sdk:billing-bot" yields candidates
        # ["mcp:sdk:billing-bot", "sdk:billing-bot", "billing-bot"].
        peeled = agent_id
        for prefix in ("mcp:", "sdk:"):
            while peeled.startswith(prefix):
                peeled = peeled[len(prefix):]
                if peeled and peeled not in candidates:
                    candidates.append(peeled)
    if candidates:
        res = await db.execute(
            select(AuthorizationScope).where(
                and_(
                    AuthorizationScope.user_id == user_id,
                    AuthorizationScope.agent_id.in_(candidates),
                )
            ).order_by(AuthorizationScope.created_at.desc()).limit(1)
        )
        scope = res.scalar_one_or_none()

    # Next try a scope explicitly linked via agent's permission_scopes
    # list (legacy binding shape — pre-0012).
    if not scope and agent and agent.permission_scopes:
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

    # Fall back to user's default scope (agent_id IS NULL — user-wide).
    # F26.2: a user can legitimately have multiple is_default=True scopes
    # (e.g. legacy autoseed left one and the user applied a template that
    # added another). Take the newest by created_at instead of crashing
    # with scalar_one_or_none.
    if not scope:
        res = await db.execute(
            select(AuthorizationScope).where(
                and_(
                    AuthorizationScope.user_id == user_id,
                    AuthorizationScope.is_default == True,
                    AuthorizationScope.agent_id.is_(None),
                )
            ).order_by(AuthorizationScope.created_at.desc()).limit(1)
        )
        scope = res.scalar_one_or_none()

    # No scope at all — deny by default (secure-by-default)
    if not scope:
        result, reason = "denied", "No authorization scope configured for this agent"
        evidence = _serialize_policy_evidence(
            decision=result,
            decision_reason=reason,
            matched_by="no_scope",
            rule_id="hard:NO_SCOPE",
            rule_name="Secure-by-default — no scope configured",
            expression="agent has no permission_scopes and user has no default scope",
            inspected_inputs={
                "agent_id": agent_id,
                "user_id": user_id,
            },
        )
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
            agent=agent, run_id=run_id, policy_evidence=evidence,
        )

    scope_id = scope.id
    rules = scope.rules if isinstance(scope.rules, list) else []
    cost_caps = scope.cost_caps if isinstance(scope.cost_caps, dict) else {}

    # ── 3. Check action_type against scope permissions ──
    matched_rule = find_matching_rule(rules, action_type)

    if not matched_rule:
        # No rule matches — deny by default
        result, reason = "denied", f"No rule found for action type '{action_type}'"
        evidence = _serialize_policy_evidence(
            decision=result,
            decision_reason=reason,
            matched_by="no_rule",
            rule_id=f"scope:{scope_id}:no_match",
            rule_name="Secure-by-default — no matching scope rule",
            expression=f"no rule in scope.rules matches action_type={action_type!r}",
            inspected_inputs={
                "action_type": action_type,
                "scope_rule_count": len(rules),
                "scope_rule_patterns": [
                    r.get("action_type", "") for r in rules
                ],
            },
            scope_id=scope_id,
            scope_name=scope.name or "",
        )
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
            agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
            policy_evidence=evidence,
        )

    permission = matched_rule.get("permission", "deny")

    if permission == "deny":
        result, reason = "denied", f"Action '{action_type}' is denied by scope rule"
        evidence = _serialize_policy_evidence(
            decision=result,
            decision_reason=reason,
            matched_by="scope_rule",
            rule_id=f"scope:{scope_id}:{matched_rule.get('action_type', '')}",
            rule_name=f"Scope rule: {matched_rule.get('action_type', '')} → deny",
            expression=(
                f"action_type matches {matched_rule.get('action_type', '')!r} "
                f"=> permission=deny"
            ),
            inspected_inputs={
                "action_type": action_type,
                "matched_pattern": matched_rule.get("action_type", ""),
                "permission": "deny",
            },
            scope_id=scope_id,
            scope_name=scope.name or "",
        )
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
            agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
            policy_evidence=evidence,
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
        evidence = _serialize_policy_evidence(
            decision=result,
            decision_reason=reason,
            matched_by="cost_cap",
            rule_id=f"scope:{scope_id}:{matched_rule.get('action_type', '')}:cost_limit",
            rule_name=f"Per-rule cost limit on {matched_rule.get('action_type', '')}",
            expression=(
                f"cost_estimate > rule.cost_limit "
                f"({cost_estimate:.4f} > {float(rule_cost_limit):.4f})"
            ),
            inspected_inputs={
                "action_type": action_type,
                "cost_estimate": cost_estimate,
                "rule_cost_limit": float(rule_cost_limit),
                "matched_pattern": matched_rule.get("action_type", ""),
            },
            scope_id=scope_id,
            scope_name=scope.name or "",
        )
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
            agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
            policy_evidence=evidence,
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
        evidence = _serialize_policy_evidence(
            decision=result,
            decision_reason=reason,
            matched_by="cost_cap",
            rule_id=f"scope:{scope_id}:cost_caps.per_run",
            rule_name="Scope cost cap — per-run",
            expression=(
                f"cost_estimate > scope.cost_caps.per_run "
                f"({cost_estimate:.4f} > {float(per_run_cap):.4f})"
            ),
            inspected_inputs={
                "cost_estimate": cost_estimate,
                "per_run_cap": float(per_run_cap),
            },
            scope_id=scope_id,
            scope_name=scope.name or "",
        )
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
            agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
            policy_evidence=evidence,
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
            evidence = _serialize_policy_evidence(
                decision=result,
                decision_reason=reason,
                matched_by="cost_cap",
                rule_id=f"scope:{scope_id}:cost_caps.daily",
                rule_name="Scope cost cap — daily",
                expression=(
                    f"daily_spend + cost_estimate > scope.cost_caps.daily "
                    f"({daily_spend + cost_estimate:.4f} > {float(daily_cap):.4f})"
                ),
                inspected_inputs={
                    "cost_estimate": cost_estimate,
                    "daily_spend": float(daily_spend),
                    "daily_cap": float(daily_cap),
                },
                scope_id=scope_id,
                scope_name=scope.name or "",
            )
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
                agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
                policy_evidence=evidence,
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
            evidence = _serialize_policy_evidence(
                decision=result,
                decision_reason=reason,
                matched_by="cost_cap",
                rule_id=f"scope:{scope_id}:cost_caps.monthly",
                rule_name="Scope cost cap — monthly",
                expression=(
                    f"monthly_spend + cost_estimate > scope.cost_caps.monthly "
                    f"({monthly_spend + cost_estimate:.4f} > {float(monthly_cap):.4f})"
                ),
                inspected_inputs={
                    "cost_estimate": cost_estimate,
                    "monthly_spend": float(monthly_spend),
                    "monthly_cap": float(monthly_cap),
                },
                scope_id=scope_id,
                scope_name=scope.name or "",
            )
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
                agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
                policy_evidence=evidence,
            )

    # ── 6. Apply permission decision ──
    if permission == "require_approval":
        result = "escalated"
        reason = f"Action '{action_type}' requires human approval per scope rule"
        escalation_id = await _create_escalation(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            reason, new_id(),
        )
        evidence = _serialize_policy_evidence(
            decision=result,
            decision_reason=reason,
            matched_by="scope_rule",
            rule_id=f"scope:{scope_id}:{matched_rule.get('action_type', '')}",
            rule_name=f"Scope rule: {matched_rule.get('action_type', '')} → require_approval",
            expression=(
                f"action_type matches {matched_rule.get('action_type', '')!r} "
                f"=> permission=require_approval"
            ),
            inspected_inputs={
                "action_type": action_type,
                "matched_pattern": matched_rule.get("action_type", ""),
                "permission": "require_approval",
            },
            scope_id=scope_id,
            scope_name=scope.name or "",
        )
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
            agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
            policy_evidence=evidence,
        )

    # ── 6b. Apply hard rule escalation overrides ──
    if force_financial_escalation or force_spawn_escalation or force_destructive_escalation:
        if force_destructive_escalation:
            # Destructive escalation takes precedence — it carries the
            # quorum requirement that the other two don't. Even if the
            # action is also financial/spawn, we want the 2-approver
            # gate that _get_required_approvals sets on a destructive
            # action_type.
            result = "escalated"
            reason = (
                f"Destructive action '{action_type}' requires multi-approver "
                f"sign-off ({DESTRUCTIVE_MIN_APPROVERS} distinct approvers)"
            )
            evidence_rule_id = "hard:DESTRUCTIVE"
            evidence_rule_name = "Destructive action — multi-approver"
            evidence_expression = (
                f"any(kw in action_type.lower() for kw in DESTRUCTIVE_ACTION_KEYWORDS) "
                f"=> escalate, required_approvals={DESTRUCTIVE_MIN_APPROVERS}"
            )
            evidence_inputs = {
                "action_type": action_type,
                "destructive_keywords": sorted(DESTRUCTIVE_ACTION_KEYWORDS),
            }
        elif force_financial_escalation:
            result = "escalated"
            reason = f"Financial money-movement action '{action_type}' always requires human approval"
            evidence_rule_id = "hard:FINANCIAL"
            evidence_rule_name = "Financial money-movement — escalate"
            evidence_expression = (
                f"action_detail.category == 'financial' AND "
                f"any(kw in action_type.lower() for kw in FINANCIAL_KEYWORDS)"
            )
            evidence_inputs = {
                "action_type": action_type,
                "category": (action_detail.get("category") or "")
                if isinstance(action_detail, dict) else "",
                "financial_keywords": sorted(FINANCIAL_KEYWORDS),
            }
        else:
            result = "escalated"
            reason = f"Agent spawning action '{action_type}' requires human approval"
            evidence_rule_id = "hard:AGENT_SPAWN"
            evidence_rule_name = "Agent spawning — escalate"
            evidence_expression = (
                f"any(kw in action_type.lower() for kw in AGENT_SPAWN_KEYWORDS)"
            )
            evidence_inputs = {
                "action_type": action_type,
                "spawn_keywords": sorted(AGENT_SPAWN_KEYWORDS),
            }
        escalation_id = await _create_escalation(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            reason, new_id(),
        )
        evidence = _serialize_policy_evidence(
            decision=result,
            decision_reason=reason,
            matched_by="hard_rule",
            rule_id=evidence_rule_id,
            rule_name=evidence_rule_name,
            expression=evidence_expression,
            inspected_inputs=evidence_inputs,
            scope_id=scope_id,
            scope_name=scope.name or "" if scope else "",
        )
        return await _finalize(
            db, user_id, agent_id, agent_name, action_type, action_detail,
            result, reason, scope_id, policy_id, cost_estimate, tokens,
            model, source_platform, ip_address, start_time, escalation_id,
            agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
            policy_evidence=evidence,
        )

    # ── 7. Evaluate governance policies ──
    policy_result = await evaluate_policies(
        db, user_id, agent_id, action_type, action_detail, cost_estimate,
    )
    if policy_result is not None:
        policy_id = policy_result.get("policy_id")
        policy_name = policy_result.get("policy_name", "")
        if policy_result["result"] == "denied":
            result, reason = "denied", policy_result["reason"]
            evidence = _serialize_policy_evidence(
                decision=result,
                decision_reason=reason,
                matched_by="policy_engine",
                rule_id=f"policy:{policy_id}",
                rule_name=policy_name,
                expression=f"policy '{policy_name}' violation_reason: {reason}",
                inspected_inputs={
                    "action_type": action_type,
                    "cost_estimate": cost_estimate,
                    "policy_id": policy_id,
                },
                scope_id=scope_id,
                scope_name=scope.name or "" if scope else "",
            )
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
                agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
                policy_evidence=evidence,
            )
        if policy_result["result"] == "escalated":
            result = "escalated"
            reason = policy_result["reason"]
            escalation_id = await _create_escalation(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                reason, new_id(),
            )
            evidence = _serialize_policy_evidence(
                decision=result,
                decision_reason=reason,
                matched_by="policy_engine",
                rule_id=f"policy:{policy_id}",
                rule_name=policy_name,
                expression=f"policy '{policy_name}' violation_reason: {reason}",
                inspected_inputs={
                    "action_type": action_type,
                    "cost_estimate": cost_estimate,
                    "policy_id": policy_id,
                },
                scope_id=scope_id,
                scope_name=scope.name or "" if scope else "",
            )
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
                agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
                policy_evidence=evidence,
            )

    # ── 8. Reputation-based enforcement ──
    # Low-reputation agents face stricter governance: "new" agents with high-cost
    # actions require human approval even if the scope says auto_approve.
    if agent and permission == "auto_approve":
        tier = getattr(agent, "reputation_tier", "new")
        score = getattr(agent, "compliance_score", 100)
        if tier == "new" and cost_estimate > 1.0:
            result = "escalated"
            reason = f"New agent (tier={tier}) with action cost ${cost_estimate:.2f} > $1.00 requires human approval until trust is established"
            escalation_id = await _create_escalation(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                reason, new_id(),
            )
            evidence = _serialize_policy_evidence(
                decision=result,
                decision_reason=reason,
                matched_by="reputation",
                rule_id="hard:NEW_AGENT_HIGH_COST",
                rule_name="New agent — cost > $1 escalates",
                expression="agent.reputation_tier == 'new' AND cost_estimate > 1.0",
                inspected_inputs={
                    "reputation_tier": tier,
                    "compliance_score": score,
                    "cost_estimate": cost_estimate,
                    "threshold": 1.0,
                },
                scope_id=scope_id,
                scope_name=scope.name or "",
            )
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
                agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
                policy_evidence=evidence,
            )
        if score < 70:
            result = "escalated"
            reason = f"Agent compliance score ({score}) is below 70 — all actions require human approval"
            escalation_id = await _create_escalation(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                reason, new_id(),
            )
            evidence = _serialize_policy_evidence(
                decision=result,
                decision_reason=reason,
                matched_by="reputation",
                rule_id="hard:LOW_COMPLIANCE_SCORE",
                rule_name="Compliance score < 70 escalates",
                expression="agent.compliance_score < 70",
                inspected_inputs={
                    "reputation_tier": tier,
                    "compliance_score": score,
                    "threshold": 70,
                },
                scope_id=scope_id,
                scope_name=scope.name or "",
            )
            return await _finalize(
                db, user_id, agent_id, agent_name, action_type, action_detail,
                result, reason, scope_id, policy_id, cost_estimate, tokens,
                model, source_platform, ip_address, start_time, escalation_id,
                agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
                policy_evidence=evidence,
            )

    # auto_approve — action is authorized (passed scope rules + all policies)
    result, reason = "authorized", "Action approved by scope rule"
    evidence = _serialize_policy_evidence(
        decision=result,
        decision_reason=reason,
        matched_by="scope_rule",
        rule_id=f"scope:{scope_id}:{matched_rule.get('action_type', '')}",
        rule_name=f"Scope rule: {matched_rule.get('action_type', '')} → auto_approve",
        expression=(
            f"action_type matches {matched_rule.get('action_type', '')!r} "
            f"=> permission=auto_approve, cost_estimate within all caps"
        ),
        inspected_inputs={
            "action_type": action_type,
            "matched_pattern": matched_rule.get("action_type", ""),
            "permission": "auto_approve",
            "cost_estimate": cost_estimate,
        },
        scope_id=scope_id,
        scope_name=scope.name or "",
    )
    return await _finalize(
        db, user_id, agent_id, agent_name, action_type, action_detail,
        result, reason, scope_id, policy_id, cost_estimate, tokens,
        model, source_platform, ip_address, start_time, escalation_id,
        agent=agent, scope_rules=rules, scope_cost_caps=cost_caps, run_id=run_id,
        policy_evidence=evidence,
    )


# ── Internal helpers ──


def is_destructive_action(action_type: str) -> bool:
    """True if the action_type looks destructive per server defaults.

    Substring match against :data:`DESTRUCTIVE_ACTION_KEYWORDS` — tool
    authors using namespaced names like ``database.drop_table`` or
    ``crm.revoke_permission`` get caught without needing an explicit
    user-authored deny rule. The point of this gate is that it fires
    on the class of actions a customer *forgot* to list.
    """
    if not action_type:
        return False
    needle = action_type.lower()
    return any(kw in needle for kw in DESTRUCTIVE_ACTION_KEYWORDS)


async def _get_required_approvals(
    db: AsyncSession,
    user_id: str,
    action_type: str = "",
) -> int:
    """Return how many distinct approvers must sign off before an
    escalation flips to ``approved``.

    Policy:
      * Destructive actions (see :func:`is_destructive_action`) always
        require :data:`DESTRUCTIVE_MIN_APPROVERS`. Closes the
        "forgotten scope rule" gap the MaliciousAgent persona raised
        in the 2026-04-23 interview — a destructive call that slipped
        past user-authored policy still needs two humans.
      * Compliance-tier accounts get multi-approver for everything
        (matches marketing claim "Multi-approver workflows" on that
        plan).
      * Everything else: single approver.
    """
    if is_destructive_action(action_type):
        return DESTRUCTIVE_MIN_APPROVERS

    from models import GovernanceSubscription
    result = await db.execute(
        select(GovernanceSubscription).where(GovernanceSubscription.user_id == user_id)
    )
    gov_sub = result.scalar_one_or_none()
    if gov_sub and gov_sub.features and isinstance(gov_sub.features, dict):
        if gov_sub.features.get("multi_approver"):
            return 2
    return 1


# Strong references to detached background email tasks. Without this, the
# event loop can garbage-collect a "fire-and-forget" task mid-flight and
# silently drop escalation notifications.
_pending_escalation_tasks: set[asyncio.Task] = set()


async def _send_escalation_with_retry(
    to_email: str,
    agent_name: str,
    action_type: str,
    action_summary: str,
    escalation_id: str,
    base_url: str,
    max_retries: int = 3,
):
    """Send escalation email with exponential backoff retry."""
    from governance_emails import send_escalation_email

    for attempt in range(max_retries):
        try:
            await send_escalation_email(
                to_emails=[to_email],
                agent_name=agent_name,
                action_type=action_type,
                action_summary=action_summary,
                escalation_id=escalation_id,
                approve_url=f"{base_url}/approvals?escalation={escalation_id}",
                reject_url=f"{base_url}/approvals?escalation={escalation_id}&action=reject",
            )
            logger.info(f"Escalation email sent to {to_email} for escalation {escalation_id[:8]}")
            return
        except Exception as e:
            wait = min(2 ** attempt, 30)  # 1s, 2s, 4s ... capped at 30s
            logger.warning(f"Escalation email attempt {attempt+1}/{max_retries} failed: {e}. Retrying in {wait}s.")
            if attempt < max_retries - 1:
                await asyncio.sleep(wait)
    logger.error(f"Escalation email FAILED after {max_retries} attempts for escalation {escalation_id[:8]}")


def _spawn_escalation_task(coro) -> asyncio.Task:
    """Create a tracked background task for escalation email delivery."""
    task = asyncio.create_task(coro)
    _pending_escalation_tasks.add(task)

    def _on_done(t: asyncio.Task) -> None:
        _pending_escalation_tasks.discard(t)
        if t.cancelled():
            return
        exc = t.exception()
        if exc is not None:
            logger.exception(
                "Escalation email task raised %s", type(exc).__name__, exc_info=exc
            )

    task.add_done_callback(_on_done)
    return task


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
    required_approvals = await _get_required_approvals(db, user_id, action_type)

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

    # Send escalation email notification with retry (don't block governance decision)
    try:
        user_result = await db.execute(select(User).where(User.id == user_id))
        user_obj = user_result.scalar_one_or_none()
        if user_obj and user_obj.email:
            action_summary = json.dumps(action_detail, default=str)[:200] if action_detail else reason
            base_url = os.environ.get("FRONTEND_URL", "https://stryda.ai")
            _spawn_escalation_task(
                _send_escalation_with_retry(
                    to_email=user_obj.email,
                    agent_name=agent_name or agent_id,
                    action_type=action_type,
                    action_summary=action_summary,
                    escalation_id=esc_id,
                    base_url=base_url,
                )
            )
    except Exception as e:
        logger.warning(f"Failed to queue escalation email: {e}")

    # Fan out to every configured notification channel (Slack,
    # Telegram, WhatsApp, SMS, Discord, email, generic webhook). The
    # fan-out is best-effort — a broken channel never blocks the
    # pipeline from returning the escalated decision. Runs in a
    # background task so the synchronous path stays fast.
    try:
        _spawn_escalation_task(_dispatch_channels_safe(user_id, esc_id))
    except Exception as e:
        logger.warning("Failed to spawn channel dispatch for %s: %s", esc_id, e)

    return esc_id


async def _dispatch_channels_safe(user_id: str, escalation_id: str) -> None:
    """Reload the escalation in a fresh session and fan out to channels.

    Runs detached from the request's session so a slow provider
    doesn't hold a DB transaction open. Any exception is swallowed —
    channel failures are not user-visible bugs.
    """
    try:
        from database import async_session
        from channels.dispatch import dispatch_escalation

        async with async_session() as db:
            result = await db.execute(select(Escalation).where(Escalation.id == escalation_id))
            esc = result.scalar_one_or_none()
            if esc is None:
                return
            await dispatch_escalation(db, esc)
    except Exception:
        logger.exception("Channel fan-out failed for escalation %s", escalation_id)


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
    policy_evidence: Optional[dict] = None,
) -> dict:
    """Write the ledger entry, compute integrity hash, update reputation, commit, and return.

    ``policy_evidence`` (PLAN #1) carries the matched rule + inspected
    inputs that drove ``result``. Required for new code paths; defaults
    to None for legacy callers (they verify under payload_version=1).
    """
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

    # [SESSION-2] Hash chain: serialize within the user so previous_hash
    # lookup + our insert happen atomically. SQLite BEGIN IMMEDIATE takes
    # the RESERVED lock immediately; for Postgres we issue advisory locks
    # keyed on the user_id hash.
    from ledger_verify import next_previous_hash, compute_chain_hash
    from sqlalchemy import text as _sa_text

    db_url = str(db.bind.engine.url) if db.bind is not None else ""
    is_sqlite = "sqlite" in db_url
    created_at = datetime.now(timezone.utc)
    # Ensure we're in a transaction that can hold the user-scoped lock.
    if db.in_transaction() is False and not db.in_nested_transaction():
        # SQLAlchemy opens a transaction lazily, so issue a no-op SELECT 1
        # wrapped in BEGIN IMMEDIATE on SQLite to acquire the writer lock.
        pass
    if is_sqlite:
        try:
            await db.execute(_sa_text("BEGIN IMMEDIATE"))
        except Exception:
            # Already inside a transaction — SQLite rejects nested BEGIN
            # but the outer transaction already holds the RESERVED lock.
            pass
    else:
        lock_key = int(hashlib.sha256(user_id.encode()).hexdigest()[:15], 16) % (2**31)
        try:
            await db.execute(_sa_text("SELECT pg_advisory_xact_lock(:k)"), {"k": lock_key})
        except Exception:
            pass

    previous_hash = await next_previous_hash(db, user_id)

    # PLAN #1.3: write at the current canonical-payload version. New rows
    # always commit policy_evidence to the chain hash; pre-existing rows
    # stay on whatever version they were written at (verifier branches
    # per row, no retroactive rehashing).
    from ledger_verify import CURRENT_PAYLOAD_VERSION
    payload_version = CURRENT_PAYLOAD_VERSION

    # Canonical payload for the per-user hash chain (see ledger_verify.py).
    # ``policy_evidence`` is hashed at payload_version=2; ``authorization_reason``
    # is added at payload_version=3.
    entry_dict = {
        "id": entry_id,
        "user_id": user_id,
        "agent_id": agent_id,
        "run_id": run_id,
        "action_type": action_type,
        "action_detail": action_detail,
        "authorization_result": result,
        "created_at": created_at,
        "previous_hash": previous_hash,
        "policy_evidence": policy_evidence,
        "authorization_reason": reason or "",
    }
    integrity_hash = compute_chain_hash(entry_dict, payload_version=payload_version)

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
        previous_hash=previous_hash,
        source_platform=source_platform,
        ip_address=ip_address,
        scope_snapshot=scope_snapshot,
        policy_evidence=policy_evidence,
        payload_version=payload_version,
        created_at=created_at,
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

    # Write to data lake — store every governance decision with full context
    from models import AgentDataLake
    data_lake_hash = hashlib.sha256(
        json.dumps({"input": action_detail, "result": result, "reason": reason}, sort_keys=True, default=str).encode()
    ).hexdigest()
    lake_entry = AgentDataLake(
        id=new_id(),
        user_id=user_id,
        agent_id=agent_id,
        platform=source_platform or "api",
        external_run_id=run_id,
        event_type=f"action_{result}",
        action_type=action_type,
        input_data=action_detail,
        output_data={"result": result, "reason": reason},
        cost_usd=cost_usd,
        tokens_in=tokens,
        model_used=model,
        governance_result=result,
        governance_reason=reason,
        ledger_entry_id=entry_id,
        scope_id=scope_id or "",
        ip_address=ip_address,
        data_hash=data_lake_hash,
        run_duration_ms=duration_ms,
    )
    db.add(lake_entry)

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
        # PLAN #1.5: surface evidence to the policy adapter so it can flow
        # through PolicyDecision → ToolCallRecord.extra → AuditLog.details
        # without a second DB read.
        "policy_evidence": policy_evidence,
    }


# ── Observation-only chain writer ─────────────────────────────────────
#
# Helper for callers that produce a ledger row WITHOUT a fresh
# policy/budget/adapter decision — the action already happened upstream.
# They still belong on the per-user hash chain so /api/ledger/verify
# reports an unbroken chain for those users. This is the only legitimate
# non-pipeline ledger writer; any direct AccountabilityLedger(...)
# construction elsewhere is a regression.


async def append_observation(
    db: AsyncSession,
    *,
    user_id: str,
    agent_id: str,
    agent_name: str,
    action_type: str,
    action_detail: dict,
    source_platform: str,
    authorization_reason: str = "Observation — outcome already realized",
    cost_usd: float = 0.0,
    tokens_used: int = 0,
    model_used: str = "",
    duration_ms: int = 0,
    run_id: str = "",
    ip_address: str = "",
) -> str:
    """Append an OBSERVATION row to the per-user accountability chain.

    Use this when the action ALREADY HAPPENED outside the pipeline (BYOK
    proxy completed, legacy run imported from a third-party platform) and
    you only need the chain-of-custody record. Skips policy/budget/adapter
    — those are decision-time concerns and the decision is already made.

    The row lands on the SAME per-user hash chain as pipeline writes, with
    the SAME locking, the SAME hash function, and a fixed
    ``authorization_result='observed'`` so it's clearly distinguishable
    from authorize/deny/escalate decisions in the ledger view.

    Returns the new ledger_entry_id.

    Caller is responsible for transaction shape — does NOT commit. Mirror
    the pipeline pattern: open a transaction, call this, do any other
    related writes, then commit.
    """
    from ledger_verify import (
        CURRENT_PAYLOAD_VERSION,
        compute_chain_hash,
        next_previous_hash,
    )
    from sqlalchemy import text as _sa_text

    entry_id = new_id()
    created_at = datetime.now(timezone.utc)

    # Same per-user serialization as evaluate_action — without it, two
    # concurrent observations could compute the same previous_hash and
    # write rows that fail the chain walker.
    db_url = str(db.bind.engine.url) if db.bind is not None else ""
    is_sqlite = "sqlite" in db_url
    if is_sqlite:
        try:
            await db.execute(_sa_text("BEGIN IMMEDIATE"))
        except Exception:
            pass  # already in a transaction; outer holds the lock
    else:
        lock_key = int(hashlib.sha256(user_id.encode()).hexdigest()[:15], 16) % (2**31)
        try:
            await db.execute(_sa_text("SELECT pg_advisory_xact_lock(:k)"), {"k": lock_key})
        except Exception:
            pass

    previous_hash = await next_previous_hash(db, user_id)

    # Use the canonical "observed" result so the chain row is clearly an
    # observation rather than a decision. policy_evidence is None — there
    # was no policy evaluation, and the verifier handles that branch.
    result = "observed"
    entry_dict = {
        "id": entry_id,
        "user_id": user_id,
        "agent_id": agent_id,
        "run_id": run_id,
        "action_type": action_type,
        "action_detail": action_detail,
        "authorization_result": result,
        "created_at": created_at,
        "previous_hash": previous_hash,
        "policy_evidence": None,
        "authorization_reason": authorization_reason or "",
    }
    integrity_hash = compute_chain_hash(entry_dict, payload_version=CURRENT_PAYLOAD_VERSION)

    db.add(AccountabilityLedger(
        id=entry_id,
        user_id=user_id,
        agent_id=agent_id,
        agent_name=agent_name,
        run_id=run_id,
        action_type=action_type,
        action_detail=action_detail,
        authorization_result=result,
        authorization_reason=authorization_reason,
        scope_id=None,
        policy_id=None,
        cost_usd=cost_usd,
        tokens_used=tokens_used,
        model_used=model_used,
        duration_ms=duration_ms,
        input_hash="",
        integrity_hash=integrity_hash,
        previous_hash=previous_hash,
        source_platform=source_platform,
        ip_address=ip_address,
        scope_snapshot=None,
        policy_evidence=None,
        payload_version=CURRENT_PAYLOAD_VERSION,
        created_at=created_at,
    ))
    return entry_id
