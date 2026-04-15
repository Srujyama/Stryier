"""Risk Assessment API — score and monitor AI system risks."""

import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import select, func, desc
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import (
    User, RiskAssessment, AISystemRegistry,
    Workflow, Agent, Chatbot, new_id,
)
from auth import get_current_user
from audit_helpers import audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/risk", tags=["governance-risk"])


# ── Helpers ──

def _risk_level_from_score(score: int) -> str:
    if score >= 80:
        return "critical"
    elif score >= 60:
        return "high"
    elif score >= 40:
        return "medium"
    return "low"


def _assessment_to_dict(a: RiskAssessment) -> dict:
    return {
        "id": a.id,
        "system_type": a.system_type,
        "system_id": a.system_id,
        "system_name": a.system_name,
        "risk_score": a.risk_score,
        "risk_level": a.risk_level,
        "factors": a.factors or {},
        "recommendations": a.recommendations or [],
        "assessed_by": a.assessed_by,
        "created_at": a.created_at.isoformat() if a.created_at else None,
        "updated_at": a.updated_at.isoformat() if a.updated_at else None,
    }


def _compute_risk_score(system_info: dict) -> tuple[int, dict, list]:
    """Compute a risk score from system properties. Returns (score, factors, recommendations)."""
    factors = {}
    recommendations = []

    # Guardrails factor (0-20): no guardrails = high risk
    has_guardrails = system_info.get("has_guardrails", False)
    factors["guardrails"] = 0 if has_guardrails else 20
    if not has_guardrails:
        recommendations.append("Enable guardrails (PII detection, content filtering) to reduce risk.")

    # Approval gates factor (0-15): no approval = higher risk
    has_approval = system_info.get("has_approval", False)
    factors["approval_gates"] = 0 if has_approval else 15
    if not has_approval:
        recommendations.append("Add human-in-the-loop approval gates for critical actions.")

    # Budget control factor (0-15)
    has_budget = system_info.get("has_budget", False)
    factors["budget_controls"] = 0 if has_budget else 15
    if not has_budget:
        recommendations.append("Set cost limits to prevent runaway spending.")

    # Customer-facing factor (0-20): customer-facing = higher risk
    is_customer_facing = system_info.get("customer_facing", False)
    factors["customer_facing"] = 20 if is_customer_facing else 0
    if is_customer_facing:
        recommendations.append("Customer-facing systems require additional monitoring and content moderation.")

    # Data sensitivity factor (0-15)
    data_class = system_info.get("data_classification", "internal")
    data_scores = {"public": 0, "internal": 5, "confidential": 10, "restricted": 15}
    factors["data_sensitivity"] = data_scores.get(data_class, 5)
    if data_class in ("confidential", "restricted"):
        recommendations.append(f"Data classification is '{data_class}' — ensure encryption and access controls.")

    # Autonomy level factor (0-15)
    autonomy = system_info.get("autonomy_level", "low")
    autonomy_scores = {"low": 0, "medium": 8, "high": 15}
    factors["autonomy_level"] = autonomy_scores.get(autonomy, 0)
    if autonomy in ("medium", "high"):
        recommendations.append("High-autonomy systems should have kill switches and action limits.")

    score = sum(factors.values())
    score = min(100, max(0, score))

    return score, factors, recommendations


async def _get_system_info(db: AsyncSession, user_id: str, system_type: str, system_id: str) -> dict:
    """Get system properties for risk assessment."""
    info = {
        "name": "Unknown",
        "has_guardrails": False,
        "has_approval": False,
        "has_budget": False,
        "customer_facing": False,
        "data_classification": "internal",
        "autonomy_level": "low",
    }

    if system_type == "workflow":
        result = await db.execute(select(Workflow).where(Workflow.id == system_id, Workflow.user_id == user_id))
        wf = result.scalar_one_or_none()
        if not wf:
            raise HTTPException(404, "Workflow not found")
        info["name"] = wf.name
        info["has_budget"] = (wf.budget_limit_per_run > 0 or wf.monthly_budget > 0)
        # Check if any approval nodes exist in canvas
        canvas = wf.canvas_data or {}
        nodes = canvas.get("nodes", [])
        info["has_approval"] = any(n.get("type") == "approval" or n.get("data", {}).get("type") == "approval" for n in nodes)
        info["has_guardrails"] = bool(getattr(wf, "compliance_tags", None))
        info["autonomy_level"] = "medium"

    elif system_type == "agent":
        result = await db.execute(select(Agent).where(Agent.id == system_id, Agent.user_id == user_id))
        agent = result.scalar_one_or_none()
        if not agent:
            raise HTTPException(404, "Agent not found")
        info["name"] = agent.name
        info["has_approval"] = agent.require_approval
        info["has_budget"] = agent.max_cost_per_run > 0
        info["has_guardrails"] = bool(agent.guardrails_config) or agent.sandbox_mode
        info["autonomy_level"] = "high"
        info["customer_facing"] = False

    elif system_type == "chatbot":
        result = await db.execute(select(Chatbot).where(Chatbot.id == system_id, Chatbot.user_id == user_id))
        cb = result.scalar_one_or_none()
        if not cb:
            raise HTTPException(404, "Chatbot not found")
        info["name"] = cb.name
        info["has_guardrails"] = cb.moderation_enabled
        info["customer_facing"] = True
        info["autonomy_level"] = "medium"

    else:
        # Check registry for external/other types
        result = await db.execute(
            select(AISystemRegistry).where(
                AISystemRegistry.id == system_id,
                AISystemRegistry.user_id == user_id,
            )
        )
        reg = result.scalar_one_or_none()
        if reg:
            info["name"] = reg.name
            info["has_guardrails"] = reg.has_guardrails
            info["has_approval"] = reg.has_approval_gates
            info["has_budget"] = reg.has_budget_cap
            info["customer_facing"] = reg.is_customer_facing
            info["data_classification"] = reg.data_classification
        else:
            raise HTTPException(404, f"System not found: {system_type}/{system_id}")

    return info


