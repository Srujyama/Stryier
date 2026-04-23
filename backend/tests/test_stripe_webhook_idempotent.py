"""Stripe webhook idempotency — the same event.id is processed at most once.

The dispatcher in ``backend/routes_billing.py`` claims each event id by
inserting a row into ``stripe_webhook_events``. The PK collision on a
retry is how we know to short-circuit. This test hits the claim path
directly rather than going through an HTTP fixture; the mutation we
assert on is the row count in that dedup table.
"""

from __future__ import annotations

import pytest
from sqlalchemy import select

from models import StripeWebhookEvent


@pytest.mark.asyncio
async def test_claim_event_id_first_call_wins(db_session):
    from routes_billing import _claim_event_id

    first = await _claim_event_id(db_session, "evt_test_xyz", "checkout.session.completed")
    assert first is True

    rows = (
        (
            await db_session.execute(
                select(StripeWebhookEvent).where(StripeWebhookEvent.id == "evt_test_xyz")
            )
        )
        .scalars()
        .all()
    )
    assert len(rows) == 1
    assert rows[0].event_type == "checkout.session.completed"


@pytest.mark.asyncio
async def test_claim_event_id_second_call_short_circuits(db_session):
    from routes_billing import _claim_event_id

    assert await _claim_event_id(db_session, "evt_double", "invoice.payment_failed") is True
    assert await _claim_event_id(db_session, "evt_double", "invoice.payment_failed") is False

    rows = (
        (
            await db_session.execute(
                select(StripeWebhookEvent).where(StripeWebhookEvent.id == "evt_double")
            )
        )
        .scalars()
        .all()
    )
    # Exactly one row regardless of retry count.
    assert len(rows) == 1


def _rebind_billing_async_session(monkeypatch):
    """Point routes_billing.async_session at the conftest-rebound factory.

    ``routes_billing`` does ``from database import async_session`` at
    module-import time, which binds the name locally. The conftest
    ``db_session`` fixture rebinds ``database.async_session`` but that
    doesn't propagate to modules that imported the name directly —
    without this rebind the dispatcher opens a session against the
    original persistent factory and our per-test inserts leak into
    subsequent tests.
    """
    import database
    import routes_billing

    monkeypatch.setattr(
        routes_billing,
        "async_session",
        database.async_session,
        raising=True,
    )


@pytest.mark.asyncio
async def test_dispatch_applies_side_effects_once(db_session, monkeypatch):
    """A retried checkout.session.completed mutates Subscription exactly once.

    We stub _handle_checkout_completed to a counter so the assertion is
    on dispatch-gating, not on the handler's internals.
    """
    _rebind_billing_async_session(monkeypatch)
    import routes_billing

    calls: list[dict] = []

    async def fake_handler(db, data):
        calls.append(dict(data))

    monkeypatch.setattr(
        routes_billing, "_handle_checkout_completed", fake_handler, raising=True
    )

    from routes_billing import _dispatch_stripe_event

    payload = {"customer": "cus_test", "subscription": "sub_test", "metadata": {"plan": "governance"}}
    await _dispatch_stripe_event("checkout.session.completed", payload, event_id="evt_single_fire")
    await _dispatch_stripe_event("checkout.session.completed", payload, event_id="evt_single_fire")
    await _dispatch_stripe_event("checkout.session.completed", payload, event_id="evt_single_fire")

    assert len(calls) == 1
    assert calls[0]["customer"] == "cus_test"


@pytest.mark.asyncio
async def test_dispatch_with_empty_event_id_runs_each_time(db_session, monkeypatch):
    """Pre-2026 test fixtures pass an empty event.id. Treat as first-seen every time.

    This preserves backwards compatibility with older fixtures while
    production callers always have a real event id.
    """
    _rebind_billing_async_session(monkeypatch)
    import routes_billing

    calls: list[int] = []

    async def fake_handler(db, data):
        calls.append(1)

    monkeypatch.setattr(
        routes_billing, "_handle_invoice_payment_failed", fake_handler, raising=True
    )

    from routes_billing import _dispatch_stripe_event

    await _dispatch_stripe_event("invoice.payment_failed", {"customer": "x"}, event_id="")
    await _dispatch_stripe_event("invoice.payment_failed", {"customer": "x"}, event_id="")
    assert len(calls) == 2
