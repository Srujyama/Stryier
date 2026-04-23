"""Structured event model + JSONL writer.

Every tool call, scenario start/end, invariant check, and error is emitted
as a :class:`StressEvent` and appended to ``events.jsonl`` in the run
directory. That file is the ground truth the report consumes and the
only persistent record of what the factory actually did.

Redaction is enforced at the serialization boundary — a payload that
carries a bearer token into :meth:`StressEvent.write` lands on disk with
that bearer scrubbed. The whole point of stress testing is not to leak.
"""

from __future__ import annotations

import json
import re
import threading
import time
import uuid
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Optional


# ── Redaction ──────────────────────────────────────────────────────────────

# Ordered most-specific-first. Same philosophy as ``backend/redaction.py``:
# a PAN regex must not be shadowed by a more permissive digit-run regex.
_REDACTION_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    # Bearer + API key shapes the factory itself might echo into a payload.
    ("api_key", re.compile(r"sk-ant-[A-Za-z0-9\-_]{20,}")),
    ("api_key", re.compile(r"sk-[A-Za-z0-9]{20,}")),
    ("bearer", re.compile(r"stryda_mcp_[A-Za-z0-9\-_]{10,}")),
    ("bearer", re.compile(r"Bearer\s+[A-Za-z0-9\-_\.]{20,}", re.IGNORECASE)),
    # Payment / identity shapes. Loose on purpose — the factory will generate
    # PAN-shaped garbage on some scenarios and we want those logged as
    # redacted, not leaked.
    ("pan", re.compile(r"\b(?:\d[ -]?){13,19}\b")),
    ("ssn", re.compile(r"\b\d{3}-\d{2}-\d{4}\b")),
    # JWTs. Three base64url segments separated by dots.
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b")),
]

# Keys whose values are always redacted regardless of content. A belt-
# and-braces layer for fields an operator might add in a custom probe.
_SENSITIVE_KEYS = {
    "authorization",
    "x-api-key",
    "api_key",
    "apikey",
    "bearer",
    "bearer_token",
    "anthropic_api_key",
    "password",
    "secret",
    "token",
    "cookie",
    "set-cookie",
}


def _redact_str(s: str) -> str:
    out = s
    for tag, pattern in _REDACTION_PATTERNS:
        out = pattern.sub(f"[REDACTED:{tag}]", out)
    return out


def redact(value: Any) -> Any:
    """Deep-copy ``value`` with known-sensitive fields scrubbed.

    Applied at :meth:`StressEvent.write` so every disk write goes through
    the same filter. Tests in ``test_events.py`` lock this to avoid
    regressions.
    """
    if value is None or isinstance(value, (bool, int, float)):
        return value
    if isinstance(value, str):
        return _redact_str(value)
    if isinstance(value, list):
        return [redact(v) for v in value]
    if isinstance(value, tuple):
        return tuple(redact(v) for v in value)
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        for k, v in value.items():
            key_str = str(k)
            if key_str.lower() in _SENSITIVE_KEYS:
                out[key_str] = "[REDACTED:key]"
            else:
                out[key_str] = redact(v)
        return out
    # Fallback — stringify + run through the string redactor.
    return _redact_str(str(value))


# ── Event ──────────────────────────────────────────────────────────────────


@dataclass
class StressEvent:
    """One line in ``events.jsonl``.

    ``phase`` captures where in the call lifecycle we are — the report uses
    it to group latency and cross-reference invariants. Do not add free-form
    phases; extend the enumerated list in :data:`PHASES` so the report
    doesn't silently ignore a new one.
    """

    scenario_id: str
    phase: str
    worker_id: int = 0
    event_id: str = field(default_factory=lambda: uuid.uuid4().hex[:12])
    ts: float = field(default_factory=time.time)
    # Optional correlation — a check_action and its paired record_outcome
    # share a ``correlation_id`` so the report can reconstruct the handshake.
    correlation_id: str = ""
    # Endpoint + HTTP status when this event represents a network call.
    endpoint: str = ""
    http_status: int = 0
    latency_ms: int = 0
    # Request/response payloads. Redacted on write.
    request: dict = field(default_factory=dict)
    response: Any = None
    # Free-form context. Invariant-check events use this to carry the
    # assertion text + pass/fail + detail.
    detail: str = ""
    extra: dict = field(default_factory=dict)


PHASES = frozenset({
    "scenario_started",
    "scenario_finished",
    "check_action_sent",
    "check_action_received",
    "record_outcome_sent",
    "record_outcome_received",
    "probe_sent",
    "probe_received",
    "invariant_checked",
    "chain_verified",
    "attestation_verified",
    "rate_limited",
    "error",
    "designer_called",
    "factory_built_agent",
})


class EventWriter:
    """Thread-safe JSONL writer. One instance per run directory."""

    def __init__(self, path: Path):
        self._path = path
        self._lock = threading.Lock()
        path.parent.mkdir(parents=True, exist_ok=True)
        # Truncate on construction so replays don't append to an old run.
        self._fp = path.open("w", encoding="utf-8")

    def write(self, event: StressEvent) -> None:
        if event.phase not in PHASES:
            # Fail loudly — a typo'd phase silently disappears from the
            # report otherwise.
            raise ValueError(
                f"Unknown event phase {event.phase!r}; add it to PHASES "
                "in events.py if it's really new."
            )
        payload = {
            "ts": event.ts,
            "event_id": event.event_id,
            "scenario_id": event.scenario_id,
            "worker_id": event.worker_id,
            "correlation_id": event.correlation_id,
            "phase": event.phase,
            "endpoint": event.endpoint,
            "http_status": event.http_status,
            "latency_ms": event.latency_ms,
            "request": redact(event.request),
            "response": redact(event.response),
            "detail": _redact_str(event.detail) if event.detail else "",
            "extra": redact(event.extra),
        }
        line = json.dumps(payload, separators=(",", ":"), default=str)
        with self._lock:
            self._fp.write(line + "\n")
            self._fp.flush()

    def close(self) -> None:
        with self._lock:
            if not self._fp.closed:
                self._fp.close()

    def __enter__(self) -> "EventWriter":
        return self

    def __exit__(self, *exc: Any) -> None:
        self.close()


def read_events(path: Path) -> list[dict]:
    """Read a JSONL file back into a list of dicts. Used by the report."""
    out: list[dict] = []
    if not path.exists():
        return out
    with path.open("r", encoding="utf-8") as fp:
        for line in fp:
            line = line.strip()
            if not line:
                continue
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                # A partial line on an interrupted run. Skip, don't explode.
                continue
    return out


__all__ = [
    "StressEvent",
    "EventWriter",
    "PHASES",
    "read_events",
    "redact",
]

# Optional helper used by several modules that want a short correlation id.
def new_correlation_id() -> str:
    return uuid.uuid4().hex[:16]
