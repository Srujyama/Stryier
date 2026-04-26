"""Regression tests for /api/governance/dashboard on empty / minimal users.

Found 2026-04-26 by the autonomous validation pass: hitting
``GET /api/governance/dashboard`` on the seeded production user
returned HTTP 500 with body
``{"error":{"code":"internal_error","message":"Internal server error"}}``.
This is a CLAUDE.md rule #2 violation — a real-data 5xx, not just
empty-state.

These tests exercise the handler against:
  * a brand-new user with NO data anywhere (true empty state)
  * a user with only governance scope/policy rows (no ledger, no
    workflow, no cost log)

Both cases must return HTTP 200 with honest zero-counts. If either
raises, the failure is the bug we're closing.
"""

from __future__ import annotations

import pytest


@pytest.mark.asyncio
async def test_governance_dashboard_empty_user_returns_200(db_session):
    """A user with literally no data must NOT 500 the dashboard."""
    from models import User
    from routes_audit import governance_dashboard

    u = User(id="empty-user", email="empty@example.com", hashed_password="x", name="Empty")
    db_session.add(u)
    await db_session.commit()

    out = await governance_dashboard(user=u, db=db_session)

    # Honest empty-state values per CLAUDE.md rule #2.
    assert out["active_policies"] == 0
    assert out["active_scopes"] == 0
    assert out["pending_escalations"] == 0
    assert out["total_violations"] == 0
    assert out["pending_approvals"] == 0
    assert out["total_ai_systems"] == 0
    assert out["agents_registered"] == 0
    assert out["high_risk_systems"] == 0
    assert out["ledger_count"] == 0
    assert out["risk_assessed"] == 0
    assert out["compliance_summary"] == []
    assert out["recent_violations"] == []
    # budget_utilization may have synthetic 0% if monthly_budget=0 — must be honest
    bu = out["budget_utilization"]
    assert bu["current_spend"] == 0.0
    assert bu["utilization_pct"] == 0
    # risk_distribution must be all zeros, not a fabricated even split
    assert out["risk_distribution"] == {"critical": 0, "high": 0, "medium": 0, "low": 0}


@pytest.mark.asyncio
async def test_governance_dashboard_with_only_default_scope(db_session):
    """A user that has the default scope seeded but nothing else must
    still return cleanly. Mirrors what every user has after first login."""
    from models import User, AuthorizationScope
    from routes_audit import governance_dashboard

    u = User(id="scope-only-user", email="s@e.co", hashed_password="x", name="S")
    db_session.add(u)
    scope = AuthorizationScope(
        id="scope-1",
        user_id="scope-only-user",
        name="default",
        description="",
        is_default=True,
        rules=[{"action_type": "*_read", "permission": "auto_approve"}],
    )
    db_session.add(scope)
    await db_session.commit()

    out = await governance_dashboard(user=u, db=db_session)
    assert out["active_scopes"] == 1
    # Everything else still honest zero
    assert out["active_policies"] == 0
    assert out["ledger_count"] == 0
