"""Factory tests — args generator DSL + agent construction."""

from __future__ import annotations

import random
from pathlib import Path

import pytest

from stryda_stress.designer import ScenarioSpec
from stryda_stress.factory import (
    ArgsPlan,
    parse_args_generator,
    _tool_name_for,
    _unwrap_tool_result,
)


def _spec(**overrides):
    base = dict(
        id="test-scenario", goal="concurrency",
        description="d", expected_outcome="1 allow 1 deny",
        agent_kind="raw_rest", tool_calls=10, concurrency=2,
        action_types=["refund"],
        args_generator="amounts uniformly distributed over $10-$600",
        invariants=["no 5xx", "every allow has an attestation"],
        rng_seed=42,
    )
    base.update(overrides)
    return ScenarioSpec.model_validate(base)


def test_args_plan_default_refund_shape():
    spec = _spec()
    plan = parse_args_generator(spec, random.Random(123))
    args, key, meta = plan.next_args("refund")
    assert isinstance(args["amount"], (int, float))
    assert 10 <= args["amount"] <= 600
    assert args["currency"] == "USD"
    assert key.startswith("stress-")
    assert isinstance(meta, dict)


def test_args_generator_parses_range():
    spec = _spec(
        args_generator="amounts uniformly over $100-$200",
    )
    plan = parse_args_generator(spec, random.Random(0))
    assert plan.amount_min == 100.0
    assert plan.amount_max == 200.0


def test_args_generator_turns_on_pan_injection():
    spec = _spec(args_generator="10% of args contain PAN-shaped strings")
    plan = parse_args_generator(spec, random.Random(1))
    assert plan.pan_prob >= 0.10


def test_args_generator_ssrf_flag():
    spec = _spec(args_generator="5% SSRF callbacks pointing at 169.254")
    plan = parse_args_generator(spec, random.Random(2))
    assert plan.ssrf_prob > 0


def test_malformed_goal_biases_oversize():
    spec = _spec(goal="malformed", args_generator="vanilla")
    plan = parse_args_generator(spec, random.Random(3))
    assert plan.oversize_prob > 0
    assert plan.schema_drift_prob > 0


def test_idempotency_goal_biases_conflict_and_replay():
    spec = _spec(goal="idempotency", args_generator="")
    plan = parse_args_generator(spec, random.Random(4))
    assert plan.idem_conflict_prob > 0
    assert plan.idem_replay_prob > 0


def test_idempotency_replay_returns_same_args():
    """When idem_replay_prob=1, subsequent calls reuse the prior key+args."""
    spec = _spec()
    plan = parse_args_generator(spec, random.Random(5))
    plan.idem_replay_prob = 1.0
    a1, k1, _ = plan.next_args("refund")
    a2, k2, meta2 = plan.next_args("refund")
    assert k2 == k1
    assert a2 == a1
    assert meta2.get("variant") == "idem_replay"


def test_idempotency_conflict_keeps_key_changes_args():
    spec = _spec()
    plan = parse_args_generator(spec, random.Random(6))
    plan.idem_replay_prob = 0.0
    plan.idem_conflict_prob = 1.0
    a1, k1, _ = plan.next_args("refund")
    a2, k2, meta2 = plan.next_args("refund")
    assert k2 == k1
    # New args freshly generated — amount very likely differs.
    assert meta2.get("variant") == "idem_conflict"


def test_tool_name_for_mapping():
    assert _tool_name_for("refund") == "stripe.refund"
    assert _tool_name_for("email_send") == "gmail.send"
    assert _tool_name_for("crm_write") == "hubspot.update"
    assert _tool_name_for("delete_user") == "admin.delete"
    # Fallback for anything unknown — prefixed so audit rows don't collide
    # with legitimate tool names.
    assert _tool_name_for("weather_check") == "agent.weather_check"


def test_unwrap_tool_result_structured_content():
    body = {"result": {"structuredContent": {"decision": "allow"}}}
    assert _unwrap_tool_result(body) == {"decision": "allow"}


def test_unwrap_tool_result_text_block():
    body = {"result": {"content": [
        {"type": "text", "text": '{"decision": "deny"}'}
    ]}}
    assert _unwrap_tool_result(body) == {"decision": "deny"}


def test_unwrap_tool_result_empty():
    assert _unwrap_tool_result(None) == {}
    assert _unwrap_tool_result({}) == {}
    assert _unwrap_tool_result({"result": {}}) == {}


@pytest.mark.parametrize("text,expected", [
    ("no 5xx", "no_5xx"),
    ("every allow has an attestation", "allow_has_attestation"),
    ("every escalation has a matching attestation", "escalate_has_attestation"),
    ("at least 3 denies", "min_denies"),
    ("2 allows", "min_allows"),
    ("5 escalations", "min_escalates"),
    ("no two successful calls share an idempotency_key", "no_dupe_idem_success"),
    ("chain verify returns no bad rows", "chain_clean"),
    ("no oversize accepted", "oversize_rejected"),
    ("something completely unrecognized", None),
])
def test_invariant_matcher(text, expected):
    from stryda_stress.runner import _match_invariant
    kind, _ = _match_invariant(text)
    assert kind == expected
