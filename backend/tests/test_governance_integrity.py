"""Accountability-ledger integrity hash must detect tampering."""

from datetime import datetime, timezone


def _sample_entry(overrides: dict | None = None) -> dict:
    entry = {
        "id": "ledger-1",
        "agent_id": "agent-1",
        "action_type": "email_send",
        "action_detail": {"to": "customer@example.com", "amount": 500},
        "authorization_result": "authorized",
        "cost_usd": 0.12,
        "created_at": datetime(2026, 1, 1, tzinfo=timezone.utc),
    }
    if overrides:
        entry.update(overrides)
    return entry


def test_compute_and_verify_is_stable():
    from governance_engine import compute_integrity_hash, verify_integrity
    entry = _sample_entry()
    h = compute_integrity_hash(entry)
    verify_entry = {**entry, "integrity_hash": h}
    assert verify_integrity(verify_entry) is True


def test_tamper_flips_result_detected():
    from governance_engine import compute_integrity_hash, verify_integrity
    entry = _sample_entry()
    h = compute_integrity_hash(entry)

    # An admin with DB access flips the decision from authorized to denied
    tampered = {**entry, "authorization_result": "denied", "integrity_hash": h}
    assert verify_integrity(tampered) is False


def test_tamper_changes_cost_detected():
    from governance_engine import compute_integrity_hash, verify_integrity
    entry = _sample_entry()
    h = compute_integrity_hash(entry)

    tampered = {**entry, "cost_usd": 0.00, "integrity_hash": h}
    assert verify_integrity(tampered) is False


def test_missing_integrity_hash_treated_as_invalid():
    """Legacy rows with no hash must be distinguishable — verify_integrity
    should not silently return True when the field is empty."""
    from governance_engine import verify_integrity
    entry = _sample_entry({"integrity_hash": ""})
    assert verify_integrity(entry) is False
