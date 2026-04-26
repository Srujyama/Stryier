"""Compliance Framework API — track regulatory compliance with checklists."""

import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import select, func, and_, desc
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import (
    ComplianceExportJob,
    ComplianceFramework,
    ComplianceRequirement,
    User,
    new_id,
)
from auth import get_current_user_or_api_key as get_current_user
from audit_helpers import audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/compliance", tags=["governance-compliance"])

VALID_STATUSES = {"met", "partial", "not_met", "not_applicable"}

# ── Framework definitions with requirements ──

FRAMEWORK_DEFINITIONS = {
    "eu_ai_act": {
        "name": "EU AI Act",
        "requirements": [
            {"section": "Art. 9", "text": "Risk management system established and maintained throughout AI system lifecycle", "category": "both"},
            {"section": "Art. 10", "text": "Data governance and management practices for training, validation, and testing datasets", "category": "developer"},
            {"section": "Art. 11", "text": "Technical documentation drawn up and kept up to date", "category": "developer"},
            {"section": "Art. 12", "text": "Record-keeping and automatic logging capabilities implemented", "category": "both"},
            {"section": "Art. 13", "text": "Transparency and provision of information to deployers ensured", "category": "developer"},
            {"section": "Art. 14", "text": "Human oversight measures designed and implemented", "category": "both"},
            {"section": "Art. 15", "text": "Accuracy, robustness, and cybersecurity requirements met", "category": "developer"},
            {"section": "Art. 26", "text": "Deployer obligations: use AI system in accordance with instructions", "category": "deployer"},
            {"section": "Art. 27", "text": "Fundamental rights impact assessment for high-risk AI systems", "category": "deployer"},
            {"section": "Art. 50", "text": "Transparency obligations for AI-generated content", "category": "both"},
        ],
    },
    "nist_ai_rmf": {
        "name": "NIST AI RMF",
        "requirements": [
            {"section": "GOVERN 1", "text": "Policies, processes, procedures, and practices for AI risk management are in place and implemented", "category": "general"},
            {"section": "GOVERN 2", "text": "Accountability structures are in place so that the appropriate teams are empowered and responsible", "category": "general"},
            {"section": "MAP 1", "text": "Context is established and understood for AI system risk assessment", "category": "general"},
            {"section": "MAP 2", "text": "Categorization of the AI system is performed to inform risk management", "category": "general"},
            {"section": "MAP 3", "text": "AI capabilities, targeted usage, goals, and expected benefits are understood", "category": "general"},
            {"section": "MEASURE 1", "text": "Appropriate methods and metrics are identified and applied for risk measurement", "category": "general"},
            {"section": "MEASURE 2", "text": "AI systems are evaluated for trustworthy characteristics", "category": "general"},
            {"section": "MANAGE 1", "text": "AI risks based on assessments and other analytical output are prioritized and responded to", "category": "general"},
            {"section": "MANAGE 2", "text": "Strategies to maximize AI benefits and minimize negative impacts are planned and implemented", "category": "general"},
            {"section": "MANAGE 3", "text": "AI risks and benefits from third-party entities are managed", "category": "general"},
        ],
    },
    "iso_42001": {
        "name": "ISO 42001",
        "requirements": [
            {"section": "4.1", "text": "Understanding the organization and its context for AI management", "category": "general"},
            {"section": "4.2", "text": "Understanding the needs and expectations of interested parties", "category": "general"},
            {"section": "5.1", "text": "Leadership and commitment to AI management system", "category": "general"},
            {"section": "5.2", "text": "AI policy established, communicated, and maintained", "category": "general"},
            {"section": "6.1", "text": "Actions to address risks and opportunities identified and planned", "category": "general"},
            {"section": "6.2", "text": "AI objectives established and planning to achieve them", "category": "general"},
            {"section": "7.1", "text": "Resources determined and provided for AI management system", "category": "general"},
            {"section": "8.1", "text": "Operational planning and control for AI processes", "category": "general"},
            {"section": "9.1", "text": "Monitoring, measurement, analysis, and evaluation performed", "category": "general"},
            {"section": "10.1", "text": "Continual improvement of AI management system suitability and effectiveness", "category": "general"},
        ],
    },
    "colorado_sb24_205": {
        "name": "Colorado SB24-205",
        "requirements": [
            # Developer obligations
            {"section": "DEV-1", "text": "Provide a model card with general information about the AI system, including intended uses and known limitations", "category": "developer"},
            {"section": "DEV-2", "text": "Provide a dataset card documenting training data sources, composition, and preprocessing steps", "category": "developer"},
            {"section": "DEV-3", "text": "Provide documentation of known limitations, failure modes, and inappropriate use cases", "category": "developer"},
            {"section": "DEV-4", "text": "Conduct and document fairness evaluation including testing for algorithmic discrimination", "category": "developer"},
            {"section": "DEV-5", "text": "Notify the Attorney General of any known or reasonably foreseeable risk of algorithmic discrimination", "category": "developer"},
            {"section": "DEV-6", "text": "Make available a public summary of the types of high-risk AI systems developed and managed", "category": "developer"},
            # Deployer obligations
            {"section": "DEP-1", "text": "Complete an impact assessment before deploying a high-risk AI system for consequential decisions", "category": "deployer"},
            {"section": "DEP-2", "text": "Conduct a discrimination risk analysis identifying potential algorithmic discrimination risks", "category": "deployer"},
            {"section": "DEP-3", "text": "Develop and implement a mitigation plan to address identified discrimination risks", "category": "deployer"},
            {"section": "DEP-4", "text": "Implement a risk management program governing the deployment and use of high-risk AI systems", "category": "deployer"},
            {"section": "DEP-5", "text": "Document all personnel involved in AI system deployment decisions and their qualifications", "category": "deployer"},
            {"section": "DEP-6", "text": "Provide consumer notification that an AI system is being used to make consequential decisions", "category": "deployer"},
            {"section": "DEP-7", "text": "Include specific disclosure details: type of AI system, purpose, contact information, and explanation of the decision", "category": "deployer"},
            {"section": "DEP-8", "text": "Provide consumers an option to opt out of AI-driven consequential decisions where feasible", "category": "deployer"},
            {"section": "DEP-9", "text": "Offer opportunity for human review of adverse AI-driven consequential decisions", "category": "deployer"},
            {"section": "DEP-10", "text": "Allow consumers to correct personal data used by the AI system in decision-making", "category": "deployer"},
            {"section": "DEP-11", "text": "Retain all records related to high-risk AI system deployments for a minimum of 3 years", "category": "deployer"},
            {"section": "DEP-12", "text": "Conduct annual review of deployed high-risk AI systems to assess continued compliance and effectiveness", "category": "deployer"},
        ],
    },
    "soc2": {
        "name": "SOC 2",
        "requirements": [
            {"section": "CC1.1", "text": "Control environment: integrity and ethical values demonstrated", "category": "general"},
            {"section": "CC2.1", "text": "Information and communication: relevant quality information obtained and used", "category": "general"},
            {"section": "CC3.1", "text": "Risk assessment: objectives specified with sufficient clarity for risk identification", "category": "general"},
            {"section": "CC4.1", "text": "Monitoring activities: ongoing evaluations and separate evaluations performed", "category": "general"},
            {"section": "CC5.1", "text": "Control activities: policies and procedures established and deployed", "category": "general"},
            {"section": "CC6.1", "text": "Logical and physical access controls implemented for AI systems", "category": "general"},
            {"section": "CC7.1", "text": "System operations: infrastructure, software, and data monitored for anomalies", "category": "general"},
            {"section": "CC8.1", "text": "Change management: changes to AI systems authorized, designed, and implemented", "category": "general"},
        ],
    },
    "gdpr": {
        "name": "GDPR",
        "requirements": [
            {"section": "Art. 5", "text": "Data processing principles: lawfulness, fairness, transparency, purpose limitation, data minimization", "category": "both"},
            {"section": "Art. 6", "text": "Lawful basis for processing personal data identified and documented", "category": "both"},
            {"section": "Art. 13-14", "text": "Information provided to data subjects about automated decision-making including AI", "category": "deployer"},
            {"section": "Art. 22", "text": "Safeguards for automated individual decision-making including profiling", "category": "deployer"},
            {"section": "Art. 25", "text": "Data protection by design and by default implemented in AI systems", "category": "developer"},
            {"section": "Art. 30", "text": "Records of processing activities maintained for AI-related processing", "category": "both"},
            {"section": "Art. 35", "text": "Data protection impact assessment conducted for high-risk AI processing", "category": "deployer"},
            {"section": "Art. 44-49", "text": "Cross-border data transfer safeguards for AI training and inference data", "category": "both"},
        ],
    },
}


