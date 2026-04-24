"""Approval fingerprint — FinanceBot persona ask, 2026-04-23.

The idempotency replay promotes ``escalate → allow`` once the
escalation has been approved. Without a tighter binding, that
``allow`` would launder approval for any future args: same key,
different customer, different amount. The fingerprint restricts the
replay to sensitive-fields equality so non-sensitive retries (time-
stamps, request_ids, retry counters) still replay cleanly but
material changes force a new approval cycle.
"""

from mcp.tools.governance import (
    _SENSITIVE_FIELDS_BY_ACTION,
    _args_hash,
    _sensitive_fingerprint,
)


def test_fingerprint_is_stable_across_arg_order():
    # canonical-JSON with sorted keys — dict order must not change the hash
    fp_a = _sensitive_fingerprint(
        "payment_refund",
        {"order_id": "ORD-1", "customer_id": "C1", "amount_usd": 150},
    )
    fp_b = _sensitive_fingerprint(
        "payment_refund",
        {"amount_usd": 150, "customer_id": "C1", "order_id": "ORD-1"},
    )
    assert fp_a == fp_b


def test_fingerprint_ignores_non_sensitive_fields_for_known_action_types():
    base = {"order_id": "ORD-1", "customer_id": "C1", "amount_usd": 150}
    with_extras = dict(base, request_id="req-xyz", retry_count=2, timestamp="2026-04-23T00:00")
    assert _sensitive_fingerprint("payment_refund", base) == _sensitive_fingerprint(
        "payment_refund", with_extras
    )


def test_fingerprint_catches_sensitive_field_change():
    base = {"order_id": "ORD-1", "customer_id": "C1", "amount_usd": 150}
    bigger = {**base, "amount_usd": 1500}
    different_customer = {**base, "customer_id": "C2"}
    different_order = {**base, "order_id": "ORD-2"}

    fp_base = _sensitive_fingerprint("payment_refund", base)
    assert _sensitive_fingerprint("payment_refund", bigger) != fp_base
    assert _sensitive_fingerprint("payment_refund", different_customer) != fp_base
    assert _sensitive_fingerprint("payment_refund", different_order) != fp_base


def test_fingerprint_unknown_action_type_falls_back_conservatively():
    # No entry in _SENSITIVE_FIELDS_BY_ACTION — fallback should hash every
    # top-level scalar so ANY field change is a mismatch. Conservative =
    # more escalations when we don't have a taxonomy yet, never fewer.
    assert "some.unknown_action" not in _SENSITIVE_FIELDS_BY_ACTION
    fp_a = _sensitive_fingerprint("some.unknown_action", {"widget_id": "W1", "count": 3})
    fp_b = _sensitive_fingerprint("some.unknown_action", {"widget_id": "W2", "count": 3})
    fp_c = _sensitive_fingerprint("some.unknown_action", {"widget_id": "W1", "count": 4})
    assert fp_a != fp_b
    assert fp_a != fp_c


def test_fingerprint_empty_or_missing_args():
    fp_none = _sensitive_fingerprint("payment_refund", None)
    fp_empty = _sensitive_fingerprint("payment_refund", {})
    # None and {} produce the same hash of the empty projection
    assert fp_none == fp_empty
    # And that hash is stable across calls
    assert fp_empty == _sensitive_fingerprint("payment_refund", {})


def test_fingerprint_distinct_from_full_args_hash():
    # _args_hash sees ALL fields; _sensitive_fingerprint sees only the
    # sensitive subset. A request that changes a non-sensitive field
    # should keep sensitive_fp stable but flip args_hash.
    base = {"order_id": "ORD-1", "customer_id": "C1", "amount_usd": 150}
    with_extras = dict(base, request_id="req-xyz")

    assert _sensitive_fingerprint("payment_refund", base) == _sensitive_fingerprint(
        "payment_refund", with_extras
    )
    assert _args_hash(base) != _args_hash(with_extras)


def test_known_action_types_have_at_least_one_sensitive_field():
    # A configured taxonomy with zero fields would degrade to "every
    # replay passes fingerprint" — which is the very bug the feature
    # fixes. Guard against a future edit that accidentally empties a
    # taxonomy entry.
    for action_type, fields in _SENSITIVE_FIELDS_BY_ACTION.items():
        assert fields, f"{action_type!r} has no sensitive fields configured"
