"""End-of-month overage billing for tool-call metering.

Flow
----
1. For each active subscription whose billing period has ended but
   whose ``ToolCallUsageSnapshot`` row for that period has not yet been
   reported, count the user's ledger rows inside the period.
2. Compute overage units — ``max(0, total - included) // 10_000``.
3. Post a Stripe ``UsageRecord`` against the metered subscription item
   (looked up by ``stripe_service.find_subscription_item``) using a
   stable idempotency key so a retried sweep does not double-bill.
4. Stamp ``reported_at`` and commit.

The sweep runs hourly from ``backend/worker.py::_overage_billing_loop``
so a missed month-end tick does not strand a user's usage record.

Design invariants
-----------------
* ``stripe_idempotency_key`` is ``"overage-v1:<user_id>:<YYYY-MM>"`` —
  Stripe idempotency scopes by key, so a re-run of the same period
  lands the same usage record.
* ``action='set'`` (not ``increment``) — we write the full period total
  each run, so a retry overwrites rather than accumulates.
* ``ToolCallUsageSnapshot`` uniqueness is on ``(user_id, period_start)``
  so a lost commit doesn't produce a second row.
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

import stripe_service
from models import (
    AccountabilityLedger,
    Subscription,
    ToolCallUsageSnapshot,
    User,
    new_id,
)
from stripe_service import CANONICAL_PLAN_SPEC


logger = logging.getLogger(__name__)


def _period_key(period_start: datetime) -> str:
    """Stable per-period slice of the idempotency key.

    ``YYYY-MM`` is enough — plans bill monthly and there is only one
    billing period per calendar month per user.
    """
    ps = (
        period_start
        if period_start.tzinfo
        else period_start.replace(tzinfo=timezone.utc)
    )
    return ps.strftime("%Y-%m")


def idempotency_key_for(user_id: str, period_start: datetime) -> str:
    """Public helper so tests can compute the key without monkeypatching."""
    return f"overage-v1:{user_id}:{_period_key(period_start)}"


def compute_overage_units(total_tool_calls: int, included: int) -> int:
    """Integer overage units of 10,000 calls, floor-clipped at zero.

    600K on Governance (500K include) ⇒ (600K - 500K) / 10K = 10 units
    499,999 on Governance ⇒ 0 units (under the include)
    """
    excess = total_tool_calls - included
    if excess <= 0:
        return 0
    return excess // 10_000


async def sweep_overage_once(db: AsyncSession) -> dict[str, Any]:
    """Run one sweep pass over users with un-reported billing periods.

    Returns a summary ``dict`` safe to log (no sensitive data).
    """
    now = datetime.now(timezone.utc)
    reported: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []

    # One user at a time — sweep rate is bounded by the hourly loop and
    # by Stripe's own rate limits. A more concurrent version can come
    # later if volume demands it.
    result = await db.execute(
        select(Subscription)
        .where(
            Subscription.status.in_(("active", "past_due", "trialing")),
            Subscription.current_period_end.is_not(None),
            Subscription.current_period_end < now,
        )
    )
    subs = result.scalars().all()

    for sub in subs:
        plan = (sub.plan or "").lower()
        spec = CANONICAL_PLAN_SPEC.get(plan)
        if not spec:
            # Legacy slug (cloud/self_hosted/pro/team) — overage pricing
            # is not defined for these. Skip silently; operators know
            # those subscribers are migrating off.
            skipped.append({"sub_id": sub.id, "reason": "non_canonical_plan", "plan": plan})
            continue
        if not sub.stripe_subscription_id:
            skipped.append({"sub_id": sub.id, "reason": "no_stripe_sub_id"})
            continue
        if not sub.current_period_start or not sub.current_period_end:
            skipped.append({"sub_id": sub.id, "reason": "missing_period_bounds"})
            continue

        period_start = sub.current_period_start
        period_end = sub.current_period_end
        if period_start.tzinfo is None:
            period_start = period_start.replace(tzinfo=timezone.utc)
        if period_end.tzinfo is None:
            period_end = period_end.replace(tzinfo=timezone.utc)

        # Skip if this period is already reported.
        existing_q = select(ToolCallUsageSnapshot).where(
            ToolCallUsageSnapshot.user_id == sub.user_id,
            ToolCallUsageSnapshot.period_start == sub.current_period_start,
        )
        snapshot = (await db.execute(existing_q)).scalar_one_or_none()
        if snapshot and snapshot.reported_at is not None:
            skipped.append({"sub_id": sub.id, "reason": "already_reported"})
            continue

        # Count tool calls in the window. Every stryda.check_action
        # decision writes a ledger row; allow + deny + escalate + replay
        # all count toward the meter per pricing.ts FAQ ("Every decision
        # counts ... you paid for the check and you got the signed
        # receipt either way"). Confirmed by test_metering_invariant.py.
        count_q = select(func.count(AccountabilityLedger.id)).where(
            AccountabilityLedger.user_id == sub.user_id,
            AccountabilityLedger.created_at >= period_start,
            AccountabilityLedger.created_at < period_end,
        )
        total_tool_calls = int((await db.execute(count_q)).scalar() or 0)
        included = int(spec["included_tool_calls"])
        overage_units = compute_overage_units(total_tool_calls, included)

        # Always stamp a snapshot row — even zero-overage months matter
        # for the audit trail ("did we check this period?").
        if snapshot is None:
            snapshot = ToolCallUsageSnapshot(
                id=new_id(),
                user_id=sub.user_id,
                plan=plan,
                period_start=sub.current_period_start,
                period_end=sub.current_period_end,
                total_tool_calls=total_tool_calls,
                included_tool_calls=included,
                overage_units_10k=overage_units,
            )
            db.add(snapshot)
            try:
                await db.flush()
            except IntegrityError:
                # Race with another worker — the other one will post
                # the usage record. Re-read to continue the decision.
                await db.rollback()
                snapshot = (await db.execute(existing_q)).scalar_one_or_none()
                if snapshot is None or snapshot.reported_at is not None:
                    skipped.append({"sub_id": sub.id, "reason": "race_already_reported"})
                    continue
        else:
            snapshot.total_tool_calls = total_tool_calls
            snapshot.included_tool_calls = included
            snapshot.overage_units_10k = overage_units

        idempotency_key = idempotency_key_for(sub.user_id, period_start)
        snapshot.stripe_idempotency_key = idempotency_key

        # Zero-overage months don't need a Stripe call but we still
        # stamp reported_at so we don't re-query the period next hour.
        if overage_units <= 0:
            snapshot.reported_at = now
            await db.commit()
            reported.append(
                {
                    "user_id": sub.user_id,
                    "plan": plan,
                    "overage_units": 0,
                    "stripe_usage_record_id": None,
                }
            )
            continue

        overage_price_id = stripe_service.resolve_overage_price_id(plan)
        if not overage_price_id:
            # Operator needs to wire the metered price in Stripe + env.
            # We record the snapshot but don't mark reported_at so the
            # sweep re-tries once the price is configured.
            logger.warning(
                "Overage due for user %s (%d units, plan=%s) but no overage price ID configured",
                sub.user_id, overage_units, plan,
            )
            await db.commit()
            skipped.append(
                {"sub_id": sub.id, "reason": "no_overage_price_id", "plan": plan}
            )
            continue

        # Discover the subscription item carrying the metered rider.
        sub_item_id = stripe_service.find_subscription_item(
            sub.stripe_subscription_id, overage_price_id
        )
        if not sub_item_id:
            logger.warning(
                "Overage due for user %s but subscription has no line item for the metered price (sub=%s)",
                sub.user_id, sub.stripe_subscription_id,
            )
            await db.commit()
            skipped.append(
                {"sub_id": sub.id, "reason": "no_metered_line_item"}
            )
            continue
        snapshot.stripe_subscription_item_id = sub_item_id

        try:
            # Stripe expects an epoch-seconds timestamp for the usage
            # moment. We pass period_end - 1s so the record lands
            # inside the closed period.
            ts_epoch = int(period_end.timestamp()) - 1
            result_rec = stripe_service.record_usage(
                subscription_item_id=sub_item_id,
                quantity=overage_units,
                timestamp_epoch=ts_epoch,
                idempotency_key=idempotency_key,
                action="set",
            )
            snapshot.reported_at = now
            await db.commit()
            reported.append(
                {
                    "user_id": sub.user_id,
                    "plan": plan,
                    "overage_units": overage_units,
                    "stripe_usage_record_id": (result_rec or {}).get("id"),
                }
            )
        except Exception as e:  # noqa: BLE001 — want to keep sweeping other users
            logger.error(
                "Overage usage record failed for user %s (plan=%s, units=%d): %s",
                sub.user_id, plan, overage_units, e,
            )
            await db.rollback()
            # Re-read snapshot so a later iteration can retry cleanly.
            skipped.append({"sub_id": sub.id, "reason": "stripe_error"})

    return {"reported": reported, "skipped": skipped}
