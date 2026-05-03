"""LLM Advisor — unit tests.

Exercises the rate limiter, the OpenAI call wrapper, and the
fire-and-forget background tasks without ever calling the real OpenAI
API. The advisor's contract is: the deterministic decision is already
written to the ledger by the time these tasks run, so failures here
must NEVER raise to the caller.
"""

from __future__ import annotations

from unittest.mock import patch, AsyncMock

import pytest

import llm_advisor


# ── Rate limiter ──────────────────────────────────────────────────────


def test_allow_call_respects_hourly_limit(monkeypatch):
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_HOURLY_LIMIT", 3)
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_DAILY_LIMIT", 100)
    llm_advisor._user_call_log.clear()

    user = "u-rl-hourly"
    assert llm_advisor._allow_call(user) is True
    assert llm_advisor._allow_call(user) is True
    assert llm_advisor._allow_call(user) is True
    # 4th call within the hour → denied.
    assert llm_advisor._allow_call(user) is False


def test_allow_call_respects_daily_limit(monkeypatch):
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_HOURLY_LIMIT", 1000)
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_DAILY_LIMIT", 2)
    llm_advisor._user_call_log.clear()

    user = "u-rl-daily"
    assert llm_advisor._allow_call(user) is True
    assert llm_advisor._allow_call(user) is True
    assert llm_advisor._allow_call(user) is False


def test_allow_call_isolates_users(monkeypatch):
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_HOURLY_LIMIT", 1)
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_DAILY_LIMIT", 100)
    llm_advisor._user_call_log.clear()

    assert llm_advisor._allow_call("u-a") is True
    assert llm_advisor._allow_call("u-a") is False
    # User B is independent.
    assert llm_advisor._allow_call("u-b") is True


# ── is_enabled ────────────────────────────────────────────────────────


def test_is_enabled_false_without_key(monkeypatch):
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_OPENAI_API_KEY", "")
    assert llm_advisor.is_enabled() is False


def test_is_enabled_true_with_key(monkeypatch):
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_OPENAI_API_KEY", "sk-test-fake")
    assert llm_advisor.is_enabled() is True


# ── Public API: returns None on disabled / failed paths ──────────────


@pytest.mark.asyncio
async def test_reviewer_note_returns_none_when_disabled(monkeypatch):
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_OPENAI_API_KEY", "")
    result = await llm_advisor.reviewer_note_for_escalation(
        user_id="u-1",
        tool="gmail.send",
        action_type="email_send",
        args={"to": "a@b.com"},
        decision="escalate",
        reason="approval required",
    )
    assert result is None


@pytest.mark.asyncio
async def test_reviewer_note_returns_none_when_rate_limited(monkeypatch):
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_OPENAI_API_KEY", "sk-test-fake")
    monkeypatch.setattr(llm_advisor, "_allow_call", lambda _: False)
    # _call_openai_json should never run when rate-limited.
    monkeypatch.setattr(
        llm_advisor,
        "_call_openai_json",
        AsyncMock(side_effect=AssertionError("must not be called when rate-limited")),
    )
    result = await llm_advisor.reviewer_note_for_escalation(
        user_id="u-rl",
        tool="gmail.send",
        action_type="email_send",
        args={},
        decision="escalate",
        reason="x",
    )
    assert result is None


@pytest.mark.asyncio
async def test_reviewer_note_parses_valid_json(monkeypatch):
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_OPENAI_API_KEY", "sk-test-fake")
    llm_advisor._user_call_log.clear()

    fake_response = {
        "text": "Refund of $4200 to alice@x.com. Customer has 3 prior refunds. Recommend manual review.",
        "risk": "high",
    }
    monkeypatch.setattr(
        llm_advisor, "_call_openai_json", AsyncMock(return_value=fake_response)
    )

    note = await llm_advisor.reviewer_note_for_escalation(
        user_id="u-ok",
        tool="stripe.refund",
        action_type="payment_refund",
        args={"amount": 4200, "to": "alice@x.com"},
        decision="escalate",
        reason="cap exceeded",
    )
    assert note is not None
    assert "Refund of $4200" in note.text
    assert note.risk == "high"
    assert note.model == llm_advisor.LLM_ADVISOR_MODEL


