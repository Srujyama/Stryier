"""Tests for backend/budget_service.py.

Covers scope resolution (account → workflow → run), enforcement math,
and the dispatch-time ``can_start_run`` gate. Uses the shared
``async_session`` fixture, no HTTP.
"""
from __future__ import annotations

import pytest


# ── Pure functions (no DB) ───────────────────────────────────────────
def test_strictest_action_empty_list():
    from budget_service import strictest_action
    assert strictest_action([]) == "alert_only"


def test_strictest_action_picks_hard_stop():
    from budget_service import strictest_action
    assert strictest_action(["alert_only", "hard_stop", "pause_new_runs"]) == "hard_stop"


def test_strictest_action_picks_require_approval_over_pause():
    from budget_service import strictest_action
    assert strictest_action(["pause_new_runs", "require_approval"]) == "require_approval"


def test_check_enforcement_zero_budget():
    from budget_service import check_enforcement, ResolvedBudget
    b = ResolvedBudget(
        scope="account", amount=0.0, alert_threshold_pct=80,
        enforcement_action="alert_only", inherited=False, budget_id="x",
    )
    out = check_enforcement(b, spend=5.0)
    assert out["over_budget"] is False
    assert out["alert_triggered"] is False


def test_check_enforcement_over_budget():
    from budget_service import check_enforcement, ResolvedBudget
    b = ResolvedBudget(
        scope="workflow", amount=10.0, alert_threshold_pct=80,
        enforcement_action="hard_stop", inherited=False, budget_id="b1",
    )
    out = check_enforcement(b, spend=12.0)
    assert out["over_budget"] is True
    assert out["alert_triggered"] is True
    assert out["action"] == "hard_stop"


def test_check_enforcement_below_threshold():
    from budget_service import check_enforcement, ResolvedBudget
    b = ResolvedBudget(
        scope="account", amount=100.0, alert_threshold_pct=80,
        enforcement_action="pause_new_runs", inherited=False, budget_id="b1",
    )
    out = check_enforcement(b, spend=50.0)
    assert out["alert_triggered"] is False
    assert out["action"] == "alert_only"


# ── DB-backed: account auto-creation ─────────────────────────────────
async def test_get_or_create_account_budget_creates_row(
    async_session, test_user,
):
    from budget_service import get_or_create_account_budget
    from models import Budget
    from sqlalchemy import select

    existing = (await async_session.execute(
        select(Budget).where(Budget.user_id == test_user.id)
    )).scalar_one_or_none()
    assert existing is None

    b = await get_or_create_account_budget(async_session, test_user.id)
    await async_session.commit()
    assert b.scope == "account"
    assert b.user_id == test_user.id


async def test_get_or_create_account_budget_idempotent(
    async_session, test_user,
):
    from budget_service import get_or_create_account_budget
    b1 = await get_or_create_account_budget(async_session, test_user.id)
    await async_session.commit()
    b2 = await get_or_create_account_budget(async_session, test_user.id)
    assert b1.id == b2.id


# ── Resolution chain ─────────────────────────────────────────────────
async def test_resolve_applicable_empty_state_returns_account(
    async_session, test_user, test_workflow,
):
    from budget_service import resolve_applicable
    out = await resolve_applicable(async_session, test_user.id, test_workflow.id)
    await async_session.commit()
    # Only the auto-created account budget
    assert len(out) == 1
    assert out[0].scope == "account"
    assert out[0].inherited is True


async def test_resolve_applicable_most_specific_first(
    async_session, test_user, test_workflow,
):
    from budget_service import resolve_applicable
    from models import Budget

    async_session.add_all([
        Budget(
            user_id=test_user.id, scope="workflow", scope_id=test_workflow.id,
            amount=20.0, alert_threshold_pct=80,
            enforcement_action="alert_only", reset_cadence="monthly",
        ),
        Budget(
            user_id=test_user.id, scope="run", scope_id=test_workflow.id,
            amount=5.0, alert_threshold_pct=80,
            enforcement_action="alert_only", reset_cadence="monthly",
        ),
    ])
    await async_session.commit()

    out = await resolve_applicable(async_session, test_user.id, test_workflow.id)
    await async_session.commit()
    assert [b.scope for b in out] == ["run", "workflow", "account"]


# ── can_start_run dispatch gate ──────────────────────────────────────
async def test_can_start_run_allows_by_default(
    async_session, test_user, test_workflow,
):
    """No budgets → account auto-created with alert_only → allowed."""
    from budget_service import can_start_run
    allowed, reason = await can_start_run(
        async_session, test_user.id, test_workflow.id,
    )
    await async_session.commit()
    assert allowed is True
    assert reason is None


async def test_can_start_run_blocks_on_hard_stop(
    async_session, test_user, test_workflow, test_run,
):
    from budget_service import can_start_run
    from models import Budget, CostLog

    async_session.add(
        Budget(
            user_id=test_user.id, scope="workflow",
            scope_id=test_workflow.id, amount=1.0,
            alert_threshold_pct=80,
            enforcement_action="hard_stop", reset_cadence="monthly",
        )
    )
    async_session.add(
        CostLog(
            run_id=test_run.id, node_id="n1",
            provider="anthropic", model="x",
            cost=5.0,
        )
    )
    await async_session.commit()

    allowed, reason = await can_start_run(
        async_session, test_user.id, test_workflow.id,
    )
    assert allowed is False
    assert "hard_stop" in reason


async def test_can_start_run_ignores_run_scope(
    async_session, test_user, test_workflow,
):
    """Run-scope budgets don't gate dispatch (no run exists yet)."""
    from budget_service import can_start_run
    from models import Budget

    async_session.add(
        Budget(
            user_id=test_user.id, scope="run", scope_id=test_workflow.id,
            amount=0.01, alert_threshold_pct=80,
            enforcement_action="hard_stop", reset_cadence="monthly",
        )
    )
    await async_session.commit()

    allowed, _ = await can_start_run(
        async_session, test_user.id, test_workflow.id,
    )
    assert allowed is True
