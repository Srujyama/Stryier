"""Automated Evidence Collection — auto-gather compliance evidence from system state.

Scans audit logs, ledger entries, policy configs, encryption status, agent
registrations, and active governance controls to produce evidence artifacts
that map to compliance framework requirements.
"""

import hashlib
import json
import logging
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select, func, and_
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import (
    User, AuditLog, AccountabilityLedger, Agent, Workflow,
    ComplianceFramework, ComplianceRequirement, AuthorizationScope,
    Escalation, GovernancePolicy, new_id,
)
from auth import get_current_user_or_api_key as get_current_user
from audit_helpers import audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/evidence", tags=["governance-evidence"])


# ── Evidence collectors ──
# Each collector gathers evidence for a category of compliance requirements.


async def _collect_audit_trail_evidence(db: AsyncSession, user_id: str, days: int) -> dict:
    """Evidence: audit trail is active and logging actions."""
    since = datetime.now(timezone.utc) - timedelta(days=days)

    total_logs = (await db.execute(
        select(func.count(AuditLog.id)).where(
            AuditLog.user_id == user_id,
            AuditLog.created_at >= since,
        )
    )).scalar() or 0

    action_types = (await db.execute(
        select(AuditLog.action, func.count(AuditLog.id)).where(
            AuditLog.user_id == user_id,
            AuditLog.created_at >= since,
        ).group_by(AuditLog.action)
    )).all()

    return {
        "type": "audit_trail",
        "description": "Audit logging is active and recording all user and system actions",
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "data": {
            "total_log_entries": total_logs,
            "period_days": days,
            "action_breakdown": {row[0]: row[1] for row in action_types},
            "logging_active": total_logs > 0,
        },
        "frameworks": ["soc2:CC4.1", "soc2:CC7.1", "eu_ai_act:Art. 12", "gdpr:Art. 30",
                        "nist_ai_rmf:MEASURE 1", "iso_42001:9.1"],
    }


async def _collect_governance_ledger_evidence(db: AsyncSession, user_id: str, days: int) -> dict:
    """Evidence: SHA-256 tamper-evident governance ledger is operational."""
    since = datetime.now(timezone.utc) - timedelta(days=days)

    total_entries = (await db.execute(
        select(func.count(AccountabilityLedger.id)).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= since,
        )
    )).scalar() or 0

    by_result = {}
    for r in ("authorized", "escalated", "denied"):
        count = (await db.execute(
            select(func.count(AccountabilityLedger.id)).where(
                and_(
                    AccountabilityLedger.user_id == user_id,
                    AccountabilityLedger.created_at >= since,
                    AccountabilityLedger.authorization_result == r,
                )
            )
        )).scalar() or 0
        by_result[r] = count

    # Check integrity of a sample of entries
    sample = (await db.execute(
        select(AccountabilityLedger).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= since,
        ).order_by(AccountabilityLedger.created_at.desc()).limit(10)
    )).scalars().all()

    # [SESSION-2] Use chain-aware hashing so this sample matches the
    # canonical chain form used at write time.
    from ledger_verify import compute_chain_hash, entry_to_hash_dict
    integrity_checks = 0
    integrity_passes = 0
    for entry in sample:
        integrity_checks += 1
        expected = compute_chain_hash(entry_to_hash_dict(entry))
        if expected == (entry.integrity_hash or ""):
            integrity_passes += 1

    return {
        "type": "governance_ledger",
        "description": "SHA-256 tamper-evident governance ledger with integrity verification",
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "data": {
            "total_entries": total_entries,
            "period_days": days,
            "by_authorization_result": by_result,
            "integrity_sample_checked": integrity_checks,
            "integrity_sample_passed": integrity_passes,
            "integrity_verified": integrity_passes == integrity_checks,
        },
        "frameworks": ["soc2:CC4.1", "soc2:CC5.1", "eu_ai_act:Art. 12", "eu_ai_act:Art. 14",
                        "nist_ai_rmf:GOVERN 2", "iso_42001:8.1"],
    }


