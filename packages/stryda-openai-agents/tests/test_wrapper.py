"""govern() — allow / deny / escalate / error paths."""

from __future__ import annotations

import asyncio
from typing import Any

import httpx
import pytest

# Skip the whole module if openai-agents is not installed.
pytest.importorskip("agents", reason="stryda-openai-agents requires openai-agents (>=0.1)")

from agents import FunctionTool, function_tool

from stryda_openai_agents import govern


# ── A minimal FakeContext that matches the ToolContext duck-type ──────


class _FakeCtx:
    """The tests don't exercise ToolContext methods; the wrapper passes
    ctx through untouched."""

    tool_name: str = "test"


# ── Module-level call log: pydantic dataclasses don't like instance attrs.


_RECORDED_CALLS: list = []


@pytest.fixture(autouse=True)
def _reset_fake_calls():
    _RECORDED_CALLS.clear()
    yield
    _RECORDED_CALLS.clear()


# ── A simple FunctionTool we can wrap ─────────────────────────────────


def _make_refund_tool() -> FunctionTool:
    @function_tool
    def issue_refund(charge_id: str, amount_cents: int) -> dict:
        """Refund a Stripe charge."""
        _RECORDED_CALLS.append({"charge_id": charge_id, "amount_cents": amount_cents})
        return {"id": f"re_{charge_id[-3:]}", "amount_cents": amount_cents}

    return issue_refund


# ── Authorized path ────────────────────────────────────────────────────


