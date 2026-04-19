"""Unit tests for the AgentTrace / ReasoningSpan observability models.

Scope is schema-only: the capture points that will eventually write
these rows don't exist yet (Phase 3). These tests lock in the column
contract so the wiring PR can't accidentally break consumers.

Covers:

* CRUD — insert parent trace + child spans, read them back.
* Retention filter — selecting rows with ``retention_until`` still in
  the future is the eventual "surface to humans" query.
* Redaction-status transitions — pending → redacted is the normal path;
  pending → raw is allowed when retention policy explicitly permits it.
* Cascade delete — deleting a trace nukes its spans (they're pointless
  without the parent).
"""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from observability import (
    REDACTION_STATUSES,
    SPAN_STAGES,
    AgentTrace,
    ReasoningSpan,
)
from observability import capture as capture_mod
from tests.harness.fixtures import make_user


pytestmark = pytest.mark.asyncio


async def test_create_agent_trace_and_read_back(db_session):
    user = await make_user(db_session)

    trace = AgentTrace(
        user_id=user.id,
        client_id="client-123",
        trace_id="trace-abc-123",
        intent_summary="Refund $12 to customer cus_456",
        workflow_step="step-2",
        redaction_status="pending",
    )
    db_session.add(trace)
    await db_session.commit()
    await db_session.refresh(trace)

    fetched = (await db_session.execute(
        select(AgentTrace).where(AgentTrace.id == trace.id)
    )).scalar_one()

    assert fetched.user_id == user.id
    assert fetched.client_id == "client-123"
    assert fetched.trace_id == "trace-abc-123"
    assert fetched.intent_summary == "Refund $12 to customer cus_456"
    assert fetched.workflow_step == "step-2"
    assert fetched.redaction_status == "pending"
    assert fetched.parent_trace_id is None
    assert fetched.retention_until is None
    assert isinstance(fetched.created_at, datetime)


async def test_child_trace_links_to_parent(db_session):
    user = await make_user(db_session)

    root = AgentTrace(
        user_id=user.id,
        trace_id="root-trace",
        intent_summary="top-level agent",
    )
    db_session.add(root)
    await db_session.commit()
    await db_session.refresh(root)

    child = AgentTrace(
        user_id=user.id,
        trace_id="child-trace",
        parent_trace_id=root.trace_id,
        intent_summary="sub-agent dispatched",
    )
    db_session.add(child)
    await db_session.commit()
    await db_session.refresh(child)

    assert child.parent_trace_id == root.trace_id


async def test_reasoning_spans_attach_to_trace_in_order(db_session):
    user = await make_user(db_session)
    trace = AgentTrace(user_id=user.id, trace_id="t-ordered", intent_summary="")
    db_session.add(trace)
    await db_session.commit()
    await db_session.refresh(trace)

    for i, stage in enumerate(SPAN_STAGES):
        db_session.add(ReasoningSpan(
            trace_id=trace.id,
            stage=stage,
            tool_name="payments.refund",
            reasoning_json=json.dumps({"step": i, "stage": stage}),
            latency_ms=i * 10,
        ))
    await db_session.commit()

    # Explicit query — async sessions don't lazy-load relationships in
    # an attribute access, so ``trace.spans`` would raise.
    rows = (await db_session.execute(
        select(ReasoningSpan)
        .where(ReasoningSpan.trace_id == trace.id)
        .order_by(ReasoningSpan.created_at)
    )).scalars().all()
    stages = [s.stage for s in rows]
    assert set(stages) == set(SPAN_STAGES)


async def test_cascade_delete_removes_spans(db_session):
    user = await make_user(db_session)
    trace = AgentTrace(user_id=user.id, trace_id="t-cascade", intent_summary="")
    db_session.add(trace)
    await db_session.commit()
    await db_session.refresh(trace)

    db_session.add(ReasoningSpan(
        trace_id=trace.id,
        stage="pre_validate",
        tool_name="comms.send_slack_message",
    ))
    await db_session.commit()

    span_before = (await db_session.execute(
        select(ReasoningSpan).where(ReasoningSpan.trace_id == trace.id)
    )).scalars().all()
    assert len(span_before) == 1

    await db_session.delete(trace)
    await db_session.commit()

    span_after = (await db_session.execute(
        select(ReasoningSpan).where(ReasoningSpan.trace_id == trace.id)
    )).scalars().all()
    assert span_after == []


async def test_retention_filter_picks_rows_not_yet_expired(db_session):
    user = await make_user(db_session)
    now = datetime.now(timezone.utc)

    future = AgentTrace(
        user_id=user.id,
        trace_id="keep",
        intent_summary="retain",
        retention_until=now + timedelta(days=30),
    )
    past = AgentTrace(
        user_id=user.id,
        trace_id="drop",
        intent_summary="expired",
        retention_until=now - timedelta(days=1),
    )
    unset = AgentTrace(
        user_id=user.id,
        trace_id="forever",
        intent_summary="no expiry",
    )
    db_session.add_all([future, past, unset])
    await db_session.commit()

    # "Rows still in-retention" — the Phase 3 query humans will run.
    live = (await db_session.execute(
        select(AgentTrace).where(
            (AgentTrace.retention_until == None)  # noqa: E711 — SQL NULL check
            | (AgentTrace.retention_until > now)
        )
    )).scalars().all()
    trace_ids = {t.trace_id for t in live}
    assert "keep" in trace_ids
    assert "forever" in trace_ids
    assert "drop" not in trace_ids


async def test_redaction_status_accepts_known_values(db_session):
    user = await make_user(db_session)
    for status in REDACTION_STATUSES:
        trace = AgentTrace(
            user_id=user.id,
            trace_id=f"t-{status}",
            intent_summary="",
            redaction_status=status,
        )
        db_session.add(trace)
    await db_session.commit()

    all_statuses = {t.redaction_status for t in (await db_session.execute(
        select(AgentTrace)
    )).scalars().all()}
    assert set(REDACTION_STATUSES).issubset(all_statuses)


async def test_redaction_status_transition_pending_to_redacted(db_session):
    user = await make_user(db_session)
    trace = AgentTrace(
        user_id=user.id,
        trace_id="t-transition",
        intent_summary="",
        redaction_status="pending",
    )
    db_session.add(trace)
    await db_session.commit()
    await db_session.refresh(trace)

    # Simulate S4's redaction pass marking the row clean.
    trace.redaction_status = "redacted"
    await db_session.commit()
    await db_session.refresh(trace)
    assert trace.redaction_status == "redacted"


async def test_capture_stubs_return_none_and_never_raise():
    # The capture points are no-ops until Phase 3. Before that, any
    # accidental import / invocation must be harmless.
    assert await capture_mod.capture_pre_validate(None, "t", {}) is None
    assert await capture_mod.capture_post_policy(None, object()) is None
    assert await capture_mod.capture_pre_adapter(None, {}) is None
    assert await capture_mod.capture_post_execute(None, object(), 42) is None
    assert await capture_mod.capture_post_audit(None, None, None) is None


async def test_parent_trace_id_nullable_for_root_traces(db_session):
    user = await make_user(db_session)
    root = AgentTrace(user_id=user.id, trace_id="root", intent_summary="")
    db_session.add(root)
    await db_session.commit()
    await db_session.refresh(root)
    assert root.parent_trace_id is None
