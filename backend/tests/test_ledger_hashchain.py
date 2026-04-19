"""[SESSION-2] Tests for the per-user hash-chained accountability ledger.

Verifies:
  - verify_user_chain is OK on an empty chain (the empty-state contract).
  - A well-formed chain verifies OK.
  - Mutating any row's integrity_hash is detected with the row id.
  - Mutating a row's stored fields breaks the chain at that row.
  - Deleting a middle row breaks the chain at the *next* row.
  - The canonical hash is stable across re-invocations.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from models import AccountabilityLedger, User, new_id
from ledger_verify import (
    GENESIS_PREV_HASH,
    compute_chain_hash,
    entry_to_hash_dict,
    next_previous_hash,
    verify_user_chain,
)


async def _mk_user(db, email="chain@test.local") -> User:
    u = User(
        id=new_id(),
        email=email,
        hashed_password="x" * 16,
        name="Chain Tester",
        plan="free",
    )
    db.add(u)
    await db.flush()
    return u


async def _append_row(db, user: User, idx: int, action_type: str = "write") -> AccountabilityLedger:
    """Append one ledger row to ``user``'s chain with a correctly computed hash."""
    prev = await next_previous_hash(db, user.id)
    created_at = datetime.now(timezone.utc) + timedelta(seconds=idx)
    entry = AccountabilityLedger(
        id=new_id(),
        user_id=user.id,
        agent_id=f"agent-{idx}",
        run_id=f"run-{idx}",
        agent_name=f"Agent {idx}",
        action_type=action_type,
        action_detail={"index": idx, "note": f"row-{idx}"},
        authorization_result="authorized",
        authorization_reason="",
        scope_id=None,
        policy_id=None,
        cost_usd=0.01 * idx,
        previous_hash=prev,
        integrity_hash="",
        created_at=created_at,
    )
    entry.integrity_hash = compute_chain_hash(entry_to_hash_dict(entry))
    db.add(entry)
    await db.flush()
    return entry


@pytest.mark.asyncio
async def test_empty_chain_verifies_ok(db_session):
    user = await _mk_user(db_session, "empty@test.local")
    result = await verify_user_chain(db_session, user.id)
    assert result.ok is True
    assert result.checked == 0
    assert result.first_bad_row_id is None


@pytest.mark.asyncio
async def test_three_row_chain_verifies_ok(db_session):
    user = await _mk_user(db_session, "ok3@test.local")
    rows = [await _append_row(db_session, user, i) for i in range(3)]
    # First row's previous_hash is the genesis.
    assert rows[0].previous_hash == GENESIS_PREV_HASH
    # Subsequent rows link to the prior integrity_hash.
    assert rows[1].previous_hash == rows[0].integrity_hash
    assert rows[2].previous_hash == rows[1].integrity_hash

    result = await verify_user_chain(db_session, user.id)
    assert result.ok is True
    assert result.checked == 3


@pytest.mark.asyncio
async def test_tamper_integrity_hash_detected(db_session):
    """Flipping integrity_hash on a middle row breaks the chain at that row
    (the canonical recompute mismatches the stored value).
    """
    user = await _mk_user(db_session, "tamper-ih@test.local")
    rows = [await _append_row(db_session, user, i) for i in range(3)]

    rows[1].integrity_hash = "deadbeef" * 8
    await db_session.flush()

    result = await verify_user_chain(db_session, user.id)
    assert result.ok is False
    assert result.first_bad_row_id == rows[1].id
    assert "integrity_hash mismatch" in (result.reason or "")


@pytest.mark.asyncio
async def test_mutated_field_breaks_chain(db_session):
    """Editing a row's action_result in the DB breaks the chain at that row."""
    user = await _mk_user(db_session, "tamper-field@test.local")
    rows = [await _append_row(db_session, user, i) for i in range(3)]

    rows[1].authorization_result = "denied"  # tamper in place
    await db_session.flush()

    result = await verify_user_chain(db_session, user.id)
    assert result.ok is False
    assert result.first_bad_row_id == rows[1].id


@pytest.mark.asyncio
async def test_deleting_row_breaks_chain_at_successor(db_session):
    """Physically deleting a middle row leaves row N+1's previous_hash
    pointing at a vanished predecessor, so verify flags row N+1.
    """
    user = await _mk_user(db_session, "del@test.local")
    rows = [await _append_row(db_session, user, i) for i in range(3)]

    target = rows[1]
    successor = rows[2]
    await db_session.delete(target)
    await db_session.flush()

    result = await verify_user_chain(db_session, user.id)
    assert result.ok is False
    assert result.first_bad_row_id == successor.id


@pytest.mark.asyncio
async def test_canonical_hash_is_stable(db_session):
    user = await _mk_user(db_session, "stable@test.local")
    row = await _append_row(db_session, user, 0)
    h1 = compute_chain_hash(entry_to_hash_dict(row))
    h2 = compute_chain_hash(entry_to_hash_dict(row))
    assert h1 == h2
    assert h1 == row.integrity_hash


@pytest.mark.asyncio
async def test_chain_isolates_per_user(db_session):
    """User A tampering with their chain does not affect user B's chain."""
    user_a = await _mk_user(db_session, "a@test.local")
    user_b = await _mk_user(db_session, "b@test.local")

    [await _append_row(db_session, user_a, i) for i in range(2)]
    b_rows = [await _append_row(db_session, user_b, i) for i in range(2)]

    # Tamper user A's first row — user B's chain stays clean.
    a_rows = await db_session.run_sync(
        lambda _: None
    ) if False else None  # keep type checker happy
    a_result = await verify_user_chain(db_session, user_a.id)
    assert a_result.ok is True  # sanity: A is clean before tamper

    # Now tamper
    from sqlalchemy import select

    from models import AccountabilityLedger

    res = await db_session.execute(
        select(AccountabilityLedger).where(AccountabilityLedger.user_id == user_a.id)
    )
    first_a = res.scalars().first()
    assert first_a is not None
    first_a.integrity_hash = "f" * 64
    await db_session.flush()

    a_result = await verify_user_chain(db_session, user_a.id)
    b_result = await verify_user_chain(db_session, user_b.id)
    assert a_result.ok is False
    assert b_result.ok is True
    assert b_result.checked == 2
    assert b_result.first_bad_row_id is None
    # Sanity: the bad row we found in A is the one we tampered with.
    assert a_result.first_bad_row_id == first_a.id
    # And B's rows are untouched
    for row in b_rows:
        assert row.integrity_hash != "f" * 64
