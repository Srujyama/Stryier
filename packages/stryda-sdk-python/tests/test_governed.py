"""Tests for the context-manager ``governed`` form of stryda-sdk.

Uses httpx's MockTransport so there is no real network. Each test stubs
the two SDK endpoints (``/api/v1/check-action`` +
``/api/v1/record-outcome``) and asserts on both the raised exceptions
and the recorded outcome payload.
"""

from __future__ import annotations

import json

import httpx
import pytest

from stryda_sdk import (
    DeniedError,
    PendingApprovalError,
    StrydaClient,
    governed,
)


def _transport(handlers: list) -> httpx.MockTransport:
    """Route requests to sequential handlers so we can assert order/shape.

    ``handlers`` is a list of ``(matcher, response)`` pairs. ``matcher`` is
    a callable that takes the request and returns True when it handles it.
    The transport walks the list per request; if nothing matches it 500s.
    """
    calls: list[httpx.Request] = []

    def _handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        for match, response in handlers:
            if match(request):
                return response
        return httpx.Response(500, json={"detail": "unmatched"})

    transport = httpx.MockTransport(_handler)
    transport.calls = calls  # type: ignore[attr-defined]
    return transport


def _make_client(transport: httpx.MockTransport) -> StrydaClient:
    httpx_client = httpx.Client(transport=transport, base_url="http://stryda.test")
    return StrydaClient(api_key="test-key", base_url="http://stryda.test", client=httpx_client)


# ── Happy path ────────────────────────────────────────────────────────


def test_governed_allow_then_success_records_outcome():
    """authorized check → caller succeeds → record_outcome hits the wire."""

    def on_check(req):
        body = json.loads(req.content)
        assert body["tool"] == "payments.refund"
        return httpx.Response(200, json={
            "decision": "authorized",
            "reason": "Action approved by scope rule",
            "check_id": "chk-1",
            "escalation_id": None,
            "duration_ms": 5,
        })

    recorded_body: dict = {}

    def on_record(req):
        recorded_body.update(json.loads(req.content))
        return httpx.Response(200, json={
            "audit_id": "aud-1",
            "recorded_at": "2026-04-22T00:00:00Z",
            "attestation": "eyJ.aaa.bbb",
        })

    transport = _transport([
        (lambda r: r.url.path == "/api/v1/check-action", httpx.Response(200, json={
            "decision": "authorized",
            "reason": "ok",
            "check_id": "chk-1",
            "escalation_id": None,
            "duration_ms": 1,
        })),
        (lambda r: r.url.path == "/api/v1/record-outcome", None),  # placeholder, filled below
    ])
    # We need per-request dynamic responses — rewire transport with our lambdas.
    def _dynamic(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v1/check-action":
            return on_check(request)
        if request.url.path == "/api/v1/record-outcome":
            return on_record(request)
        return httpx.Response(500)
    transport = httpx.MockTransport(_dynamic)

    client = _make_client(transport)
    with client:
        with governed(
            client,
            tool="payments.refund",
            action_type="payments.refund",
            args={"amount": 100, "customer_id": "cus_123"},
            cost_estimate=100,
        ) as decision:
            assert decision.allowed
            assert decision.decision == "authorized"
            decision.record_outcome(
                status="succeeded", cost_usd=100, provider_ref="re_123"
            )

    assert recorded_body["outcome"] == "success"
    assert recorded_body["cost_usd"] == 100
    assert recorded_body["provider_ref"] == "re_123"
    assert recorded_body["check_id"] == "chk-1"


def test_governed_allow_without_record_emits_skipped():
    """If the block exits cleanly without ``record_outcome``, the SDK emits
    a ``cancelled`` outcome so the ledger row always lands."""

    observed: dict = {}

    def _dynamic(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v1/check-action":
            return httpx.Response(200, json={
                "decision": "authorized",
                "reason": "ok",
                "check_id": "chk-2",
                "escalation_id": None,
                "duration_ms": 1,
            })
        if request.url.path == "/api/v1/record-outcome":
            observed.update(json.loads(request.content))
            return httpx.Response(200, json={"audit_id": "aud-2", "recorded_at": ""})
        return httpx.Response(500)

    client = _make_client(httpx.MockTransport(_dynamic))
    with client:
        with governed(client, tool="payments.refund", args={"amount": 10}) as decision:
            # caller "forgets" to call record_outcome — SDK must still emit one
            assert decision.allowed

    assert observed["outcome"] == "cancelled"


# ── Denial / escalation ──────────────────────────────────────────────


def test_governed_denied_raises_denied_error():
    """A ``denied`` check must raise :class:`DeniedError` on __enter__ —
    before the caller's block ever runs."""
    def _dynamic(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v1/check-action":
            return httpx.Response(200, json={
                "decision": "denied",
                "reason": "Action cost $9999.00 exceeds policy limit $5000.00",
                "check_id": "chk-deny",
                "escalation_id": None,
                "duration_ms": 2,
            })
        return httpx.Response(500)

    client = _make_client(httpx.MockTransport(_dynamic))
    with client:
        with pytest.raises(DeniedError) as excinfo:
            with governed(client, tool="payments.refund", args={"amount": 9999}):
                pytest.fail("body should not run on deny")

    assert "exceeds policy limit" in excinfo.value.reason
    assert excinfo.value.check_id == "chk-deny"


def test_governed_escalated_raises_pending_approval():
    """An ``escalated`` check must raise :class:`PendingApprovalError` with
    the escalation id populated so the caller can route into an approval
    flow (Slack, dashboard, whatever)."""
    def _dynamic(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v1/check-action":
            return httpx.Response(200, json={
                "decision": "escalated",
                "reason": "Requires approval",
                "check_id": "chk-esc",
                "escalation_id": "esc-1",
                "approval_poll_url": "/api/governance/escalations/esc-1",
                "duration_ms": 2,
            })
        return httpx.Response(500)

    client = _make_client(httpx.MockTransport(_dynamic))
    with client:
        with pytest.raises(PendingApprovalError) as excinfo:
            with governed(client, tool="payments.refund", args={"amount": 1000}):
                pytest.fail("body should not run on escalate")

    assert excinfo.value.escalation_id == "esc-1"
    assert excinfo.value.approval_poll_url.endswith("/esc-1")


# ── Exception inside block → failed outcome ──────────────────────────


def test_governed_exception_records_failed_outcome_and_reraises():
    observed: dict = {}

    def _dynamic(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/v1/check-action":
            return httpx.Response(200, json={
                "decision": "authorized",
                "reason": "ok",
                "check_id": "chk-3",
                "escalation_id": None,
                "duration_ms": 1,
            })
        if request.url.path == "/api/v1/record-outcome":
            observed.update(json.loads(request.content))
            return httpx.Response(200, json={"audit_id": "aud-3", "recorded_at": ""})
        return httpx.Response(500)

    client = _make_client(httpx.MockTransport(_dynamic))
    class StripeBoom(RuntimeError):
        pass

    with client:
        with pytest.raises(StripeBoom):
            with governed(client, tool="payments.refund", args={"amount": 10}) as _decision:
                raise StripeBoom("provider 500'd")

    assert observed["outcome"] == "error"
    assert "provider 500'd" in observed["error"]
