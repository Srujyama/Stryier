"""Per-agent scope binding (migration 0012).

Pre-fix, every scope was user-wide and the engine picked one default
per user. An account running multiple agents had no way to express
"billing-bot auto-approves refunds, support-bot does not" — every
agent ended up under the same default scope.

These tests pin the new resolution order:

  1. Scope with agent_id == this caller's agent_id (most specific)
  2. Legacy permission_scopes list on the Agent row
  3. User-wide is_default scope (agent_id IS NULL)
  4. No-scope deny

The user-wide default with agent_id IS NULL must continue to work
for accounts that haven't migrated to per-agent scopes — the
migration is purely additive.
"""

from __future__ import annotations

import pytest

from governance_engine import evaluate_action
from models import AccountabilityLedger, AuthorizationScope, new_id
from sqlalchemy import select
from tests.harness.fixtures import make_user


pytestmark = pytest.mark.asyncio


async def _add_scope(
    db, user_id, *, rules, name, is_default=False, agent_id=None
):
    scope = AuthorizationScope(
        id=new_id(),
        user_id=user_id,
        agent_id=agent_id,
        name=name,
        is_default=is_default,
        rules=rules,
        cost_caps={},
    )
    db.add(scope)
    await db.commit()
    await db.refresh(scope)
    return scope


async def test_agent_pinned_scope_wins_over_user_default(db_session):
    """Two scopes for the same user: an agent-pinned one denies the
    action, the user-wide default would auto-approve it. The agent's
    scope must win when the action comes from that agent.
    """
    user = await make_user(db_session)

    # User-wide default — would say YES.
    await _add_scope(
        db_session, user.id,
        rules=[{"action_type": "payment_refund", "permission": "auto_approve"}],
        name="user-default",
        is_default=True,
        agent_id=None,
    )
    # Agent-pinned — says NO for this specific agent.
    pinned_agent_id = "mcp:billing-bot"
    pinned = await _add_scope(
        db_session, user.id,
        rules=[{"action_type": "payment_refund", "permission": "deny"}],
        name="billing-bot-strict",
        is_default=False,
        agent_id=pinned_agent_id,
    )

    out = await evaluate_action(
        agent_id=pinned_agent_id,
        action_type="payment_refund",
        action_detail={"amount_cents": 100},
        cost_estimate=1.0,
        user_id=user.id,
        db=db_session,
    )

    assert out["result"] == "denied", (
        f"agent-pinned deny rule must override user-wide auto_approve; "
        f"got {out['result']} reason={out['reason']!r}"
    )
    # And the ledger row should cite the pinned scope, not the default.
    row = (await db_session.execute(
        select(AccountabilityLedger).where(
            AccountabilityLedger.id == out["ledger_entry_id"]
        )
    )).scalar_one()
    assert row.scope_id == pinned.id, (
        f"ledger row scope_id should point at the agent-pinned scope; "
        f"got {row.scope_id}"
    )


async def test_user_default_used_when_no_agent_scope(db_session):
    """An account with only a user-wide default still resolves correctly
    — the per-agent path is purely additive."""
    user = await make_user(db_session)

    default_scope = await _add_scope(
        db_session, user.id,
        rules=[{"action_type": "payment_refund", "permission": "auto_approve"}],
        name="default",
        is_default=True,
        agent_id=None,
    )

    out = await evaluate_action(
        agent_id="mcp:any-agent",
        action_type="payment_refund",
        action_detail={"amount_cents": 100},
        cost_estimate=1.0,
        user_id=user.id,
        db=db_session,
    )

    assert out["result"] == "authorized"
    row = (await db_session.execute(
        select(AccountabilityLedger).where(
            AccountabilityLedger.id == out["ledger_entry_id"]
        )
    )).scalar_one()
    assert row.scope_id == default_scope.id


async def test_pinned_scope_does_not_leak_to_other_agents(db_session):
    """A scope pinned to agent A must not affect actions from agent B —
    agent B falls through to the user-wide default."""
    user = await make_user(db_session)

    # Agent A: pinned strict deny.
    await _add_scope(
        db_session, user.id,
        rules=[{"action_type": "payment_refund", "permission": "deny"}],
        name="strict-billing",
        agent_id="mcp:agent-A",
    )
    # User-wide default — auto-approves.
    default_scope = await _add_scope(
        db_session, user.id,
        rules=[{"action_type": "payment_refund", "permission": "auto_approve"}],
        name="default",
        is_default=True,
        agent_id=None,
    )

    out = await evaluate_action(
        agent_id="mcp:agent-B",  # different agent
        action_type="payment_refund",
        action_detail={"amount_cents": 100},
        cost_estimate=1.0,
        user_id=user.id,
        db=db_session,
    )

    assert out["result"] == "authorized", (
        "agent B should fall through to the user-wide default, not "
        "agent A's strict deny"
    )
    row = (await db_session.execute(
        select(AccountabilityLedger).where(
            AccountabilityLedger.id == out["ledger_entry_id"]
        )
    )).scalar_one()
    assert row.scope_id == default_scope.id


async def test_pinned_scope_only_no_user_default_other_agents_deny(db_session):
    """If the only scopes on the account are agent-pinned, an action
    from an unpinned agent must hit secure-by-default deny — there is
    no user-wide default to fall back to.
    """
    user = await make_user(db_session)
    await _add_scope(
        db_session, user.id,
        rules=[{"action_type": "payment_refund", "permission": "auto_approve"}],
        name="agent-A-only",
        agent_id="mcp:agent-A",
    )

    out = await evaluate_action(
        agent_id="mcp:other-agent",
        action_type="payment_refund",
        action_detail={"amount_cents": 100},
        cost_estimate=1.0,
        user_id=user.id,
        db=db_session,
    )

    assert out["result"] == "denied"
    assert "no" in out["reason"].lower() or "scope" in out["reason"].lower()
