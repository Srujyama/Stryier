"""End-of-month overage billing — right unit count, right idempotency key.

Seeds an ``AccountabilityLedger`` with N rows inside a closed billing
period and asserts the sweep:

1. Computes ``(total - included) // 10_000`` overage units.
2. Posts exactly one usage record with a stable idempotency key.
3. Stamps ``reported_at`` on the snapshot so a second sweep is a no-op.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from unittest.mock import MagicMock

import pytest
from sqlalchemy import select

from models import (
    AccountabilityLedger,
    Subscription,
    ToolCallUsageSnapshot,
    User,
    new_id,
)


@pytest.fixture
def prices(monkeypatch):
    """Price ID shim so ``resolve_overage_price_id`` returns a known id."""
    import stripe_service

    monkeypatch.setattr(
        stripe_service,
        "OVERAGE_PRICE_IDS",
        {
            "starter": "price_starter_overage",
            "governance": "price_gov_overage",
            "compliance": "price_comp_overage",
        },
        raising=True,
    )
    monkeypatch.setattr(
        stripe_service,
        "PRICE_IDS",
        dict(stripe_service.PRICE_IDS),
        raising=True,
    )
    return None


async def _seed_ledger_rows(
    db, user_id: str, count: int, when: datetime
) -> None:
    """Write ``count`` cheap ledger rows so the sweep can count them.

    We only touch the indexed columns the sweep needs: ``user_id``,
    ``action_type``, ``authorization_result``, ``created_at``.
    """
    for i in range(count):
        db.add(
            AccountabilityLedger(
                id=new_id(),
                user_id=user_id,
                agent_id=f"mcp:client-{i % 3}",
                action_type="tool_call",
                authorization_result="authorized",
                created_at=when,
            )
        )
    await db.flush()


@pytest.mark.asyncio
async def test_overage_cron_sends_10_units_for_600k_on_governance(
    db_session, prices, monkeypatch
):
    """600K total − 500K include ÷ 10K = 10 units."""
    from billing_overage import sweep_overage_once

    # ── Stripe mock ──
    import stripe_service

    calls: list[dict] = []

    def fake_record_usage(*, subscription_item_id, quantity, timestamp_epoch, idempotency_key, action):
        calls.append(
            {
                "subscription_item_id": subscription_item_id,
                "quantity": quantity,
                "timestamp_epoch": timestamp_epoch,
                "idempotency_key": idempotency_key,
                "action": action,
            }
        )
        return {"id": "usage_rec_abc", "quantity": quantity, "timestamp": timestamp_epoch}

    monkeypatch.setattr(
        stripe_service,
        "find_subscription_item",
        lambda sub_id, price_id: "si_governance_metered",
        raising=True,
    )
    monkeypatch.setattr(
        stripe_service, "record_usage", fake_record_usage, raising=True
    )

    # ── User + subscription in a closed billing period ──
    now = datetime.now(timezone.utc)
    period_start = (now - timedelta(days=35)).replace(
        hour=0, minute=0, second=0, microsecond=0
    )
    period_end = period_start + timedelta(days=30)

    user = User(
        id=new_id(),
        email="gov@example.com",
        hashed_password="x",
        plan="governance",
        stripe_customer_id="cus_gov",
        stripe_subscription_id="sub_gov",
    )
    db_session.add(user)
    db_session.add(
        Subscription(
            id=new_id(),
            user_id=user.id,
            plan="governance",
            status="active",
            stripe_subscription_id="sub_gov",
            current_period_start=period_start,
            current_period_end=period_end,
        )
    )
    await db_session.flush()

    # Count 600K rows via a fast bulk-insert (skip ORM per-row overhead).
    midpoint = period_start + timedelta(days=15)
    from sqlalchemy import insert

    await db_session.execute(
        insert(AccountabilityLedger),
        [
            {
                "id": new_id(),
                "user_id": user.id,
                "agent_id": "mcp:c1",
                "action_type": "tool_call",
                "authorization_result": "authorized",
                "created_at": midpoint,
            }
            for _ in range(600_000)
        ],
    )
    await db_session.commit()

    summary = await sweep_overage_once(db_session)

    # Exactly one reported user, 10 overage units.
    assert len(summary["reported"]) == 1
    rep = summary["reported"][0]
    assert rep["user_id"] == user.id
    assert rep["overage_units"] == 10
    assert rep["plan"] == "governance"

    # Stripe got exactly one usage record.
    assert len(calls) == 1
    assert calls[0]["quantity"] == 10
    assert calls[0]["action"] == "set"
    assert calls[0]["subscription_item_id"] == "si_governance_metered"
    # Idempotency key must be stable per (user, period).
    assert calls[0]["idempotency_key"].startswith("overage-v1:")
    assert user.id in calls[0]["idempotency_key"]

    # Snapshot row landed with reported_at stamped.
    snap = (
        await db_session.execute(
            select(ToolCallUsageSnapshot).where(
                ToolCallUsageSnapshot.user_id == user.id
            )
        )
    ).scalar_one()
    assert snap.total_tool_calls == 600_000
    assert snap.included_tool_calls == 500_000
    assert snap.overage_units_10k == 10
    assert snap.reported_at is not None


@pytest.mark.asyncio
async def test_overage_cron_is_idempotent(db_session, prices, monkeypatch):
    """Second sweep over the same period is a no-op; Stripe is called once."""
    from billing_overage import sweep_overage_once
    import stripe_service

    calls: list[dict] = []
    monkeypatch.setattr(
        stripe_service,
        "find_subscription_item",
        lambda sub_id, price_id: "si_gov",
        raising=True,
    )

    def fake_record_usage(*, subscription_item_id, quantity, timestamp_epoch, idempotency_key, action):
        calls.append({"q": quantity, "k": idempotency_key})
        return {"id": "rec_1", "quantity": quantity, "timestamp": timestamp_epoch}

    monkeypatch.setattr(stripe_service, "record_usage", fake_record_usage, raising=True)

    now = datetime.now(timezone.utc)
    ps = (now - timedelta(days=40)).replace(hour=0, minute=0, second=0, microsecond=0)
    pe = ps + timedelta(days=30)

    user = User(id=new_id(), email="g@ex.com", hashed_password="x", plan="governance")
    db_session.add(user)
    db_session.add(
        Subscription(
            id=new_id(),
            user_id=user.id,
            plan="governance",
            status="active",
            stripe_subscription_id="sub_gov2",
            current_period_start=ps,
            current_period_end=pe,
        )
    )
    await _seed_ledger_rows(db_session, user.id, 510_000, ps + timedelta(days=5))
    await db_session.commit()

    await sweep_overage_once(db_session)
    await sweep_overage_once(db_session)  # second sweep

    assert len(calls) == 1
    assert calls[0]["q"] == 1  # (510K - 500K) / 10K = 1


@pytest.mark.asyncio
async def test_overage_cron_zero_overage_still_stamps_snapshot(
    db_session, prices, monkeypatch
):
    """Under-include months stamp a zero-overage snapshot without hitting Stripe."""
    from billing_overage import sweep_overage_once
    import stripe_service

    monkeypatch.setattr(
        stripe_service,
        "find_subscription_item",
        lambda sub_id, price_id: "si_gov",
        raising=True,
    )

    called = []

    def blow_up(*a, **kw):
        called.append(1)
        raise AssertionError("record_usage must not be called for zero overage")

    monkeypatch.setattr(stripe_service, "record_usage", blow_up, raising=True)

    now = datetime.now(timezone.utc)
    ps = (now - timedelta(days=40)).replace(hour=0, minute=0, second=0, microsecond=0)
    pe = ps + timedelta(days=30)

    user = User(id=new_id(), email="s@ex.com", hashed_password="x", plan="starter")
    db_session.add(user)
    db_session.add(
        Subscription(
            id=new_id(),
            user_id=user.id,
            plan="starter",
            status="active",
            stripe_subscription_id="sub_starter",
            current_period_start=ps,
            current_period_end=pe,
        )
    )
    await _seed_ledger_rows(db_session, user.id, 10_000, ps + timedelta(days=2))
    await db_session.commit()

    summary = await sweep_overage_once(db_session)

    assert len(called) == 0
    assert len(summary["reported"]) == 1
    assert summary["reported"][0]["overage_units"] == 0

    snap = (
        await db_session.execute(
            select(ToolCallUsageSnapshot).where(
                ToolCallUsageSnapshot.user_id == user.id
            )
        )
    ).scalar_one()
    assert snap.reported_at is not None
    assert snap.overage_units_10k == 0


def test_compute_overage_units_rounds_down():
    from billing_overage import compute_overage_units

    assert compute_overage_units(500_000, 500_000) == 0
    assert compute_overage_units(509_999, 500_000) == 0
    assert compute_overage_units(510_000, 500_000) == 1
    assert compute_overage_units(600_000, 500_000) == 10
    assert compute_overage_units(10_000, 50_000) == 0
