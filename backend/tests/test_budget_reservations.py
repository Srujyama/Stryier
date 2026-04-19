"""Reservation-based budget enforcement.

These tests are the contract for S5's spending primitive. The critical one
is ``test_concurrent_reservations_against_cap`` — it proves that N concurrent
reservations against a tight cap resolve to exactly floor(cap/cost) winners,
which is the race the reservation pattern exists to fix. Without the
BEGIN IMMEDIATE serialization, a naive read-then-write would let all N
requests pass the pre-write check and over-spend by (N-1)*cost.
"""
from __future__ import annotations

import asyncio
import datetime as _dt

import pytest


@pytest.fixture
async def session_maker():
    """Spin up a fresh async SQLite engine with a StaticPool shared across tasks.

    The tests that launch concurrent tasks need per-task AsyncSessions.
    StaticPool ensures every session sees the same in-memory DB.
    """
    from sqlalchemy.ext.asyncio import (
        create_async_engine,
        async_sessionmaker,
        AsyncSession,
    )
    from sqlalchemy.pool import StaticPool

    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    from database import Base
    import models  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    maker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    yield maker
    await engine.dispose()


async def _seed_user_and_budget(db, amount: float, enforcement: str = "hard_stop"):
    from models import User, Budget

    user = User(id="u-s5-1", email="s5@example.com", hashed_password="x")
    db.add(user)
    budget = Budget(
        id="b-account",
        user_id=user.id,
        scope="account",
        scope_id=None,
        amount=amount,
        alert_threshold_pct=80,
        enforcement_action=enforcement,
        reset_cadence="monthly",
    )
    db.add(budget)
    await db.commit()
    return user, budget


async def test_reserve_under_cap_creates_held_row(db_session):
    from budget_service import reserve

    user, budget = await _seed_user_and_budget(db_session, amount=10.0)
    row = await reserve(
        db_session,
        user_id=user.id,
        budget=budget,
        estimated_cost=1.0,
    )
    assert row.status == "held"
    assert row.amount_usd == 1.0
    assert row.expires_at > row.created_at


async def test_reserve_over_cap_raises(db_session):
    from budget_service import reserve, BudgetExceeded

    user, budget = await _seed_user_and_budget(db_session, amount=1.0)
    # First reservation uses the entire cap
    await reserve(db_session, user_id=user.id, budget=budget, estimated_cost=1.0)
    # Second one exceeds it
    with pytest.raises(BudgetExceeded) as exc:
        await reserve(db_session, user_id=user.id, budget=budget, estimated_cost=0.5)
    assert "exceeded" in exc.value.reason
    assert exc.value.cap == 1.0


async def test_settle_moves_to_settled_status(db_session):
    from budget_service import reserve, settle

    user, budget = await _seed_user_and_budget(db_session, amount=10.0)
    row = await reserve(db_session, user_id=user.id, budget=budget, estimated_cost=1.5)
    settled = await settle(db_session, row.id, actual_cost=1.2)
    assert settled.status == "settled"
    # Reserving 1.2 estimated but settling for 1.0: the prior settle is
    # already banked, so the held bucket is now empty.
    assert settled.settled_amount_usd == 1.2
    assert settled.settled_at is not None


async def test_release_frees_the_hold(db_session):
    from budget_service import reserve, release, current_totals

    user, budget = await _seed_user_and_budget(db_session, amount=10.0)
    row = await reserve(db_session, user_id=user.id, budget=budget, estimated_cost=2.0)

    totals = await current_totals(db_session, user.id, budget.id)
    assert totals["held_usd"] == 2.0

    await release(db_session, row.id)
    totals = await current_totals(db_session, user.id, budget.id)
    assert totals["held_usd"] == 0.0
    assert totals["settled_usd"] == 0.0


async def test_sweeper_expires_stale_holds(db_session):
    """A held row past ``expires_at`` must roll to ``expired`` on next read.

    Without this, a crashed request before settle/release would keep its
    portion of the cap held forever and permanently block the budget.
    """
    from budget_service import reserve, current_totals, expire_stale_reservations
    from models import BudgetReservation
    from sqlalchemy import select

    user, budget = await _seed_user_and_budget(db_session, amount=10.0)
    row = await reserve(db_session, user_id=user.id, budget=budget, estimated_cost=3.0)

    # Pretend the row's TTL lapsed — rewind expires_at by an hour.
    await db_session.execute(
        select(BudgetReservation).where(BudgetReservation.id == row.id)
    )
    row.expires_at = _dt.datetime.utcnow() - _dt.timedelta(hours=1)
    await db_session.commit()

    flipped = await expire_stale_reservations(db_session, user_id=user.id)
    assert flipped == 1

    totals = await current_totals(db_session, user.id, budget.id)
    assert totals["held_usd"] == 0.0