async def _collect_human_oversight_evidence(db: AsyncSession, user_id: str, days: int) -> dict:
    """Evidence: human-in-the-loop escalations and approvals are active."""
    since = datetime.now(timezone.utc) - timedelta(days=days)

    total_escalations = (await db.execute(
        select(func.count(Escalation.id)).where(
            Escalation.user_id == user_id,
            Escalation.created_at >= since,
        )
    )).scalar() or 0

    approved = (await db.execute(
        select(func.count(Escalation.id)).where(
            Escalation.user_id == user_id,
            Escalation.created_at >= since,
            Escalation.status == "approved",
        )
    )).scalar() or 0

    rejected = (await db.execute(
        select(func.count(Escalation.id)).where(
            Escalation.user_id == user_id,
            Escalation.created_at >= since,
            Escalation.status == "rejected",
        )
    )).scalar() or 0

    return {
        "type": "human_oversight",
        "description": "Human-in-the-loop review process for AI agent decisions",
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "data": {
            "total_escalations": total_escalations,
            "approved": approved,
            "rejected": rejected,
            "pending": total_escalations - approved - rejected,
            "period_days": days,
            "human_review_active": total_escalations > 0 or approved > 0,
        },
        "frameworks": ["eu_ai_act:Art. 14", "eu_ai_act:Art. 26", "colorado_sb24_205:DEP-9",
                        "nist_ai_rmf:MANAGE 1", "iso_42001:5.1"],
    }


async def _collect_access_control_evidence(db: AsyncSession, user_id: str) -> dict:
    """Evidence: authorization scopes and access controls are configured."""
    scopes = (await db.execute(
        select(func.count(AuthorizationScope.id)).where(
            AuthorizationScope.user_id == user_id
        )
    )).scalar() or 0

    agents = (await db.execute(
        select(func.count(Agent.id)).where(Agent.user_id == user_id)
    )).scalar() or 0

    # Count agents with permission_scopes configured
    all_agents = (await db.execute(
        select(Agent).where(Agent.user_id == user_id)
    )).scalars().all()
    agents_with_scopes = sum(1 for a in all_agents if a.permission_scopes)

    return {
        "type": "access_control",
        "description": "Authorization scopes restrict what AI agents can do",
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "data": {
            "total_scopes": scopes,
            "total_agents": agents,
            "agents_with_scopes": agents_with_scopes,
            "agents_without_scopes": agents - agents_with_scopes,
            "scope_coverage_pct": round((agents_with_scopes / agents * 100) if agents > 0 else 0, 1),
        },
        "frameworks": ["soc2:CC6.1", "eu_ai_act:Art. 9", "nist_ai_rmf:GOVERN 1",
                        "iso_42001:6.1", "gdpr:Art. 25"],
    }


async def _collect_policy_enforcement_evidence(db: AsyncSession, user_id: str) -> dict:
    """Evidence: governance policies are defined and enforced."""
    policies = (await db.execute(
        select(func.count(GovernancePolicy.id)).where(GovernancePolicy.user_id == user_id)
    )).scalar() or 0

    active_policies = (await db.execute(
        select(func.count(GovernancePolicy.id)).where(
            GovernancePolicy.user_id == user_id,
            GovernancePolicy.status == "active",
        )
    )).scalar() or 0

    return {
        "type": "policy_enforcement",
        "description": "Governance policies are defined, active, and enforced at runtime",
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "data": {
            "total_policies": policies,
            "active_policies": active_policies,
            "inactive_policies": policies - active_policies,
            "enforcement_active": active_policies > 0,
        },
        "frameworks": ["soc2:CC5.1", "eu_ai_act:Art. 9", "nist_ai_rmf:GOVERN 1",
                        "iso_42001:5.2", "colorado_sb24_205:DEP-4"],
    }


async def _collect_risk_management_evidence(db: AsyncSession, user_id: str) -> dict:
    """Evidence: AI systems are registered and risk-classified."""
    total_agents = (await db.execute(
        select(func.count(Agent.id)).where(Agent.user_id == user_id)
    )).scalar() or 0

    # Count agents by risk level (stored in metadata or computed)
    agents = (await db.execute(
        select(Agent).where(Agent.user_id == user_id)
    )).scalars().all()

    risk_levels = {"low": 0, "medium": 0, "high": 0, "critical": 0, "unclassified": 0}
    for agent in agents:
        # An agent with zero actions has no real compliance signal yet —
        # the schema default of 100 is a starting value, NOT evidence
        # that the agent is "low risk." Classifying it that way is the
        # zero-data fabrication CLAUDE.md (seed-honesty rule 2) prohibits.
        # Bin those rows as ``unclassified`` so a fresh account reports
        # honestly: registered, but not yet judged.
        if (agent.total_actions or 0) == 0 or agent.compliance_score is None:
            risk_levels["unclassified"] += 1
            continue
        score = agent.compliance_score
        if score >= 90:
            level = "low"
        elif score >= 70:
            level = "medium"
        elif score >= 50:
            level = "high"
        else:
            level = "critical"
        risk_levels[level] = risk_levels.get(level, 0) + 1

    return {
        "type": "risk_management",
        "description": "AI systems are registered with risk classification",
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "data": {
            "total_registered_agents": total_agents,
            "by_risk_level": risk_levels,
            "registry_active": total_agents > 0,
        },
        "frameworks": ["eu_ai_act:Art. 9", "eu_ai_act:Art. 27", "nist_ai_rmf:MAP 1",
                        "nist_ai_rmf:MAP 2", "iso_42001:4.1", "colorado_sb24_205:DEP-1"],
    }


