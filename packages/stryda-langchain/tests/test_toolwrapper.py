"""StrydaToolWrapper — allow / deny / escalate / error paths, sync + async."""

from __future__ import annotations

from typing import Type

import httpx
import pytest
from langchain_core.tools import BaseTool
from pydantic import BaseModel

from stryda_langchain import StrydaToolWrapper


# ── A minimal refund tool we can wrap ──────────────────────────────────


class RefundArgs(BaseModel):
    charge_id: str
    amount_cents: int


# Module-level call log — pydantic BaseTool treats any ``name: type = default``
# class attribute as a model field, which breaks a class-level ``calls`` list.
_RECORDED_CALLS: list = []


class FakeRefundTool(BaseTool):
    """Minimal BaseTool that pretends to refund a charge.

    Returns a dict with ``id`` so StrydaToolWrapper can extract a
    provider_ref on the success path."""

    name: str = "payments.refund"
    description: str = "Refund a charge"
    args_schema: Type[BaseModel] = RefundArgs

    def _run(self, charge_id: str, amount_cents: int, **kwargs) -> dict:
        _RECORDED_CALLS.append({"charge_id": charge_id, "amount_cents": amount_cents})
        return {"id": f"re_{charge_id[-3:]}", "amount_cents": amount_cents}

    async def _arun(self, charge_id: str, amount_cents: int, **kwargs) -> dict:
        return self._run(charge_id, amount_cents)


@pytest.fixture(autouse=True)
def _reset_fake_calls():
    _RECORDED_CALLS.clear()
    yield
    _RECORDED_CALLS.clear()


# ── Sync: allow → tool runs → record_outcome=success ───────────────────