@pytest.mark.asyncio
async def test_reviewer_note_normalises_invalid_risk(monkeypatch):
    """Model returns a risk value outside our enum → coerce to 'medium'."""
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_OPENAI_API_KEY", "sk-test-fake")
    llm_advisor._user_call_log.clear()
    monkeypatch.setattr(
        llm_advisor,
        "_call_openai_json",
        AsyncMock(return_value={"text": "ok", "risk": "WHATEVER"}),
    )
    note = await llm_advisor.reviewer_note_for_escalation(
        user_id="u-r", tool="t", action_type="x", args={},
        decision="escalate", reason="r",
    )
    assert note is not None
    assert note.risk == "medium"


@pytest.mark.asyncio
async def test_reviewer_note_empty_text_returns_none(monkeypatch):
    """Empty / whitespace text isn't useful — drop it instead of writing
    a meaningless row to the escalation."""
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_OPENAI_API_KEY", "sk-test-fake")
    llm_advisor._user_call_log.clear()
    monkeypatch.setattr(
        llm_advisor,
        "_call_openai_json",
        AsyncMock(return_value={"text": "   ", "risk": "low"}),
    )
    note = await llm_advisor.reviewer_note_for_escalation(
        user_id="u-empty", tool="t", action_type="x", args={},
        decision="escalate", reason="r",
    )
    assert note is None


@pytest.mark.asyncio
async def test_risk_score_clamps_to_0_100(monkeypatch):
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_OPENAI_API_KEY", "sk-test-fake")
    llm_advisor._user_call_log.clear()
    monkeypatch.setattr(
        llm_advisor,
        "_call_openai_json",
        AsyncMock(return_value={"score": 9999, "rationale": "oops"}),
    )
    score = await llm_advisor.risk_score_for_decision(
        user_id="u-clamp", tool="t", action_type="x", args={},
        decision="allow", reason="",
    )
    assert score is not None
    assert score.score == 100  # clamped


@pytest.mark.asyncio
async def test_risk_score_returns_none_on_non_int(monkeypatch):
    monkeypatch.setattr(llm_advisor, "LLM_ADVISOR_OPENAI_API_KEY", "sk-test-fake")
    llm_advisor._user_call_log.clear()
    monkeypatch.setattr(
        llm_advisor,
        "_call_openai_json",
        AsyncMock(return_value={"score": "high", "rationale": "x"}),
    )
    score = await llm_advisor.risk_score_for_decision(
        user_id="u-bad", tool="t", action_type="x", args={},
        decision="allow", reason="",
    )
    assert score is None


# ── Background-task wrappers swallow exceptions ──────────────────────


@pytest.mark.asyncio
async def test_fire_reviewer_note_swallows_exceptions(monkeypatch, caplog):
    """Background task must never raise — a crash here would surface as
    an unhandled-task warning and could obscure real bugs."""
    monkeypatch.setattr(
        llm_advisor,
        "reviewer_note_for_escalation",
        AsyncMock(side_effect=RuntimeError("simulated openai outage")),
    )
    # Must not raise.
    await llm_advisor.fire_reviewer_note(
        user_id="u-x", escalation_id="esc-x",
        tool="t", action_type="x", args={},
        decision="escalate", reason="r",
    )


# ── Persistence ───────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_write_reviewer_note_attaches_to_execution_state(db_session):
    """The note lives in execution_state['llm_advisor'] — never on
    decision_notes (which is reserved for the human approver)."""
    from models import Escalation, User, new_id

    user = User(
        id=new_id(),
        email=f"adv-{new_id()[:8]}@example.com",
        hashed_password="!",
        name="Adv Test",
        plan="enterprise",
    )
    db_session.add(user)
    esc = Escalation(
        id=new_id(),
        user_id=user.id,
        ledger_entry_id=new_id(),
        agent_id=f"mcp:{user.id}",
        agent_name="test",
        action_type="payment_refund",
        action_detail={},
        reason="",
        status="pending",
        execution_state={"existing": "value"},
        required_approvals=1,
        current_approvals=0,
        approval_chain=[],
    )
    db_session.add(esc)
    await db_session.commit()

    note = llm_advisor.ReviewerNote(
        text="High risk: large refund to new customer.",
        risk="high",
        model="gpt-4o-mini",
    )
    await llm_advisor.write_reviewer_note_to_escalation(
        db=db_session, escalation_id=esc.id, note=note,
    )
    await db_session.refresh(esc)

    assert esc.execution_state["llm_advisor"]["text"].startswith("High risk")
    assert esc.execution_state["llm_advisor"]["risk"] == "high"
    assert esc.execution_state["llm_advisor"]["kind"] == "reviewer_note"
    # Pre-existing state untouched.
    assert esc.execution_state["existing"] == "value"
    # decision_notes (human-only) untouched.
    assert esc.decision_notes == ""
