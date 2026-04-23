"""stryda_policy_node — allow / deny / escalate / parallel-fanout paths."""

from __future__ import annotations

import pytest
from langchain_core.messages import AIMessage, HumanMessage, ToolMessage

from stryda_langgraph import stryda_policy_node


def _state_with_tool_calls(calls: list[dict]) -> dict:
    """Build the minimal LangGraph state the policy node reads from."""
    return {
        "messages": [
            HumanMessage(content="refund my order"),
            AIMessage(content="", tool_calls=calls),
        ]
    }


# ── Single tool call: allow ────────────────────────────────────────────


async def test_allow_writes_allow_decision_and_attestation(stryda_mock):
    client, mock = stryda_mock({"refund": "authorized"})
    node = stryda_policy_node(
        stryda_client=client,
        action_type_map={"refund": "payments.refund"},
    )

    state = _state_with_tool_calls([
        {"name": "refund", "args": {"amount": 42}, "id": "call-1", "type": "tool_call"},
    ])
    delta = await node(state)

    assert delta["stryda_decision"] == "allow"
    assert len(delta["stryda_attestations"]) == 1
    a = delta["stryda_attestations"][0]
    assert a["decision"] == "allow"
    assert a["tool"] == "refund"
    assert a["tool_call_id"] == "call-1"
    assert a["check_id"] == "chk-refund"
    # Allow path must NOT push a ToolMessage — the real tool executor
    # does that on the next node.
    assert "messages" not in delta
    # One check_action call fired to Stryda, with the right action_type.
    assert mock.check_bodies[0]["action_type"] == "payments.refund"


# ── Single tool call: deny → ToolMessage pushed back into state ────────


async def test_deny_emits_tool_message_and_sets_decision_deny(stryda_mock):
    client, _ = stryda_mock(
        {"refund": "denied"},
        reasons={"refund": "amount exceeds $5000 cap"},
    )
    node = stryda_policy_node(stryda_client=client)

    state = _state_with_tool_calls([
        {"name": "refund", "args": {"amount": 1_240_000}, "id": "call-2", "type": "tool_call"},
    ])
    delta = await node(state)

    assert delta["stryda_decision"] == "deny"
    # ToolMessage carrying the reason, so the LLM sees "why" on its next turn.
    messages = delta.get("messages")
    assert messages and isinstance(messages[0], ToolMessage)
    assert messages[0].tool_call_id == "call-2"
    assert "[stryda:denied]" in messages[0].content
    assert "exceeds $5000 cap" in messages[0].content


# ── Single tool call: escalate ─────────────────────────────────────────


async def test_escalate_emits_pending_approval_message(stryda_mock):
    client, _ = stryda_mock(
        {"refund": "escalated"},
        reasons={"refund": "human-in-loop required"},
        escalation_ids={"refund": "esc-7"},
    )
    node = stryda_policy_node(stryda_client=client)

    state = _state_with_tool_calls([
        {"name": "refund", "args": {"amount": 84_700}, "id": "call-3", "type": "tool_call"},
    ])
    delta = await node(state)

    assert delta["stryda_decision"] == "escalate"
    a = delta["stryda_attestations"][0]
    assert a["decision"] == "escalate"
    assert a["escalation_id"] == "esc-7"
    messages = delta.get("messages")
    assert messages and "[stryda:pending_approval]" in messages[0].content
    assert "esc-7" in messages[0].content


# ── Parallel fanout: mixed allow + deny → aggregate deny ───────────────


async def test_parallel_allow_plus_deny_aggregates_to_deny(stryda_mock):
    client, mock = stryda_mock({
        "refund": "denied",
        "send_email": "authorized",
    })
    node = stryda_policy_node(stryda_client=client)

    state = _state_with_tool_calls([
        {"name": "refund", "args": {"amount": 1_000_000}, "id": "c-a", "type": "tool_call"},
        {"name": "send_email", "args": {"to": "x@y.com"}, "id": "c-b", "type": "tool_call"},
    ])
    delta = await node(state)

    # Strictest wins — one deny halts the whole batch.
    assert delta["stryda_decision"] == "deny"
    decisions = {a["tool"]: a["decision"] for a in delta["stryda_attestations"]}
    assert decisions == {"refund": "deny", "send_email": "allow"}
    # Both tools were checked against Stryda (parallel fanout).
    assert len(mock.check_bodies) == 2
    tools_checked = {b["tool"] for b in mock.check_bodies}
    assert tools_checked == {"refund", "send_email"}
    # ToolMessage only for the denied call; allow_send_email goes
    # through on the retry once the LLM re-plans.
    messages = delta.get("messages") or []
    assert len(messages) == 1
    assert messages[0].tool_call_id == "c-a"


# ── Parallel allow-all: aggregate allow ────────────────────────────────


async def test_parallel_all_allow_aggregates_to_allow(stryda_mock):
    client, _ = stryda_mock({"refund": "authorized", "send_email": "authorized"})
    node = stryda_policy_node(stryda_client=client)

    state = _state_with_tool_calls([
        {"name": "refund", "args": {"amount": 20}, "id": "c-a", "type": "tool_call"},
        {"name": "send_email", "args": {"to": "x@y.com"}, "id": "c-b", "type": "tool_call"},
    ])
    delta = await node(state)

    assert delta["stryda_decision"] == "allow"
    assert "messages" not in delta


# ── No tool calls → allow, empty attestations list (no graph hang) ─────


async def test_no_tool_calls_returns_allow_with_empty_attestations(stryda_mock):
    client, mock = stryda_mock({})
    node = stryda_policy_node(stryda_client=client)

    delta = await node({"messages": [HumanMessage(content="hi")]})

    assert delta["stryda_decision"] == "allow"
    assert delta["stryda_attestations"] == []
    # Never hit Stryda.
    assert mock.check_bodies == []


# ── Transport failure → fail closed ────────────────────────────────────


async def test_transport_failure_propagates():
    """check_action 500 → StrydaError; graph halts instead of silent-allow."""
    import httpx
    from stryda_sdk import StrydaClient, StrydaError

    def _boom(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"detail": "down"})

    transport = httpx.MockTransport(_boom)
    httpx_client = httpx.Client(transport=transport, base_url="http://stryda.test")
    client = StrydaClient(api_key="t", base_url="http://stryda.test", client=httpx_client)

    node = stryda_policy_node(stryda_client=client)
    state = _state_with_tool_calls([
        {"name": "refund", "args": {"amount": 1}, "id": "c-1", "type": "tool_call"},
    ])

    with pytest.raises(StrydaError):
        await node(state)
