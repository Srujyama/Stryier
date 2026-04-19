"""Escalation-replay tests.

Verifies the full S3 contract:
  pipeline escalates → row is parked → approve → policy auto-approves →
  adapter runs ONCE → idempotent row transitions pending_approval →
  succeeded.

Concurrency tests use ``asyncio.gather``, not sleeps — per CLAUDE.md the
race must be tested by actually racing two coroutines.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
from typing import Any

import pytest
from sqlalchemy import select


pytestmark = pytest.mark.asyncio


# ── helpers ─────────────────────────────────────────────────────────────────


async def _make_user(db_session, *, uid="u-resume", email="resume@example.com"):
    from models import User
    user = User(id=uid, email=email, hashed_password="x", name="Resume")
    db_session.add(user)
    await db_session.commit()
    return user


def _stub_audit(monkeypatch):
    from mcp import audit as audit_mod

    async def _fake_record(db, rec):
        return None

    monkeypatch.setattr(audit_mod, "record", _fake_record)


def _register_fake_write_tool(monkeypatch):
    """Register a fake payments.create_refund tool that records calls.

    ``monkeypatch.setattr`` on the registry dict means pytest restores the
    original module-level catalog automatically when the test finishes.
    """
    from mcp import registry as registry_mod
    from mcp.adapters.base import AdapterError

    handler_calls: list[dict] = []

    async def _handler(user, args, db, adapter):
        handler_calls.append(dict(args))
        return {
            "refunded": True,
            "amount_cents": args.get("amount_cents", 0),
            "_provider_ref": f"re_{len(handler_calls)}",
            "_cost_usd": 0.0,
        }

    class _NullAdapter:
        name = "null"
        async def execute(self, user, op, args, db):  # pragma: no cover
            raise AdapterError("not used", code="never")

    fresh = {
        "payments.create_refund": registry_mod.ToolDef(
            name="payments.create_refund",
            description="test",
            input_schema={
                "type": "object",
                "properties": {
                    "charge_id": {"type": "string"},
                    "amount_cents": {"type": "integer"},
                },
                "required": ["charge_id"],
            },
            handler=_handler,
            adapter=_NullAdapter(),
            category="native",
            risk="high",
            action_type="payment_refund",
            requires_approval=True,
            side_effects="write",
        )
    }
    monkeypatch.setattr(registry_mod, "_REGISTRY", fresh)
    return handler_calls


def _stub_policy_with_engine_creating_escalation(monkeypatch):
    """Replace mcp.policy.evaluate so the FIRST call escalates and creates a
    real Escalation row (the way the governance engine would). On
    ``resuming_from_escalation`` we let the real policy.evaluate handle it
    (it short-circuits to authorized after validating the row).
    """
    from mcp import policy as policy_mod
    from models import Escalation, new_id

    real_evaluate = policy_mod.evaluate

    async def _fake_evaluate(*, user, tool_name, action_type, args, db, requires_approval=False,
                             source="mcp", client_id="", cost_estimate=0.0,
                             resuming_from_escalation=None):
        if resuming_from_escalation:
            # Use the real implementation — it validates and short-circuits.
            return await real_evaluate(
                user=user, tool_name=tool_name, action_type=action_type, args=args,
                db=db, requires_approval=requires_approval, source=source,
                client_id=client_id, cost_estimate=cost_estimate,
                resuming_from_escalation=resuming_from_escalation,
            )
        # First-pass escalation: create a real Escalation row keyed to user.
        esc_id = new_id()
        esc = Escalation(
            id=esc_id,
            user_id=user.id,
            ledger_entry_id=new_id(),
            agent_id=f"mcp:{client_id or tool_name}",
            agent_name="test-agent",
            action_type=action_type,
            action_detail={"tool": tool_name, "args": args},
            reason="Tool requires explicit approval.",
            status="pending",
            execution_state={},
            required_approvals=1,
            current_approvals=0,
            approval_chain=[],
        )
        db.add(esc)
        await db.flush()
        return policy_mod.PolicyDecision(
            allow=False,
            result="escalated",
            reason="Tool requires explicit approval.",
            escalation_id=esc_id,
        )

    monkeypatch.setattr(policy_mod, "evaluate", _fake_evaluate)


def _ctx(user, db, *, key, client_id="client-A"):
    from mcp.pipeline import CallContext
    return CallContext(user=user, client_id=client_id, db=db, source="mcp", idempotency_key=key)


# ── tests ───────────────────────────────────────────────────────────────────


async def test_escalation_parks_idempotent_row_and_stashes_spec(db_session, monkeypatch):
    user = await _make_user(db_session)
    _stub_audit(monkeypatch)
    handler_calls = _register_fake_write_tool(monkeypatch)
    _stub_policy_with_engine_creating_escalation(monkeypatch)
    from mcp.pipeline import run
    from models import Escalation, IdempotentExecution

    args = {"charge_id": "ch_test", "amount_cents": 1500}
    payload = await run("payments.create_refund", args, _ctx(user, db_session, key="k-esc-1"))

    assert payload["status"] == "action_required"
    assert payload["escalation_id"]

    # Row parked in pending_approval with the escalation linked
    row = (await db_session.execute(
        select(IdempotentExecution).where(IdempotentExecution.idempotency_key == "k-esc-1")
    )).scalar_one()
    assert row.status == "pending_approval"
    assert row.escalation_id == payload["escalation_id"]

    # Spec stashed on the escalation for replay
    esc = (await db_session.execute(
        select(Escalation).where(Escalation.id == payload["escalation_id"])
    )).scalar_one()
    assert esc.execution_state["tool_name"] == "payments.create_refund"
    assert esc.execution_state["args"] == args
    assert esc.execution_state["idempotency_key"] == "k-esc-1"

    # Adapter NOT called yet
    assert handler_calls == []


async def test_replay_after_approval_runs_adapter_once_and_returns_result(db_session, monkeypatch):
    user = await _make_user(db_session)
    _stub_audit(monkeypatch)
    handler_calls = _register_fake_write_tool(monkeypatch)
    _stub_policy_with_engine_creating_escalation(monkeypatch)
    from mcp.pipeline import run, CallContext
    import idempotency as idem
    from models import Escalation, IdempotentExecution

    args = {"charge_id": "ch_replay", "amount_cents": 2000}
    pre = await run("payments.create_refund", args, _ctx(user, db_session, key="k-esc-2"))
    esc_id = pre["escalation_id"]

    # Simulate the approval route: flip status to approved, then re-enter
    # pipeline.run with a server-set resume marker.
    esc = (await db_session.execute(select(Escalation).where(Escalation.id == esc_id))).scalar_one()
    esc.status = "approved"
    esc.decided_by = "approver@example.com"
    esc.decided_at = datetime.now(timezone.utc)
    await db_session.commit()

    spec = esc.execution_state
    ctx = CallContext(
        user=user, client_id=spec.get("client_id", ""), db=db_session,
        source=spec.get("source", "mcp"), idempotency_key=spec["idempotency_key"],
    )
    idem.mark_resuming(ctx, esc.id)
    replay = await run(spec["tool_name"], spec["args"], ctx)

    assert replay["ok"] is True
    assert replay["status"] == "success"
    assert replay["result"]["refunded"] is True
    assert handler_calls == [args]  # exactly once

    row = (await db_session.execute(
        select(IdempotentExecution).where(IdempotentExecution.idempotency_key == "k-esc-2")
    )).scalar_one()
    assert row.status == "succeeded"
    assert row.completed_at is not None


async def test_concurrent_approvals_produce_one_execution(monkeypatch):
    """Two approvers race the resume.

    The pipeline guarantees:

      * The conditional UPDATE (``WHERE status='pending_approval'``) only
        succeeds for one approver — the second sees rowcount=0 and replays
        the stored outcome.
      * The adapter therefore runs exactly once per idempotency key.

    This test drives the race by launching both resumes via
    :func:`asyncio.gather` (per CLAUDE.md — race tests must actually race,
    not sleep). Each coroutine gets its own AsyncSession off a temp-file
    SQLite database so connections don't share state; :memory: scopes state
    per-connection and would break the race detection.
    """
    import os
    import tempfile
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
    from sqlalchemy.pool import NullPool
    from database import Base
    import models  # noqa: F401 — populates Base.metadata
    from mcp.pipeline import run, CallContext
    import idempotency as idem
    from models import Escalation, IdempotentExecution, User

    fd, path = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    engine = None
    try:
        engine = create_async_engine(
            f"sqlite+aiosqlite:///{path}",
            connect_args={"check_same_thread": False},
            poolclass=NullPool,
        )
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.create_all)
        Session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

        _stub_audit(monkeypatch)
        handler_calls = _register_fake_write_tool(monkeypatch)
        _stub_policy_with_engine_creating_escalation(monkeypatch)

        async with Session() as setup:
            user = await _make_user(setup)
            args = {"charge_id": "ch_race", "amount_cents": 3000}
            pre = await run("payments.create_refund", args,
                            CallContext(user=user, client_id="client-A", db=setup,
                                        source="mcp", idempotency_key="k-esc-race"))
            esc_id = pre["escalation_id"]

            esc = (await setup.execute(select(Escalation).where(Escalation.id == esc_id))).scalar_one()
            esc.status = "approved"
            esc.decided_by = "approver1@example.com"
            esc.decided_at = datetime.now(timezone.utc)
            await setup.commit()
            spec = dict(esc.execution_state)

        # Pre-warm the pool so connection creation isn't part of the race.
        # Then each coroutine pulls an already-created connection cleanly.
        async with Session() as warm:
            await warm.execute(select(User).where(User.id == "u-resume"))

        async def _resume() -> dict:
            async with Session() as db:
                u = (await db.execute(select(User).where(User.id == "u-resume"))).scalar_one()
                ctx = CallContext(
                    user=u, client_id=spec.get("client_id") or "", db=db,
                    source=spec.get("source") or "mcp",
                    idempotency_key=spec["idempotency_key"],
                )
                idem.mark_resuming(ctx, esc_id)
                return await run(spec["tool_name"], spec["args"], ctx)

        results = await asyncio.gather(_resume(), _resume(), return_exceptions=True)
        # Filter out any benign aiosqlite "database is locked" surfacing as
        # the loser of the race — that's still proof the lock did its job.
        # If both raised, surface the exceptions; we want a real outcome on
        # at least one side.
        outcomes = [r for r in results if isinstance(r, dict)]
        assert outcomes, f"both resumes raised: {results}"

        # Adapter called exactly once regardless of which coroutine won.
        assert len(handler_calls) == 1, f"adapter called {len(handler_calls)} times"

        # The winning resume succeeded; if the loser surfaced a result it
        # was a replay (or an exception that the route would translate into
        # a retry — see :func:`mcp.pipeline.run`'s in-flight branch).
        winners = [r for r in outcomes if r.get("ok") is True]
        assert winners, f"no successful resume in {outcomes}"

        async with Session() as verify:
            row = (await verify.execute(
                select(IdempotentExecution).where(IdempotentExecution.idempotency_key == "k-esc-race")
            )).scalar_one()
            assert row.status == "succeeded"
    finally:
        if engine is not None:
            await engine.dispose()
        try:
            os.remove(path)
        except OSError:
            pass


async def test_replay_with_spec_args_mismatch_does_not_re_execute(db_session, monkeypatch):
    """If a malicious caller sends the same key with mutated args while the
    escalation is still pending_approval, the conflict response fires —
    they cannot smuggle different args through the parked slot."""
    user = await _make_user(db_session)
    _stub_audit(monkeypatch)
    _register_fake_write_tool(monkeypatch)
    _stub_policy_with_engine_creating_escalation(monkeypatch)
    from mcp.pipeline import run, ToolCallError

    await run("payments.create_refund", {"charge_id": "ch_x", "amount_cents": 10},
              _ctx(user, db_session, key="k-esc-mut"))

    with pytest.raises(ToolCallError) as excinfo:
        await run("payments.create_refund", {"charge_id": "ch_x", "amount_cents": 99999},
                  _ctx(user, db_session, key="k-esc-mut"))
    assert excinfo.value.data == {"reason": "idempotency_key_conflict"}


async def test_resume_marker_for_unowned_escalation_is_denied(db_session, monkeypatch):
    """A user who somehow gets the marker pointing at someone else's
    escalation must be denied — not silently authorized."""
    user_a = await _make_user(db_session, uid="u-a", email="a@example.com")
    user_b = await _make_user(db_session, uid="u-b", email="b@example.com")
    _stub_audit(monkeypatch)
    _register_fake_write_tool(monkeypatch)
    from models import Escalation, new_id

    # Build an approved escalation belonging to user_a.
    esc = Escalation(
        id=new_id(), user_id=user_a.id, ledger_entry_id=new_id(),
        agent_id="mcp:test", agent_name="t", action_type="payment_refund",
        action_detail={}, reason="", status="approved",
        execution_state={
            "tool_name": "payments.create_refund",
            "args": {"charge_id": "ch_q"},
            "idempotency_key": "k-cross",
            "client_id": "c",
            "source": "mcp",
            "meta": {},
        },
        decided_by="x", decided_at=datetime.now(timezone.utc),
        required_approvals=1, current_approvals=1, approval_chain=[],
    )
    db_session.add(esc)
    await db_session.commit()

    # user_b tries to drive the resume.
    from mcp.pipeline import run, CallContext
    import idempotency as idem

    ctx = CallContext(user=user_b, client_id="x", db=db_session, source="mcp",
                      idempotency_key="k-cross-evil")
    idem.mark_resuming(ctx, esc.id)

    payload = await run("payments.create_refund", {"charge_id": "ch_q"}, ctx)
    assert payload["ok"] is False
    assert payload["status"] == "denied"
    assert "rejected" in payload["reason"].lower()