# ── Pydantic schemas ──

class RequirementUpdate(BaseModel):
    status: Optional[str] = None
    evidence_notes: Optional[str] = None


# ── Helper ──

def _framework_to_dict(f: ComplianceFramework) -> dict:
    pct = round((f.completed_requirements / f.total_requirements * 100) if f.total_requirements > 0 else 0, 1)
    return {
        "id": f.id,
        "framework_key": f.framework_key,
        "name": f.name,
        "total_requirements": f.total_requirements,
        "completed_requirements": f.completed_requirements,
        "completion_pct": pct,
        "status": f.status,
        "deadline": f.deadline,
        "last_updated": f.last_updated.isoformat() if f.last_updated else None,
    }


def _req_to_dict(r: ComplianceRequirement) -> dict:
    return {
        "id": r.id,
        "framework_id": r.framework_id,
        "framework_key": r.framework_key,
        "section": r.section,
        "requirement_text": r.requirement_text,
        "status": r.status,
        "evidence_notes": r.evidence_notes,
        "category": r.category,
        "auto_status": r.auto_status or None,
        "auto_evidence": r.auto_evidence or None,
        "manual_override": bool(r.manual_override),
        "last_auto_checked_at": (
            r.last_auto_checked_at.isoformat() if r.last_auto_checked_at else None
        ),
        "updated_at": r.updated_at.isoformat() if r.updated_at else None,
    }


