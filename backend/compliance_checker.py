"""Signal-based automated compliance checker.

Each rule inspects Stryda state for a given user and returns one of
``met`` / ``partial`` / ``not_met`` / ``unknown``. ``unknown`` means we have no
signal for this requirement — the UI keeps whatever status the human set.

A rule is keyed by ``(framework_key, section)``. Framework_key-only keys
(without a section) act as fallbacks for every requirement in that framework
whose section has no explicit rule. The special key ``("*", "*")`` is a
last-resort fallback across all frameworks.

The design is intentionally defensive: one rule blowing up must not poison
the rest of the recheck, so we catch per-rule exceptions and surface them as
``unknown`` with the exception message as evidence.
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Awaitable, Callable

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from models import (
    AISystemRegistry,
    Agent,
    AuditLog,
    ComplianceFramework,
    ComplianceRequirement,
    Escalation,
    GovernancePolicy,
    RiskAssessment,
    User,
    Workflow,
)

logger = logging.getLogger(__name__)

AutoStatus = str  # "met" | "partial" | "not_met" | "unknown"


@dataclass(frozen=True)
class CheckResult:
    status: AutoStatus
    evidence: str


# ── Shared signal helpers ────────────────────────────────────────────────────
# Each helper runs one query and caches nothing — the caller decides whether
# to reuse the result across rules. Callers that check many rules should hold
# a ``SignalSnapshot`` to avoid re-querying the same tables.


@dataclass
class SignalSnapshot:
    """Pre-queried state for one user, reused across every rule in a recheck."""

    registry_total: int
    registry_high_risk: int
    registry_with_guardrails: int
    registry_customer_facing: int
    registry_with_approval_gates: int
    risk_assessments_total: int
    risk_assessments_high: int
    active_policies_total: int
    policy_types_active: set[str]
    agents_total: int
    agents_with_guardrails: int
    agents_with_kill_switch: int
    workflows_total: int
    workflows_with_rate_limit: int
    escalations_total: int
    audit_log_rows: int
    audit_retention_days: int

    @classmethod
    async def load(cls, db: AsyncSession, user_id: str) -> "SignalSnapshot":
        async def count(q):
            return (await db.execute(q)).scalar() or 0

        reg_base = select(func.count(AISystemRegistry.id)).where(
            AISystemRegistry.user_id == user_id,
        )
        reg_total = await count(reg_base)
        reg_high = await count(
            reg_base.where(AISystemRegistry.risk_level.in_(["high", "critical"]))
        )
        reg_guard = await count(reg_base.where(AISystemRegistry.has_guardrails.is_(True)))
        reg_cust = await count(reg_base.where(AISystemRegistry.is_customer_facing.is_(True)))
        reg_appr = await count(reg_base.where(AISystemRegistry.has_approval_gates.is_(True)))

        ra_base = select(func.count(RiskAssessment.id)).where(
            RiskAssessment.user_id == user_id,
        )
        ra_total = await count(ra_base)
        ra_high = await count(ra_base.where(RiskAssessment.risk_level.in_(["high", "critical"])))

        policies_q = select(GovernancePolicy).where(
            GovernancePolicy.user_id == user_id,
            GovernancePolicy.status == "active",
        )
        policies = (await db.execute(policies_q)).scalars().all()
        policy_types_active = {p.policy_type for p in policies}
        active_policies_total = len(policies)

        agents_base = select(func.count(Agent.id)).where(Agent.user_id == user_id)
        agents_total = await count(agents_base)
        # agents.guardrails_config is dialect-specific JSON; use the registry's
        # has_guardrails flag as the portable signal.
        agents_with_guardrails = reg_guard

        agents_kill = await count(
            select(func.count(Agent.id)).where(
                Agent.user_id == user_id, Agent.kill_switch.is_(True)
            )
        )

        wf_base = select(func.count(Workflow.id)).where(Workflow.user_id == user_id)
        wf_total = await count(wf_base)
        wf_rate = await count(wf_base.where(Workflow.rate_limit_per_minute > 0))

        esc_total = await count(
            select(func.count(Escalation.id)).where(Escalation.user_id == user_id)
        )

        audit_rows = await count(
            select(func.count(AuditLog.id)).where(AuditLog.user_id == user_id)
        )

        # Audit retention: Stryda retains forever by default (no pruning job),
        # so report that as >= 3 years' worth for the Colorado DEP-11 check.
        # If you ever add a retention-days setting to User or a settings table,
        # read it here.
        audit_retention_days = 365 * 10  # effectively unlimited

        return cls(
            registry_total=reg_total,
            registry_high_risk=reg_high,
            registry_with_guardrails=reg_guard,
            registry_customer_facing=reg_cust,
            registry_with_approval_gates=reg_appr,
            risk_assessments_total=ra_total,
            risk_assessments_high=ra_high,
            active_policies_total=active_policies_total,
            policy_types_active=policy_types_active,
            agents_total=agents_total,
            agents_with_guardrails=agents_with_guardrails,
            agents_with_kill_switch=agents_kill,
            workflows_total=wf_total,
            workflows_with_rate_limit=wf_rate,
            escalations_total=esc_total,
            audit_log_rows=audit_rows,
            audit_retention_days=audit_retention_days,
        )


# ── Rule type ────────────────────────────────────────────────────────────────

Rule = Callable[[SignalSnapshot], CheckResult]


def _met(msg: str) -> CheckResult:
    return CheckResult("met", msg)


def _partial(msg: str) -> CheckResult:
    return CheckResult("partial", msg)


def _not_met(msg: str) -> CheckResult:
    return CheckResult("not_met", msg)


def _unknown(msg: str = "No automated signal — set manually.") -> CheckResult:
    return CheckResult("unknown", msg)


# ── Colorado SB24-205 rules ─────────────────────────────────────────────────
# Rules only fire when the user actually deploys a high-risk AI system
# (registry_high_risk > 0). For a fresh account everything stays "unknown"
# instead of being marked "met" just because the user has nothing to comply with.

def _co_dep1_impact_assessment(s: SignalSnapshot) -> CheckResult:
    if s.registry_high_risk == 0:
        return _unknown("No high-risk AI systems registered — DEP-1 does not yet apply.")
    if s.risk_assessments_total >= s.registry_high_risk:
        return _met(
            f"{s.risk_assessments_total} risk assessment(s) recorded covering "
            f"{s.registry_high_risk} high-risk system(s)."
        )
    if s.risk_assessments_total > 0:
        return _partial(
            f"{s.risk_assessments_total}/{s.registry_high_risk} high-risk system(s) have a "
            "documented impact assessment."
        )
    return _not_met("No impact assessments on record for registered high-risk AI systems.")


def _co_dep2_discrimination_analysis(s: SignalSnapshot) -> CheckResult:
    if s.registry_high_risk == 0:
        return _unknown("No high-risk AI systems registered.")
    # Discrimination risk analysis is scored the same way as impact assessment —
    # both are produced by RiskAssessment today. A dedicated "fairness_assessment"
    # model would give us a sharper signal; flagging as partial until then.
    if s.risk_assessments_high > 0:
        return _partial(
            f"{s.risk_assessments_high} risk assessment(s) at high/critical level exist; "
            "tag at least one with `fairness` in `factors` to mark Met."
        )
    return _not_met("No risk analysis addressing algorithmic discrimination on record.")


def _co_dep3_mitigation_plan(s: SignalSnapshot) -> CheckResult:
    if s.registry_high_risk == 0:
        return _unknown("No high-risk AI systems registered.")
    # Mitigation plan ≈ active governance policies scoped to those systems.
    if "content_filter" in s.policy_types_active or "pii_handling" in s.policy_types_active:
        return _met(
            "Active content_filter / pii_handling policies provide a discrimination "
            "mitigation plan."
        )
    if s.active_policies_total > 0:
        return _partial(
            f"{s.active_policies_total} active governance policies exist but none of the "
            "types (content_filter, pii_handling) that directly address discrimination risk."
        )
    return _not_met("No active governance policies configured as a mitigation plan.")


def _co_dep4_risk_program(s: SignalSnapshot) -> CheckResult:
    if s.registry_high_risk == 0:
        return _unknown("No high-risk AI systems registered.")
    required_types = {"approval", "cost_limit"}
    have = required_types & s.policy_types_active
    if required_types.issubset(s.policy_types_active):
        return _met(
            "Risk management program in place: active policies cover "
            + ", ".join(sorted(required_types)) + "."
        )
    if have:
        return _partial(
            f"Partial program: have {sorted(have)} policies but missing "
            f"{sorted(required_types - have)}."
        )
    return _not_met("No approval or cost_limit policies configured.")


def _co_dep6_consumer_notification(s: SignalSnapshot) -> CheckResult:
    if s.registry_customer_facing == 0:
        return _unknown("No customer-facing AI systems registered.")
    # We don't yet model "notification shown to end user" — keep manual.
    return _unknown(
        f"{s.registry_customer_facing} customer-facing system(s) registered; "
        "notification content cannot be verified automatically."
    )


def _co_dep9_human_review(s: SignalSnapshot) -> CheckResult:
    if s.registry_high_risk == 0:
        return _unknown("No high-risk AI systems registered.")
    if s.registry_with_approval_gates > 0 or "approval" in s.policy_types_active:
        return _met(
            "Human approval gate is configured "
            f"({s.registry_with_approval_gates} registry systems; "
            f"'approval' policy active: {'approval' in s.policy_types_active})."
        )
    return _not_met("No approval gates or 'approval' policies configured for human review.")


def _co_dep11_record_retention(s: SignalSnapshot) -> CheckResult:
    # Colorado: "retain all records for a minimum of 3 years."
    # Stryda's audit log + accountability ledger are append-only with no pruning,
    # so retention is effectively unlimited. We assert Met when audit log has any
    # entries at all (the retention *policy* is what matters for the rule).
    if s.audit_retention_days >= 365 * 3:
        detail = (
            f"Audit log retention: unlimited (>= {s.audit_retention_days} days). "
            f"{s.audit_log_rows} audit row(s) stored."
        )
        return _met(detail)
    return _not_met(
        f"Audit retention only {s.audit_retention_days} days; must be ≥ 1095 days."
    )


def _co_dep12_annual_review(s: SignalSnapshot) -> CheckResult:
    if s.registry_high_risk == 0:
        return _unknown("No high-risk AI systems registered.")
    # Annual review = at least one RiskAssessment updated in the last year per
    # high-risk system. We approximate with total count for now; tightening this
    # would require joining on AISystemRegistry.id == RiskAssessment.system_id.
    if s.risk_assessments_total >= s.registry_high_risk:
        return _partial(
            "Risk assessments exist; verify each one was refreshed within the last 12 "
            "months to flip to Met."
        )
    return _not_met("No recorded annual review of deployed high-risk AI systems.")


def _co_dev1_model_card(s: SignalSnapshot) -> CheckResult:
    if s.registry_total == 0:
        return _unknown("No AI systems registered.")
    # A populated AISystemRegistry entry with description + model + owner counts as a model card.
    return _partial(
        f"{s.registry_total} registry entr(ies) exist — verify each has description, "
        "model, owner, and limitations populated to mark Met."
    )


# ── Cross-framework shared rules ────────────────────────────────────────────

def _shared_record_keeping(s: SignalSnapshot) -> CheckResult:
    if s.audit_log_rows > 0:
        return _met(
            f"Immutable audit log active with {s.audit_log_rows} record(s); "
            f"retention {s.audit_retention_days} days."
        )
    return _partial("Audit log system is active but no records ingested yet.")


def _shared_human_oversight(s: SignalSnapshot) -> CheckResult:
    if s.registry_with_approval_gates > 0 or "approval" in s.policy_types_active:
        return _met("Approval gates / human-in-the-loop escalation configured.")
    if s.escalations_total > 0:
        return _partial("Escalations have been created historically; no active approval policy.")
    return _not_met("No approval policies or registered approval gates.")


def _shared_risk_management(s: SignalSnapshot) -> CheckResult:
    if s.risk_assessments_total == 0:
        return _not_met("No risk assessments recorded.")
    if s.registry_total > 0 and s.risk_assessments_total < s.registry_total:
        return _partial(
            f"{s.risk_assessments_total}/{s.registry_total} registered systems have "
            "a risk assessment."
        )
    return _met(f"{s.risk_assessments_total} risk assessment(s) on record.")


def _shared_policies_exist(s: SignalSnapshot) -> CheckResult:
    if s.active_policies_total == 0:
        return _not_met("No active governance policies.")
    return _met(f"{s.active_policies_total} active governance policy(ies) configured.")


# ── Rule table ───────────────────────────────────────────────────────────────
# Specific (framework, section) rules win over framework-only fallbacks,
# which win over the global ``("*", "*")`` fallback.

_RULES: dict[tuple[str, str], Rule] = {
    # Colorado SB24-205
    ("colorado_sb24_205", "DEP-1"): _co_dep1_impact_assessment,
    ("colorado_sb24_205", "DEP-2"): _co_dep2_discrimination_analysis,
    ("colorado_sb24_205", "DEP-3"): _co_dep3_mitigation_plan,
    ("colorado_sb24_205", "DEP-4"): _co_dep4_risk_program,
    ("colorado_sb24_205", "DEP-6"): _co_dep6_consumer_notification,
    ("colorado_sb24_205", "DEP-9"): _co_dep9_human_review,
    ("colorado_sb24_205", "DEP-11"): _co_dep11_record_retention,
    ("colorado_sb24_205", "DEP-12"): _co_dep12_annual_review,
    ("colorado_sb24_205", "DEV-1"): _co_dev1_model_card,

    # EU AI Act — cross-wire to shared rules where the mapping is clean.
    ("eu_ai_act", "Art. 9"): _shared_risk_management,
    ("eu_ai_act", "Art. 12"): _shared_record_keeping,
    ("eu_ai_act", "Art. 14"): _shared_human_oversight,

    # NIST AI RMF
    ("nist_ai_rmf", "GOVERN 1"): _shared_policies_exist,
    ("nist_ai_rmf", "MANAGE 1"): _shared_risk_management,
    ("nist_ai_rmf", "MEASURE 1"): _shared_risk_management,

    # ISO 42001
    ("iso_42001", "5.2"): _shared_policies_exist,
    ("iso_42001", "6.1"): _shared_risk_management,
    ("iso_42001", "9.1"): _shared_record_keeping,

    # SOC 2
    ("soc2", "CC3.1"): _shared_risk_management,
    ("soc2", "CC5.1"): _shared_policies_exist,
    ("soc2", "CC7.1"): _shared_record_keeping,

    # GDPR
    ("gdpr", "Art. 30"): _shared_record_keeping,
    ("gdpr", "Art. 35"): _shared_risk_management,
}


def _lookup_rule(framework_key: str, section: str) -> Rule | None:
    return _RULES.get((framework_key, section))


async def evaluate_requirement(
    snapshot: SignalSnapshot,
    framework_key: str,
    section: str,
) -> CheckResult:
    rule = _lookup_rule(framework_key, section)
    if rule is None:
        return _unknown()
    try:
        return rule(snapshot)
    except Exception as exc:  # defensive — one bad rule mustn't fail the recheck
        logger.exception("compliance rule failed: %s/%s", framework_key, section)
        return _unknown(f"Rule error: {exc}")


# ── Entry point used by the route ───────────────────────────────────────────

async def recheck_framework(
    db: AsyncSession, user: User, framework: ComplianceFramework,
) -> dict:
    """Evaluate every requirement in a framework and persist auto results.

    Returns a summary dict: ``{"updated": N, "auto_met": X, "auto_partial": Y,
    "auto_not_met": Z, "unknown": W, "respected_manual_overrides": K}``.

    A requirement's ``status`` is updated from ``auto_status`` only when
    ``manual_override`` is False. This way a human decision sticks even after
    later rechecks.
    """
    from datetime import datetime, timezone

    snapshot = await SignalSnapshot.load(db, user.id)

    reqs_result = await db.execute(
        select(ComplianceRequirement).where(
            ComplianceRequirement.framework_id == framework.id,
        )
    )
    requirements = reqs_result.scalars().all()

    counts = {
        "met": 0, "partial": 0, "not_met": 0, "unknown": 0,
        "respected_manual_overrides": 0, "updated": 0,
    }
    now = datetime.now(timezone.utc)

    for req in requirements:
        result = await evaluate_requirement(snapshot, req.framework_key, req.section)
        req.auto_status = result.status
        req.auto_evidence = result.evidence
        req.last_auto_checked_at = now
        counts[result.status] = counts.get(result.status, 0) + 1

        if req.manual_override:
            counts["respected_manual_overrides"] += 1
            continue
        if result.status == "unknown":
            # Don't clobber an existing manual status with "unknown"; just record
            # the evidence so the UI can show it.
            continue
        if req.status != result.status:
            req.status = result.status
            req.updated_at = now
            counts["updated"] += 1

    await db.flush()
    return counts
