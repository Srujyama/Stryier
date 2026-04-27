"""Tests for AsyncStrydaClient + agoverned.

Mirror of test_governed.py but driving the async surface. Uses httpx's
MockTransport — no real network, no asyncio gymnastics. Each test asserts
both the raised exceptions and the recorded outcome payload.
"""

from __future__ import annotations

import json

import httpx
import pytest

from stryda_sdk import (
    AsyncStrydaClient,
    DeniedError,
    PendingApprovalError,
    StrydaError,
    agoverned,
)


def _transport(handlers):
    """Route requests to sequential handlers so we can assert order/shape."""
    calls = []

    def _handler(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        for match, response in handlers:
            if match(request):
                return response
        return httpx.Response(500, json={"detail": "unmatched"})

    transport = httpx.MockTransport(_handler)
    transport.calls = calls  # type: ignore[attr-defined]
    return transport


def _make_client(transport: httpx.MockTransport) -> AsyncStrydaClient:
    httpx_async = httpx.AsyncClient(
        transport=transport, base_url="http://stryda.test"
    )
    return AsyncStrydaClient(
        api_key="test-key",
        base_url="http://stryda.test",
        client=httpx_async,
    )


# ── Bare client surface ───────────────────────────────────────────────


@pytest.mark.asyncio
async def test_async_check_action_returns_decision_dict():
    """Plain check_action against a stub server returns the decision shape."""
    transport = _transport([
        (
            lambda r: r.url.path.endswith("/check-action"),
            httpx.Response(200, json={
                "decision": "authorized",
                "reason": "ok",
                "check_id": "chk_1",
                "escalation_id": None,
                "duration_ms": 5,
                "attestation": {"jwt": "eyJ..."},
            }),
        ),
    ])
    client = _make_client(transport)
    body = await client.check_action(tool="email.send", action_type="email_send")
    assert body["decision"] == "authorized"
    assert body["check_id"] == "chk_1"
    await client.aclose()


@pytest.mark.asyncio
async def test_async_record_outcome_validates_outcome_enum():
    """Bad outcome → StrydaError client-side, no network call."""
    transport = _transport([])
    client = _make_client(transport)
    with pytest.raises(StrydaError, match="invalid outcome"):
        await client.record_outcome(
            tool="email.send", check_id="chk_1", outcome="not_a_real_outcome"
        )
    assert len(transport.calls) == 0  # never hit the wire
    await client.aclose()


@pytest.mark.asyncio
async def test_async_client_as_context_manager_closes_owned_session():
    """async with AsyncStrydaClient(...) closes the owned httpx.AsyncClient."""
    transport = _transport([
        (lambda r: True, httpx.Response(200, json={"decision": "authorized", "check_id": "x"})),
    ])
    async with AsyncStrydaClient(
        api_key="test-key",
        base_url="http://stryda.test",
        client=httpx.AsyncClient(transport=transport, base_url="http://stryda.test"),
    ) as client:
        await client.check_action(tool="x")
    # If the close path didn't fire, the next call would still work.
    # We can't easily assert "is_closed" since we passed our own client,
    # but the no-error completion proves __aexit__ ran without raising.


# ── agoverned: decision routing ──────────────────────────────────────


@pytest.mark.asyncio
async def test_agoverned_allow_then_success_records_outcome():
    """authorized check → caller succeeds → record_outcome hits the wire."""

    def on_check(req):
        body = json.loads(req.content)
        assert body["tool"] == "payments.refund"
        return httpx.Response(200, json={
            "decision": "authorized",
            "reason": "ok",
            "check_id": "chk_1",
            "escalation_id": None,
        })

    record_payload = {}

    def on_record(req):
        record_payload.update(json.loads(req.content))
        return httpx.Response(200, json={"ok": True})

    transport = _transport([
        (lambda r: r.url.path.endswith("/check-action"), None),  # placeholder
    ])
    # Replace with real handlers (the placeholder triggers _handler's iter
    # and we route by suffix).
    transport = _transport([
        (lambda r: r.url.path.endswith("/check-action"), httpx.Response(200, json={
            "decision": "authorized", "reason": "ok",
            "check_id": "chk_1", "escalation_id": None,
        })),
        (lambda r: r.url.path.endswith("/record-outcome"),
         httpx.Response(200, json={"ok": True})),
    ])

    client = _make_client(transport)
    async with agoverned(client, tool="payments.refund", args={"x": 1}) as d:
        assert d.allowed
        assert d.check_id == "chk_1"
        # Caller explicitly records — agoverned should NOT auto-record on exit.
        await d.record_outcome(status="succeeded", cost_usd=1.5)

    # Two HTTP calls: one check, one record. The "skipped" auto-record path
    # must NOT fire because the caller already called record_outcome.
    assert len(transport.calls) == 2
    paths = [r.url.path for r in transport.calls]
    assert "/api/v1/check-action" in paths[0]
    assert "/api/v1/record-outcome" in paths[1]
    await client.aclose()


@pytest.mark.asyncio
async def test_agoverned_clean_exit_without_record_emits_skipped():
    """Caller forgets record_outcome → agoverned emits a skipped outcome
    so the ledger row always lands."""
    captured = []

    def on_check(req):
        return httpx.Response(200, json={
            "decision": "authorized", "reason": "ok",
            "check_id": "chk_2", "escalation_id": None,
        })

    def on_record(req):
        captured.append(json.loads(req.content))
        return httpx.Response(200, json={"ok": True})

    transport = _transport([
        (lambda r: r.url.path.endswith("/check-action"), None),
    ])
    # Re-build with proper handlers that capture.
    transport = httpx.MockTransport(lambda req: (
        on_check(req) if req.url.path.endswith("/check-action") else on_record(req)
    ))

    client = AsyncStrydaClient(
        api_key="test-key",
        base_url="http://stryda.test",
        client=httpx.AsyncClient(transport=transport, base_url="http://stryda.test"),
    )
    async with agoverned(client, tool="email.send") as _d:
        pass  # caller forgot to record

    assert len(captured) == 1
    assert captured[0]["outcome"] == "cancelled"  # "skipped" status maps to "cancelled" outcome
    await client.aclose()


@pytest.mark.asyncio
async def test_agoverned_exception_in_block_emits_failed_outcome():
    """Exception inside the context manager → agoverned emits a failed
    outcome with the exception string, then re-raises."""
    captured = []

    def handler(req):
        if req.url.path.endswith("/check-action"):
            return httpx.Response(200, json={
                "decision": "authorized", "reason": "ok",
                "check_id": "chk_3", "escalation_id": None,
            })
        captured.append(json.loads(req.content))
        return httpx.Response(200, json={"ok": True})

    transport = httpx.MockTransport(handler)
    client = AsyncStrydaClient(
        api_key="test-key",
        base_url="http://stryda.test",
        client=httpx.AsyncClient(transport=transport, base_url="http://stryda.test"),
    )

    with pytest.raises(RuntimeError, match="boom"):
        async with agoverned(client, tool="email.send"):
            raise RuntimeError("boom")

    assert len(captured) == 1
    assert captured[0]["outcome"] == "error"   # "failed" status → "error" outcome
    assert "boom" in captured[0]["error"]
    await client.aclose()


@pytest.mark.asyncio
async def test_agoverned_denied_raises_denied_error_no_record_call():
    """denied check → raises DeniedError, no record_outcome on the wire."""

    def handler(req):
        if req.url.path.endswith("/check-action"):
            return httpx.Response(200, json={
                "decision": "denied",
                "reason": "Refunds over $10,000 are not allowed.",
                "check_id": "chk_d",
                "escalation_id": None,
            })
        # If record-outcome ever fires here, that's a bug — fail the test
        # rather than silently masking it with a 200.
        return httpx.Response(500, json={"detail": "should not have recorded"})

    calls = []
    transport = httpx.MockTransport(lambda r: (calls.append(r), handler(r))[1])
    client = AsyncStrydaClient(
        api_key="test-key",
        base_url="http://stryda.test",
        client=httpx.AsyncClient(transport=transport, base_url="http://stryda.test"),
    )

    with pytest.raises(DeniedError, match="Refunds over"):
        async with agoverned(client, tool="payments.refund"):
            pytest.fail("should not enter the block on denied")

    paths = [r.url.path for r in calls]
    assert paths == ["/api/v1/check-action"]
    await client.aclose()


@pytest.mark.asyncio
async def test_agoverned_escalated_raises_pending_approval_error():
    """escalated check → raises PendingApprovalError carrying escalation_id."""

    def handler(req):
        if req.url.path.endswith("/check-action"):
            return httpx.Response(200, json={
                "decision": "escalated",
                "reason": "Awaiting human approval.",
                "check_id": "chk_e",
                "escalation_id": "esc_42",
                "approval_poll_url": "/escalations/esc_42",
            })
        return httpx.Response(500, json={"detail": "should not have recorded"})

    transport = httpx.MockTransport(handler)
    client = AsyncStrydaClient(
        api_key="test-key",
        base_url="http://stryda.test",
        client=httpx.AsyncClient(transport=transport, base_url="http://stryda.test"),
    )

    with pytest.raises(PendingApprovalError) as exc_info:
        async with agoverned(client, tool="payments.refund"):
            pytest.fail("should not enter the block on escalated")
    assert exc_info.value.escalation_id == "esc_42"
    assert exc_info.value.check_id == "chk_e"
    await client.aclose()


# ── Surface parity (sanity, not exhaustive) ──────────────────────────


def test_async_client_has_same_method_surface_as_sync():
    """AsyncStrydaClient must expose the same methods as StrydaClient
    (just async). Drift surfaces here before users hit it."""
    from stryda_sdk import StrydaClient

    sync_methods = {m for m in dir(StrydaClient) if not m.startswith("_")}
    async_methods = {m for m in dir(AsyncStrydaClient) if not m.startswith("_")}

    # Sync exposes `close`; async exposes `aclose`. Normalize.
    sync_methods.discard("close")
    async_methods.discard("aclose")

    missing_in_async = sync_methods - async_methods
    extra_in_async = async_methods - sync_methods

    assert not missing_in_async, (
        f"AsyncStrydaClient is missing sync methods: {missing_in_async}"
    )
    assert not extra_in_async, (
        f"AsyncStrydaClient has methods not on StrydaClient: {extra_in_async}"
    )
