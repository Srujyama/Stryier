"""One-shot: create/verify the three canonical Stripe products + prices.

Run this against the live or test Stripe account after setting
``STRIPE_SECRET_KEY``. Output lines are the env vars to paste into the
ECS task definition (or ``.env.local`` for dev). Safe to re-run — we
look up products by metadata slug and prices by lookup_key before
creating, so no duplicates.

Usage::

    STRIPE_SECRET_KEY=sk_live_xxx python -m scripts.sync_stripe_prices
    STRIPE_SECRET_KEY=sk_test_xxx python -m scripts.sync_stripe_prices

Exit codes:
    0 — all six canonical prices exist (and match the ladder)
    1 — Stripe API error or misconfiguration

The script prints export-style lines with the resolved price ids:

    export STRIPE_PRICE_STARTER_MONTHLY=price_xxx
    export STRIPE_PRICE_STARTER_ANNUAL=price_xxx
    ...
"""

from __future__ import annotations

import os
import sys
from typing import Any

import stripe

# Single source of truth for the ladder — imported so drifting this
# script would be a test failure.
from stripe_service import CANONICAL_PLAN_SPEC


def _upsert_product(slug: str, display_name: str) -> Any:
    """Find or create the product for ``slug``, keyed by metadata.

    Stripe's products endpoint doesn't have a lookup-by-key, but we
    stash ``metadata.stryda_slug`` so a subsequent run lands the same
    product.
    """
    result = stripe.Product.search(query=f'metadata["stryda_slug"]:"{slug}"', limit=1)
    if result.data:
        prod = result.data[0]
        if prod.name != display_name:
            stripe.Product.modify(prod.id, name=display_name)
        return prod
    return stripe.Product.create(
        name=display_name,
        metadata={"stryda_slug": slug},
    )


def _upsert_price(
    product_id: str,
    slug: str,
    interval: str,
    amount_cents: int,
) -> Any:
    """Find or create a recurring price with a stable lookup_key.

    We key on ``stryda_{slug}_{interval}`` so a second run reuses the
    same price. If an existing price has a different unit_amount, we
    deactivate it and create a replacement — Stripe doesn't support
    modifying ``unit_amount`` in place.
    """
    key = f"stryda_{slug}_{interval}"
    prices = stripe.Price.list(lookup_keys=[key], active=True, limit=1)
    if prices.data:
        existing = prices.data[0]
        if (
            existing.unit_amount == amount_cents
            and existing.product == product_id
            and existing.recurring
            and existing.recurring.interval == ("month" if interval == "monthly" else "year")
        ):
            return existing
        # Deactivate the mismatched price so a new one can take the key.
        stripe.Price.modify(existing.id, active=False, lookup_key=None)

    return stripe.Price.create(
        product=product_id,
        currency="usd",
        unit_amount=amount_cents,
        recurring={"interval": "month" if interval == "monthly" else "year"},
        lookup_key=key,
        nickname=f"Stryda {slug} ({interval})",
        metadata={"stryda_slug": slug, "stryda_interval": interval},
    )


def main() -> int:
    api_key = os.getenv("STRIPE_SECRET_KEY", "")
    if not api_key:
        print("error: STRIPE_SECRET_KEY is not set.", file=sys.stderr)
        return 1
    stripe.api_key = api_key

    resolved: dict[str, str] = {}
    for slug, spec in CANONICAL_PLAN_SPEC.items():
        product = _upsert_product(slug, spec["display_name"])
        monthly = _upsert_price(
            product.id, slug, "monthly", spec["monthly_cents"]
        )
        annual = _upsert_price(
            product.id, slug, "annual", spec["annual_cents"]
        )
        resolved[f"{slug}_monthly"] = monthly.id
        resolved[f"{slug}_annual"] = annual.id
        print(
            f"# {spec['display_name']}: monthly={monthly.id} annual={annual.id}",
            file=sys.stderr,
        )

    print("# Paste these exports into your ECS task env or .env.local:")
    for key, price_id in resolved.items():
        print(f"export STRIPE_PRICE_{key.upper()}={price_id}")
    print(
        "\n# Overage (metered usage) prices are NOT auto-created — they "
        "require usage_type='metered' on a line item attached to each "
        "plan subscription. See backend/billing_overage.py and run:\n"
        "#   python -m scripts.sync_stripe_overage_prices"
    )

    return 0


if __name__ == "__main__":
    sys.exit(main())
