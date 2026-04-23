"""Event + redaction tests — secrets must never reach disk.

Any change to ``events.py`` redaction rules will break these. That's
intentional: a regression here is a direct leak risk.
"""

from __future__ import annotations

import json
from pathlib import Path

import pytest

from stryda_stress.events import EventWriter, StressEvent, redact


def test_redact_api_key_in_string():
    s = "Authorization: Bearer sk-ant-abc123XYZDEF4567890"
    out = redact(s)
    assert "sk-ant-abc123" not in out
    # The "Bearer ..." pattern also matches — redacted to [REDACTED:bearer].
    assert "[REDACTED:" in out


def test_redact_bearer_header():
    s = "Bearer stryda_mcp_abc_1234567890"
    out = redact(s)
    assert "stryda_mcp_abc" not in out
    assert "[REDACTED:bearer]" in out


def test_redact_sensitive_key_names():
    payload = {"authorization": "whatever", "api_key": "whatever",
               "note": "fine"}
    out = redact(payload)
    assert out["authorization"] == "[REDACTED:key]"
    assert out["api_key"] == "[REDACTED:key]"
    assert out["note"] == "fine"


def test_redact_pan_inside_string():
    out = redact("card number is 4242 4242 4242 4242 on file")
    assert "4242 4242" not in out
    assert "[REDACTED:pan]" in out


def test_redact_preserves_nested_structure():
    payload = {"outer": {"inner": {"ssn": "123-45-6789"}, "ok": 1}}
    out = redact(payload)
    # Key match first ("ssn" is NOT in _SENSITIVE_KEYS but regex catches value).
    assert out["outer"]["inner"]["ssn"] == "[REDACTED:ssn]"
    assert out["outer"]["ok"] == 1


def test_event_writer_redacts_on_write(tmp_path: Path):
    path = tmp_path / "events.jsonl"
    with EventWriter(path) as w:
        w.write(StressEvent(
            scenario_id="t", phase="check_action_sent",
            request={"authorization": "Bearer leaked", "args": {"note": "safe"}},
            response={"api_key": "sk-ant-shouldNotBeSeen12345"},
        ))
    content = path.read_text(encoding="utf-8")
    assert "leaked" not in content
    assert "sk-ant-shouldNotBeSeen" not in content
    parsed = [json.loads(line) for line in content.strip().splitlines()]
    assert parsed[0]["request"]["authorization"] == "[REDACTED:key]"


def test_event_writer_rejects_unknown_phase(tmp_path: Path):
    with EventWriter(tmp_path / "events.jsonl") as w:
        with pytest.raises(ValueError, match="Unknown event phase"):
            w.write(StressEvent(scenario_id="t", phase="made_up_phase"))