async def _collect_encryption_evidence(db: AsyncSession, user_id: str) -> dict:
    """Evidence: sensitive data is encrypted at rest."""
    from config import ENCRYPTION_KEY, IS_PRODUCTION

    return {
        "type": "encryption",
        "description": "API keys and secrets are encrypted at rest using Fernet (AES) with SHA-256 key derivation",
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "data": {
            "encryption_configured": bool(ENCRYPTION_KEY) or not IS_PRODUCTION,
            "algorithm": "Fernet (AES-128-CBC) with SHA-256 key derivation",
            "key_derivation": "SHA-256",
            "production_enforced": IS_PRODUCTION,
        },
        "frameworks": ["soc2:CC6.1", "gdpr:Art. 25", "gdpr:Art. 44-49"],
    }


async def _collect_cost_governance_evidence(db: AsyncSession, user_id: str, days: int) -> dict:
    """Evidence: cost controls are in place and enforced."""
    since = datetime.now(timezone.utc) - timedelta(days=days)

    # Count cost-related denials
    cost_denials = (await db.execute(
        select(func.count(AccountabilityLedger.id)).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= since,
            AccountabilityLedger.authorization_result == "denied",
            AccountabilityLedger.authorization_reason.contains("cost"),
        )
    )).scalar() or 0

    total_spend = (await db.execute(
        select(func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0.0)).where(
            AccountabilityLedger.user_id == user_id,
            AccountabilityLedger.created_at >= since,
        )
    )).scalar() or 0.0

    return {
        "type": "cost_governance",
        "description": "Cost caps and budget controls are enforced on AI agent spending",
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "data": {
            "total_spend_usd": round(float(total_spend), 4),
            "cost_related_denials": cost_denials,
            "period_days": days,
        },
        "frameworks": ["soc2:CC3.1", "nist_ai_rmf:MANAGE 2", "iso_42001:7.1"],
    }


# ── Endpoints ──


