"""Approval idempotence — two layers.

1. Original tests: ``engine.check_expired_approvals`` (workflow-engine
   approvals on a ``WorkflowRun``). Two concurrent ticks must not double-fire.
2. S3 addition: MCP escalation approvals — approving the same escalation
   twice (or retrying the same idempotency_key during approval) must
   resolve to a single adapter execution.

The MCP coverage is extended in ``test_escalation_replay.py``; we keep one
end-to-end check here to satisfy the §3 S3 deliverable that says this file
is extended.
"""

from datetime import datetime, timezone, timedelta

import asyncio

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


# ── S3: MCP escalation approve idempotence ─────────────────────────────────


async def test_mcp_escalation_approve_replay_runs_adapter_once(monkeypatch):
    """Approve an MCP escalation, replay via the resume marker, retry the
    same idempotency key — adapter is invoked exactly once. This is the
    cross-cutting check from §3 S3.

    Each concurrent caller gets its own AsyncSession off the same engine,
    matching how FastAPI's ``Depends(get_db)`` provides one session per
    request.
    """
    import os
    import tempfile
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
    from sqlalchemy.pool import NullPool
    from database import Base
    from models import User, Escalation, IdempotentExecution, new_id
    from mcp import policy as policy_mod, registry as registry_mod, audit as audit_mod
    from mcp.adapters.base import AdapterError
    from mcp.pipeline import CallContext, run as pipeline_run
    import idempotency as idem
    import models  # noqa: F401

    fd, path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{path}",
        connect_args={"check_same_thread": False},
        poolclass=NullPool,
    )
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    # Tool registry: one fake refund tool
    handler_calls: list[dict] = []

    async def _handler(user, args, db, adapter):
        handler_calls.append(dict(args))
        return {"refunded": True, "_provider_ref": "re_x", "_cost_usd": 0.0}

    class _NA:
        name = "null"
        async def execute(self, u, op, a, d):  # pragma: no cover
            raise AdapterError("nope", code="never")

    saved = dict(registry_mod._REGISTRY)
    registry_mod._REGISTRY.clear()
    registry_mod._REGISTRY["payments.create_refund"] = registry_mod.ToolDef(
        name="payments.create_refund", description="x",
        input_schema={"type": "object", "properties": {"charge_id": {"type": "string"}},
                      "required": ["charge_id"]},
        handler=_handler, adapter=_NA(),
        category="native", risk="high", action_type="payment_refund",
        requires_approval=True, side_effects="write",
    )

    real_evaluate = policy_mod.evaluate

    async def _fake_evaluate(*, user, tool_name, action_type, args, db,
                              requires_approval=False, source="mcp", client_id="",
                              cost_estimate=0.0, resuming_from_escalation=None):
        if resuming_from_escalation:
            return await real_evaluate(
                user=user, tool_name=tool_name, action_type=action_type, args=args,
                db=db, requires_approval=requires_approval, source=source,
                client_id=client_id, cost_estimate=cost_estimate,
                resuming_from_escalation=resuming_from_escalation,
            )
        eid = new_id()
        esc = Escalation(
            id=eid, user_id=user.id, ledger_entry_id=new_id(),
            agent_id=f"mcp:{client_id}", agent_name="t", action_type=action_type,
            action_detail={}, reason="needs approval", status="pending",
            execution_state={}, required_approvals=1, current_approvals=0,
            approval_chain=[],
        )
        db.add(esc)
        await db.flush()
        return policy_mod.PolicyDecision(
            allow=False, result="escalated", reason="needs approval", escalation_id=eid,
        )

    monkeypatch.setattr(policy_mod, "evaluate", _fake_evaluate)

    async def _no_audit(db, rec):
        return None
    monkeypatch.setattr(audit_mod, "record", _no_audit)

    try:
        # 1. Seed user + first call (which escalates and parks the row).
        async with Session() as setup:
            user = User(id="u-mcp", email="mcp@example.com", hashed_password="x", name="M")
            setup.add(user)
            await setup.commit()

            ctx_a = CallContext(user=user, client_id="c", db=setup, source="mcp",
                                idempotency_key="k-mcp-1")
            first = await pipeline_run("payments.create_refund", {"charge_id": "ch_1"}, ctx_a)
            assert first["status"] == "action_required"
            eid = first["escalation_id"]

            # 2. Approve the escalation.
            esc = (await setup.execute(select(Escalation).where(Escalation.id == eid))).scalar_one()
            esc.status = "approved"
            esc.decided_by = "approver@example.com"
            esc.decided_at = datetime.now(timezone.utc)
            await setup.commit()

        # 3. Resume + retry race: each gets its own session. Both should
        # complete OK; adapter runs exactly once.
        async def _resume():
            async with Session() as db:
                u = (await db.execute(select(User).where(User.id == "u-mcp"))).scalar_one()
                ctx = CallContext(user=u, client_id="c", db=db, source="mcp",
                                  idempotency_key="k-mcp-1")
                idem.mark_resuming(ctx, eid)
                return await pipeline_run("payments.create_refund", {"charge_id": "ch_1"}, ctx)

        async def _retry_no_marker():
            async with Session() as db:
                u = (await db.execute(select(User).where(User.id == "u-mcp"))).scalar_one()
                ctx = CallContext(user=u, client_id="c", db=db, source="mcp",
                                  idempotency_key="k-mcp-1")
                return await pipeline_run("payments.create_refund", {"charge_id": "ch_1"}, ctx)

        results = await asyncio.gather(_resume(), _retry_no_marker())
        # The resume must succeed; the bare retry sees the parked slot and
        # gets the action_required replay (parked when it started, even if
        # the resume finished by the time gather() collects). Either way the
        # adapter must have run exactly once.
        resume_result, retry_result = results
        assert resume_result.get("ok") is True, f"resume did not succeed: {resume_result}"
        # Bare retry: either still-parked replay, or a succeeded replay if
        # it ran after the resume committed. Both are valid; what matters
        # is no second adapter invocation.
        assert retry_result.get("replayed") is True, f"unexpected retry outcome: {retry_result}"
        assert len(handler_calls) == 1, f"adapter ran {len(handler_calls)}× expected 1"

        async with Session() as verify:
            row = (await verify.execute(
                select(IdempotentExecution).where(IdempotentExecution.idempotency_key == "k-mcp-1")
            )).scalar_one()
            assert row.status == "succeeded"
    finally:
        registry_mod._REGISTRY.clear()
        registry_mod._REGISTRY.update(saved)
        await engine.dispose()
        try:
            os.remove(path)
        except OSError:
            pass
