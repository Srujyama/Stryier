"""Policy Engine API — CRUD for governance policies with enforcement logic."""

import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select, func, and_, desc
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import User, GovernancePolicy, PolicyViolation, new_id
from auth import get_current_user_or_api_key as get_current_user
from audit_helpers import audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/policies", tags=["governance-policies"])

# ── Pydantic schemas ──

VALID_POLICY_TYPES = {
    "approval",
    "cost_limit",
    "pii_handling",
    "content_filter",
    "rate_limit",
    "timeout",
    # `compliance` is the type used by every policy pack in routes_policy_packs.py
    # and is enforced in governance_engine.py. Omitting it here would break round-
    # tripping any pack-deployed policy through PUT /policies/{id} and would let
    # those rows silently fail validation if a user reorders or edits them.
    "compliance",
}
VALID_SEVERITIES = {"critical", "high", "medium", "low"}
VALID_ENFORCEMENT_ACTIONS = {"block", "pause", "alert", "log"}
VALID_SCOPES = {"all", "workflows", "agents", "chatbots"}
VALID_STATUSES = {"active", "draft", "disabled"}


class PolicyCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    description: str = ""
    policy_type: str = Field(..., min_length=1)
    severity: str = "medium"
    config: dict = {}
    status: str = "draft"
    enforcement_action: str = "block"
    scope: str = "all"


class PolicyUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    policy_type: Optional[str] = None
    severity: Optional[str] = None
    config: Optional[dict] = None
    status: Optional[str] = None
    enforcement_action: Optional[str] = None
    scope: Optional[str] = None


class ViolationResolve(BaseModel):
    notes: str = ""


# ── Helper ──

def _validate_policy_fields(data: dict):
    if "policy_type" in data and data["policy_type"] not in VALID_POLICY_TYPES:
        raise HTTPException(400, f"Invalid policy_type. Must be one of: {', '.join(VALID_POLICY_TYPES)}")
    if "severity" in data and data["severity"] not in VALID_SEVERITIES:
        raise HTTPException(400, f"Invalid severity. Must be one of: {', '.join(VALID_SEVERITIES)}")
    if "enforcement_action" in data and data["enforcement_action"] not in VALID_ENFORCEMENT_ACTIONS:
        raise HTTPException(400, f"Invalid enforcement_action. Must be one of: {', '.join(VALID_ENFORCEMENT_ACTIONS)}")
    if "scope" in data and data["scope"] not in VALID_SCOPES:
        raise HTTPException(400, f"Invalid scope. Must be one of: {', '.join(VALID_SCOPES)}")
    if "status" in data and data["status"] not in VALID_STATUSES:
        raise HTTPException(400, f"Invalid status. Must be one of: {', '.join(VALID_STATUSES)}")


def _policy_to_dict(p: GovernancePolicy) -> dict:
    return {
        "id": p.id,
        "name": p.name,
        "description": p.description,
        "policy_type": p.policy_type,
        "severity": p.severity,
        "config": p.config or {},
        "status": p.status,
        # Frontend checks ``is_active`` as a boolean in the Policies table
        # (src/pages/PoliciesPage.tsx:177). Derive it from the canonical
        # string status so the active/paused badge matches the dashboard
        # count, which also gates on status == "active".
        "is_active": p.status == "active",
        "enforcement_action": p.enforcement_action,
        "scope": p.scope,
        "violation_count": p.violation_count,
        "last_triggered_at": p.last_triggered_at.isoformat() if p.last_triggered_at else None,
        "created_at": p.created_at.isoformat() if p.created_at else None,
        "updated_at": p.updated_at.isoformat() if p.updated_at else None,
    }


