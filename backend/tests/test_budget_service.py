"""Hierarchical budget resolution + enforcement action precedence."""


async def test_account_budget_auto_created(db_session):
    """First-time user gets an account budget on demand."""
    from budget_service import get_or_create_account_budget, DEFAULT_ACCOUNT_AMOUNT

    budget = await get_or_create_account_budget(db_session, "user-1")
    assert budget.scope == "account"
    assert budget.amount == DEFAULT_ACCOUNT_AMOUNT
    assert budget.scope_id is None

    # Re-calling must return the same row, not create a duplicate
    again = await get_or_create_account_budget(db_session, "user-1")
    assert again.id == budget.id


async def test_strictest_action_precedence():
    """hard_stop beats require_approval beats pause_new_runs beats alert_only."""
    from budget_service import strictest_action

    assert strictest_action(["alert_only", "pause_new_runs"]) == "pause_new_runs"
    assert strictest_action(["alert_only", "require_approval"]) == "require_approval"
    assert strictest_action(["require_approval", "hard_stop"]) == "hard_stop"
    assert strictest_action([]) == "alert_only"  # empty defaults to least strict


async def test_resolve_applicable_returns_most_specific_first(db_session):
    """resolve_applicable must return run → workflow → account order."""
    from budget_service import (
        resolve_applicable, get_or_create_account_budget,
    )
    from models import Budget

    await get_or_create_account_budget(db_session, "u1")
    db_session.add(Budget(
        id="wf-override", user_id="u1", scope="workflow", scope_id="wf1",
        amount=5.0, alert_threshold_pct=80, enforcement_action="require_approval",
        reset_cadence="monthly",
    ))
    db_session.add(Budget(
        id="run-override", user_id="u1", scope="run", scope_id="wf1",
        amount=1.0, alert_threshold_pct=80, enforcement_action="hard_stop",
        reset_cadence="monthly",
    ))
    await db_session.commit()

    resolved = await resolve_applicable(db_session, "u1", "wf1")
    scopes = [r.scope for r in resolved]
    assert scopes == ["run", "workflow", "account"]


async def test_enforcement_alert_only_below_threshold():
    """Below the alert threshold, no action and no alert."""
    from budget_service import check_enforcement, ResolvedBudget

    b = ResolvedBudget(
        scope="account", amount=100.0, alert_threshold_pct=80,
        enforcement_action="hard_stop", inherited=False, budget_id="b1",
    )
    r = check_enforcement(b, spend=50.0)
    assert r["over_budget"] is False
    assert r["alert_triggered"] is False
    assert r["action"] == "alert_only"


async def test_enforcement_over_budget_uses_configured_action():
    """Over budget returns the scope's own enforcement action."""
    from budget_service import check_enforcement, ResolvedBudget

    b = ResolvedBudget(
        scope="run", amount=5.0, alert_threshold_pct=80,
        enforcement_action="hard_stop", inherited=False, budget_id="b2",
    )
    r = check_enforcement(b, spend=10.0)
    assert r["over_budget"] is True
    assert r["action"] == "hard_stop"


async def test_enforcement_zero_budget_is_safe():
    """A zero-amount budget must not divide by zero or trigger action."""
    from budget_service import check_enforcement, ResolvedBudget

    b = ResolvedBudget(
        scope="account", amount=0.0, alert_threshold_pct=80,
        enforcement_action="hard_stop", inherited=False, budget_id="b3",
    )
    r = check_enforcement(b, spend=100.0)
    assert r["over_budget"] is False
    assert r["action"] == "alert_only"
