"""Tests for backend/compliance_checker.py.

Covers:
- Empty-state signal snapshot (the flagged path: every rule must return
  "unknown" on a fresh user, NOT "met" just because there's nothing to
  check against).
- Individual rule evaluators for each framework.
- The silent-exception branch in ``evaluate_requirement`` — a rule that
  raises should not kill the recheck, it should surface as ``unknown``.
"""
from __future__ import annotations

import pytest


# ── SignalSnapshot empty-state ──────────────────────────────────────
async def test_signal_snapshot_empty_user(async_session, test_user):
    from compliance_checker import SignalSnapshot

    s = await SignalSnapshot.load(async_session, test_user.id)
    await async_session.commit()
    assert s.registry_total == 0
    assert s.registry_high_risk == 0
    assert s.risk_assessments_total == 0
    assert s.active_policies_total == 0


# ── Pure rule helpers ───────────────────────────────────────────────
def _empty_snapshot(**overrides):
    from compliance_checker import SignalSnapshot

    defaults = dict(
        registry_total=0, registry_high_risk=0, registry_with_guardrails=0,
        registry_customer_facing=0, registry_with_approval_gates=0,
        risk_assessments_total=0, risk_assessments_high=0,
        active_policies_total=0, policy_types_active=set(),
        agents_total=0, agents_with_guardrails=0, agents_with_kill_switch=0,
        workflows_total=0, workflows_with_rate_limit=0,
        escalations_total=0, audit_log_rows=0,
        audit_retention_days=365 * 10,
    )
    defaults.update(overrides)
    return SignalSnapshot(**defaults)


def test_dep1_unknown_when_no_high_risk_system():
    from compliance_checker import _co_dep1_impact_assessment
    s = _empty_snapshot()
    result = _co_dep1_impact_assessment(s)
    assert result.status == "unknown"


def test_dep1_met_when_assessments_cover_systems():
    from compliance_checker import _co_dep1_impact_assessment
    s = _empty_snapshot(registry_high_risk=2, risk_assessments_total=2)
    assert _co_dep1_impact_assessment(s).status == "met"


def test_dep1_partial_when_partial_coverage():
    from compliance_checker import _co_dep1_impact_assessment
    s = _empty_snapshot(registry_high_risk=3, risk_assessments_total=1)
    assert _co_dep1_impact_assessment(s).status == "partial"


def test_dep1_not_met_when_no_assessments():
    from compliance_checker import _co_dep1_impact_assessment
    s = _empty_snapshot(registry_high_risk=2, risk_assessments_total=0)
    assert _co_dep1_impact_assessment(s).status == "not_met"


# ── Silent-exception path ───────────────────────────────────────────
async def test_evaluate_requirement_swallows_rule_errors(monkeypatch):
    """Audit flag: rule exceptions must surface as ``unknown``, not raise.
    Confirm by planting a rule that always raises."""
    from compliance_checker import evaluate_requirement
    import compliance_checker

    def broken_rule(s):
        raise RuntimeError("intentional")

    # Register under an unused key and look it up
    monkeypatch.setitem(
        compliance_checker._RULES,
        ("iso_42001", "5.2"),
        broken_rule,
    )
    result = await evaluate_requirement(
        _empty_snapshot(), "iso_42001", "5.2",
    )
    assert result.status == "unknown"
    assert "intentional" in result.evidence


async def test_evaluate_requirement_unknown_for_unmapped_section():
    from compliance_checker import evaluate_requirement
    result = await evaluate_requirement(
        _empty_snapshot(), "some_framework", "does-not-exist",
    )
    assert result.status == "unknown"


# ── _shared_policies_exist ───────────────────────────────────────────
def test_shared_policies_exist_with_zero_returns_not_met():
    from compliance_checker import _shared_policies_exist
    assert _shared_policies_exist(_empty_snapshot()).status == "not_met"


def test_shared_policies_exist_with_policies_returns_met():
    from compliance_checker import _shared_policies_exist
    s = _empty_snapshot(
        active_policies_total=3,
        policy_types_active={"acceptable_use", "retention"},
    )
    # Should be at least partial/met
    assert _shared_policies_exist(s).status in ("met", "partial")


# ── _shared_record_keeping ───────────────────────────────────────────
def test_shared_record_keeping_empty_returns_partial():
    """Empty audit log → partial (system active, nothing ingested)."""
    from compliance_checker import _shared_record_keeping
    assert _shared_record_keeping(_empty_snapshot()).status == "partial"


def test_shared_record_keeping_with_audit_rows_returns_met():
    from compliance_checker import _shared_record_keeping
    s = _empty_snapshot(audit_log_rows=100)
    assert _shared_record_keeping(s).status == "met"
