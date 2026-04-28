"""Tests for the seed-honesty contract on governance score endpoints.

CLAUDE.md rule #2 (and the explicit offender list) requires:
- ``_compute_governance_score`` must return None when the user has not
  engaged any of the dimensions the score is computed on. The old code
  returned 50-baseline + bonuses for users who registered an MCP client
  but configured nothing else, which read as fabricated "65/100".
- ``governance_score_detail`` (/api/governance/dashboard/score) must
  not invent ``approval_responsiveness=100`` or ``cost_governance=50``
  out of "no signal" inputs. Both must be None when there's no data,
  and ``overall`` must reweight (or itself be None) when components
  are missing.
"""

from __future__ import annotations

import pytest


# ── _compute_governance_score (the helper) ──────────────────────────────


def test_compute_score_returns_none_when_no_governance_signal():
    """A user with a registered MCP client but no policies / compliance
    / violations has nothing to score. Must NOT return the 50-baseline."""
    from routes_audit import _compute_governance_score

    out = _compute_governance_score(
        active_policies=0,
        total_systems=1,           # has an MCP client connected
        high_risk_systems=0,
        compliance_summary=[],     # but no compliance frameworks tracked
        budget_utilization={"utilization_pct": 0},
        total_violations=0,        # and no violations
    )
    assert out is None, f"expected None for unengaged user, got {out}"


def test_compute_score_returns_none_on_completely_empty_account():
    """A literally-empty account stays empty per the prior guard."""
    from routes_audit import _compute_governance_score
    out = _compute_governance_score(
        active_policies=0, total_systems=0, high_risk_systems=0,
        compliance_summary=[], budget_utilization={"utilization_pct": 0},
        total_violations=0,
    )
    assert out is None


def test_compute_score_returns_int_when_user_has_active_policy():
    """Once at least one active policy exists, the score is honest."""
    from routes_audit import _compute_governance_score
    out = _compute_governance_score(
        active_policies=1,
        total_systems=1,
        high_risk_systems=0,
        compliance_summary=[],
        budget_utilization={"utilization_pct": 50},
        total_violations=0,
    )
    assert out is not None
    assert 0 <= out <= 100


def test_compute_score_returns_int_when_user_has_compliance_framework():
    """Compliance-framework engagement also yields an honest score."""
    from routes_audit import _compute_governance_score
    out = _compute_governance_score(
        active_policies=0,
        total_systems=0,
        high_risk_systems=0,
        compliance_summary=[{"completion_pct": 75}],
        budget_utilization={"utilization_pct": 30},
        total_violations=0,
    )
    assert out is not None
    assert 0 <= out <= 100


# ── /api/governance/dashboard/score endpoint ────────────────────────────


@pytest.mark.asyncio
async def test_score_detail_returns_nones_on_empty_user(db_session):
    """A brand-new user has no approvals (responsiveness=None), no
    budget (cost_governance=None), no policies (policy_coverage=None),
    no systems (guardrail_coverage=None), no frameworks
    (compliance_progress=None). overall must therefore be None."""
    from models import User
    from routes_audit import governance_score_detail

    u = User(id="empty-score-user", email="es@e.co", hashed_password="x", name="ES")
    db_session.add(u)
    await db_session.commit()

    out = await governance_score_detail(user=u, db=db_session)

    assert out["approval_responsiveness"] is None, \
        "no decided approvals must NOT fabricate 100% responsiveness"
    assert out["cost_governance"] is None, \
        "no budget must NOT fabricate cost_governance=50"
    assert out["policy_coverage"] is None
    assert out["guardrail_coverage"] is None
    assert out["compliance_progress"] is None
    assert out["overall"] is None


@pytest.mark.asyncio
async def test_score_detail_reweights_when_some_signals_present(db_session):
    """When SOME (but not all) signals are present, ``overall`` is
    computed from the present ones with weights renormalized — not
    diluted by zero-fill missing components."""
    from datetime import datetime, timezone
    from models import User, AISystemRegistry
    from routes_audit import governance_score_detail

    u = User(id="partial-user", email="p@e.co", hashed_password="x", name="P")
    db_session.add(u)
    # One MCP client, no guardrails — produces 0% guardrail_coverage
    sys_reg = AISystemRegistry(
        id="sys-partial",
        user_id=u.id,
        name="agent-x",
        description="MCP client",
        system_type="mcp_client",
        risk_level="low",
        has_guardrails=False,
    )
    db_session.add(sys_reg)
    await db_session.commit()

    out = await governance_score_detail(user=u, db=db_session)

    # Has a system → policy_coverage and guardrail_coverage are present
    assert out["policy_coverage"] is not None
    assert out["guardrail_coverage"] is not None
    # No approvals decided → responsiveness still None
    assert out["approval_responsiveness"] is None
    # No frameworks → compliance still None
    assert out["compliance_progress"] is None
    # overall is computed from present components only
    assert out["overall"] is not None
    assert 0 <= out["overall"] <= 100


# ── _collect_risk_management_evidence (per-agent risk binning) ──────────


@pytest.mark.asyncio
async def test_risk_evidence_unclassifies_zero_action_agents(db_session):
    """A freshly-registered Agent row has total_actions=0 and the
    schema default compliance_score=100. Binning that row as
    ``low risk`` is the same fabrication class CLAUDE.md (rule 2)
    prohibits — the agent has run nothing, so there is no compliance
    evidence yet. Must bin those rows as ``unclassified``."""
    from models import User, Agent
    from routes_evidence import _collect_risk_management_evidence

    u = User(id="risk-empty-user", email="re@e.co", hashed_password="x", name="RE")
    db_session.add(u)
    # Fresh agent: registered but never executed an action.
    db_session.add(Agent(
        id="agent-fresh",
        user_id=u.id,
        name="brand-new-agent",
        # compliance_score defaults to 100 in the schema; total_actions=0.
    ))
    await db_session.commit()

    out = await _collect_risk_management_evidence(db_session, u.id)

    assert out["data"]["total_registered_agents"] == 1
    assert out["data"]["by_risk_level"]["unclassified"] == 1, (
        "fresh agent with zero actions must NOT be classified as 'low' "
        "based on the schema-default compliance_score=100"
    )
    assert out["data"]["by_risk_level"]["low"] == 0


@pytest.mark.asyncio
async def test_risk_evidence_classifies_active_agents_by_score(db_session):
    """Once an agent has run actions, its compliance_score becomes a
    real signal and the binning is honest."""
    from models import User, Agent
    from routes_evidence import _collect_risk_management_evidence

    u = User(id="risk-active-user", email="ra@e.co", hashed_password="x", name="RA")
    db_session.add(u)
    db_session.add(Agent(
        id="agent-low",
        user_id=u.id,
        name="trusted-agent",
        compliance_score=95,
        total_actions=200,
    ))
    db_session.add(Agent(
        id="agent-critical",
        user_id=u.id,
        name="problem-agent",
        compliance_score=30,
        total_actions=50,
    ))
    await db_session.commit()

    out = await _collect_risk_management_evidence(db_session, u.id)

    assert out["data"]["total_registered_agents"] == 2
    assert out["data"]["by_risk_level"]["low"] == 1
    assert out["data"]["by_risk_level"]["critical"] == 1
    assert out["data"]["by_risk_level"]["unclassified"] == 0
