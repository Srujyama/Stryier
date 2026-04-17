"""Expired-approval handling must be idempotent — two concurrent ticks on
the same approval must not double-fire the side effect."""

from datetime import datetime, timezone, timedelta

import pytest
from sqlalchemy import select


async def _make_expired_approval(db, *, action="approve"):
    """Seed one expired pending approval + a parent run."""
    from models import Approval, WorkflowRun, Workflow, User

    # Minimal parent chain so FKs stay happy
    u = User(id="u1", email="u@example.com", hashed_password="x", name="U")
    db.add(u)
    wf = Workflow(id="wf1", user_id="u1", name="W")
    db.add(wf)
    run = WorkflowRun(id="r1", workflow_id="wf1", status="paused_hitl")
    db.add(run)
    now = datetime.now(timezone.utc)
    approval = Approval(
        id="a1",
        run_id="r1",
        node_id="n1",
        reason="budget_exceeded",
        status="pending",
        timeout_minutes=5,
        timeout_action=action,
        created_at=now - timedelta(minutes=10),
    )
    db.add(approval)
    await db.commit()
    return approval


async def test_claim_wins_once(db_session, monkeypatch):
    """Two concurrent check_expired_approvals calls must not produce two state
    transitions on the same row."""
    from engine import check_expired_approvals
    from models import Approval

    await _make_expired_approval(db_session, action="approve")

    # Replace _resume_after_timeout with a counter — if idempotence is broken,
    # it will be called more than once.
    calls = []

    async def _fake_resume(run_id):
        calls.append(run_id)

    import engine
    monkeypatch.setattr(engine, "_resume_after_timeout", _fake_resume)

    await check_expired_approvals(db_session)
    await check_expired_approvals(db_session)  # second tick: should be a no-op
    # Let the spawned resume tasks drain
    import asyncio
    await asyncio.sleep(0)
    await asyncio.sleep(0)

    approval = (
        await db_session.execute(select(Approval).where(Approval.id == "a1"))
    ).scalar_one()
    assert approval.status == "approved"
    assert approval.decided_by == "system:timeout"
    assert len(calls) == 1, f"resume fired {len(calls)} times; expected 1"


async def test_reject_cancels_run_once(db_session):
    from engine import check_expired_approvals
    from models import Approval, WorkflowRun

    await _make_expired_approval(db_session, action="reject")

    await check_expired_approvals(db_session)
    await check_expired_approvals(db_session)

    approval = (
        await db_session.execute(select(Approval).where(Approval.id == "a1"))
    ).scalar_one()
    assert approval.status == "rejected"

    run = (
        await db_session.execute(select(WorkflowRun).where(WorkflowRun.id == "r1"))
    ).scalar_one()
    assert run.status == "cancelled"


async def test_non_expired_approval_untouched(db_session):
    """Pending approvals that haven't timed out must remain pending."""
    from engine import check_expired_approvals
    from models import Approval, WorkflowRun, Workflow, User

    u = User(id="u2", email="u2@example.com", hashed_password="x", name="U")
    db_session.add(u)
    wf = Workflow(id="wf2", user_id="u2", name="W")
    db_session.add(wf)
    db_session.add(WorkflowRun(id="r2", workflow_id="wf2", status="paused_hitl"))
    now = datetime.now(timezone.utc)
    db_session.add(Approval(
        id="a2", run_id="r2", node_id="n1", reason="x",
        status="pending", timeout_minutes=60, timeout_action="reject",
        created_at=now,
    ))
    await db_session.commit()

    await check_expired_approvals(db_session)

    a = (
        await db_session.execute(select(Approval).where(Approval.id == "a2"))
    ).scalar_one()
    assert a.status == "pending"