# ── Endpoints ──

@router.get("/stats")
async def risk_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Risk assessment statistics."""
    result = await db.execute(
        select(RiskAssessment).where(RiskAssessment.user_id == user.id)
    )
    assessments = result.scalars().all()

    if not assessments:
        return {
            "total_assessed": 0,
            "avg_score": 0,
            "distribution": {"critical": 0, "high": 0, "medium": 0, "low": 0},
        }

    scores = [a.risk_score for a in assessments]
    distribution = {"critical": 0, "high": 0, "medium": 0, "low": 0}
    for a in assessments:
        level = a.risk_level or "low"
        distribution[level] = distribution.get(level, 0) + 1

    return {
        "total_assessed": len(assessments),
        "avg_score": round(sum(scores) / len(scores), 1),
        "distribution": distribution,
    }


@router.get("/categories")
async def risk_categories(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Risk category scores aggregated across all assessed systems."""
    result = await db.execute(
        select(RiskAssessment).where(RiskAssessment.user_id == user.id)
    )
    assessments = result.scalars().all()

    # Aggregate factor scores into risk categories
    categories = {
        "bias": {"score": 0, "label": "Bias & Fairness", "description": "Risk of discriminatory or biased outputs"},
        "privacy": {"score": 0, "label": "Privacy", "description": "Risk of PII exposure or data leakage"},
        "operational": {"score": 0, "label": "Operational", "description": "Risk of system failures or cost overruns"},
        "regulatory": {"score": 0, "label": "Regulatory", "description": "Risk of non-compliance with regulations"},
        "security": {"score": 0, "label": "Security", "description": "Risk of unauthorized access or misuse"},
        "transparency": {"score": 0, "label": "Transparency", "description": "Risk of insufficient explainability"},
    }

    if not assessments:
        return {"categories": categories}

    count = len(assessments)
    for a in assessments:
        factors = a.factors or {}
        # Map factors to categories
        categories["bias"]["score"] += factors.get("customer_facing", 0)
        categories["privacy"]["score"] += factors.get("data_sensitivity", 0)
        categories["operational"]["score"] += factors.get("budget_controls", 0) + factors.get("autonomy_level", 0)
        categories["regulatory"]["score"] += factors.get("guardrails", 0)
        categories["security"]["score"] += factors.get("approval_gates", 0)
        categories["transparency"]["score"] += factors.get("autonomy_level", 0)

    # Average and normalize to 0-100
    max_possible = {"bias": 20, "privacy": 15, "operational": 30, "regulatory": 20, "security": 15, "transparency": 15}
    for key in categories:
        raw_avg = categories[key]["score"] / count
        mp = max_possible.get(key, 20)
        categories[key]["score"] = round(min(100, (raw_avg / mp) * 100), 1)

    return {"categories": categories}