def _violation_to_dict(v: PolicyViolation) -> dict:
    return {
        "id": v.id,
        "policy_id": v.policy_id,
        "policy_name": v.policy_name,
        "system_type": v.system_type,
        "system_id": v.system_id,
        "system_name": v.system_name,
        "violation_details": v.violation_details or {},
        "action_taken": v.action_taken,
        "resolved": v.resolved,
        "resolved_at": v.resolved_at.isoformat() if v.resolved_at else None,
        "resolved_by": v.resolved_by,
        "created_at": v.created_at.isoformat() if v.created_at else None,
    }


# ── Policy stats (defined before CRUD so /stats doesn't clash with /{id}) ──

@router.get("/stats")
async def get_policy_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get policy statistics."""
    # Active policies
    active_result = await db.execute(
        select(func.count(GovernancePolicy.id)).where(
            GovernancePolicy.user_id == user.id,
            GovernancePolicy.status == "active",
        )
    )
    active_count = active_result.scalar() or 0

    # Total policies
    total_result = await db.execute(
        select(func.count(GovernancePolicy.id)).where(GovernancePolicy.user_id == user.id)
    )
    total_count = total_result.scalar() or 0

    # Total violations
    violation_result = await db.execute(
        select(func.count(PolicyViolation.id)).where(PolicyViolation.user_id == user.id)
    )
    total_violations = violation_result.scalar() or 0

    # Unresolved violations
    unresolved_result = await db.execute(
        select(func.count(PolicyViolation.id)).where(
            PolicyViolation.user_id == user.id,
            PolicyViolation.resolved == False,
        )
    )
    unresolved_violations = unresolved_result.scalar() or 0

    # Enforcement rate (% of violations where action was taken)
    enforced_result = await db.execute(
        select(func.count(PolicyViolation.id)).where(
            PolicyViolation.user_id == user.id,
            PolicyViolation.action_taken.in_(["blocked", "paused"]),
        )
    )
    enforced_count = enforced_result.scalar() or 0
    enforcement_rate = round((enforced_count / total_violations * 100) if total_violations > 0 else 100, 1)

    # By severity
    severity_result = await db.execute(
        select(GovernancePolicy.severity, func.count(GovernancePolicy.id)).where(
            GovernancePolicy.user_id == user.id,
            GovernancePolicy.status == "active",
        ).group_by(GovernancePolicy.severity)
    )
    by_severity = {row[0]: row[1] for row in severity_result.all()}

    return {
        "active_policies": active_count,
        "total_policies": total_count,
        "total_violations": total_violations,
        "unresolved_violations": unresolved_violations,
        "enforcement_rate": enforcement_rate,
        "by_severity": by_severity,
    }


@router.post("/templates")
async def get_policy_templates(
    user: User = Depends(get_current_user),
):
    """Get pre-built policy templates for common governance frameworks."""
    templates = {
        "eu_ai_act": [
            {
                "name": "EU AI Act — High-Risk System Approval",
                "description": "Require human approval for all high-risk AI system outputs before deployment.",
                "policy_type": "approval",
                "severity": "critical",
                "enforcement_action": "block",
                "scope": "all",
                "config": {"risk_levels": ["high", "critical"], "require_documentation": True},
            },
            {
                "name": "EU AI Act — Transparency Logging",
                "description": "Log all AI system interactions for transparency and auditability.",
                "policy_type": "content_filter",
                "severity": "high",
                "enforcement_action": "log",
                "scope": "all",
                "config": {"log_inputs": True, "log_outputs": True, "retention_days": 365},
            },
        ],
        "nist_ai_rmf": [
            {
                "name": "NIST RMF — PII Detection and Masking",
                "description": "Detect and mask personally identifiable information in AI outputs.",
                "policy_type": "pii_handling",
                "severity": "high",
                "enforcement_action": "block",
                "scope": "all",
                "config": {"detect_ssn": True, "detect_email": True, "detect_phone": True, "action": "mask"},
            },
            {
                "name": "NIST RMF — Cost Governance",
                "description": "Enforce per-run cost limits to prevent budget overruns.",
                "policy_type": "cost_limit",
                "severity": "medium",
                "enforcement_action": "block",
                "scope": "all",
                "config": {"max_per_run": 5.0, "max_daily": 50.0, "alert_at_pct": 80},
            },
        ],
        "iso_42001": [
            {
                "name": "ISO 42001 — Content Safety Filter",
                "description": "Filter AI outputs for harmful, biased, or inappropriate content.",
                "policy_type": "content_filter",
                "severity": "high",
                "enforcement_action": "block",
                "scope": "all",
                "config": {"block_categories": ["hate_speech", "violence", "self_harm", "sexual"], "sensitivity": "high"},
            },
            {
                "name": "ISO 42001 — Rate Limiting",
                "description": "Enforce rate limits to ensure responsible resource utilization.",
                "policy_type": "rate_limit",
                "severity": "medium",
                "enforcement_action": "pause",
                "scope": "all",
                "config": {"max_requests_per_minute": 60, "max_requests_per_hour": 1000},
            },
        ],
        "colorado_sb24_205": [
            {
                "name": "Colorado SB24-205 — Discrimination Risk Assessment",
                "description": "Require impact assessments for AI systems that make consequential decisions.",
                "policy_type": "approval",
                "severity": "critical",
                "enforcement_action": "block",
                "scope": "all",
                "config": {"require_impact_assessment": True, "annual_review": True, "consumer_notification": True},
            },
            {
                "name": "Colorado SB24-205 — Consumer Disclosure",
                "description": "Ensure consumers are notified when interacting with AI systems.",
                "policy_type": "content_filter",
                "severity": "high",
                "enforcement_action": "alert",
                "scope": "chatbots",
                "config": {"require_disclosure": True, "disclosure_text": "You are interacting with an AI system."},
            },
        ],
    }
    return {"templates": templates}


# ── CRUD ──

@router.get("")
async def list_policies(
    status: Optional[str] = None,
    policy_type: Optional[str] = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all governance policies for the current user."""
    # Do NOT call ensure_user_defaults here. A GET endpoint is not the
    # place to seed — the "zero rows means never seeded" heuristic this
    # used to run on was what caused seeded policies to resurrect every
    # time a user deleted them (they'd reload the page, GET fired the
    # re-seed, rows came back). Seeding is a one-time signup-path
    # action; see backend/user_defaults.py and backend/auth.py.
    query = select(GovernancePolicy).where(GovernancePolicy.user_id == user.id)
    if status:
        query = query.where(GovernancePolicy.status == status)
    if policy_type:
        query = query.where(GovernancePolicy.policy_type == policy_type)
    query = query.order_by(desc(GovernancePolicy.created_at))

    result = await db.execute(query)
    policies = result.scalars().all()
    return {"policies": [_policy_to_dict(p) for p in policies]}


