"""Tests for backend/rate_limit.py.

Exercises the sliding-window limiter directly (no FastAPI needed) by building
Starlette Request objects in-memory. We cover:
- under-limit requests pass
- over-limit requests raise 429 with a Retry-After header
- the window actually slides (old hits expire)
- X-Forwarded-For is respected as the client IP
- per-bucket isolation (auth bucket != webhook bucket)
- per-IP isolation (client A's flood doesn't lock out client B)
- fail-open semantics on a corrupted request (no .client, no header)
"""
import asyncio
import time
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from starlette.requests import Request

from rate_limit import rate_limit, _buckets


def _make_request(ip: str = "1.2.3.4", forwarded: str | None = None) -> Request:
    """Minimal ASGI scope for a request. Only .client and .headers are read."""
    headers: list[tuple[bytes, bytes]] = []
    if forwarded is not None:
        headers.append((b"x-forwarded-for", forwarded.encode()))
    scope = {
        "type": "http",
        "method": "POST",
        "path": "/",
        "headers": headers,
        "client": (ip, 0) if ip else None,
    }
    return Request(scope)


@pytest.fixture(autouse=True)
def _clear_buckets():
    """Each test starts with empty rate-limit buckets."""
    _buckets.clear()
    yield
    _buckets.clear()


def test_under_limit_passes():
    dep = rate_limit("t1", max_hits=5, window_s=60)
    req = _make_request()
    for _ in range(5):
        asyncio.run(dep(req))  # no raise


def test_over_limit_raises_429():
    dep = rate_limit("t2", max_hits=3, window_s=60)
    req = _make_request()
    for _ in range(3):
        asyncio.run(dep(req))
    with pytest.raises(HTTPException) as exc:
        asyncio.run(dep(req))
    assert exc.value.status_code == 429
    assert exc.value.headers is not None
    assert "Retry-After" in exc.value.headers
    # Retry-After must be a positive integer
    assert int(exc.value.headers["Retry-After"]) >= 1


def test_window_slides():
    """Old hits age out; a new request after the window can pass again."""
    dep = rate_limit("t3", max_hits=2, window_s=1)
    req = _make_request()
    asyncio.run(dep(req))
    asyncio.run(dep(req))
    # One more would fail now.
    with pytest.raises(HTTPException):
        asyncio.run(dep(req))

    # Fast-forward monotonic clock past the window.
    real_mono = time.monotonic
    offset = 2.0
    with patch("rate_limit.time") as fake:
        fake.monotonic = lambda: real_mono() + offset
        asyncio.run(dep(req))  # old hits expired, pass again


def test_forwarded_for_is_used():
    """When x-forwarded-for is present, the first IP in the chain is the key."""
    dep = rate_limit("t4", max_hits=2, window_s=60)
    a = _make_request(ip="10.0.0.1", forwarded="203.0.113.7, 10.0.0.1")
    b = _make_request(ip="10.0.0.1", forwarded="198.51.100.9, 10.0.0.1")
    asyncio.run(dep(a))
    asyncio.run(dep(a))
    # Same x-forwarded-for as `a` would be blocked, but `b` has a different
    # one, so it should still pass despite originating from the same socket IP.
    asyncio.run(dep(b))


def test_bucket_isolation():
    """Different buckets have independent budgets."""
    auth = rate_limit("auth", max_hits=1, window_s=60)
    webhook = rate_limit("webhook", max_hits=1, window_s=60)
    req = _make_request()
    asyncio.run(auth(req))
    # auth is exhausted, but webhook is a separate budget
    with pytest.raises(HTTPException):
        asyncio.run(auth(req))
    asyncio.run(webhook(req))


def test_per_ip_isolation():
    """Client A exhausting their budget must not affect client B."""
    dep = rate_limit("t5", max_hits=1, window_s=60)
    a = _make_request(ip="1.1.1.1")
    b = _make_request(ip="2.2.2.2")
    asyncio.run(dep(a))
    with pytest.raises(HTTPException):
        asyncio.run(dep(a))
    # B is untouched
    asyncio.run(dep(b))


def test_fail_open_on_missing_client():
    """If the request has no .client and no header, we still pass (fail-open)."""
    dep = rate_limit("t6", max_hits=1, window_s=60)
    req = _make_request(ip="")  # client=None below
    # scope with no client at all
    scope = {"type": "http", "method": "POST", "path": "/", "headers": [], "client": None}
    req = Request(scope)
    # Should hash to "unknown" and still accept.
    asyncio.run(dep(req))
