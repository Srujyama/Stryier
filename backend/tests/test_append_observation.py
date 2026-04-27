"""F8: end-to-end tests for ``governance_engine.append_observation``.

The helper exists to give BYOK + platform-import (and any future
observation-only surface) a way to land on the canonical per-user
hash chain WITHOUT going through the full policy/budget/adapter
pipeline.

These tests prove:
  * Calling it produces a ledger row with a real integrity_hash
    that the chain walker accepts.
  * Two consecutive calls form an unbroken chain (the second's
    previous_hash equals the first's integrity_hash).
  * Each user's chain is isolated.
"""

from __future__ import annotations

import pytest


@pytest.mark.asyncio
async def test_append_observation_writes_a_chain_linked_row(db_session):
    """One call to append_observation produces a ledger row with
    integrity_hash and previous_hash set, and the chain walker
    accepts it."""
    from sqlalchemy import select
    from models import User, AccountabilityLedger
    from governance_engine import append_observation
    from ledger_verify import verify_user_chain

    u = User(id="obs-user-1", email="o1@e.co", hashed_password="x", name="O1")
    db_session.add(u)
    await db_session.commit()

    entry_id = await append_observation(
        db_session,
        user_id=u.id,
        agent_id="byok-proxy",
        agent_name="BYOK Proxy",
        action_type="api_call",
        action_detail={"provider": "anthropic", "model": "claude-sonnet-4-6"},
        source_platform="byok",
    )
    await db_session.commit()

    row = (await db_session.execute(
        select(AccountabilityLedger).where(AccountabilityLedger.id == entry_id)
    )).scalar_one()
    assert row.integrity_hash, "integrity_hash must be set"
    assert len(row.integrity_hash) == 64, "integrity_hash must be a 64-char SHA-256 hex"
    assert row.previous_hash == "0" * 64
    assert row.authorization_result == "observed"
    assert row.source_platform == "byok"

    result = await verify_user_chain(db_session, u.id)
    assert result.ok is True, f"chain walker rejected the row: {result}"
    assert result.first_bad_row_id is None


@pytest.mark.asyncio
async def test_two_observations_form_unbroken_chain(db_session):
    """Two consecutive append_observation calls must produce a
    chain where the second row's previous_hash == the first row's
    integrity_hash."""
    from sqlalchemy import select
    from models import User, AccountabilityLedger
    from governance_engine import append_observation
    from ledger_verify import verify_user_chain

    u = User(id="obs-user-2", email="o2@e.co", hashed_password="x", name="O2")
    db_session.add(u)
    await db_session.commit()

    await append_observation(
        db_session, user_id=u.id, agent_id="byok-proxy",
        agent_name="BYOK Proxy", action_type="api_call",
        action_detail={"call": 1}, source_platform="byok",
    )
    await db_session.commit()

    await append_observation(
        db_session, user_id=u.id, agent_id="byok-proxy",
        agent_name="BYOK Proxy", action_type="api_call",
        action_detail={"call": 2}, source_platform="byok",
    )
    await db_session.commit()

    rows = (await db_session.execute(
        select(AccountabilityLedger)
        .where(AccountabilityLedger.user_id == u.id)
        .order_by(AccountabilityLedger.created_at.asc(), AccountabilityLedger.id.asc())
    )).scalars().all()
    assert len(rows) == 2
    assert rows[1].previous_hash == rows[0].integrity_hash
    assert rows[0].integrity_hash != rows[1].integrity_hash

    result = await verify_user_chain(db_session, u.id)
    assert result.ok is True


@pytest.mark.asyncio
async def test_observation_isolated_per_user(db_session):
    """Two users' observation chains must not interfere — each
    starts at the all-zeros sentinel."""
    from sqlalchemy import select
    from models import User, AccountabilityLedger
    from governance_engine import append_observation
    from ledger_verify import verify_user_chain

    a = User(id="obs-iso-a", email="a@e.co", hashed_password="x", name="A")
    b = User(id="obs-iso-b", email="b@e.co", hashed_password="x", name="B")
    db_session.add(a)
    db_session.add(b)
    await db_session.commit()

    await append_observation(
        db_session, user_id=a.id, agent_id="x", agent_name="X",
        action_type="api_call", action_detail={}, source_platform="byok",
    )
    await append_observation(
        db_session, user_id=b.id, agent_id="x", agent_name="X",
        action_type="api_call", action_detail={}, source_platform="byok",
    )
    await db_session.commit()

    a_rows = (await db_session.execute(
        select(AccountabilityLedger).where(AccountabilityLedger.user_id == a.id)
    )).scalars().all()
    b_rows = (await db_session.execute(
        select(AccountabilityLedger).where(AccountabilityLedger.user_id == b.id)
    )).scalars().all()

    assert len(a_rows) == 1
    assert len(b_rows) == 1
    assert a_rows[0].previous_hash == "0" * 64
    assert b_rows[0].previous_hash == "0" * 64

    assert (await verify_user_chain(db_session, a.id)).ok is True
    assert (await verify_user_chain(db_session, b.id)).ok is True
