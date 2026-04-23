"""StrydaCallback — govern tool calls from an AgentExecutor via callbacks."""

from __future__ import annotations

from uuid import uuid4

import pytest
from langchain_core.tools import tool
from stryda_sdk import DeniedError, PendingApprovalError

from stryda_langchain import AsyncStrydaCallback, StrydaCallback


# ── A couple of plain LangChain tools ──────────────────────────────────


_ADD_CALLS: list = []


@tool
def add(a: int, b: int) -> int:
    """add two integers"""
    _ADD_CALLS.append((a, b))
    return a + b


@pytest.fixture(autouse=True)
def _reset_add_calls():
    _ADD_CALLS.clear()
    yield
    _ADD_CALLS.clear()


# ── Allow path: tool runs, record_outcome=success ──────────────────────


def test_callback_allow_runs_tool_and_records(make_stryda):
    client, mock = make_stryda(decision="authorized", check_id="chk-cb-1")
    cb = StrydaCallback(stryda_client=client)

    out = add.invoke({"a": 2, "b": 3}, config={"callbacks": [cb]})

    assert out == 5
    assert _ADD_CALLS == [(2, 3)]
    assert len(mock.check_bodies) == 1
    assert mock.check_bodies[0]["tool"] == "add"
    # Unmapped tool name falls back to sanitized lowercase → "add" already valid.
    assert mock.check_bodies[0]["action_type"] == "add"
    assert mock.record_bodies[0]["outcome"] == "success"
    assert mock.record_bodies[0]["check_id"] == "chk-cb-1"


# ── Deny path: callback raises, tool does NOT run ──────────────────────


def test_callback_deny_raises_and_blocks_tool(make_stryda):
    client, mock = make_stryda(
        decision="denied",
        reason="addition is disabled today",
        check_id="chk-cb-deny",
    )
    cb = StrydaCallback(stryda_client=client)

    with pytest.raises(DeniedError) as exc:
        add.invoke({"a": 1, "b": 2}, config={"callbacks": [cb]})
    assert "addition is disabled" in exc.value.reason
    # Tool never ran — callback's DeniedError bubbled up before tool execution.
    assert _ADD_CALLS == []
    # No record_outcome — nothing was authorized to begin with.
    assert mock.record_bodies == []


# ── Escalate path ──────────────────────────────────────────────────────


def test_callback_escalate_raises_pending_approval(make_stryda):
    client, _ = make_stryda(
        decision="escalated",
        reason="requires approval",
        escalation_id="esc-99",
        approval_poll_url="/api/governance/escalations/esc-99",
    )
    cb = StrydaCallback(stryda_client=client)

    with pytest.raises(PendingApprovalError) as exc:
        add.invoke({"a": 1, "b": 2}, config={"callbacks": [cb]})
    assert exc.value.escalation_id == "esc-99"
    assert _ADD_CALLS == []


# ── Error path: wrapped tool raises → on_tool_error records "error" ────


def test_callback_records_error_when_tool_fails(make_stryda):
    client, mock = make_stryda(decision="authorized", check_id="chk-cb-err")

    @tool
    def boom(x: int) -> int:
        """raise"""
        raise RuntimeError("tool exploded")

    cb = StrydaCallback(stryda_client=client)

    with pytest.raises(RuntimeError, match="tool exploded"):
        boom.invoke({"x": 1}, config={"callbacks": [cb]})

    assert mock.record_bodies[0]["outcome"] == "error"
    assert "tool exploded" in mock.record_bodies[0]["error"]


# ── action_type_map override ───────────────────────────────────────────


def test_action_type_map_overrides_fallback(make_stryda):
    client, mock = make_stryda(decision="authorized")
    cb = StrydaCallback(
        stryda_client=client,
        action_type_map={"add": "math.add"},
    )

    add.invoke({"a": 1, "b": 2}, config={"callbacks": [cb]})

    assert mock.check_bodies[0]["action_type"] == "math.add"


# ── async twin ─────────────────────────────────────────────────────────


async def test_async_callback_allow_runs_tool(make_stryda):
    client, mock = make_stryda(decision="authorized", check_id="chk-cb-a")
    cb = AsyncStrydaCallback(stryda_client=client)

    out = await add.ainvoke({"a": 4, "b": 5}, config={"callbacks": [cb]})

    assert out == 9
    assert mock.check_bodies[0]["tool"] == "add"
    assert mock.record_bodies[0]["outcome"] == "success"


async def test_async_callback_deny_raises(make_stryda):
    client, _ = make_stryda(decision="denied", reason="nope")
    cb = AsyncStrydaCallback(stryda_client=client)

    with pytest.raises(DeniedError):
        await add.ainvoke({"a": 1, "b": 2}, config={"callbacks": [cb]})
    assert _ADD_CALLS == []