async def _recompute_framework_progress(db: AsyncSession, framework: ComplianceFramework):
    """Recompute completed_requirements and status for a framework."""
    met_result = await db.execute(
        select(func.count(ComplianceRequirement.id)).where(
            ComplianceRequirement.framework_id == framework.id,
            ComplianceRequirement.status.in_(["met", "not_applicable"]),
        )
    )
    completed = met_result.scalar() or 0

    partial_result = await db.execute(
        select(func.count(ComplianceRequirement.id)).where(
            ComplianceRequirement.framework_id == framework.id,
            ComplianceRequirement.status == "partial",
        )
    )
    partial = partial_result.scalar() or 0

    framework.completed_requirements = completed
    # Empty framework (total_requirements == 0) must NOT auto-mark itself
    # "compliant" — `0 >= 0` would otherwise tag a brand-new framework as
    # fully met before any requirements are loaded.
    if framework.total_requirements > 0 and completed >= framework.total_requirements:
        framework.status = "compliant"
    elif completed > 0 or partial > 0:
        framework.status = "in_progress"
    else:
        framework.status = "not_started"
    framework.last_updated = datetime.now(timezone.utc)


# ── Endpoints ──

@router.get("/stats")
async def compliance_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Overall compliance statistics."""
    result = await db.execute(
        select(ComplianceFramework).where(ComplianceFramework.user_id == user.id)
    )
    frameworks = result.scalars().all()

    if not frameworks:
        return {
            "total_frameworks": 0,
            "compliant_count": 0,
            "in_progress_count": 0,
            "not_started_count": 0,
            "overall_completion_pct": 0,
            "frameworks": [],
        }

    total_reqs = sum(f.total_requirements for f in frameworks)
    completed_reqs = sum(f.completed_requirements for f in frameworks)

    return {
        "total_frameworks": len(frameworks),
        "compliant_count": sum(1 for f in frameworks if f.status == "compliant"),
        "in_progress_count": sum(1 for f in frameworks if f.status == "in_progress"),
        "not_started_count": sum(1 for f in frameworks if f.status == "not_started"),
        "overall_completion_pct": round((completed_reqs / total_reqs * 100) if total_reqs > 0 else 0, 1),
        "frameworks": [_framework_to_dict(f) for f in frameworks],
    }


@router.get("")
async def list_frameworks(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all compliance frameworks with progress."""
    result = await db.execute(
        select(ComplianceFramework).where(ComplianceFramework.user_id == user.id).order_by(ComplianceFramework.name)
    )
    frameworks = result.scalars().all()
    return {"frameworks": [_framework_to_dict(f) for f in frameworks]}


