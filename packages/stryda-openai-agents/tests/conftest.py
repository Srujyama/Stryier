"""Shared fixtures for stryda-openai-agents tests.

Same pattern as ``stryda-langchain`` / ``stryda-crewai``:
``httpx.MockTransport`` wired into a ``StrydaClient`` so tests cover
allow / deny / escalate / error paths without a live control plane.
"""

from __future__ import annotations

import json
from dataclasses import dataclass, field
from typing import Callable

import httpx
import pytest

from stryda_sdk import StrydaClient


@dataclass
class MockStryda:
    on_check: Callable[[httpx.Request], httpx.Response]
    on_record: Callable[[httpx.Request], httpx.Response]
    check_bodies: list[dict] = field(default_factory=list)
    record_bodies: list[dict] = field(default_factory=list)

    def transport(self) -> httpx.MockTransport:
        def _handler(request: httpx.Request) -> httpx.Response:
            path = request.url.path
            body = json.loads(request.content) if request.content else {}
            if path == "/api/v1/check-action":
                self.check_bodies.append(body)
                return self.on_check(request)
            if path == "/api/v1/record-outcome":
                self.record_bodies.append(body)
                return self.on_record(request)
            return httpx.Response(500, json={"detail": f"unhandled {path}"})

        return httpx.MockTransport(_handler)

    def client(self) -> StrydaClient:
        httpx_client = httpx.Client(
            transport=self.transport(),
            base_url="http://stryda.test",
        )
        return StrydaClient(
            api_key="test-key",
            base_url="http://stryda.test",
            client=httpx_client,
        )


def _ok_check(decision: str = "authorized", **overrides):
    payload = {
        "decision": decision,
        "reason": overrides.get("reason", "ok"),
        "check_id": overrides.get("check_id", "chk-1"),
        "escalation_id": overrides.get("escalation_id"),
        "approval_poll_url": overrides.get("approval_poll_url"),
        "duration_ms": 1,
    }

    def _handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json=payload)

    return _handler


def _sequence_check(payloads: list[dict]):
    """Return a handler that walks through a list of payloads, one per call.

    Used to model the polling path: e.g. escalate → escalate → authorized
    once the human approves. The last payload is repeated indefinitely so
    the sequence can't run off the end mid-test.
    """
    state = {"i": 0}

    def _handler(request: httpx.Request) -> httpx.Response:
        idx = min(state["i"], len(payloads) - 1)
        state["i"] += 1
        return httpx.Response(200, json=payloads[idx])

    return _handler


def _ok_record(request: httpx.Request) -> httpx.Response:
    return httpx.Response(200, json={
        "audit_id": "aud-1",
        "recorded_at": "2026-04-27T00:00:00Z",
        "attestation": "eyJ.aaa.bbb",
    })


@pytest.fixture
def make_stryda():
    def _factory(*, decision: str = "authorized", **overrides) -> tuple[StrydaClient, MockStryda]:
        mock = MockStryda(
            on_check=_ok_check(decision, **overrides),
            on_record=_ok_record,
        )
        return mock.client(), mock

    return _factory


@pytest.fixture
def make_stryda_sequence():
    """Fixture for tests that need /api/v1/check-action to return a
    different payload on successive calls (e.g. polling that flips from
    escalated → authorized once a human approves)."""
    def _factory(payloads: list[dict]) -> tuple[StrydaClient, MockStryda]:
        # Fill in defaults so callers only have to specify what they care about.
        normalised = []
        for p in payloads:
            normalised.append({
                "decision": p.get("decision", "authorized"),
                "reason": p.get("reason", "ok"),
                "check_id": p.get("check_id", "chk-1"),
                "escalation_id": p.get("escalation_id"),
                "approval_poll_url": p.get("approval_poll_url"),
                "duration_ms": p.get("duration_ms", 1),
            })
        mock = MockStryda(
            on_check=_sequence_check(normalised),
            on_record=_ok_record,
        )
        return mock.client(), mock

    return _factory
