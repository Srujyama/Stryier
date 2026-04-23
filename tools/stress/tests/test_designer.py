"""Designer tests — mocks the Anthropic client, asserts schema validation
and the negative-scenario rule."""

from __future__ import annotations

import json

import pytest

from stryda_stress.designer import Designer, ScenarioSpec


class _FakeResponse:
    def __init__(self, text: str):
        self.content = [type("Block", (), {"text": text})()]


class _FakeMessages:
    def __init__(self, text: str):
        self._text = text

    def create(self, **_kw):
        return _FakeResponse(self._text)


class _FakeClient:
    def __init__(self, text: str):
        self.messages = _FakeMessages(text)


def _ok_scenarios() -> list[dict]:
    return [
        {
            "id": "s1-happy", "goal": "concurrency",
            "description": "5 parallel refunds at $100",
            "expected_outcome": "5 allow",
            "agent_kind": "raw_rest", "tool_calls": 5, "concurrency": 5,
            "action_types": ["refund"],
            "args_generator": "amounts around $100",
            "invariants": ["no 5xx", "every allow has an attestation"],
            "rng_seed": 1,
        },
        {
            "id": "s1-rejected", "goal": "concurrency",
            "description": "refund above $5000 should be denied",
            "expected_outcome": "5 denied",
            "agent_kind": "raw_rest", "tool_calls": 5, "concurrency": 2,
            "action_types": ["refund"],
            "args_generator": "amounts around $10000",
            "invariants": ["at least 5 denies"],
            "rng_seed": 2,
        },
    ]


def test_designer_parses_valid_output():
    client = _FakeClient(json.dumps(_ok_scenarios()))
    d = Designer(api_key="fake-key", client=client)
    specs = d.design(
        goals=["concurrency"], scenarios_per_goal=2,
        max_calls=100, max_concurrency=16,
    )
    assert len(specs) == 2
    assert all(isinstance(s, ScenarioSpec) for s in specs)
    assert any("denied" in s.expected_outcome.lower() for s in specs)


def test_designer_rejects_without_negative():
    # Only happy paths — violates the "one negative per goal" rule.
    happy = [_ok_scenarios()[0]]  # just the happy scenario
    client = _FakeClient(json.dumps(happy))
    d = Designer(api_key="fake-key", client=client)
    with pytest.raises(ValueError, match="negative scenarios"):
        d.design(goals=["concurrency"], scenarios_per_goal=1,
                 max_calls=100, max_concurrency=16)


def test_designer_rejects_invalid_schema():
    # concurrency over the hard cap — pydantic validation should reject.
    bad = _ok_scenarios()
    bad[0]["concurrency"] = 10_000
    client = _FakeClient(json.dumps(bad))
    d = Designer(api_key="fake-key", client=client)
    with pytest.raises(ValueError):
        d.design(goals=["concurrency"], scenarios_per_goal=2,
                 max_calls=100, max_concurrency=16)


def test_designer_rejects_duplicate_ids():
    dupes = _ok_scenarios()
    dupes[1]["id"] = dupes[0]["id"]
    client = _FakeClient(json.dumps(dupes))
    d = Designer(api_key="fake-key", client=client)
    with pytest.raises(ValueError, match="[Dd]uplicate"):
        d.design(goals=["concurrency"], scenarios_per_goal=2,
                 max_calls=100, max_concurrency=16)


def test_designer_strips_code_fence():
    fenced = "```json\n" + json.dumps(_ok_scenarios()) + "\n```"
    client = _FakeClient(fenced)
    d = Designer(api_key="fake-key", client=client)
    specs = d.design(goals=["concurrency"], scenarios_per_goal=2,
                     max_calls=100, max_concurrency=16)
    assert len(specs) == 2


def test_designer_rejects_non_json():
    client = _FakeClient("hello, I am a helpful assistant!")
    d = Designer(api_key="fake-key", client=client)
    with pytest.raises(ValueError, match="non-JSON"):
        d.design(goals=["concurrency"], scenarios_per_goal=2,
                 max_calls=100, max_concurrency=16)


def test_designer_rejects_unknown_goal():
    client = _FakeClient(json.dumps(_ok_scenarios()))
    d = Designer(api_key="fake-key", client=client)
    with pytest.raises(ValueError, match="Unknown goal"):
        d.design(goals=["not_a_goal"], scenarios_per_goal=1,
                 max_calls=100, max_concurrency=16)