@router.get("/export-options")
async def list_export_options(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Lightweight framework list for the export-job dropdown.

    The CompliancePage exports tab populates a "framework" select with
    the user's tracked frameworks. The full ``GET /api/governance/compliance``
    payload includes per-framework progress, deadlines, and timestamps —
    none of which the dropdown needs. This endpoint returns the minimal
    shape the SPA's ``ExportFramework`` interface declares
    (``id, name, version, controls[]``), matched on framework_key as the
    stable identifier the export-job submission uses.

    Added 2026-04-26 to close a CLAUDE.md rule #1 violation: the SPA at
    src/pages/CompliancePage.tsx:232 was calling this path and getting a
    bare 404, leaving the export dropdown empty for every user.
    """
    result = await db.execute(
        select(ComplianceFramework)
        .where(ComplianceFramework.user_id == user.id)
        .order_by(ComplianceFramework.name)
    )
    frameworks = result.scalars().all()
    return {
        "frameworks": [
            {
                "id": f.framework_key,
                "name": f.name,
                # ComplianceFramework doesn't carry a version column today; the
                # framework_key is the stable identifier (e.g. "soc2_2017",
                # "hipaa"). Surfaced as "version" for SPA-shape compatibility.
                "version": f.framework_key,
                # Controls list isn't materialized on the framework row;
                # the SPA shows it as a count or hover, not iterated.
                # Empty list matches the type contract without inventing data.
                "controls": [],
            }
            for f in frameworks
        ]
    }


@router.post("/initialize")
async def initialize_frameworks(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Initialize all compliance frameworks with default requirements."""
    created = []

    for key, defn in FRAMEWORK_DEFINITIONS.items():
        # Check if framework already exists
        existing = await db.execute(
            select(ComplianceFramework).where(
                ComplianceFramework.user_id == user.id,
                ComplianceFramework.framework_key == key,
            )
        )
        if existing.scalar_one_or_none():
            continue

        framework = ComplianceFramework(
            id=new_id(),
            user_id=user.id,
            framework_key=key,
            name=defn["name"],
            total_requirements=len(defn["requirements"]),
            completed_requirements=0,
            status="not_started",
        )
        db.add(framework)
        await db.flush()

        for req_def in defn["requirements"]:
            req = ComplianceRequirement(
                id=new_id(),
                user_id=user.id,
                framework_id=framework.id,
                framework_key=key,
                section=req_def["section"],
                requirement_text=req_def["text"],
                category=req_def.get("category", "general"),
            )
            db.add(req)

        created.append(key)

    await db.commit()

    await audit_log(db, user.id, "compliance_initialized", "compliance", "", {"frameworks": created}, request)
    return {"initialized": created, "total": len(created)}


@router.get("/{framework_key}")
async def get_framework(
    framework_key: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a single framework with all its requirements."""
    result = await db.execute(
        select(ComplianceFramework).where(
            ComplianceFramework.user_id == user.id,
            ComplianceFramework.framework_key == framework_key,
        )
    )
    framework = result.scalar_one_or_none()
    if not framework:
        raise HTTPException(404, "Framework not found. Initialize frameworks first.")

    reqs_result = await db.execute(
        select(ComplianceRequirement).where(
            ComplianceRequirement.framework_id == framework.id,
        ).order_by(ComplianceRequirement.section)
    )
    requirements = reqs_result.scalars().all()

    return {
        **_framework_to_dict(framework),
        "requirements": [_req_to_dict(r) for r in requirements],
    }


@router.put("/{framework_key}/requirements/{req_id}")
async def update_requirement(
    framework_key: str,
    req_id: str,
    body: RequirementUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update a compliance requirement status or evidence."""
    # Verify framework
    fw_result = await db.execute(
        select(ComplianceFramework).where(
            ComplianceFramework.user_id == user.id,
            ComplianceFramework.framework_key == framework_key,
        )
    )
    framework = fw_result.scalar_one_or_none()
    if not framework:
        raise HTTPException(404, "Framework not found")

    # Get requirement
    req_result = await db.execute(
        select(ComplianceRequirement).where(
            ComplianceRequirement.id == req_id,
            ComplianceRequirement.framework_id == framework.id,
            ComplianceRequirement.user_id == user.id,
        )
    )
    requirement = req_result.scalar_one_or_none()
    if not requirement:
        raise HTTPException(404, "Requirement not found")

    changes = body.model_dump(exclude_unset=True)
    if "status" in changes:
        if changes["status"] not in VALID_STATUSES:
            raise HTTPException(400, f"Invalid status. Must be one of: {', '.join(VALID_STATUSES)}")
        requirement.status = changes["status"]
        # A human click sticks — future auto-rechecks skip this requirement
        # so their decision doesn't get silently overwritten.
        requirement.manual_override = True
    if "evidence_notes" in changes:
        requirement.evidence_notes = changes["evidence_notes"]

    requirement.updated_at = datetime.now(timezone.utc)
    await db.flush()

    # Recompute framework progress
    await _recompute_framework_progress(db, framework)

    await db.commit()
    await db.refresh(requirement)
    await db.refresh(framework)

    await audit_log(db, user.id, "compliance_requirement_updated", "compliance_requirement", req_id, {
        "framework": framework_key,
        "section": requirement.section,
        "changes": changes,
    }, request)

    return {
        "requirement": _req_to_dict(requirement),
        "framework": _framework_to_dict(framework),
    }


@router.post("/{framework_key}/recheck")
async def recheck_framework_endpoint(
    framework_key: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Run the automated checker over every requirement in this framework.

    Auto-derived statuses are written to ``auto_status`` / ``auto_evidence``.
    A requirement's live ``status`` is updated from ``auto_status`` only when
    ``manual_override`` is False, so past human decisions are preserved.
    """
    from compliance_checker import recheck_framework as _recheck

    fw_result = await db.execute(
        select(ComplianceFramework).where(
            ComplianceFramework.user_id == user.id,
            ComplianceFramework.framework_key == framework_key,
        )
    )
    framework = fw_result.scalar_one_or_none()
    if not framework:
        raise HTTPException(404, "Framework not found")

    summary = await _recheck(db, user, framework)
    await _recompute_framework_progress(db, framework)
    await db.commit()
    await db.refresh(framework)

    reqs_result = await db.execute(
        select(ComplianceRequirement)
        .where(ComplianceRequirement.framework_id == framework.id)
        .order_by(ComplianceRequirement.section)
    )
    requirements = reqs_result.scalars().all()

    await audit_log(
        db, user.id, "compliance_rechecked", "compliance_framework", framework.id,
        {"framework": framework_key, **summary}, request,
    )

    return {
        "framework": _framework_to_dict(framework),
        "requirements": [_req_to_dict(r) for r in requirements],
        "summary": summary,
    }


@router.post("/recheck")
async def recheck_all_frameworks(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Run the automated checker across every initialized framework for this user."""
    from compliance_checker import recheck_framework as _recheck

    result = await db.execute(
        select(ComplianceFramework).where(ComplianceFramework.user_id == user.id)
    )
    frameworks = result.scalars().all()
    if not frameworks:
        return {"checked": 0, "summaries": {}}

    summaries: dict[str, dict] = {}
    for framework in frameworks:
        summaries[framework.framework_key] = await _recheck(db, user, framework)
        await _recompute_framework_progress(db, framework)

    await db.commit()
    await audit_log(
        db, user.id, "compliance_rechecked_all", "compliance", "",
        {"frameworks": list(summaries.keys())}, request,
    )
    return {"checked": len(frameworks), "summaries": summaries}


@router.post("/{framework_key}/requirements/{req_id}/clear-override")
async def clear_manual_override(
    framework_key: str,
    req_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Clear a human-set manual override so auto-checks can update this requirement again."""
    fw_result = await db.execute(
        select(ComplianceFramework).where(
            ComplianceFramework.user_id == user.id,
            ComplianceFramework.framework_key == framework_key,
        )
    )
    framework = fw_result.scalar_one_or_none()
    if not framework:
        raise HTTPException(404, "Framework not found")

    req_result = await db.execute(
        select(ComplianceRequirement).where(
            ComplianceRequirement.id == req_id,
            ComplianceRequirement.framework_id == framework.id,
            ComplianceRequirement.user_id == user.id,
        )
    )
    requirement = req_result.scalar_one_or_none()
    if not requirement:
        raise HTTPException(404, "Requirement not found")

    requirement.manual_override = False
    # If we have an auto_status from a prior recheck, apply it now so the user
    # doesn't have to click Recheck a second time.
    if requirement.auto_status and requirement.auto_status in VALID_STATUSES:
        requirement.status = requirement.auto_status
    requirement.updated_at = datetime.now(timezone.utc)
    await _recompute_framework_progress(db, framework)
    await db.commit()
    await db.refresh(requirement)
    await db.refresh(framework)
    await audit_log(
        db, user.id, "compliance_override_cleared", "compliance_requirement", req_id,
        {"framework": framework_key, "section": requirement.section}, request,
    )
    return {
        "requirement": _req_to_dict(requirement),
        "framework": _framework_to_dict(framework),
    }


@router.post("/report")
async def generate_compliance_report(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Generate a compliance report summary."""
    result = await db.execute(
        select(ComplianceFramework).where(ComplianceFramework.user_id == user.id)
    )
    frameworks = result.scalars().all()

    report_frameworks = []
    for fw in frameworks:
        reqs_result = await db.execute(
            select(ComplianceRequirement).where(ComplianceRequirement.framework_id == fw.id).order_by(ComplianceRequirement.section)
        )
        requirements = reqs_result.scalars().all()

        status_counts = {"met": 0, "partial": 0, "not_met": 0, "not_applicable": 0}
        for r in requirements:
            status_counts[r.status] = status_counts.get(r.status, 0) + 1

        report_frameworks.append({
            **_framework_to_dict(fw),
            "status_breakdown": status_counts,
            "requirements": [_req_to_dict(r) for r in requirements],
        })

    total_reqs = sum(f["total_requirements"] for f in report_frameworks)
    total_met = sum(f["status_breakdown"]["met"] + f["status_breakdown"]["not_applicable"] for f in report_frameworks)

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "summary": {
            "total_frameworks": len(report_frameworks),
            "total_requirements": total_reqs,
            "total_completed": total_met,
            "overall_completion_pct": round((total_met / total_reqs * 100) if total_reqs > 0 else 0, 1),
            "compliant_frameworks": sum(1 for f in report_frameworks if f["status"] == "compliant"),
        },
        "frameworks": report_frameworks,
    }


# ── Compliance audit export (Compliance tier) ──────────────────────────
#
# Flow:
#   POST /api/governance/compliance/export
#     → creates ComplianceExportJob (status=queued), schedules background
#       task, returns {job_id, poll_url, estimated_seconds}.
#   GET /api/governance/compliance/export/{id}
#     → {status, progress, download_url?, error?}
#   GET /api/governance/compliance/export/{id}/download?token=...
#     → streams the tar.gz. Download token is a per-job secret issued
#       when the job completes; proves the caller owns the job without
#       requiring a bearer on a plain link.


class ExportCreateRequest(BaseModel):
    start_date: str = Field(..., description="YYYY-MM-DD, inclusive")
    end_date: str = Field(..., description="YYYY-MM-DD, inclusive")
    agent_ids: list[str] = Field(default_factory=list)
    include_redacted: bool = False
    framework: str = Field("", description="'' or 'soc2'")


@router.post("/export")
async def create_export_job(
    body: ExportCreateRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Enqueue a new compliance audit export job.

    Returns {job_id, poll_url, estimated_seconds}. The caller polls the
    poll_url until status=completed, then hits download_url.
    """
    from compliance_export import estimate_seconds, spawn_job

    # Validate inputs early — bad YYYY-MM-DD or an unknown framework
    # returns 400 before we write the DB row.
    try:
        from compliance_export import _parse_date_to_utc  # noqa: WPS450

        start_dt = _parse_date_to_utc(body.start_date, end_of_day=False)
        end_dt = _parse_date_to_utc(body.end_date, end_of_day=True)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    if end_dt < start_dt:
        raise HTTPException(status_code=400, detail="end_date precedes start_date")

    if body.framework:
        from compliance_frameworks import FRAMEWORKS

        if body.framework not in FRAMEWORKS:
            raise HTTPException(
                status_code=400,
                detail=f"Unknown framework {body.framework!r}. "
                f"Available: {sorted(FRAMEWORKS.keys())}",
            )

    # Estimate rows for the "expected seconds" hint. A single count
    # query is cheap and gives the user a realistic ETA.
    from models import AccountabilityLedger

    count_stmt = select(func.count()).select_from(AccountabilityLedger).where(
        AccountabilityLedger.user_id == user.id,
        AccountabilityLedger.created_at >= start_dt,
        AccountabilityLedger.created_at <= end_dt,
    )
    if body.agent_ids:
        count_stmt = count_stmt.where(AccountabilityLedger.agent_id.in_(body.agent_ids))
    rows_estimated = (await db.execute(count_stmt)).scalar() or 0

    job = ComplianceExportJob(
        id=new_id(),
        user_id=user.id,
        start_date=body.start_date,
        end_date=body.end_date,
        agent_ids=list(body.agent_ids or []),
        include_redacted=bool(body.include_redacted),
        framework=body.framework or "",
        status="queued",
        row_count=rows_estimated,
    )
    db.add(job)
    await db.commit()
    await db.refresh(job)

    await audit_log(
        db,
        user.id,
        "compliance_export_queued",
        "compliance_export_job",
        job.id,
        {
            "start_date": body.start_date,
            "end_date": body.end_date,
            "framework": body.framework,
            "rows_estimated": rows_estimated,
        },
        request,
    )

    await spawn_job(job.id)

    return {
        "job_id": job.id,
        "status": job.status,
        "poll_url": f"/api/governance/compliance/export/{job.id}",
        "estimated_seconds": estimate_seconds(rows_estimated=rows_estimated),
    }


def _job_to_dict(job: ComplianceExportJob, *, include_download_url: bool) -> dict:
    out = {
        "id": job.id,
        "status": job.status,
        "progress": job.progress,
        "start_date": job.start_date,
        "end_date": job.end_date,
        "framework": job.framework or None,
        "agent_ids": list(job.agent_ids or []),
        "include_redacted": bool(job.include_redacted),
        "row_count": job.row_count,
        "byte_count": job.byte_count,
        "chain_head_hash": job.chain_head_hash or None,
        "artifact_sha256": job.artifact_sha256 or None,
        "error": job.error or None,
        "created_at": job.created_at.isoformat() if job.created_at else None,
        "started_at": job.started_at.isoformat() if job.started_at else None,
        "completed_at": job.completed_at.isoformat() if job.completed_at else None,
    }
    if include_download_url and job.status == "completed" and job.download_token:
        out["download_url"] = (
            f"/api/governance/compliance/export/{job.id}/download"
            f"?token={job.download_token}"
        )
    else:
        out["download_url"] = None
    return out


@router.get("/export")
async def list_export_jobs(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = 20,
):
    """List recent export jobs for the caller (newest first)."""
    result = await db.execute(
        select(ComplianceExportJob)
        .where(ComplianceExportJob.user_id == user.id)
        .order_by(desc(ComplianceExportJob.created_at))
        .limit(max(1, min(100, limit)))
    )
    jobs = result.scalars().all()
    return {"jobs": [_job_to_dict(j, include_download_url=True) for j in jobs]}


@router.get("/export/{job_id}")
async def get_export_job(
    job_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return the status of a single export job."""
    job = await db.get(ComplianceExportJob, job_id)
    if job is None or job.user_id != user.id:
        raise HTTPException(status_code=404, detail="Export job not found")
    return _job_to_dict(job, include_download_url=True)


@router.get("/export/{job_id}/download")
async def download_export(
    job_id: str,
    token: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Stream the tar.gz for a completed export.

    Authorization is doubled up: the bearer must match the user who
    created the job AND the ``token`` query param must match the
    per-job download token. Preauth-token-only would let anyone with
    the link download the bundle; bearer-only would break the UX for
    clicking a download link in a new tab.
    """
    import hmac as _hmac

    job = await db.get(ComplianceExportJob, job_id)
    if job is None or job.user_id != user.id:
        raise HTTPException(status_code=404, detail="Export job not found")
    if job.status != "completed":
        raise HTTPException(
            status_code=409, detail=f"Export job status is {job.status!r}"
        )
    if not job.download_token or not _hmac.compare_digest(
        job.download_token, token or ""
    ):
        raise HTTPException(status_code=403, detail="Invalid download token")
    if not job.artifact_path:
        raise HTTPException(status_code=410, detail="Export artifact has been removed")

    path = Path(job.artifact_path)
    if not path.is_file():
        raise HTTPException(status_code=410, detail="Export artifact has been removed")

    filename = path.name
    return FileResponse(
        str(path),
        media_type="application/gzip",
        filename=filename,
        headers={
            "X-Stryda-Export-SHA256": job.artifact_sha256 or "",
            "X-Stryda-Chain-Head": job.chain_head_hash or "",
        },
    )


@router.get("/export-options")
async def export_options():
    """Describe the frameworks the export currently supports.

    Public-ish metadata; safe to surface to the Compliance-page form so
    the dropdown stays in sync with ``compliance_frameworks.FRAMEWORKS``.
    """
    from compliance_frameworks import list_available_frameworks

    return {"frameworks": list_available_frameworks()}
