"""StrydaCrewToolWrapper — allow / deny / escalate / error paths."""

from __future__ import annotations

from typing import Type

import httpx
import pytest

# Skip the whole module if crewai is not installed (community-grade env).
pytest.importorskip("crewai", reason="stryda-crewai requires crewai (>=0.30)")

from crewai.tools import BaseTool
from pydantic import BaseModel

from stryda_crewai import StrydaCrewToolWrapper


# ── A minimal refund tool we can wrap ──────────────────────────────────


class RefundArgs(BaseModel):
    charge_id: str
    amount_cents: int


# Module-level call log — pydantic-based BaseTool treats class-level
# attributes-with-defaults as fields, so we keep call state external.
_RECORDED_CALLS: list = []


class FakeRefundTool(BaseTool):
    name: str = "payments.refund"
    description: str = "Refund a charge"
    args_schema: Type[BaseModel] = RefundArgs

    def _run(self, charge_id: str, amount_cents: int, **kwargs) -> dict:
        _RECORDED_CALLS.append({"charge_id": charge_id, "amount_cents": amount_cents})
        return {"id": f"re_{charge_id[-3:]}", "amount_cents": amount_cents}


@pytest.fixture(autouse=True)
def _reset_fake_calls():
    _RECORDED_CALLS.clear()
    yield
    _RECORDED_CALLS.clear()


# ── allow → tool runs → record_outcome=success ─────────────────────────


def test_allow_runs_tool_and_records_success(make_stryda):
    client, mock = make_stryda(decision="authorized", check_id="chk-42")
    wrapper = StrydaCrewToolWrapper(
        tool=FakeRefundTool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    out = wrapper.run(charge_id="ch_abc", amount_cents=4200)

    assert out == {"id": "re_abc", "amount_cents": 4200}
    assert _RECORDED_CALLS == [{"charge_id": "ch_abc", "amount_cents": 4200}]
    assert len(mock.check_bodies) == 1
    assert len(mock.record_bodies) == 1
    assert mock.check_bodies[0]["tool"] == "payments.refund"
    assert mock.check_bodies[0]["action_type"] == "payments.refund"
    assert mock.check_bodies[0]["args"] == {"charge_id": "ch_abc", "amount_cents": 4200}
    assert mock.record_bodies[0]["outcome"] == "success"
    assert mock.record_bodies[0]["check_id"] == "chk-42"
    assert mock.record_bodies[0]["provider_ref"] == "re_abc"


# ── deny → tool does NOT run → deny message returned ───────────────────


def test_deny_returns_reason_and_skips_tool(make_stryda):
    client, mock = make_stryda(
        decision="denied",
        reason="amount exceeds $5000 refund cap",
        check_id="chk-deny",
    )
    wrapper = StrydaCrewToolWrapper(
        tool=FakeRefundTool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    out = wrapper.run(charge_id="ch_big", amount_cents=1_240_000)

    assert _RECORDED_CALLS == []
    assert "[stryda:denied]" in out
    assert "exceeds $5000 refund cap" in out
    assert mock.record_bodies[0]["outcome"] == "cancelled"
    assert mock.record_bodies[0]["check_id"] == "chk-deny"


# ── escalate → tool does NOT run → pending_approval message ────────────


def test_escalate_returns_approval_message(make_stryda):
    client, mock = make_stryda(
        decision="escalated",
        reason="manager approval required for refunds > $1000",
        check_id="chk-esc",
        escalation_id="esc-99",
    )
    wrapper = StrydaCrewToolWrapper(
        tool=FakeRefundTool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    out = wrapper.run(charge_id="ch_med", amount_cents=200_000)

    assert _RECORDED_CALLS == []
    assert "[stryda:pending_approval]" in out
    assert "esc-99" in out
    assert "manager approval required" in out


# ── wrapped tool raises → record outcome=error → re-raise ──────────────


class _ExplodingTool(BaseTool):
    name: str = "payments.refund"
    description: str = "Always fails"

    def _run(self, **kwargs) -> dict:
        raise RuntimeError("stripe network error")


def test_wrapped_tool_error_records_failed_and_reraises(make_stryda):
    client, mock = make_stryda(decision="authorized", check_id="chk-err")
    wrapper = StrydaCrewToolWrapper(
        tool=_ExplodingTool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    with pytest.raises(RuntimeError, match="stripe network error"):
        wrapper.run()

    assert mock.record_bodies[0]["outcome"] == "error"
    assert "stripe network error" in mock.record_bodies[0]["error"]


# ── transport failure on check_action fails closed ─────────────────────


def test_stryda_unreachable_fails_closed():
    """check_action transport failure must NOT silently allow the call."""
    from stryda_sdk import StrydaClient, StrydaError

    def _explode(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("stryda unreachable")

    httpx_client = httpx.Client(
        transport=httpx.MockTransport(_explode),
        base_url="http://stryda.test",
    )
    client = StrydaClient(api_key="t", base_url="http://stryda.test", client=httpx_client)

    wrapper = StrydaCrewToolWrapper(
        tool=FakeRefundTool(),
        action_type="payments.refund",
        stryda_client=client,
    )

    with pytest.raises(StrydaError):
        wrapper.run(charge_id="ch_x", amount_cents=100)

    # Tool did NOT run.
    assert _RECORDED_CALLS == []


# ── name + description forwarded to wrapper ────────────────────────────


def test_wrapper_preserves_name_description_and_args_schema(make_stryda):
    """The LLM-visible surface of the wrapper must match the wrapped tool.

    Note: CrewAI's BaseTool auto-augments ``description`` in
    ``model_post_init`` with the tool name + args schema, so we can't
    assert exact-equality on description after both objects have been
    constructed. We assert the wrapper carries the original prose.
    """
    client, _ = make_stryda(decision="authorized")
    inner = FakeRefundTool()
    wrapper = StrydaCrewToolWrapper(
        tool=inner,
        action_type="payments.refund",
        stryda_client=client,
    )
    assert wrapper.name == inner.name
    # Original prose is still in there; CrewAI just appends arg-schema metadata.
    assert "Refund a charge" in wrapper.description
    assert wrapper.args_schema is inner.args_schema
