"""Tests for backend/governance_engine.py.

Covers the pure helpers (reputation, integrity hashing, rule matching) and
the DB-backed ``get_agent_spend`` empty-state path. The heavier
``evaluate_action`` orchestration involves LLM + many tables and is better
covered by the legacy integration suite.
"""
from __future__ import annotations

import pytest
from types import SimpleNamespace


# ── compute_reputation_tier ──────────────────────────────────────────
def test_reputation_new_under_50_actions():
    from governance_engine import compute_reputation_tier
    a = SimpleNamespace(compliance_score=100, total_actions=10)
    assert compute_reputation_tier(a) == "new"


def test_reputation_established_mid_range():
    from governance_engine import compute_reputation_tier
    a = SimpleNamespace(compliance_score=95, total_actions=100)
    assert compute_reputation_tier(a) == "established"


def test_reputation_trusted_range():
    from governance_engine import compute_reputation_tier
    a = SimpleNamespace(compliance_score=96, total_actions=300)
    assert compute_reputation_tier(a) == "trusted"


def test_reputation_certified_requires_1000_and_99():
    from governance_engine import compute_reputation_tier
    a = SimpleNamespace(compliance_score=99, total_actions=1500)
    assert compute_reputation_tier(a) == "certified"


def test_reputation_degrades_to_new_below_70():
    from governance_engine import compute_reputation_tier
    a = SimpleNamespace(compliance_score=60, total_actions=500)
    assert compute_reputation_tier(a) == "new"


def test_reputation_handles_missing_attrs():
    """Defensive: agent-like objects without the attrs default to tier 'new'."""
    from governance_engine import compute_reputation_tier
    class Bare:
        pass
    assert compute_reputation_tier(Bare()) == "new"


# ── Integrity hashing ────────────────────────────────────────────────
def _sample_entry(**overrides):
    base = {
        "id": "led-1",
        "agent_id": "agt-1",
        "action_type": "crm_read",
        "action_detail": {"foo": "bar"},
        "authorization_result": "authorized",
        "cost_usd": 0.05,
        "created_at": "2026-04-17T00:00:00+00:00",
    }
    base.update(overrides)
    return base


def test_integrity_hash_is_deterministic():
    from governance_engine import compute_integrity_hash
    e = _sample_entry()
    assert compute_integrity_hash(e) == compute_integrity_hash(dict(e))


def test_integrity_hash_differs_on_tampering():
    from governance_engine import compute_integrity_hash
    h1 = compute_integrity_hash(_sample_entry(cost_usd=0.05))
    h2 = compute_integrity_hash(_sample_entry(cost_usd=0.06))
    assert h1 != h2


def test_verify_integrity_detects_tamper():
    from governance_engine import compute_integrity_hash, verify_integrity
    e = _sample_entry()
    e["integrity_hash"] = compute_integrity_hash(e)
    assert verify_integrity(e) is True
    e["cost_usd"] = 999.0
    assert verify_integrity(e) is False


def test_compute_input_hash_stable_across_key_order():
    from governance_engine import compute_input_hash
    a = compute_input_hash({"a": 1, "b": 2})
    b = compute_input_hash({"b": 2, "a": 1})
    assert a == b


# ── Rule matching ────────────────────────────────────────────────────
def test_match_action_type_exact():
    from governance_engine import match_action_type
    assert match_action_type("crm_read", "crm_read") is True
    assert match_action_type("crm_read", "crm_write") is False


def test_match_action_type_wildcard_prefix():
    from governance_engine import match_action_type
    assert match_action_type("delete_*", "delete_contact") is True
    assert match_action_type("delete_*", "send_email") is False


def test_match_action_type_catchall():
    from governance_engine import match_action_type
    assert match_action_type("*", "anything_goes") is True


def test_find_matching_rule_first_match_wins():
    from governance_engine import find_matching_rule
    rules = [
        {"action_type": "delete_*", "action": "require_approval"},
        {"action_type": "*", "action": "allow"},
    ]
    assert find_matching_rule(rules, "delete_contact")["action"] == "require_approval"
    assert find_matching_rule(rules, "send_email")["action"] == "allow"


def test_find_matching_rule_no_match_returns_none():
    from governance_engine import find_matching_rule
    assert find_matching_rule([], "anything") is None
    assert find_matching_rule(
        [{"action_type": "delete_*"}], "send_email"
    ) is None


# ── Agent spend — empty state ───────────────────────────────────────
async def test_get_agent_spend_empty_returns_zero(async_session, test_user):
    from governance_engine import get_agent_spend
    spend = await get_agent_spend(
        async_session, agent_id="missing", user_id=test_user.id, period="monthly",
    )
    assert spend == 0.0


async def test_get_agent_spend_unknown_period_returns_zero(
    async_session, test_user,
):
    from governance_engine import get_agent_spend
    spend = await get_agent_spend(
        async_session, "agt", test_user.id, "yearly",
    )
    assert spend == 0.0