async def test_idempotency_key_returns_existing_row(db_session):
    """Same idempotency_key → same reservation row, not a duplicate.

    This is the S3 interop path: a replay of the same request hits the
    unique index and returns the winner's row without double-charging.
    """
    from budget_service import reserve

    user, budget = await _seed_user_and_budget(db_session, amount=10.0)
    first = await reserve(
        db_session,
        user_id=user.id,
        budget=budget,
        estimated_cost=2.5,
        idempotency_key="refund-abc",
    )
    second = await reserve(
        db_session,
        user_id=user.id,
        budget=budget,
        estimated_cost=2.5,
        idempotency_key="refund-abc",
    )
    assert first.id == second.id
    # Cap is unaffected by the retry — only the first reservation is held.
    from budget_service import current_totals
    totals = await current_totals(db_session, user.id, budget.id)
    assert totals["held_usd"] == 2.5


async def test_settle_with_actual_different_from_estimate(db_session):
    """Settle records actual cost; the estimate is replaced, not added.

    Adapter calls are billed by tokens *consumed*, not by a pre-flight
    estimate. The reservation pattern has to tolerate that actual diverges
    from estimate — over, under, or equal — without double-counting.
    """
    from budget_service import reserve, settle, current_totals

    user, budget = await _seed_user_and_budget(db_session, amount=10.0)
    row = await reserve(db_session, user_id=user.id, budget=budget, estimated_cost=3.0)

    # Actual cost came in lower than estimated — the budget should only
    # count the actual.
    await settle(db_session, row.id, actual_cost=1.5)

    totals = await current_totals(db_session, user.id, budget.id)
    assert totals["held_usd"] == 0.0
    assert totals["settled_usd"] == 1.5


async def test_concurrent_reservations_against_cap(session_maker):
    """N concurrent reservations against a tight cap → floor(cap/cost) winners.

    This is the single most important test in the S5 contract. 10 concurrent
    $1.20 reservations against a $10 cap must resolve to exactly 8 winners
    and 2 ``BudgetExceeded`` rejections — no over-spend even under contention.
    """
    from budget_service import reserve, BudgetExceeded
    from models import User, Budget

    # Seed on a fresh session and commit before we branch out.
    async with session_maker() as seed_db:
        seed_db.add(User(id="u-conc", email="c@example.com", hashed_password="x"))
        seed_db.add(
            Budget(
                id="b-conc",
                user_id="u-conc",
                scope="account",
                scope_id=None,
                amount=10.0,
                alert_threshold_pct=80,
                enforcement_action="hard_stop",
                reset_cadence="monthly",
            )
        )
        await seed_db.commit()

    async def try_reserve(i: int) -> tuple[int, str]:
        async with session_maker() as db:
            # Re-fetch the budget inside this task's session.
            from sqlalchemy import select
            b = (
                await db.execute(select(Budget).where(Budget.id == "b-conc"))
            ).scalar_one()
            try:
                await reserve(
                    db,
                    user_id="u-conc",
                    budget=b,
                    estimated_cost=1.20,
                    idempotency_key=f"conc-{i}",
                )
                return i, "ok"
            except BudgetExceeded:
                return i, "rejected"

    results = await asyncio.gather(*[try_reserve(i) for i in range(10)])

    ok = sum(1 for _, r in results if r == "ok")
    rejected = sum(1 for _, r in results if r == "rejected")
    # floor(10 / 1.20) = 8. Anything above 8 means over-spend.
    assert ok == 8, f"expected 8 winners, got {ok} (results={results})"
    assert rejected == 2, f"expected 2 rejected, got {rejected} (results={results})"


async def test_replay_skips_new_reservation(db_session):
    """Replay with the same idempotency_key must not double-reserve capacity.

    Scenario: the first call reserved + settled $2. A retry with the same
    key must return the settled row, not insert another held row against
    the cap. This is the S3 hand-off — the pipeline calls reserve() on
    every attempt and the idempotency guarantee lives here.
    """
    from budget_service import reserve, settle, current_totals

    user, budget = await _seed_user_and_budget(db_session, amount=10.0)
    first = await reserve(
        db_session,
        user_id=user.id,
        budget=budget,
        estimated_cost=2.0,
        idempotency_key="replay-1",
    )
    await settle(db_session, first.id, actual_cost=2.0)

    # Replay — should bounce back the same (now settled) row.
    again = await reserve(
        db_session,
        user_id=user.id,
        budget=budget,
        estimated_cost=2.0,
        idempotency_key="replay-1",
    )
    assert again.id == first.id
    assert again.status == "settled"

    totals = await current_totals(db_session, user.id, budget.id)
    # Only one settlement counts against the period.
    assert totals["settled_usd"] == 2.0
    assert totals["held_usd"] == 0.0
