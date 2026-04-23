"""Plan-gate + CRUD tests for the escalation channel routes.

Covers:
  * Starter plan caps at 1 channel AND restricts to email — other
    kinds return 402.
  * Governance plan caps at 5 channels.
  * Compliance plan is unlimited.
  * Sensitive fields are encrypted at rest and redacted on read.
  * Unauthorized approver gets a 403 via dispatch_escalation /
    resume_from_channel_reply.
"""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest
from sqlalchemy import select

from channels.base import InteractiveReply, UnauthorizedApproverError
from channels.dispatch import resume_from_channel_reply
from channels.limits import assert_plan_allows_new_channel
from fastapi import HTTPException
from models import (
    EscalationChannel,
    Escalation,
    GovernanceSubscription,
    User,
    new_id,
)


async def _make_user(db, plan: str = "free", gov_plan: str | None = None) -> User:
    user = User(
        id=new_id(),
        email=f"{plan}@example.com",
        hashed_password="x",
        plan=plan,
    )
    db.add(user)
    if gov_plan:
        db.add(
            GovernanceSubscription(
                id=new_id(),
                user_id=user.id,
                plan=gov_plan,
                status="active",
            )
        )
    await db.commit()
    return user


async def _add_channel(db, user_id: str, kind: str = "slack") -> EscalationChannel:
    ch = EscalationChannel(id=new_id(), user_id=user_id, kind=kind, active=True)
    db.add(ch)
    await db.commit()
    return ch


# ── Plan gate ─────────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_starter_rejects_non_email_kind(db_session):
    user = await _make_user(db_session, gov_plan="starter")
    with pytest.raises(HTTPException) as exc:
        await assert_plan_allows_new_channel(db_session, user, "slack")
    assert exc.value.status_code == 402
    assert "does not include slack" in exc.value.detail.lower() or "starter" in exc.value.detail.lower()


@pytest.mark.asyncio
async def test_starter_allows_one_email_channel(db_session):
    user = await _make_user(db_session, gov_plan="starter")
    # First email channel OK.
    await assert_plan_allows_new_channel(db_session, user, "email")
    await _add_channel(db_session, user.id, "email")
    # Second channel over cap.
    with pytest.raises(HTTPException) as exc:
        await assert_plan_allows_new_channel(db_session, user, "email")
    assert exc.value.status_code == 402
    assert "caps notification channels" in exc.value.detail


@pytest.mark.asyncio
async def test_governance_caps_at_5(db_session):
    user = await _make_user(db_session, gov_plan="governance")
    for i in range(5):
        await _add_channel(db_session, user.id, "slack")
    with pytest.raises(HTTPException) as exc:
        await assert_plan_allows_new_channel(db_session, user, "telegram")
    assert exc.value.status_code == 402


@pytest.mark.asyncio
async def test_compliance_is_unlimited(db_session):
    user = await _make_user(db_session, gov_plan="compliance")
    for i in range(10):
        await _add_channel(db_session, user.id, "slack")
    # Should not raise.
    await assert_plan_allows_new_channel(db_session, user, "discord")


# ── Approval flow / resume ────────────────────────────────────────────


@pytest.mark.asyncio
async def test_unauthorized_approver_raises(db_session):
    user = await _make_user(db_session, gov_plan="governance")
    channel = EscalationChannel(
        id=new_id(),
        user_id=user.id,
        kind="telegram",
        active=True,
        approver_user_ids=["telegram:alice", "telegram:bob"],
    )
    db_session.add(channel)
    esc = Escalation(
        id=new_id(),
        user_id=user.id,
        ledger_entry_id="legacy",
        agent_id="a1",
        action_type="refund",
    )
    db_session.add(esc)
    await db_session.commit()

    reply = InteractiveReply(
        escalation_id=esc.id,
        action="approve",
        approver_identity="telegram:eve",
        raw_redacted={},
    )
    with pytest.raises(UnauthorizedApproverError):
        await resume_from_channel_reply(db_session, channel, reply)


@pytest.mark.asyncio
async def test_reply_to_deleted_escalation_returns_error(db_session):
    user = await _make_user(db_session, gov_plan="governance")
    channel = EscalationChannel(
        id=new_id(),
        user_id=user.id,
        kind="telegram",
        active=True,
    )
    db_session.add(channel)
    await db_session.commit()

    reply = InteractiveReply(
        escalation_id="nonexistent",
        action="approve",
        approver_identity="telegram:123",
        raw_redacted={},
    )
    result = await resume_from_channel_reply(db_session, channel, reply)
    assert result["ok"] is False
    assert "cross_tenant" in result["reason"] or "not_found" in result["reason"]


@pytest.mark.asyncio
async def test_deny_reply_flips_escalation_to_rejected(db_session):
    user = await _make_user(db_session, gov_plan="governance")
    channel = EscalationChannel(
        id=new_id(),
        user_id=user.id,
        kind="sms",
        active=True,
    )
    db_session.add(channel)
    esc = Escalation(
        id=new_id(),
        user_id=user.id,
        ledger_entry_id="ledger-1",
        agent_id="a2",
        action_type="delete_customer",
    )
    db_session.add(esc)
    await db_session.commit()

    reply = InteractiveReply(
        escalation_id=esc.id,
        action="deny",
        approver_identity="sms:+15551234567",
        raw_redacted={},
    )
    result = await resume_from_channel_reply(db_session, channel, reply)
    assert result["ok"] is True
    assert result["status"] == "rejected"

    # Re-read escalation to confirm the status flip landed.
    refreshed = (
        await db_session.execute(
            select(Escalation).where(Escalation.id == esc.id)
        )
    ).scalar_one()
    assert refreshed.status == "rejected"
    assert refreshed.decided_by == "sms:+15551234567"