@router.get("")
async def list_assessments(
    system_type: Optional[str] = None,
    risk_level: Optional[str] = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all risk assessments."""
    query = select(RiskAssessment).where(RiskAssessment.user_id == user.id)
    if system_type:
        query = query.where(RiskAssessment.system_type == system_type)
    if risk_level:
        query = query.where(RiskAssessment.risk_level == risk_level)
    query = query.order_by(desc(RiskAssessment.risk_score))

    result = await db.execute(query)
    assessments = result.scalars().all()
    return {"assessments": [_assessment_to_dict(a) for a in assessments]}


@router.post("/assess/{system_type}/{system_id}")
async def assess_system(
    system_type: str,
    system_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Run a risk assessment on a specific system."""
    if system_type not in ("workflow", "agent", "chatbot", "model", "api", "external"):
        raise HTTPException(400, "Invalid system_type")

    system_info = await _get_system_info(db, user.id, system_type, system_id)
    score, factors, recommendations = _compute_risk_score(system_info)
    risk_level = _risk_level_from_score(score)

    # Upsert: find existing assessment for this system
    existing_result = await db.execute(
        select(RiskAssessment).where(
            RiskAssessment.user_id == user.id,
            RiskAssessment.system_type == system_type,
            RiskAssessment.system_id == system_id,
        )
    )
    assessment = existing_result.scalar_one_or_none()

    if assessment:
        assessment.risk_score = score
        assessment.risk_level = risk_level
        assessment.factors = factors
        assessment.recommendations = recommendations
        assessment.system_name = system_info["name"]
        assessment.assessed_by = user.email
        assessment.updated_at = datetime.now(timezone.utc)
    else:
        assessment = RiskAssessment(
            id=new_id(),
            user_id=user.id,
            system_type=system_type,
            system_id=system_id,
            system_name=system_info["name"],
            risk_score=score,
            risk_level=risk_level,
            factors=factors,
            recommendations=recommendations,
            assessed_by=user.email,
        )
        db.add(assessment)

    # Also update the registry entry if it exists
    reg_result = await db.execute(
        select(AISystemRegistry).where(
            AISystemRegistry.user_id == user.id,
            AISystemRegistry.linked_system_id == system_id,
        )
    )
    reg_entry = reg_result.scalar_one_or_none()
    if reg_entry:
        reg_entry.risk_level = risk_level

    await db.commit()
    await db.refresh(assessment)

    await audit_log(db, user.id, "risk_assessed", "risk_assessment", assessment.id, {
        "system": f"{system_type}/{system_id}",
        "score": score,
        "level": risk_level,
    }, request)

    return _assessment_to_dict(assessment)


@router.get("/{assessment_id}")
async def get_assessment(
    assessment_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a single risk assessment detail."""
    result = await db.execute(
        select(RiskAssessment).where(RiskAssessment.id == assessment_id, RiskAssessment.user_id == user.id)
    )
    assessment = result.scalar_one_or_none()
    if not assessment:
        raise HTTPException(404, "Assessment not found")
    return _assessment_to_dict(assessment)


@router.post("/batch")
async def batch_assess(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Run risk assessment on all registered systems."""
    results = []
    errors = []

    # Gather all systems
    systems = []

    # Workflows
    wf_result = await db.execute(select(Workflow).where(Workflow.user_id == user.id))
    for wf in wf_result.scalars().all():
        systems.append(("workflow", wf.id))

    # Agents
    ag_result = await db.execute(select(Agent).where(Agent.user_id == user.id))
    for ag in ag_result.scalars().all():
        systems.append(("agent", ag.id))

    # Chatbots
    cb_result = await db.execute(select(Chatbot).where(Chatbot.user_id == user.id))
    for cb in cb_result.scalars().all():
        systems.append(("chatbot", cb.id))

    for system_type, system_id in systems:
        try:
            system_info = await _get_system_info(db, user.id, system_type, system_id)
            score, factors, recommendations = _compute_risk_score(system_info)
            risk_level = _risk_level_from_score(score)

            # Upsert
            existing = await db.execute(
                select(RiskAssessment).where(
                    RiskAssessment.user_id == user.id,
                    RiskAssessment.system_type == system_type,
                    RiskAssessment.system_id == system_id,
                )
            )
            assessment = existing.scalar_one_or_none()

            if assessment:
                assessment.risk_score = score
                assessment.risk_level = risk_level
                assessment.factors = factors
                assessment.recommendations = recommendations
                assessment.system_name = system_info["name"]
                assessment.assessed_by = user.email
                assessment.updated_at = datetime.now(timezone.utc)
            else:
                assessment = RiskAssessment(
                    id=new_id(),
                    user_id=user.id,
                    system_type=system_type,
                    system_id=system_id,
                    system_name=system_info["name"],
                    risk_score=score,
                    risk_level=risk_level,
                    factors=factors,
                    recommendations=recommendations,
                    assessed_by=user.email,
                )
                db.add(assessment)

            results.append({
                "system_type": system_type,
                "system_id": system_id,
                "system_name": system_info["name"],
                "risk_score": score,
                "risk_level": risk_level,
            })
        except Exception as e:
            errors.append({"system_type": system_type, "system_id": system_id, "error": str(e)})

    await db.commit()

    await audit_log(db, user.id, "risk_batch_assessed", "risk_assessment", "", {
        "assessed": len(results),
        "errors": len(errors),
    }, request)

    return {
        "assessed": len(results),
        "errors": len(errors),
        "results": results,
        "error_details": errors,
    }
