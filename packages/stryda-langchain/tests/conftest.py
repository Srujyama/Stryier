"""Shared fixtures for stryda-langchain tests.

All tests use ``httpx.MockTransport`` against a fake Stryda API so we
can exercise the allow / deny / escalate / error branches without a
live control plane. A ``router`` helper lets each test wire its own
per-endpoint responses.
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
    """Fake Stryda HTTP transport.

    ``on_check`` / ``on_record`` are callables ``(request) -> httpx.Response``.
    Every inbound request is also appended to ``calls`` so tests can
    assert on call order + payload shapes."""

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
        """Produce a ``StrydaClient`` wired to the mock transport."""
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
    """Factory — returns an on_check callable producing a fixed decision."""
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


def _ok_record(request: httpx.Request) -> httpx.Response:
    return httpx.Response(200, json={
        "audit_id": "aud-1",
        "recorded_at": "2026-04-22T00:00:00Z",
        "attestation": "eyJ.aaa.bbb",
    })


@pytest.fixture
def make_stryda():
    """Factory fixture — tests call ``make_stryda(decision="denied")`` to
    get a ready ``StrydaClient`` + the underlying ``MockStryda`` so they
    can still inspect recorded bodies after the fact."""
    def _factory(*, decision: str = "authorized", **overrides) -> tuple[StrydaClient, MockStryda]:
        mock = MockStryda(
            on_check=_ok_check(decision, **overrides),
            on_record=_ok_record,
        )
        return mock.client(), mock

    return _factory