@router.post("")
async def create_policy(
    body: PolicyCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a new governance policy."""
    data = body.model_dump()
    _validate_policy_fields(data)

    policy = GovernancePolicy(
        id=new_id(),
        user_id=user.id,
        **data,
    )
    db.add(policy)
    await db.commit()
    await db.refresh(policy)

    await audit_log(db, user.id, "policy_created", "governance_policy", policy.id, {"name": policy.name, "type": policy.policy_type}, request)
    return _policy_to_dict(policy)


# ── Violations ──
# MUST be declared before `/{policy_id}` so FastAPI matches the literal path
# `/violations` before the path-param `/{policy_id}` swallows it.

@router.get("/violations", name="list_violations_under_policies")
async def list_violations(
    policy_id: Optional[str] = None,
    resolved: Optional[bool] = None,
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List policy violations with optional filtering."""
    query = select(PolicyViolation).where(PolicyViolation.user_id == user.id)
    if policy_id:
        query = query.where(PolicyViolation.policy_id == policy_id)
    if resolved is not None:
        query = query.where(PolicyViolation.resolved == resolved)
    query = query.order_by(desc(PolicyViolation.created_at)).offset(offset).limit(limit)

    result = await db.execute(query)
    violations = result.scalars().all()

    count_query = select(func.count(PolicyViolation.id)).where(PolicyViolation.user_id == user.id)
    if policy_id:
        count_query = count_query.where(PolicyViolation.policy_id == policy_id)
    if resolved is not None:
        count_query = count_query.where(PolicyViolation.resolved == resolved)
    total = (await db.execute(count_query)).scalar() or 0

    return {
        "violations": [_violation_to_dict(v) for v in violations],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.post("/violations/{violation_id}/resolve", name="resolve_violation_under_policies")
async def resolve_violation(
    violation_id: str,
    body: ViolationResolve,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Resolve a policy violation."""
    result = await db.execute(
        select(PolicyViolation).where(PolicyViolation.id == violation_id, PolicyViolation.user_id == user.id)
    )
    violation = result.scalar_one_or_none()
    if not violation:
        raise HTTPException(404, "Violation not found")

    if violation.resolved:
        raise HTTPException(400, "Violation is already resolved")

    violation.resolved = True
    violation.resolved_at = datetime.now(timezone.utc)
    violation.resolved_by = user.email
    if body.notes:
        violation.violation_details = {**(violation.violation_details or {}), "resolution_notes": body.notes}

    await db.commit()
    await db.refresh(violation)

    await audit_log(db, user.id, "violation_resolved", "policy_violation", violation.id, {"policy_id": violation.policy_id, "notes": body.notes}, request)
    return _violation_to_dict(violation)


# ── Policy CRUD by ID ──

@router.get("/{policy_id}")
async def get_policy(
    policy_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a single governance policy."""
    result = await db.execute(
        select(GovernancePolicy).where(GovernancePolicy.id == policy_id, GovernancePolicy.user_id == user.id)
    )
    policy = result.scalar_one_or_none()
    if not policy:
        raise HTTPException(404, "Policy not found")
    return _policy_to_dict(policy)


@router.put("/{policy_id}")
async def update_policy(
    policy_id: str,
    body: PolicyUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update a governance policy."""
    result = await db.execute(
        select(GovernancePolicy).where(GovernancePolicy.id == policy_id, GovernancePolicy.user_id == user.id)
    )
    policy = result.scalar_one_or_none()
    if not policy:
        raise HTTPException(404, "Policy not found")

    changes = body.model_dump(exclude_unset=True)
    _validate_policy_fields(changes)

    for field, value in changes.items():
        setattr(policy, field, value)
    policy.updated_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(policy)

    await audit_log(db, user.id, "policy_updated", "governance_policy", policy.id, {"changes": changes}, request)
    return _policy_to_dict(policy)


@router.delete("/{policy_id}")
async def delete_policy(
    policy_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a governance policy."""
    result = await db.execute(
        select(GovernancePolicy).where(GovernancePolicy.id == policy_id, GovernancePolicy.user_id == user.id)
    )
    policy = result.scalar_one_or_none()
    if not policy:
        raise HTTPException(404, "Policy not found")

    policy_name = policy.name
    await db.delete(policy)
    await db.commit()

    await audit_log(db, user.id, "policy_deleted", "governance_policy", policy_id, {"name": policy_name}, request)
    return {"ok": True}


@router.post("/{policy_id}/toggle")
async def toggle_policy(
    policy_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Toggle a policy between active and disabled."""
    result = await db.execute(
        select(GovernancePolicy).where(GovernancePolicy.id == policy_id, GovernancePolicy.user_id == user.id)
    )
    policy = result.scalar_one_or_none()
    if not policy:
        raise HTTPException(404, "Policy not found")

    policy.status = "disabled" if policy.status == "active" else "active"
    policy.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(policy)

    await audit_log(db, user.id, "policy_toggled", "governance_policy", policy.id, {"new_status": policy.status}, request)
    return _policy_to_dict(policy)


# Violation routes are declared earlier in the file (before `/{policy_id}`) so
# FastAPI matches `/violations` as a literal path instead of `{policy_id}="violations"`.