@router.get("/collect")
async def collect_all_evidence(
    days: int = Query(30, ge=1, le=365, description="Look-back period in days"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Run all evidence collectors and return a comprehensive evidence package."""
    evidence = []

    collectors = [
        _collect_audit_trail_evidence(db, user.id, days),
        _collect_governance_ledger_evidence(db, user.id, days),
        _collect_human_oversight_evidence(db, user.id, days),
        _collect_access_control_evidence(db, user.id),
        _collect_policy_enforcement_evidence(db, user.id),
        _collect_risk_management_evidence(db, user.id),
        _collect_encryption_evidence(db, user.id),
        _collect_cost_governance_evidence(db, user.id, days),
    ]

    for coro in collectors:
        try:
            result = await coro
            evidence.append(result)
        except Exception as e:
            logger.warning(f"Evidence collector failed: {e}")

    # Build framework coverage map
    framework_evidence: dict[str, list[str]] = {}
    for ev in evidence:
        for fw_ref in ev.get("frameworks", []):
            framework_evidence.setdefault(fw_ref, []).append(ev["type"])

    # Compute overall integrity hash of the evidence package
    package_hash = hashlib.sha256(
        json.dumps(evidence, sort_keys=True, default=str).encode()
    ).hexdigest()

    return {
        "collected_at": datetime.now(timezone.utc).isoformat(),
        "period_days": days,
        "evidence_count": len(evidence),
        "evidence": evidence,
        "framework_coverage": framework_evidence,
        "package_integrity_hash": package_hash,
    }


@router.get("/collect/{evidence_type}")
async def collect_single_evidence(
    evidence_type: str,
    days: int = Query(30, ge=1, le=365),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Collect evidence for a specific type."""
    collectors = {
        "audit_trail": lambda: _collect_audit_trail_evidence(db, user.id, days),
        "governance_ledger": lambda: _collect_governance_ledger_evidence(db, user.id, days),
        "human_oversight": lambda: _collect_human_oversight_evidence(db, user.id, days),
        "access_control": lambda: _collect_access_control_evidence(db, user.id),
        "policy_enforcement": lambda: _collect_policy_enforcement_evidence(db, user.id),
        "risk_management": lambda: _collect_risk_management_evidence(db, user.id),
        "encryption": lambda: _collect_encryption_evidence(db, user.id),
        "cost_governance": lambda: _collect_cost_governance_evidence(db, user.id, days),
    }

    if evidence_type not in collectors:
        raise HTTPException(400, f"Unknown evidence type. Available: {', '.join(collectors.keys())}")

    result = await collectors[evidence_type]()
    return {"evidence": result}


@router.post("/auto-fill/{framework_key}")
async def auto_fill_framework_evidence(
    framework_key: str,
    request: Request,
    days: int = Query(30, ge=1, le=365),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Auto-fill evidence notes for a compliance framework based on collected evidence.

    Scans system state and writes evidence notes into framework requirements
    where automated evidence is available.
    """
    # Get framework
    fw_result = await db.execute(
        select(ComplianceFramework).where(
            ComplianceFramework.user_id == user.id,
            ComplianceFramework.framework_key == framework_key,
        )
    )
    framework = fw_result.scalar_one_or_none()
    if not framework:
        raise HTTPException(404, "Framework not found. Initialize frameworks first.")

    # Collect all evidence
    evidence_items = []
    for coro in [
        _collect_audit_trail_evidence(db, user.id, days),
        _collect_governance_ledger_evidence(db, user.id, days),
        _collect_human_oversight_evidence(db, user.id, days),
        _collect_access_control_evidence(db, user.id),
        _collect_policy_enforcement_evidence(db, user.id),
        _collect_risk_management_evidence(db, user.id),
        _collect_encryption_evidence(db, user.id),
        _collect_cost_governance_evidence(db, user.id, days),
    ]:
        try:
            evidence_items.append(await coro)
        except Exception:
            # Evidence collection is best-effort — one sub-collector failing
            # shouldn't nuke the whole report. Log so we can fix the underlying
            # bug, but keep building the report from the sections that worked.
            logger.warning("Evidence sub-collector failed", exc_info=True)

    # Build mapping: framework_ref -> evidence descriptions
    ref_to_evidence: dict[str, list[str]] = {}
    for ev in evidence_items:
        for fw_ref in ev.get("frameworks", []):
            parts = fw_ref.split(":", 1)
            if len(parts) == 2 and parts[0] == framework_key:
                section = parts[1]
                summary = f"[Auto-collected {ev['collected_at'][:10]}] {ev['description']}. "
                data = ev.get("data", {})
                details = "; ".join(f"{k}={v}" for k, v in data.items() if not isinstance(v, dict))
                ref_to_evidence.setdefault(section, []).append(summary + details)

    # Get requirements for this framework
    reqs = (await db.execute(
        select(ComplianceRequirement).where(
            ComplianceRequirement.framework_id == framework.id,
            ComplianceRequirement.user_id == user.id,
        )
    )).scalars().all()

    updated_count = 0
    for req in reqs:
        if req.section in ref_to_evidence:
            new_evidence = "\n".join(ref_to_evidence[req.section])
            existing = req.evidence_notes or ""
            if existing and "[Auto-collected" in existing:
                # Replace previous auto-collected evidence
                lines = existing.split("\n")
                manual_lines = [l for l in lines if not l.startswith("[Auto-collected")]
                req.evidence_notes = "\n".join(manual_lines + [new_evidence]).strip()
            else:
                req.evidence_notes = (existing + "\n" + new_evidence).strip() if existing else new_evidence
            req.updated_at = datetime.now(timezone.utc)
            updated_count += 1

    await db.commit()

    await audit_log(db, user.id, "evidence_auto_collected", "compliance", framework.id, {
        "framework": framework_key,
        "requirements_updated": updated_count,
    }, request)

    return {
        "framework_key": framework_key,
        "requirements_updated": updated_count,
        "total_requirements": len(reqs),
        "evidence_types_collected": len(evidence_items),
    }
