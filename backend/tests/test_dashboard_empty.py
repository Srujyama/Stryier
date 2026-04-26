"""Empty-state regression tests for /api/dashboard.

CLAUDE.md rule #2 calls out empty-state crashes (KeyError, NoneType attr
access, IndexError on result[0], sum() over None) as the #1 source of 500s
on a fresh dashboard. This file pins the contract:

* A brand-new user (no workflows, no runs, no approvals, no cost logs, no
  budget row) hitting /api/dashboard MUST get a 200 with zeroed-out stats
  and empty arrays — never a 5xx.
* A user with one workflow but still no runs MUST also get a 200 with
  consistent shape.

These tests build the FastAPI app with only the dashboard router so the
suite stays fast and avoids dragging in unrelated middleware. Auth is
overridden via ``app.dependency_overrides[get_current_user]`` so we don't
need a Firebase token.
"""

from __future__ import annotations

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select

from database import get_db
import auth as auth_mod
from models import Budget, User, Workflow, new_id
from routes_dashboard import router as dashboard_router
from tests.harness.fixtures import make_user


pytestmark = pytest.mark.asyncio


def _build_app(db_session, user):
    """Wrap the dashboard router with auth + DB overrides."""
    app = FastAPI()
    app.include_router(dashboard_router)

    async def _override_db():
        yield db_session

    async def _override_user():
        return user

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[auth_mod.get_current_user] = _override_user
    # The dashboard route now depends on get_current_user_or_api_key after
    # F2 (auth unification). Override that too so this fixture keeps
    # working when MCP-token users authenticate.
    app.dependency_overrides[auth_mod.get_current_user_or_api_key] = _override_user
    return app


async def test_dashboard_fresh_user_returns_200_with_zeroed_stats(db_session):
    """Brand-new user, empty DB → 200 with zero counts and empty lists.

    This is the canonical "fresh signup hits the dashboard" path. If this
    ever 500s, every new user sees a broken dashboard on day one.
    """
    user = await make_user(db_session)
    app = _build_app(db_session, user)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        resp = await ac.get("/api/dashboard")

    assert resp.status_code == 200, resp.text
    body = resp.json()

    # Counts: every aggregate must be a real zero, not None.
    assert body["total_workflows"] == 0
    assert body["active_workflows"] == 0
    assert body["total_runs"] == 0
    assert body["runs_today"] == 0
    assert body["pending_approvals"] == 0

    # Spend + budget: SUM() over an empty cost_logs table must surface as
    # 0.0, not None — float coercion would crash if SUM returned NULL.
    assert body["total_spend_this_month"] == 0.0
    assert isinstance(body["budget_remaining"], (int, float))
    # Default account budget is auto-created by get_or_create_account_budget.
    assert body["budget_remaining"] > 0
    # Division-by-zero guard on utilization — must not raise even if a
    # future change sets the default budget to 0.
    assert body["budget_utilization_pct"] == 0.0

    # Lists: empty, not None. Pydantic would reject None for list[X].
    assert body["recent_runs"] == []
    assert body["pending_approval_items"] == []


async def test_dashboard_fresh_user_creates_default_account_budget(db_session):
    """First dashboard hit must idempotently create the account budget row.

    Without this, the second request races the first and either of them
    can hit a NoResultFound on get_or_create_account_budget.
    """
    user = await make_user(db_session)
    app = _build_app(db_session, user)

    # Pre-condition: no Budget row exists for the user.
    pre = (await db_session.execute(
        select(Budget).where(Budget.user_id == user.id, Budget.scope == "account")
    )).scalar_one_or_none()
    assert pre is None

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        resp = await ac.get("/api/dashboard")
    assert resp.status_code == 200, resp.text

    # Post-condition: exactly one account budget exists, with the default amount.
    post = (await db_session.execute(
        select(Budget).where(Budget.user_id == user.id, Budget.scope == "account")
    )).scalar_one()
    assert post.amount > 0
    assert post.scope == "account"


async def test_dashboard_idempotent_across_repeated_calls(db_session):
    """Two back-to-back GETs from the same fresh user must both 200.

    Regression for the race where get_or_create_account_budget's
    SAVEPOINT path raised NoResultFound on the second call.
    """
    user = await make_user(db_session)
    app = _build_app(db_session, user)

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        first = await ac.get("/api/dashboard")
        second = await ac.get("/api/dashboard")

    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    # Shapes must match — no drift between cold-start and warm-start.
    assert first.json().keys() == second.json().keys()


async def test_dashboard_with_one_workflow_no_runs_still_clean(db_session):
    """One workflow row, zero runs/approvals/cost_logs → still a clean 200.

    Catches the "empty grandchild table" failure mode: workflow exists,
    workflow_runs is empty, but the JOIN-based COUNT subqueries on runs/
    approvals could wrongly return NULL if not coalesced.
    """
    user = await make_user(db_session)
    wf = Workflow(
        id=new_id(),
        user_id=user.id,
        name="Empty workflow",
        canvas_data={},
        is_active=True,
    )
    db_session.add(wf)
    await db_session.commit()

    app = _build_app(db_session, user)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        resp = await ac.get("/api/dashboard")

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["total_workflows"] == 1
    assert body["active_workflows"] == 1
    # No runs, no approvals — JOIN-based COUNTs must surface as 0, not NULL.
    assert body["total_runs"] == 0
    assert body["runs_today"] == 0
    assert body["pending_approvals"] == 0
    assert body["total_spend_this_month"] == 0.0
    assert body["recent_runs"] == []
    assert body["pending_approval_items"] == []


async def test_dashboard_handles_zero_budget_without_division_error(db_session):
    """If a user explicitly sets the account budget to 0, utilization must
    still be 0 — never a ZeroDivisionError 500.
    """
    user = await make_user(db_session)
    # Pre-create an account budget at exactly 0 to exercise the divisor guard.
    db_session.add(Budget(
        id=f"account-{user.id}",
        user_id=user.id,
        scope="account",
        scope_id=None,
        amount=0.0,
        alert_threshold_pct=80,
        enforcement_action="alert_only",
        reset_cadence="monthly",
    ))
    await db_session.commit()

    app = _build_app(db_session, user)
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        resp = await ac.get("/api/dashboard")

    assert resp.status_code == 200, resp.text
    body = resp.json()
    assert body["budget_utilization_pct"] == 0.0
    # Remaining = 0 - 0 = 0; not negative, not crash.
    assert body["budget_remaining"] == 0.0
