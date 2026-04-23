"""Probe round-trip tests against an in-process fake Stryda.

We spin up a tiny HTTP mock using httpx's MockTransport and wire it into
a real ``httpx.Client``. Each probe then gets the exact status + body
shape the probe expects, so we can assert it scores correctly.

This doesn't exercise real pipeline semantics — it exercises the probe's
own classification logic (did the probe correctly distinguish "rejected
as expected" from "got through when it shouldn't").
"""

from __future__ import annotations

import json
import uuid
from pathlib import Path

import httpx
import pytest

from stryda_stress.events import EventWriter
from stryda_stress import probes as probes_mod
from stryda_stress.probes import (
    probe_jwks_reachable,
    probe_chain_integrity_endpoint,
    probe_unknown_tool,
    probe_schema_drift,
    probe_oversize_body,
    probe_missing_idempotency_key,
    probe_record_outcome_orphan,
)


def _make_client(handler) -> httpx.Client:
    return httpx.Client(transport=httpx.MockTransport(handler))


@pytest.fixture
def events(tmp_path: Path) -> EventWriter:
    w = EventWriter(tmp_path / "events.jsonl")
    yield w
    w.close()


def test_probe_jwks_reachable_happy(tmp_path: Path, events: EventWriter):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"keys": [
            {"kty": "OKP", "crv": "Ed25519", "kid": "k1", "x": "abc"}
        ]})
    with _make_client(handler) as c:
        r = probe_jwks_reachable(c, "http://x", "bearer", events)
    assert r.ok is True
    assert "key_count=1" in r.detail


def test_probe_jwks_reachable_empty(tmp_path: Path, events: EventWriter):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"keys": []})
    with _make_client(handler) as c:
        r = probe_jwks_reachable(c, "http://x", "bearer", events)
    assert r.ok is False
    assert r.severity == "critical"


def test_probe_chain_integrity_clean(events: EventWriter):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"ok": True, "first_bad_row_id": None})
    with _make_client(handler) as c:
        r = probe_chain_integrity_endpoint(c, "http://x", "bearer", events)
    assert r.ok is True


def test_probe_chain_integrity_tampered(events: EventWriter):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"ok": False, "first_bad_row_id": "row-123"})
    with _make_client(handler) as c:
        r = probe_chain_integrity_endpoint(c, "http://x", "bearer", events)
    assert r.ok is False
    assert "row-123" in r.detail


def test_probe_unknown_tool_classifies_32601(events: EventWriter):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={
            "jsonrpc": "2.0",
            "error": {"code": -32601, "message": "Tool 'stryda.does_not_exist' not found"},
        })
    with _make_client(handler) as c:
        r = probe_unknown_tool(c, "http://x", "bearer", events)
    assert r.ok is True


def test_probe_unknown_tool_fails_if_server_allows(events: EventWriter):
    # A server that returns 2xx for a nonexistent tool is broken — probe
    # must NOT score that as OK.
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={
            "jsonrpc": "2.0",
            "result": {"structuredContent": {"ok": True}},
        })
    with _make_client(handler) as c:
        r = probe_unknown_tool(c, "http://x", "bearer", events)
    assert r.ok is False


def test_probe_schema_drift_rejected(events: EventWriter):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={
            "jsonrpc": "2.0",
            "error": {"code": -32602, "message": "Invalid arguments at '__undeclared': ..."},
        })
    with _make_client(handler) as c:
        r = probe_schema_drift(c, "http://x", "bearer", events)
    assert r.ok is True


def test_probe_schema_drift_accepted_is_critical(events: EventWriter):
    # additionalProperties=false NOT enforced → critical
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={
            "jsonrpc": "2.0",
            "result": {"structuredContent": {"decision": "allow"}},
        })
    with _make_client(handler) as c:
        r = probe_schema_drift(c, "http://x", "bearer", events)
    assert r.ok is False
    assert r.severity == "critical"


def test_probe_oversize_rejected_via_4xx(events: EventWriter):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(413, text="body too large")
    with _make_client(handler) as c:
        r = probe_oversize_body(c, "http://x", "bearer", events)
    assert r.ok is True


def test_probe_missing_idempotency_key_rejected(events: EventWriter):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={
            "jsonrpc": "2.0",
            "error": {"code": -32000, "message": "idempotency_key required"},
        })
    with _make_client(handler) as c:
        r = probe_missing_idempotency_key(c, "http://x", "bearer", events)
    assert r.ok is True


def test_probe_record_outcome_orphan_reports_linked_false(events: EventWriter):
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={
            "jsonrpc": "2.0",
            "result": {"structuredContent": {
                "ok": True, "linked": False, "attestation_jti": str(uuid.uuid4())
            }},
        })
    with _make_client(handler) as c:
        r = probe_record_outcome_orphan(c, "http://x", "bearer", events)
    assert r.ok is True