async def test_allow_runs_tool_and_records_success(make_stryda):
    client, mock = make_stryda(decision="authorized", check_id="chk-42")
    governed = govern(
        _make_refund_tool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    result = await governed.on_invoke_tool(_FakeCtx(), '{"charge_id": "ch_abc", "amount_cents": 4200}')

    # The wrapped tool ran on the host's process.
    assert _RECORDED_CALLS == [{"charge_id": "ch_abc", "amount_cents": 4200}]
    # The result format is whatever the OpenAI Agents SDK serializes the
    # tool return into. The actual dict shape is what we care about for
    # provider_ref extraction.
    assert "re_abc" in str(result)

    assert len(mock.check_bodies) == 1
    assert len(mock.record_bodies) == 1
    assert mock.check_bodies[0]["tool"] == "issue_refund"
    assert mock.check_bodies[0]["action_type"] == "payments.refund"
    assert mock.check_bodies[0]["args"] == {"charge_id": "ch_abc", "amount_cents": 4200}
    assert mock.record_bodies[0]["outcome"] == "success"
    assert mock.record_bodies[0]["check_id"] == "chk-42"
    assert mock.record_bodies[0]["provider_ref"] == "re_abc"


# ── Denied path ────────────────────────────────────────────────────────


async def test_deny_returns_reason_and_skips_tool(make_stryda):
    client, mock = make_stryda(
        decision="denied",
        reason="amount exceeds $5000 refund cap",
        check_id="chk-deny",
    )
    governed = govern(
        _make_refund_tool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    result = await governed.on_invoke_tool(_FakeCtx(), '{"charge_id": "ch_big", "amount_cents": 1240000}')

    assert _RECORDED_CALLS == []
    assert "[stryda:denied]" in result
    assert "exceeds $5000 refund cap" in result
    assert mock.record_bodies[0]["outcome"] == "cancelled"
    assert mock.record_bodies[0]["check_id"] == "chk-deny"


# ── Escalated path ─────────────────────────────────────────────────────


async def test_escalate_returns_approval_message(make_stryda):
    client, mock = make_stryda(
        decision="escalated",
        reason="manager approval required for refunds > $1000",
        check_id="chk-esc",
        escalation_id="esc-99",
    )
    governed = govern(
        _make_refund_tool(),
        action_type="payments.refund",
        stryda_client=client,
        # Polling disabled — we want to assert the immediate-return
        # behavior. The polling path has its own dedicated tests below.
        approval_poll_seconds=0,
    )

    result = await governed.on_invoke_tool(_FakeCtx(), '{"charge_id": "ch_med", "amount_cents": 200000}')

    assert _RECORDED_CALLS == []
    assert "[stryda:pending_approval]" in result
    assert "esc-99" in result


# ── Wrapped tool raises ────────────────────────────────────────────────


async def test_wrapped_tool_error_propagates_when_sdk_does_not_swallow(make_stryda):
    """When the user disables the OpenAI Agents SDK's default error-
    swallowing (``failure_error_function=None``), the wrapper records
    ``error`` and re-raises.

    The default ``@function_tool`` catches exceptions and returns a
    canned error string instead of raising — that is an SDK design
    choice, not ours. Users who want the ledger to reflect tool
    failures should pass ``failure_error_function=None`` to their
    ``@function_tool`` decorator. See the README for the full
    explanation.
    """
    client, mock = make_stryda(decision="authorized", check_id="chk-err")

    @function_tool(failure_error_function=None)
    def explode(x: int) -> int:
        """Always blows up."""
        raise RuntimeError("stripe network error")

    governed = govern(
        explode,
        action_type="example.demo",
        stryda_client=client,
    )

    with pytest.raises(RuntimeError, match="stripe network error"):
        await governed.on_invoke_tool(_FakeCtx(), '{"x": 1}')

    assert mock.record_bodies[0]["outcome"] == "error"
    assert "stripe network error" in mock.record_bodies[0]["error"]


async def test_wrapped_tool_error_records_success_when_sdk_swallows(make_stryda):
    """Documents the expected behavior with the SDK default: the wrapper
    sees a string return and records ``success`` because the SDK already
    converted the exception. Users get on-ledger truth by opting out of
    the swallowing (see test above)."""
    client, mock = make_stryda(decision="authorized", check_id="chk-err2")

    @function_tool  # default failure_error_function — swallows
    def explode2(x: int) -> int:
        """Always blows up."""
        raise RuntimeError("stripe network error")

    governed = govern(
        explode2,
        action_type="example.demo",
        stryda_client=client,
    )

    result = await governed.on_invoke_tool(_FakeCtx(), '{"x": 1}')
    assert "error occurred" in str(result).lower()
    # The SDK already handled the exception — wrapper records success
    # because as far as the wrapper can see, the call returned cleanly.
    assert mock.record_bodies[0]["outcome"] == "success"


# ── Stryda transport failure → fail closed ────────────────────────────


async def test_stryda_unreachable_fails_closed():
    """A check_action transport failure must NOT silently allow the call."""
    from stryda_sdk import StrydaClient, StrydaError

    def _explode(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("stryda unreachable")

    httpx_client = httpx.Client(
        transport=httpx.MockTransport(_explode),
        base_url="http://stryda.test",
    )
    client = StrydaClient(api_key="t", base_url="http://stryda.test", client=httpx_client)

    governed = govern(
        _make_refund_tool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    with pytest.raises(StrydaError):
        await governed.on_invoke_tool(_FakeCtx(), '{"charge_id": "ch_x", "amount_cents": 100}')

    assert _RECORDED_CALLS == []


# ── Surface preserved ─────────────────────────────────────────────────


async def test_governed_tool_preserves_name_description_and_schema(make_stryda):
    client, _ = make_stryda(decision="authorized")
    inner = _make_refund_tool()
    governed = govern(
        inner,
        action_type="payments.refund",
        stryda_client=client,
    )
    assert governed.name == inner.name
    assert governed.description == inner.description
    assert governed.params_json_schema == inner.params_json_schema
    # And the wrapped tool is still a real FunctionTool (no monkey-patching).
    assert isinstance(governed, FunctionTool)


# ── Malformed args don't bypass governance ────────────────────────────


async def test_malformed_args_still_check(make_stryda):
    """The LLM occasionally produces non-JSON; we still want to gate."""
    client, mock = make_stryda(decision="denied", check_id="chk-mal")
    governed = govern(
        _make_refund_tool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    result = await governed.on_invoke_tool(_FakeCtx(), "not-json-at-all")

    assert "[stryda:denied]" in result
    # check_action got called even though args were malformed.
    assert len(mock.check_bodies) == 1
    assert mock.check_bodies[0]["args"] == {"input": "not-json-at-all"}


# ── Idempotency key + polling ──────────────────────────────────────────


async def test_check_action_carries_deterministic_idempotency_key(make_stryda):
    """Without an idempotency_key the backend can't promote an approved
    escalation on the next run. The wrapper derives one from
    (agent_id, tool, action_type, args) so identical calls collide."""
    client, mock = make_stryda(decision="authorized", check_id="chk-idem")
    governed = govern(
        _make_refund_tool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    await governed.on_invoke_tool(_FakeCtx(), '{"charge_id": "ch_1", "amount_cents": 100}')
    await governed.on_invoke_tool(_FakeCtx(), '{"charge_id": "ch_1", "amount_cents": 100}')
    # Same args → same key. (The backend uses the key for replay; the
    # mock here just verifies the wrapper sends it consistently.)
    key1 = mock.check_bodies[0].get("idempotency_key")
    key2 = mock.check_bodies[1].get("idempotency_key")
    assert key1 and key1 == key2
    assert key1.startswith("oa-")  # provenance prefix; cheap log grep


async def test_idempotency_key_differs_for_different_args(make_stryda):
    """Different args → different key, so an unrelated call doesn't
    inherit the prior approval."""
    client, mock = make_stryda(decision="authorized")
    governed = govern(
        _make_refund_tool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    await governed.on_invoke_tool(_FakeCtx(), '{"charge_id": "ch_1", "amount_cents": 100}')
    await governed.on_invoke_tool(_FakeCtx(), '{"charge_id": "ch_1", "amount_cents": 999}')
    assert mock.check_bodies[0]["idempotency_key"] != mock.check_bodies[1]["idempotency_key"]


async def test_escalate_polls_until_approved_then_runs_tool(make_stryda_sequence):
    """The user-visible bug fix: a check that escalates, then flips to
    authorized once the human approves, executes the tool inside a
    single agent run."""
    client, mock = make_stryda_sequence([
        {"decision": "escalated", "check_id": "chk-1", "escalation_id": "esc-1",
         "reason": "approval required"},
        {"decision": "escalated", "check_id": "chk-1", "escalation_id": "esc-1",
         "reason": "approval required"},
        # Human approved on the dashboard: backend's replay returns allow.
        {"decision": "authorized", "check_id": "chk-1", "reason": "replay: approved"},
    ])
    governed = govern(
        _make_refund_tool(),
        action_type="payments.refund",
        stryda_client=client,
        # Tight timings keep the test fast; production defaults are 5min/2s.
        approval_poll_seconds=2.0,
        approval_poll_interval_seconds=0.05,
    )

    result = await governed.on_invoke_tool(_FakeCtx(), '{"charge_id": "ch_ok", "amount_cents": 100}')

    # The wrapped tool actually executed.
    assert _RECORDED_CALLS == [{"charge_id": "ch_ok", "amount_cents": 100}]
    assert "re_" in str(result)
    # 3 polls: initial + 2 retries until allow. Same idempotency_key
    # on all three so the backend can replay.
    assert len(mock.check_bodies) == 3
    keys = {body.get("idempotency_key") for body in mock.check_bodies}
    assert len(keys) == 1
    # And we recorded a success outcome bound to the original check_id.
    assert mock.record_bodies[-1]["outcome"] == "success"
    assert mock.record_bodies[-1]["check_id"] == "chk-1"


async def test_escalate_polls_until_denied_then_returns_deny(make_stryda_sequence):
    """If the human rejects the escalation, the backend's next replay
    returns deny — wrapper surfaces the deny message and skips the tool."""
    client, mock = make_stryda_sequence([
        {"decision": "escalated", "check_id": "chk-2", "escalation_id": "esc-2",
         "reason": "approval required"},
        {"decision": "denied", "check_id": "chk-2",
         "reason": "rejected by approver"},
    ])
    governed = govern(
        _make_refund_tool(),
        action_type="payments.refund",
        stryda_client=client,
        approval_poll_seconds=2.0,
        approval_poll_interval_seconds=0.05,
    )

    result = await governed.on_invoke_tool(_FakeCtx(), '{"charge_id": "ch_no", "amount_cents": 100}')

    assert _RECORDED_CALLS == []
    assert "[stryda:denied]" in result
    assert "rejected by approver" in result


async def test_escalate_poll_timeout_falls_back_to_pending(make_stryda_sequence):
    """When polling exhausts the time budget, the wrapper returns the
    same pending_approval message it would have returned with polling
    off — agent runs don't hang forever."""
    client, mock = make_stryda_sequence([
        {"decision": "escalated", "check_id": "chk-3", "escalation_id": "esc-3",
         "reason": "approval required"},
    ])
    governed = govern(
        _make_refund_tool(),
        action_type="payments.refund",
        stryda_client=client,
        # Will time out almost immediately; we just want >=1 retry.
        approval_poll_seconds=0.15,
        approval_poll_interval_seconds=0.05,
    )

    result = await governed.on_invoke_tool(_FakeCtx(), '{"charge_id": "ch_wait", "amount_cents": 100}')

    assert _RECORDED_CALLS == []
    assert "[stryda:pending_approval]" in result
    assert "esc-3" in result
    # We polled at least twice (initial + ≥1 retry) before giving up.
    assert len(mock.check_bodies) >= 2
