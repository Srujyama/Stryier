"""Shared fixtures for stryda-langgraph tests.

Same pattern as ``stryda-langchain``: MockTransport wired into a
``StrydaClient``. Each test produces a per-tool ``check_action``
response so we can exercise the policy node's aggregation logic.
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
    on_check: Callable[[httpx.Request, dict], httpx.Response]
    on_record: Callable[[httpx.Request, dict], httpx.Response]
    check_bodies: list[dict] = field(default_factory=list)
    record_bodies: list[dict] = field(default_factory=list)

    def transport(self) -> httpx.MockTransport:
        def _handler(request: httpx.Request) -> httpx.Response:
            path = request.url.path
            body = json.loads(request.content) if request.content else {}
            if path == "/api/v1/check-action":
                self.check_bodies.append(body)
                return self.on_check(request, body)
            if path == "/api/v1/record-outcome":
                self.record_bodies.append(body)
                return self.on_record(request, body)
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


def _record_ok(request: httpx.Request, body: dict) -> httpx.Response:
    return httpx.Response(200, json={"audit_id": "aud-1", "recorded_at": "t"})


@pytest.fixture
def stryda_mock():
    """Produces a helper that wires up check responses per tool name.

    Usage::

        client, mock = stryda_mock({"refund": "denied", "email": "authorized"})
    """
    def _factory(decisions: dict[str, str], *, reasons: dict | None = None,
                 escalation_ids: dict | None = None) -> tuple[StrydaClient, MockStryda]:
        reasons = reasons or {}
        escalation_ids = escalation_ids or {}

        def _on_check(request: httpx.Request, body: dict) -> httpx.Response:
            tool = str(body.get("tool") or "")
            decision = decisions.get(tool, "authorized")
            return httpx.Response(200, json={
                "decision": decision,
                "reason": reasons.get(tool, "ok"),
                "check_id": f"chk-{tool}",
                "escalation_id": escalation_ids.get(tool),
                "approval_poll_url": None,
                "duration_ms": 1,
            })

        mock = MockStryda(on_check=_on_check, on_record=_record_ok)
        return mock.client(), mock

    return _factory
