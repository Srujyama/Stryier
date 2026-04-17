"""Governance Dashboard API — aggregates data from all governance systems."""

import logging
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, func, desc, and_
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import (
    User, GovernancePolicy, PolicyViolation, ComplianceFramework,
    ComplianceRequirement, RiskAssessment, AISystemRegistry,
    Approval, Budget, CostLog, Workflow, WorkflowRun, Agent, Chatbot,
)
from auth import get_current_user_or_api_key as get_current_user
from budget_service import get_or_create_account_budget

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/dashboard", tags=["governance-dashboard"])


@router.get("")
async def governance_dashboard(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Main governance dashboard — aggregated data across all governance systems."""
    now = datetime.now(timezone.utc)
    thirty_days_ago = now - timedelta(days=30)

    # ── Active policies ──
    active_policies_result = await db.execute(
        select(func.count(GovernancePolicy.id)).where(
            GovernancePolicy.user_id == user.id,
            GovernancePolicy.status == "active",
        )
    )
    active_policies = active_policies_result.scalar() or 0

    # ── Total violations (last 30 days) ──
    violations_result = await db.execute(
        select(func.count(PolicyViolation.id)).where(
            PolicyViolation.user_id == user.id,
            PolicyViolation.created_at >= thirty_days_ago,
        )
    )
    total_violations = violations_result.scalar() or 0

    # ── Pending approvals ──
    pending_approvals_result = await db.execute(
        select(func.count(Approval.id)).where(
            Approval.status == "pending",
        )
    )
    pending_approvals = pending_approvals_result.scalar() or 0

    # ── Total AI systems from registry ──
    total_systems_result = await db.execute(
        select(func.count(AISystemRegistry.id)).where(AISystemRegistry.user_id == user.id)
    )
    total_ai_systems = total_systems_result.scalar() or 0

    # ── High-risk systems ──
    high_risk_result = await db.execute(
        select(func.count(AISystemRegistry.id)).where(
            AISystemRegistry.user_id == user.id,
            AISystemRegistry.risk_level.in_(["high", "critical"]),
        )
    )
    high_risk_systems = high_risk_result.scalar() or 0

    # ── Compliance summary ──
    frameworks_result = await db.execute(
        select(ComplianceFramework).where(ComplianceFramework.user_id == user.id)
    )
    frameworks = frameworks_result.scalars().all()
    compliance_summary = []
    for fw in frameworks:
        pct = round((fw.completed_requirements / fw.total_requirements * 100) if fw.total_requirements > 0 else 0, 1)
        compliance_summary.append({
            "framework_key": fw.framework_key,
            "name": fw.name,
            "completion_pct": pct,
            "status": fw.status,
        })

    # ── Recent violations (last 10) ──
    recent_violations_result = await db.execute(
        select(PolicyViolation).where(
            PolicyViolation.user_id == user.id,
        ).order_by(desc(PolicyViolation.created_at)).limit(10)
    )
    recent_violations = []
    for v in recent_violations_result.scalars().all():
        recent_violations.append({
            "id": v.id,
            "policy_name": v.policy_name,
            "system_name": v.system_name,
            "action_taken": v.action_taken,
            "resolved": v.resolved,
            "created_at": v.created_at.isoformat() if v.created_at else None,
        })

    # ── Budget utilization ──
    # Spend is derived from CostLog (since the legacy counter was removed)
    # against the account-scope Budget cap.
    account = await get_or_create_account_budget(db, user.id)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    spend_q = await db.execute(
        select(func.coalesce(func.sum(CostLog.cost), 0.0))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= month_start)
    )
    current_spend = float(spend_q.scalar() or 0.0)
    await db.commit()
    budget_utilization = {
        "monthly_budget": account.amount,
        "current_spend": round(current_spend, 4),
        "utilization_pct": round(
            (current_spend / account.amount * 100) if account.amount > 0 else 0, 1
        ),
    }

    # ── Risk distribution ──
    risk_dist_result = await db.execute(
        select(RiskAssessment.risk_level, func.count(RiskAssessment.id)).where(
            RiskAssessment.user_id == user.id,
        ).group_by(RiskAssessment.risk_level)
    )
    risk_distribution = {"critical": 0, "high": 0, "medium": 0, "low": 0}
    for level, count in risk_dist_result.all():
        risk_distribution[level] = count

    # ── Governance score (computed) ──
    governance_score = _compute_governance_score(
        active_policies=active_policies,
        total_systems=total_ai_systems,
        high_risk_systems=high_risk_systems,
        compliance_summary=compliance_summary,
        budget_utilization=budget_utilization,
        total_violations=total_violations,
    )

    return {
        "governance_score": governance_score,
        "active_policies": active_policies,
        "total_violations": total_violations,
        "pending_approvals": pending_approvals,
        "total_ai_systems": total_ai_systems,
        "high_risk_systems": high_risk_systems,
        "compliance_summary": compliance_summary,
        "recent_violations": recent_violations,
        "budget_utilization": budget_utilization,
        "risk_distribution": risk_distribution,
    }


@router.get("/score")
async def governance_score_detail(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Detailed governance score breakdown."""
    # ── Policy coverage: % of registry systems that have at least one active policy ──
    total_systems_result = await db.execute(
        select(func.count(AISystemRegistry.id)).where(AISystemRegistry.user_id == user.id)
    )
    total_systems = total_systems_result.scalar() or 0

    active_policies_result = await db.execute(
        select(func.count(GovernancePolicy.id)).where(
            GovernancePolicy.user_id == user.id,
            GovernancePolicy.status == "active",
        )
    )
    active_policies = active_policies_result.scalar() or 0
    policy_coverage = min(100, round((active_policies / max(total_systems, 1)) * 100, 1))

    # ── Approval responsiveness ──
    # Avg time from creation to decision for recent approvals
    decided_result = await db.execute(
        select(Approval).where(
            Approval.status.in_(["approved", "rejected"]),
            Approval.decided_at.isnot(None),
        ).order_by(desc(Approval.decided_at)).limit(50)
    )
    decided = decided_result.scalars().all()
    if decided:
        response_times = []
        for a in decided:
            if a.decided_at and a.created_at:
                delta = (a.decided_at - a.created_at).total_seconds() / 60.0  # minutes
                response_times.append(delta)
        avg_response_min = round(sum(response_times) / len(response_times), 1) if response_times else 0
        # Score: under 15 min = 100, over 60 min = 0
        approval_responsiveness = max(0, min(100, round(100 - ((avg_response_min - 15) / 45 * 100), 1)))
    else:
        avg_response_min = 0
        approval_responsiveness = 100  # No approvals = perfect

    # ── Cost governance: % under budget ──
    account = await get_or_create_account_budget(db, user.id)
    await db.commit()
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    spend_q = await db.execute(
        select(func.coalesce(func.sum(CostLog.cost), 0.0))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= month_start)
    )
    current_spend = float(spend_q.scalar() or 0.0)
    if account.amount > 0:
        utilization = current_spend / account.amount
        cost_governance = max(0, min(100, round((1 - max(0, utilization - 0.5)) * 100, 1)))
    else:
        cost_governance = 50  # No budget set = neutral

    # ── Guardrail coverage: % of systems with guardrails ──
    with_guardrails_result = await db.execute(
        select(func.count(AISystemRegistry.id)).where(
            AISystemRegistry.user_id == user.id,
            AISystemRegistry.has_guardrails == True,
        )
    )
    with_guardrails = with_guardrails_result.scalar() or 0
    guardrail_coverage = round((with_guardrails / max(total_systems, 1)) * 100, 1)

    # ── Compliance progress: avg framework completion ──
    frameworks_result = await db.execute(
        select(ComplianceFramework).where(ComplianceFramework.user_id == user.id)
    )
    frameworks = frameworks_result.scalars().all()
    if frameworks:
        completion_pcts = [
            (fw.completed_requirements / fw.total_requirements * 100) if fw.total_requirements > 0 else 0
            for fw in frameworks
        ]
        compliance_progress = round(sum(completion_pcts) / len(completion_pcts), 1)
    else:
        compliance_progress = 0

    # ── Overall weighted average ──
    overall = round(
        policy_coverage * 0.25 +
        approval_responsiveness * 0.15 +
        cost_governance * 0.15 +
        guardrail_coverage * 0.25 +
        compliance_progress * 0.20,
        1
    )

    return {
        "policy_coverage": policy_coverage,
        "approval_responsiveness": approval_responsiveness,
        "cost_governance": cost_governance,
        "guardrail_coverage": guardrail_coverage,
        "compliance_progress": compliance_progress,
        "overall": overall,
        "details": {
            "avg_approval_response_min": avg_response_min,
            "total_systems": total_systems,
            "active_policies": active_policies,
            "systems_with_guardrails": with_guardrails,
            "frameworks_tracked": len(frameworks),
        },
    }


