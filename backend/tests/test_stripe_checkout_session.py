"""Stripe Checkout session tests — the right price ID for each (plan, interval).

Only covers the ``stripe_service.create_checkout_session`` shape. The
HTTP-level behaviour of ``POST /api/billing/checkout`` is covered by
route-level tests; here we pin that each (plan, interval) pair resolves
to the env-configured price and the subscription metadata carries the
plan identifier.
"""

from __future__ import annotations

from unittest.mock import MagicMock

import pytest


@pytest.fixture
def mock_stripe_client(monkeypatch):
    """Swap stripe_service.stripe for a MagicMock with pre-wired error classes.

    Local copy (the ``test_services`` conftest with this fixture lives
    outside ``backend/tests/``, which is where we run from).
    """
    import stripe_service

    class _StripeError(Exception):
        pass

    class _InvalidRequestError(Exception):
        pass

    fake_stripe = MagicMock(name="stripe")
    fake_stripe.api_key = "sk_test_dummy"
    fake_stripe.StripeError = _StripeError
    fake_stripe.InvalidRequestError = _InvalidRequestError
    fake_stripe.error = MagicMock()
    fake_stripe.error.StripeError = _StripeError
    fake_stripe.error.InvalidRequestError = _InvalidRequestError

    monkeypatch.setattr(stripe_service, "stripe", fake_stripe, raising=False)
    return fake_stripe


CANONICAL_PRICE_IDS = {
    "starter_monthly": "price_starter_m_test",
    "starter_annual": "price_starter_a_test",
    "governance_monthly": "price_gov_m_test",
    "governance_annual": "price_gov_a_test",
    "compliance_monthly": "price_comp_m_test",
    "compliance_annual": "price_comp_a_test",
}


@pytest.fixture
def configured_prices(monkeypatch):
    """Populate stripe_service.PRICE_IDS with deterministic test values."""
    import stripe_service

    # Merge over the existing mapping so legacy slug presence doesn't
    # interfere with the canonical lookup under test.
    merged = dict(stripe_service.PRICE_IDS)
    merged.update(CANONICAL_PRICE_IDS)
    monkeypatch.setattr(stripe_service, "PRICE_IDS", merged, raising=True)
    return merged


@pytest.mark.parametrize(
    "plan,interval,expected_price_key",
    [
        ("starter", "monthly", "starter_monthly"),
        ("starter", "annual", "starter_annual"),
        ("governance", "monthly", "governance_monthly"),
        ("governance", "annual", "governance_annual"),
        ("compliance", "monthly", "compliance_monthly"),
        ("compliance", "annual", "compliance_annual"),
    ],
)
def test_resolve_price_id_for_each_canonical_pair(
    configured_prices, plan, interval, expected_price_key
):
    """resolve_price_id must return the env-configured price for each pair."""
    import stripe_service

    resolved = stripe_service.resolve_price_id(plan, interval)
    assert resolved == configured_prices[expected_price_key]


def test_resolve_price_id_unconfigured_returns_empty(monkeypatch):
    """When no price is configured, resolve_price_id returns ''."""
    import stripe_service

    monkeypatch.setattr(stripe_service, "PRICE_IDS", {}, raising=True)
    assert stripe_service.resolve_price_id("starter", "annual") == ""


def test_create_checkout_session_uses_right_price(mock_stripe_client, configured_prices):
    """stripe_service.create_checkout_session hands the resolved price to Stripe."""
    import stripe_service

    mock_stripe_client.checkout.Session.create.return_value = MagicMock(
        url="https://checkout.stripe.test/sess_xyz"
    )

    price_id = stripe_service.resolve_price_id("governance", "annual")
    url = stripe_service.create_checkout_session(
        customer_id="cus_abc",
        price_id=price_id,
        success_url="https://stryda.ai/settings/billing?session_id={CHECKOUT_SESSION_ID}",
        cancel_url="https://stryda.ai/settings/billing?canceled=true",
        metadata={"plan": "governance", "interval": "annual", "user_id": "u-1"},
        subscription_metadata={"plan": "governance", "interval": "annual"},
    )

    assert url == "https://checkout.stripe.test/sess_xyz"
    args, kwargs = mock_stripe_client.checkout.Session.create.call_args
    line_items = kwargs["line_items"]
    assert line_items == [{"price": configured_prices["governance_annual"], "quantity": 1}]
    assert kwargs["mode"] == "subscription"
    assert kwargs["metadata"]["plan"] == "governance"
    assert kwargs["subscription_data"]["metadata"]["plan"] == "governance"


def test_create_checkout_session_trial_wires_payment_method_collection(
    mock_stripe_client, configured_prices
):
    """Starter's 14-day trial must also set payment_method_collection=if_required."""
    import stripe_service

    mock_stripe_client.checkout.Session.create.return_value = MagicMock(
        url="https://checkout.stripe.test/sess_trial"
    )

    stripe_service.create_checkout_session(
        customer_id="cus_starter",
        price_id=configured_prices["starter_annual"],
        success_url="https://stryda.ai/ok",
        cancel_url="https://stryda.ai/cancel",
        trial_period_days=14,
    )

    args, kwargs = mock_stripe_client.checkout.Session.create.call_args
    assert kwargs["subscription_data"]["trial_period_days"] == 14
    assert kwargs["payment_method_collection"] == "if_required"


def test_plan_slug_reverse_lookup_round_trips(configured_prices):
    """plan_slug_from_price_id must undo resolve_price_id."""
    import stripe_service

    for plan in ("starter", "governance", "compliance"):
        for interval in ("monthly", "annual"):
            price = stripe_service.resolve_price_id(plan, interval)
            assert stripe_service.plan_slug_from_price_id(price) == plan


def test_plan_slug_reverse_lookup_unmapped_returns_none(monkeypatch):
    import stripe_service

    monkeypatch.setattr(stripe_service, "PRICE_IDS", {"starter_monthly": "price_foo"}, raising=True)
    assert stripe_service.plan_slug_from_price_id("price_does_not_exist") is None
