"""Tests for backend/stripe_service.py.

Every test swaps the module-level ``stripe`` for the ``mock_stripe_client``
fixture so nothing hits the network. Covers:

- Each public function's happy path
- The ``InvalidRequestError`` silent-return branch in ``get_subscription``
- The API-key guard (``_check_api_key``)
- The addon key lookup helper
"""
from __future__ import annotations

import pytest
from unittest.mock import MagicMock


# ── Key guard ────────────────────────────────────────────────────────
def test_check_api_key_raises_when_missing(monkeypatch):
    """_check_api_key should raise when the key is empty."""
    import stripe_service

    # Force api_key to empty
    fake = MagicMock()
    fake.api_key = ""
    monkeypatch.setattr(stripe_service, "stripe", fake, raising=False)

    with pytest.raises(RuntimeError, match="STRIPE_SECRET_KEY"):
        stripe_service._check_api_key()


def test_check_api_key_no_raise_when_set(mock_stripe_client):
    import stripe_service
    stripe_service._check_api_key()  # no raise


# ── Customer ─────────────────────────────────────────────────────────
def test_get_or_create_customer_returns_existing(mock_stripe_client):
    import stripe_service

    existing = MagicMock(id="cus_existing")
    mock_stripe_client.Customer.search.return_value = MagicMock(data=[existing])

    cid = stripe_service.get_or_create_customer(
        email="a@b.com", name="A", user_id="uid-1",
    )
    assert cid == "cus_existing"
    mock_stripe_client.Customer.create.assert_not_called()


def test_get_or_create_customer_creates_new(mock_stripe_client):
    import stripe_service

    mock_stripe_client.Customer.search.return_value = MagicMock(data=[])
    mock_stripe_client.Customer.create.return_value = MagicMock(id="cus_new")

    cid = stripe_service.get_or_create_customer(
        email="a@b.com", name="A", user_id="uid-1",
    )
    assert cid == "cus_new"
    mock_stripe_client.Customer.create.assert_called_once()


def test_get_or_create_customer_reraises_stripe_error(mock_stripe_client):
    import stripe_service

    mock_stripe_client.Customer.search.side_effect = mock_stripe_client.StripeError("boom")
    with pytest.raises(mock_stripe_client.StripeError):
        stripe_service.get_or_create_customer("a@b.com", "A", "uid-1")


# ── Checkout + Portal ────────────────────────────────────────────────
def test_create_checkout_session_returns_url(mock_stripe_client):
    import stripe_service

    mock_stripe_client.checkout.Session.create.return_value = MagicMock(
        url="https://checkout.stripe.com/abc"
    )
    url = stripe_service.create_checkout_session(
        customer_id="cus_1", price_id="price_1",
        success_url="https://ok", cancel_url="https://no",
    )
    assert url == "https://checkout.stripe.com/abc"


def test_create_portal_session_returns_url(mock_stripe_client):
    import stripe_service

    mock_stripe_client.billing_portal.Session.create.return_value = MagicMock(
        url="https://portal.stripe.com/abc"
    )
    url = stripe_service.create_portal_session("cus_1", "https://back")
    assert url == "https://portal.stripe.com/abc"


# ── Subscriptions ────────────────────────────────────────────────────
def test_cancel_subscription_returns_dict(mock_stripe_client):
    import stripe_service

    mock_stripe_client.Subscription.modify.return_value = MagicMock(
        id="sub_1", status="active",
        cancel_at_period_end=True,
        current_period_end=1700000000,
    )
    out = stripe_service.cancel_subscription("sub_1")
    assert out["id"] == "sub_1"
    assert out["cancel_at_period_end"] is True


def test_get_subscription_happy(mock_stripe_client):
    import stripe_service

    mock_stripe_client.Subscription.retrieve.return_value = MagicMock(
        id="sub_1", status="active",
        cancel_at_period_end=False,
        current_period_start=1,
        current_period_end=2,
        items=MagicMock(data=[MagicMock(price=MagicMock(id="price_1"))]),
    )
    out = stripe_service.get_subscription("sub_1")
    assert out["plan"] == "price_1"


def test_get_subscription_returns_none_on_not_found(mock_stripe_client):
    """stripe_service.get_subscription catches InvalidRequestError and
    silently returns None — verifies this documented branch so callers
    can rely on it."""
    import stripe_service

    mock_stripe_client.Subscription.retrieve.side_effect = (
        mock_stripe_client.InvalidRequestError("No such subscription")
    )
    out = stripe_service.get_subscription("sub_missing")
    assert out is None


def test_get_subscription_reraises_stripe_error(mock_stripe_client):
    import stripe_service

    mock_stripe_client.Subscription.retrieve.side_effect = mock_stripe_client.StripeError(
        "api down"
    )
    with pytest.raises(mock_stripe_client.StripeError):
        stripe_service.get_subscription("sub_1")


# ── Invoices ─────────────────────────────────────────────────────────
def test_get_invoices_empty(mock_stripe_client):
    import stripe_service

    mock_stripe_client.Invoice.list.return_value = MagicMock(data=[])
    out = stripe_service.get_invoices("cus_1")
    assert out == []


# ── Addons ───────────────────────────────────────────────────────────
def test_addon_key_from_price_id_returns_key(monkeypatch):
    import stripe_service

    monkeypatch.setitem(
        stripe_service.ADDON_PRICE_IDS, "advanced_memory", "price_mem_1",
    )
    assert stripe_service.addon_key_from_price_id("price_mem_1") == "advanced_memory"


def test_addon_key_from_price_id_unknown_returns_none():
    import stripe_service
    assert stripe_service.addon_key_from_price_id("price_bogus_xyz") is None


def test_create_addon_checkout_rejects_unknown_addon(monkeypatch, mock_stripe_client):
    import stripe_service

    monkeypatch.setitem(stripe_service.ADDON_PRICE_IDS, "advanced_memory", "")
    with pytest.raises(RuntimeError, match="No Stripe price"):
        stripe_service.create_addon_checkout(
            "cus_1", "advanced_memory", "https://ok", "https://no",
        )


def test_create_addon_checkout_happy(monkeypatch, mock_stripe_client):
    import stripe_service

    monkeypatch.setitem(
        stripe_service.ADDON_PRICE_IDS, "advanced_memory", "price_mem_1",
    )
    mock_stripe_client.checkout.Session.create.return_value = MagicMock(
        url="https://checkout.stripe.com/addon"
    )
    url = stripe_service.create_addon_checkout(
        "cus_1", "advanced_memory", "https://ok", "https://no",
    )
    assert url.endswith("/addon")