@router.get("/timeline")
async def governance_timeline(
    days: int = 30,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Governance events timeline combining violations, approvals, compliance updates, and risk changes."""
    if days < 1 or days > 365:
        raise HTTPException(400, "Days must be between 1 and 365")

    cutoff = datetime.now(timezone.utc) - timedelta(days=days)
    events = []

    # Violations
    violations_result = await db.execute(
        select(PolicyViolation).where(
            PolicyViolation.user_id == user.id,
            PolicyViolation.created_at >= cutoff,
        ).order_by(desc(PolicyViolation.created_at)).limit(100)
    )
    for v in violations_result.scalars().all():
        events.append({
            "type": "violation",
            "id": v.id,
            "title": f"Policy violation: {v.policy_name}",
            "description": f"System '{v.system_name or 'unknown'}' violated policy. Action: {v.action_taken or 'none'}",
            "severity": "high",
            "resolved": v.resolved,
            "timestamp": v.created_at.isoformat() if v.created_at else None,
        })

    # Approvals (recent decisions)
    approvals_result = await db.execute(
        select(Approval).where(
            Approval.status.in_(["approved", "rejected"]),
            Approval.decided_at.isnot(None),
            Approval.decided_at >= cutoff,
        ).order_by(desc(Approval.decided_at)).limit(50)
    )
    for a in approvals_result.scalars().all():
        events.append({
            "type": "approval",
            "id": a.id,
            "title": f"Approval {a.status}: {a.reason}",
            "description": f"Decided by {a.decided_by or 'system'}",
            "severity": "low" if a.status == "approved" else "medium",
            "resolved": True,
            "timestamp": a.decided_at.isoformat() if a.decided_at else None,
        })

    # Risk assessments
    risk_result = await db.execute(
        select(RiskAssessment).where(
            RiskAssessment.user_id == user.id,
            RiskAssessment.created_at >= cutoff,
        ).order_by(desc(RiskAssessment.created_at)).limit(50)
    )
    for r in risk_result.scalars().all():
        events.append({
            "type": "risk_assessment",
            "id": r.id,
            "title": f"Risk assessed: {r.system_name}",
            "description": f"Score: {r.risk_score}/100, Level: {r.risk_level}",
            "severity": r.risk_level if r.risk_level in ("high", "critical") else "low",
            "resolved": True,
            "timestamp": r.created_at.isoformat() if r.created_at else None,
        })

    # Sort all events by timestamp descending
    events.sort(key=lambda e: e.get("timestamp") or "", reverse=True)

    return {
        "events": events[:100],
        "total": len(events),
        "period_days": days,
    }


# ── Internal helper ──

def _compute_governance_score(
    active_policies: int,
    total_systems: int,
    high_risk_systems: int,
    compliance_summary: list,
    budget_utilization: dict,
    total_violations: int,
) -> int:
    """Compute an overall governance health score from 0-100."""
    score = 50  # Base score

    # Policies: +15 if any active, +5 more if ratio to systems is good
    if active_policies > 0:
        score += 15
        if total_systems > 0 and active_policies >= total_systems:
            score += 5

    # Risk management: deduct for high-risk systems
    if total_systems > 0:
        high_risk_pct = high_risk_systems / total_systems
        score -= int(high_risk_pct * 15)

    # Compliance: add up to 15 based on avg completion
    if compliance_summary:
        avg_completion = sum(c["completion_pct"] for c in compliance_summary) / len(compliance_summary)
        score += int(avg_completion / 100 * 15)

    # Budget: add up to 10 if under budget
    util_pct = budget_utilization.get("utilization_pct", 0)
    if util_pct <= 80:
        score += 10
    elif util_pct <= 100:
        score += 5

    # Violations: deduct for recent violations
    if total_violations == 0:
        score += 5
    elif total_violations <= 5:
        score -= 5
    else:
        score -= min(15, total_violations)

    return max(0, min(100, score))
