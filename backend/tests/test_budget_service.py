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


# ── S5: reservation-aware behaviour on the legacy helpers ────────────


async def test_can_start_run_empty_state_does_not_crash(db_session):
    """New user with no budgets + no workflow → allowed, no 500.

    Empty-state protection per CLAUDE.md §2. The account budget is
    auto-created by resolve_applicable; can_start_run must not choke on
    the absence of costlog/reservation rows.
    """
    from budget_service import can_start_run

    allowed, reason = await can_start_run(
        db_session, user_id="new-user", workflow_id="new-wf"
    )
    # Default account budget uses alert_only, which never blocks starts.
    assert allowed is True
    assert reason is None


async def test_can_start_run_blocked_by_held_reservation(db_session):
    """Held reservations count against the cap even before costlog is written.

    This is the window the reservation pattern exists to close: between
    reserve() and settle(), the spend doesn't exist in CostLog yet.
    If can_start_run only consulted CostLog, a new run would pass the
    gate even though every dollar was already reserved.
    """
    from budget_service import can_start_run, reserve
    from models import User, Budget, Workflow

    # Seed a user, a hard_stop account budget, and a workflow under it.
    db_session.add(User(id="u-gate", email="gate@example.com", hashed_password="x"))
    account = Budget(
        id="b-gate-acct",
        user_id="u-gate",
        scope="account",
        scope_id=None,
        amount=5.0,
        alert_threshold_pct=80,
        enforcement_action="hard_stop",
        reset_cadence="monthly",
    )
    db_session.add(account)
    db_session.add(Workflow(id="wf-gate", user_id="u-gate", name="gate"))
    await db_session.commit()

    # Reserve the entire cap. can_start_run should now block.
    await reserve(
        db_session,
        user_id="u-gate",
        budget=account,
        estimated_cost=5.0,
    )

    allowed, reason = await can_start_run(
        db_session, user_id="u-gate", workflow_id="wf-gate"
    )
    assert allowed is False
    assert reason is not None
    assert "exceeded" in reason.lower()


async def test_current_totals_splits_held_and_settled(db_session):
    """current_totals surfaces both buckets so the UI can render them distinctly.

    Held-vs-settled is the main new piece of information the cost control
    page gains from reservations. Keep the contract pinned here.
    """
    from budget_service import reserve, settle, current_totals
    from models import User, Budget

    db_session.add(User(id="u-tot", email="t@example.com", hashed_password="x"))
    b = Budget(
        id="b-tot",
        user_id="u-tot",
        scope="account",
        scope_id=None,
        amount=100.0,
        alert_threshold_pct=80,
        enforcement_action="alert_only",
        reset_cadence="monthly",
    )
    db_session.add(b)
    await db_session.commit()

    r1 = await reserve(db_session, user_id="u-tot", budget=b, estimated_cost=3.0)
    await settle(db_session, r1.id, actual_cost=2.5)
    await reserve(db_session, user_id="u-tot", budget=b, estimated_cost=4.0)

    totals = await current_totals(db_session, "u-tot", b.id)
    assert totals["held_usd"] == 4.0
    assert totals["settled_usd"] == 2.5