def test_sync_allow_runs_tool_and_records_success(make_stryda):
    client, mock = make_stryda(decision="authorized", check_id="chk-42")
    wrapper = StrydaToolWrapper(
        tool=FakeRefundTool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    out = wrapper.invoke({"charge_id": "ch_abc", "amount_cents": 4200})

    assert out == {"id": "re_abc", "amount_cents": 4200}
    # Tool actually ran (Stryda never executes — the host does)
    assert _RECORDED_CALLS == [{"charge_id": "ch_abc", "amount_cents": 4200}]
    # Check + record both hit the wire
    assert len(mock.check_bodies) == 1
    assert len(mock.record_bodies) == 1
    assert mock.check_bodies[0]["tool"] == "payments.refund"
    assert mock.check_bodies[0]["action_type"] == "payments.refund"
    assert mock.check_bodies[0]["args"] == {"charge_id": "ch_abc", "amount_cents": 4200}
    assert mock.record_bodies[0]["outcome"] == "success"
    assert mock.record_bodies[0]["check_id"] == "chk-42"
    assert mock.record_bodies[0]["provider_ref"] == "re_abc"


# ── Sync: deny → tool does NOT run → deny message returned ─────────────


def test_sync_deny_returns_reason_and_skips_tool(make_stryda):
    client, mock = make_stryda(
        decision="denied",
        reason="amount exceeds $5000 refund cap",
        check_id="chk-deny",
    )
    wrapper = StrydaToolWrapper(
        tool=FakeRefundTool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    out = wrapper.invoke({"charge_id": "ch_big", "amount_cents": 1_240_000})

    # Tool did NOT execute — Stryda blocked the call.
    assert _RECORDED_CALLS == []
    # The agent sees the reason so its next reasoning step has context.
    assert "[stryda:denied]" in out
    assert "exceeds $5000 refund cap" in out
    # A skipped record still lands so the ledger row exists.
    assert mock.record_bodies[0]["outcome"] == "cancelled"
    assert mock.record_bodies[0]["check_id"] == "chk-deny"


# ── Sync: escalate → tool does NOT run → pending_approval message ──────


def test_sync_escalate_returns_approval_message(make_stryda):
    client, mock = make_stryda(
        decision="escalated",
        reason="amounts over $500 require approval",
        check_id="chk-esc",
        escalation_id="esc-123",
        approval_poll_url="/api/governance/escalations/esc-123",
    )
    wrapper = StrydaToolWrapper(
        tool=FakeRefundTool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    out = wrapper.invoke({"charge_id": "ch_med", "amount_cents": 84_700})

    assert _RECORDED_CALLS == []
    assert "[stryda:pending_approval]" in out
    assert "esc-123" in out
    assert mock.record_bodies[0]["outcome"] == "cancelled"


# ── Sync: wrapped tool raises → failed outcome + error propagates ──────


def test_sync_wrapped_tool_error_records_failed_and_reraises(make_stryda):
    client, mock = make_stryda(decision="authorized", check_id="chk-err")

    class BoomTool(BaseTool):
        name: str = "payments.refund"
        description: str = "always fails"
        args_schema: Type[BaseModel] = RefundArgs

        def _run(self, charge_id: str, amount_cents: int, **kwargs):
            raise RuntimeError("stripe 500'd")

        async def _arun(self, charge_id: str, amount_cents: int, **kwargs):
            return self._run(charge_id, amount_cents)

    wrapper = StrydaToolWrapper(
        tool=BoomTool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    with pytest.raises(RuntimeError, match="stripe 500"):
        wrapper.invoke({"charge_id": "ch_x", "amount_cents": 100})

    assert mock.record_bodies[0]["outcome"] == "error"
    assert "stripe 500" in mock.record_bodies[0]["error"]


# ── Sync: Stryda itself unreachable → fail closed ──────────────────────


def test_sync_stryda_unreachable_fails_closed():
    """Transport failure on check_action must raise — never silent-allow."""
    from stryda_sdk import StrydaClient, StrydaError

    def _boom(request: httpx.Request) -> httpx.Response:
        return httpx.Response(500, json={"detail": "stryda down"})

    transport = httpx.MockTransport(_boom)
    httpx_client = httpx.Client(transport=transport, base_url="http://stryda.test")
    client = StrydaClient(api_key="t", base_url="http://stryda.test", client=httpx_client)

    wrapper = StrydaToolWrapper(
        tool=FakeRefundTool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    with pytest.raises(StrydaError):
        wrapper.invoke({"charge_id": "ch_y", "amount_cents": 100})
    assert _RECORDED_CALLS == []


# ── Async path ─────────────────────────────────────────────────────────


async def test_async_allow_runs_tool(make_stryda):
    client, mock = make_stryda(decision="authorized", check_id="chk-a1")
    wrapper = StrydaToolWrapper(
        tool=FakeRefundTool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    out = await wrapper.ainvoke({"charge_id": "ch_async", "amount_cents": 50})

    assert out["id"] == "re_ync"
    assert _RECORDED_CALLS == [{"charge_id": "ch_async", "amount_cents": 50}]
    assert mock.record_bodies[0]["outcome"] == "success"


async def test_async_deny_returns_reason(make_stryda):
    client, mock = make_stryda(decision="denied", reason="async blocked")
    wrapper = StrydaToolWrapper(
        tool=FakeRefundTool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    out = await wrapper.ainvoke({"charge_id": "ch_a", "amount_cents": 99_999_99})

    assert _RECORDED_CALLS == []
    assert "[stryda:denied]" in out
    assert "async blocked" in out


# ── Preserves wrapped tool's schema ────────────────────────────────────


def test_wrapper_preserves_name_description_and_args_schema(make_stryda):
    client, _ = make_stryda()
    src = FakeRefundTool()
    wrapper = StrydaToolWrapper(
        tool=src,
        action_type="payments.refund",
        stryda_client=client,
    )
    # Identical surface — critical so LLM tool-calling still works.
    assert wrapper.name == src.name
    assert wrapper.description == src.description
    assert wrapper.args_schema is src.args_schema
