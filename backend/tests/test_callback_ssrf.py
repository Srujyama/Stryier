"""Callback URL validation + HMAC signing — SSRF and signature contract."""

from __future__ import annotations

import socket
import time
from unittest.mock import patch

import pytest

from callback_client import (
    CallbackUrlError,
    DEFAULT_MAX_SKEW_SECONDS,
    MAX_RESPONSE_BYTES,
    MAX_URL_LENGTH,
    ROTATION_OVERLAP_SECONDS,
    _pinned_resolver,
    generate_secret,
    hash_secret,
    sign_request,
    validate_callback_url,
    verify_signature,
)


# ── SSRF URL rejection list ────────────────────────────────────────────────
SSRF_URLS = [
    # Plain HTTP — schemes other than HTTPS are out.
    "http://example.com/hook",
    # Loopback literal.
    "https://localhost/x",
    "https://127.0.0.1/x",
    "https://127.0.0.1:8080/path",
    # AWS instance metadata.
    "https://169.254.169.254/latest/meta-data/",
    # RFC1918.
    "https://10.0.0.5/api",
    "https://192.168.1.1/api",
    "https://172.16.0.1/api",
    # IPv6 loopback + link-local.
    "https://[::1]/x",
    "https://[fe80::1]/x",
    # Embedded credentials = SSRF bypass attempt.
    "https://attacker:bypass@example.com/x",
    # Empty / missing host.
    "https://",
]


@pytest.mark.parametrize("url", SSRF_URLS)
def test_ssrf_urls_rejected(url):
    with pytest.raises((CallbackUrlError, Exception)):
        validate_callback_url(url)


def test_blocked_hostname_literal():
    with pytest.raises(CallbackUrlError):
        validate_callback_url("https://localhost/anything")


def test_dns_rebind_blocked():
    """A hostname that DNS-resolves to a private IP must be rejected even if
    the literal isn't on the blocklist."""
    with patch("callback_client._resolve_host", return_value=["10.1.2.3"]):
        with pytest.raises(CallbackUrlError):
            validate_callback_url("https://attacker.example.com/hook")


def test_unresolvable_hostname_rejected():
    with patch("callback_client._resolve_host", return_value=[]):
        with pytest.raises(CallbackUrlError):
            validate_callback_url("https://nonexistent.invalid/hook")


def test_public_hostname_accepted():
    """A hostname that resolves to a public IP passes validation."""
    with patch("callback_client._resolve_host", return_value=["93.184.216.34"]):
        url = validate_callback_url("https://example.com/hook")
        assert url == "https://example.com/hook"


def test_public_ip_literal_accepted():
    url = validate_callback_url("https://93.184.216.34/x")
    assert url == "https://93.184.216.34/x"


def test_blocked_ports_rejected():
    """SSH / RDP / DB ports are blocked even on public hostnames — these are
    almost never real webhook targets and a request to one is a strong SSRF
    signal."""
    with patch("callback_client._resolve_host", return_value=["93.184.216.34"]):
        for port in (22, 3306, 3389, 5432, 6379, 27017):
            with pytest.raises(CallbackUrlError):
                validate_callback_url(f"https://example.com:{port}/x")


def test_overlong_url_rejected():
    """A multi-megabyte URL is not a real webhook target — reject before DNS."""
    long_url = "https://example.com/" + ("a" * MAX_URL_LENGTH)
    with pytest.raises(CallbackUrlError):
        validate_callback_url(long_url)


def test_invalid_port_rejected():
    """urlparse raises ValueError on garbage port; the validator must convert
    that to a clean CallbackUrlError instead of bubbling a 500."""
    with pytest.raises(CallbackUrlError):
        validate_callback_url("https://example.com:notaport/x")


def test_pinned_resolver_only_returns_pinned_ips():
    """The _pinned_resolver context manager forces socket.getaddrinfo to
    return ONLY the pre-validated IPs for the target host — even if the
    underlying DNS would otherwise hand back a different (private) address.

    This is the DNS rebinding TOCTOU defense: validate_callback_url checks
    DNS, then we pin the resolver before httpx does its own lookup so a
    TTL=0 record can't flip in between.
    """
    pinned = ["93.184.216.34"]
    with _pinned_resolver("attacker.example.com", pinned):
        results = socket.getaddrinfo("attacker.example.com", 443)
    sockaddrs = [r[4][0] for r in results]
    assert sockaddrs == pinned


def test_pinned_resolver_passes_through_other_hosts():
    """Only the pinned host is intercepted — other hostnames should fall
    through to the real resolver so the pin doesn't break unrelated lookups
    happening in the same process."""
    real_results = []
    try:
        real_results = socket.getaddrinfo("127.0.0.1", 80)
    except socket.gaierror:
        pytest.skip("loopback resolution unavailable")
    with _pinned_resolver("attacker.example.com", ["93.184.216.34"]):
        passthrough = socket.getaddrinfo("127.0.0.1", 80)
    assert [r[4] for r in passthrough] == [r[4] for r in real_results]


@pytest.mark.asyncio
async def test_send_callback_pins_resolver_against_rebind(monkeypatch):
    """End-to-end DNS rebinding defense: even if socket.getaddrinfo would
    return a private IP at the moment httpx connects, send_callback pins
    the resolver to the IPs validate_callback_url already approved."""
    import asyncio
    import httpx
    from unittest.mock import AsyncMock

    from callback_client import send_callback

    captured = {}

    async def fake_post(self, url, **kwargs):
        # Snapshot what socket.getaddrinfo returns inside the post — this is
        # what httpx would have used had it performed a real lookup.
        try:
            res = socket.getaddrinfo("attacker.example.com", 443)
            captured["addrs"] = [r[4][0] for r in res]
        except socket.gaierror:
            captured["addrs"] = []
        req = httpx.Request("POST", url)
        return httpx.Response(200, content=b"ok", request=req)

    # validate_callback_url + send_callback both call _resolve_host. Public IP.
    monkeypatch.setattr("callback_client._resolve_host", lambda host: ["93.184.216.34"])
    # Force the OS-level resolver to return a *private* IP so the pin matters.
    real_getaddrinfo = socket.getaddrinfo

    def hostile_getaddrinfo(node, *a, **kw):
        if isinstance(node, str) and node == "attacker.example.com":
            return [(socket.AF_INET, socket.SOCK_STREAM, 0, "", ("10.0.0.5", 443))]
        return real_getaddrinfo(node, *a, **kw)

    monkeypatch.setattr(socket, "getaddrinfo", hostile_getaddrinfo)
    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    await send_callback(
        "https://attacker.example.com/x",
        body=b"{}",
        secret="s",
    )
    assert captured["addrs"] == ["93.184.216.34"], (
        "send_callback must pin the resolver to the validated IPs — "
        f"got {captured['addrs']}"
    )


@pytest.mark.asyncio
async def test_send_callback_truncates_response_body(monkeypatch):
    """A receiver returning gigabytes must not be able to OOM us — the
    response body is capped at MAX_RESPONSE_BYTES."""
    import httpx
    from callback_client import send_callback

    huge = b"A" * (MAX_RESPONSE_BYTES + 1024)

    async def fake_post(self, url, **kwargs):
        req = httpx.Request("POST", url)
        return httpx.Response(200, content=huge, request=req)

    monkeypatch.setattr("callback_client._resolve_host", lambda host: ["93.184.216.34"])
    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    resp = await send_callback("https://example.com/x", body=b"{}", secret="s")
    assert len(resp.content) == MAX_RESPONSE_BYTES


def test_verify_signature_rejects_empty_signature_header():
    """An empty signature header must NEVER verify, even if the secrets list
    happens to contain an empty string."""
    body = b"x"
    bad = verify_signature(
        ["", None],  # type: ignore[list-item]
        body=body,
        timestamp_header="1700000000",
        signature_header="",
        now=1_700_000_000,
    )
    assert bad is False


def test_verify_signature_rejects_malformed_signature_header():
    """``X-Stryda-Signature`` without t= or v1= must be rejected outright,
    not silently treated as 'verified'."""
    bad = verify_signature(
        ["secret"],
        body=b"x",
        timestamp_header="1700000000",
        signature_header="garbage",
        now=1_700_000_000,
    )
    assert bad is False


def test_credentials_in_userinfo_with_public_ip_still_blocked():
    """``https://internal@evil.example.com/`` is a classic SSRF bypass — the
    userinfo segment is rejected even when the host resolves to a public IP."""
    with patch("callback_client._resolve_host", return_value=["93.184.216.34"]):
        with pytest.raises(CallbackUrlError):
            validate_callback_url("https://attacker:bypass@example.com/x")


# ── HMAC signing + verification ────────────────────────────────────────────

def test_sign_and_verify_roundtrip():
    secret = "topsecret"
    body = b'{"foo":"bar"}'
    headers = sign_request(secret, body, timestamp=1_700_000_000)
    assert headers.timestamp == "1700000000"
    assert headers.signature.startswith("t=1700000000,v1=")

    ok = verify_signature(
        [secret],
        body=body,
        timestamp_header=headers.timestamp,
        signature_header=headers.signature,
        now=1_700_000_000,
    )
    assert ok is True


def test_verify_rejects_tampered_body():
    secret = "topsecret"
    body = b'{"foo":"bar"}'
    headers = sign_request(secret, body, timestamp=1_700_000_000)
    bad = verify_signature(
        [secret],
        body=b'{"foo":"baz"}',
        timestamp_header=headers.timestamp,
        signature_header=headers.signature,
        now=1_700_000_000,
    )
    assert bad is False


def test_verify_rejects_skewed_timestamp():
    secret = "topsecret"
    body = b"x"
    headers = sign_request(secret, body, timestamp=1_700_000_000)
    too_late = verify_signature(
        [secret],
        body=body,
        timestamp_header=headers.timestamp,
        signature_header=headers.signature,
        now=1_700_000_000 + DEFAULT_MAX_SKEW_SECONDS + 1,
    )
    assert too_late is False


def test_verify_accepts_within_skew_window():
    secret = "topsecret"
    body = b"x"
    headers = sign_request(secret, body, timestamp=1_700_000_000)
    ok = verify_signature(
        [secret],
        body=body,
        timestamp_header=headers.timestamp,
        signature_header=headers.signature,
        now=1_700_000_000 + DEFAULT_MAX_SKEW_SECONDS - 5,
    )
    assert ok is True


def test_verify_accepts_previous_secret_during_rotation():
    """Rotation: receiver should accept either the new or the previous secret
    inside a 10-minute overlap window."""
    old = "old-secret"
    new = "new-secret"
    body = b'{"x":1}'
    # Caller signs with the OLD secret — receiver tries [new, old] and accepts.
    headers = sign_request(old, body, timestamp=1_700_000_000)
    ok = verify_signature(
        [new, old],
        body=body,
        timestamp_header=headers.timestamp,
        signature_header=headers.signature,
        now=1_700_000_000,
    )
    assert ok is True


def test_verify_rejects_when_neither_secret_matches():
    body = b"x"
    headers = sign_request("real-secret", body, timestamp=1_700_000_000)
    bad = verify_signature(
        ["wrong-1", "wrong-2"],
        body=body,
        timestamp_header=headers.timestamp,
        signature_header=headers.signature,
        now=1_700_000_000,
    )
    assert bad is False


def test_signature_header_must_carry_matching_timestamp():
    """If the X-Stryda-Timestamp header and the ``t=`` inside the signature
    disagree, reject — protects against splicing a fresh timestamp onto an old
    body."""
    secret = "s"
    body = b"x"
    headers = sign_request(secret, body, timestamp=1_700_000_000)
    bad = verify_signature(
        [secret],
        body=body,
        timestamp_header="1700000999",  # different from t= in signature
        signature_header=headers.signature,
        now=1_700_000_000,
    )
    assert bad is False


def test_generate_and_hash_secret_match():
    plaintext, prefix, digest = generate_secret()
    assert plaintext.startswith("scb_live_")
    assert prefix == plaintext[:16]
    assert digest == hash_secret(plaintext)
    assert len(digest) == 64  # sha256 hex


def test_rotation_overlap_constant_matches_spec():
    assert ROTATION_OVERLAP_SECONDS == 10 * 60


# ── End-to-end: registration endpoint refuses SSRF URLs ────────────────────

@pytest.mark.asyncio
async def test_registration_endpoint_rejects_ssrf_url(db_session, monkeypatch):
    """POST /api/callbacks with a private-IP URL → 400, no row written."""
    from fastapi import FastAPI
    from httpx import ASGITransport, AsyncClient
    from sqlalchemy import select

    from database import get_db
    import auth as auth_mod
    from models import RegisteredCallback, User, new_id
    from routes_callbacks import router as callbacks_router

    user = User(id=new_id(), email="u@example.com", hashed_password="x", name="u", plan="free")
    db_session.add(user)
    await db_session.commit()

    app = FastAPI()
    app.include_router(callbacks_router)

    async def _override_db():
        yield db_session

    async def _override_user():
        return user

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[auth_mod.get_current_user] = _override_user

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        # SSRF attempt — AWS metadata.
        resp = await ac.post("/api/callbacks", json={"url": "https://169.254.169.254/x"})
        assert resp.status_code == 400, resp.text

        # Nothing persisted.
        rows = (await db_session.execute(
            select(RegisteredCallback).where(RegisteredCallback.user_id == user.id)
        )).scalars().all()
        assert rows == []


def test_governance_webhook_cache_is_per_tenant():
    """Cross-tenant idempotency cache leak regression.

    The governance ingest cache used to be keyed on the raw idempotency_key
    only — tenant A could submit ``idempotency_key="abc"`` and tenant B
    re-using ``"abc"`` later would receive A's cached response. Cache keys
    are now scoped to (user_id, key).
    """
    from routes_webhook_governance import (
        _check_idempotency,
        _store_idempotency,
        _idempotency_cache,
    )

    _idempotency_cache.clear()

    _store_idempotency("user-A", "abc", {"who": "alice"})
    assert _check_idempotency("user-A", "abc") == {"who": "alice"}
    # Tenant B must NOT see Tenant A's cached entry under the same key.
    assert _check_idempotency("user-B", "abc") is None
    # And tenant B's own entry must not collide with Tenant A's.
    _store_idempotency("user-B", "abc", {"who": "bob"})
    assert _check_idempotency("user-B", "abc") == {"who": "bob"}
    assert _check_idempotency("user-A", "abc") == {"who": "alice"}
    _idempotency_cache.clear()


def test_governance_webhook_cache_ignores_blank_user():
    """Defensive: a missing user_id must never cache or hit the cache."""
    from routes_webhook_governance import (
        _check_idempotency,
        _store_idempotency,
        _idempotency_cache,
    )

    _idempotency_cache.clear()
    _store_idempotency("", "abc", {"x": 1})
    assert _check_idempotency("", "abc") is None
    assert _idempotency_cache == {}


def test_governance_webhook_signature_mandatory_when_secret_configured(monkeypatch):
    """When STRYDA_WEBHOOK_SECRET is set (production), an unsigned ingest
    request must be rejected. Previously, omitting ``X-Stryda-Signature``
    silently bypassed verification — turning the verifier into a no-op."""
    import asyncio
    from fastapi import HTTPException
    from unittest.mock import MagicMock

    import routes_webhook_governance as rwg

    monkeypatch.setattr(rwg, "WEBHOOK_SECRET", "shared-secret")

    request = MagicMock()
    request.headers = {}

    with pytest.raises(HTTPException) as exc:
        asyncio.get_event_loop().run_until_complete(
            rwg._verify_webhook_signature(request, b'{"foo":"bar"}')
        )
    assert exc.value.status_code == 401


def test_governance_webhook_invalid_signature_rejected(monkeypatch):
    """A request with the right shape but a wrong HMAC must 401."""
    import asyncio
    from fastapi import HTTPException
    from unittest.mock import MagicMock

    import routes_webhook_governance as rwg

    monkeypatch.setattr(rwg, "WEBHOOK_SECRET", "shared-secret")

    now = int(time.time())
    request = MagicMock()
    request.headers = {
        "X-Stryda-Timestamp": str(now),
        "X-Stryda-Signature": "deadbeef" * 8,  # wrong hex digest
    }

    with pytest.raises(HTTPException) as exc:
        asyncio.get_event_loop().run_until_complete(
            rwg._verify_webhook_signature(request, b"{}")
        )
    assert exc.value.status_code == 401


def test_governance_webhook_correct_signature_accepted(monkeypatch):
    """A correctly signed request flows through without raising."""
    import asyncio
    import hashlib
    import hmac
    from unittest.mock import MagicMock

    import routes_webhook_governance as rwg

    secret = "shared-secret"
    monkeypatch.setattr(rwg, "WEBHOOK_SECRET", secret)

    body = b'{"foo":"bar"}'
    now = int(time.time())
    sig = hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()
    request = MagicMock()
    request.headers = {
        "X-Stryda-Timestamp": str(now),
        "X-Stryda-Signature": sig,
    }

    # Should not raise.
    asyncio.get_event_loop().run_until_complete(
        rwg._verify_webhook_signature(request, body)
    )


def test_governance_webhook_previous_secret_accepted_during_rotation(monkeypatch, caplog):
    """During rotation: a request signed with the PREVIOUS secret must still
    verify, AND must emit a structured warning so the operator can see who
    hasn't cut over to the new secret yet."""
    import asyncio
    import hashlib
    import hmac
    import logging
    from unittest.mock import MagicMock

    import routes_webhook_governance as rwg

    monkeypatch.setattr(rwg, "WEBHOOK_SECRET", "new-secret")
    monkeypatch.setattr(rwg, "WEBHOOK_PREVIOUS_SECRET", "old-secret")

    body = b'{"foo":"bar"}'
    now = int(time.time())
    sig = hmac.new(b"old-secret", body, hashlib.sha256).hexdigest()
    request = MagicMock()
    request.headers = {
        "X-Stryda-Timestamp": str(now),
        "X-Stryda-Signature": sig,
        "User-Agent": "legacy-caller/1.0",
    }
    request.client.host = "1.2.3.4"

    with caplog.at_level(logging.WARNING, logger="routes_webhook_governance"):
        asyncio.get_event_loop().run_until_complete(
            rwg._verify_webhook_signature(request, body)
        )

    assert any(
        "webhook.signature.using_previous_secret" in r.getMessage()
        for r in caplog.records
    ), "expected previous-secret usage warning in logs"


def test_governance_webhook_unknown_secret_still_rejected(monkeypatch):
    """A request signed with neither current nor previous secret must 401,
    even when the previous-secret feature is enabled."""
    import asyncio
    import hashlib
    import hmac
    from fastapi import HTTPException
    from unittest.mock import MagicMock

    import routes_webhook_governance as rwg

    monkeypatch.setattr(rwg, "WEBHOOK_SECRET", "new-secret")
    monkeypatch.setattr(rwg, "WEBHOOK_PREVIOUS_SECRET", "old-secret")

    body = b'{"foo":"bar"}'
    now = int(time.time())
    bogus = hmac.new(b"some-other-secret", body, hashlib.sha256).hexdigest()
    request = MagicMock()
    request.headers = {
        "X-Stryda-Timestamp": str(now),
        "X-Stryda-Signature": bogus,
    }

    with pytest.raises(HTTPException) as exc:
        asyncio.get_event_loop().run_until_complete(
            rwg._verify_webhook_signature(request, body)
        )
    assert exc.value.status_code == 401


def test_governance_webhook_current_secret_does_not_log_previous(monkeypatch, caplog):
    """The previous-secret warning is for previous-secret hits ONLY — a
    correctly-signed (current-secret) request must not pollute the log."""
    import asyncio
    import hashlib
    import hmac
    import logging
    from unittest.mock import MagicMock

    import routes_webhook_governance as rwg

    monkeypatch.setattr(rwg, "WEBHOOK_SECRET", "new-secret")
    monkeypatch.setattr(rwg, "WEBHOOK_PREVIOUS_SECRET", "old-secret")

    body = b'{"foo":"bar"}'
    now = int(time.time())
    sig = hmac.new(b"new-secret", body, hashlib.sha256).hexdigest()
    request = MagicMock()
    request.headers = {
        "X-Stryda-Timestamp": str(now),
        "X-Stryda-Signature": sig,
    }

    with caplog.at_level(logging.WARNING, logger="routes_webhook_governance"):
        asyncio.get_event_loop().run_until_complete(
            rwg._verify_webhook_signature(request, body)
        )

    assert not any(
        "webhook.signature.using_previous_secret" in r.getMessage()
        for r in caplog.records
    ), "current-secret hits must not emit the previous-secret warning"


def test_governance_webhook_replay_window_enforced(monkeypatch):
    """A 10-minute-old timestamp falls outside the 5-minute skew → 401."""
    import asyncio
    from fastapi import HTTPException
    from unittest.mock import MagicMock

    import routes_webhook_governance as rwg

    monkeypatch.setattr(rwg, "WEBHOOK_SECRET", "")  # dev mode for this case

    stale = int(time.time()) - 10 * 60
    request = MagicMock()
    request.headers = {"X-Stryda-Timestamp": str(stale)}

    with pytest.raises(HTTPException) as exc:
        asyncio.get_event_loop().run_until_complete(
            rwg._verify_webhook_signature(request, b"{}")
        )
    assert exc.value.status_code == 401


def test_rate_limit_store_bounded(monkeypatch):
    """The agent_id rate-limit dict cannot grow without bound — an attacker
    cycling through fresh agent_ids must not OOM the worker."""
    import routes_webhook_governance as rwg

    monkeypatch.setattr(rwg, "RATE_LIMIT_MAX_AGENTS", 16)
    rwg._rate_limit_store.clear()

    for i in range(64):
        rwg._check_rate_limit(f"agent-{i}")

    assert len(rwg._rate_limit_store) <= 16


@pytest.mark.asyncio
async def test_registration_endpoint_accepts_public_url_and_returns_secret_once(
    db_session, monkeypatch,
):
    from fastapi import FastAPI
    from httpx import ASGITransport, AsyncClient

    from database import get_db
    import auth as auth_mod
    from models import User, new_id
    from routes_callbacks import router as callbacks_router

    user = User(id=new_id(), email="u@example.com", hashed_password="x", name="u", plan="free")
    db_session.add(user)
    await db_session.commit()

    app = FastAPI()
    app.include_router(callbacks_router)

    async def _override_db():
        yield db_session

    async def _override_user():
        return user

    app.dependency_overrides[get_db] = _override_db
    app.dependency_overrides[auth_mod.get_current_user] = _override_user

    # Pretend example.com resolves to a public IP so the test doesn't depend
    # on real DNS being available in CI.
    monkeypatch.setattr(
        "callback_client._resolve_host",
        lambda host: ["93.184.216.34"],
    )

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        resp = await ac.post(
            "/api/callbacks",
            json={"url": "https://example.com/hook", "label": "tester"},
        )
        assert resp.status_code == 200, resp.text
        body = resp.json()
        assert body["secret"].startswith("scb_live_")
        assert body["secret_prefix"] == body["secret"][:16]

        # GET should not echo the plaintext secret.
        listing = await ac.get("/api/callbacks")
        assert listing.status_code == 200
        rows = listing.json()["callbacks"]
        assert len(rows) == 1
        assert "secret" not in rows[0]
        assert rows[0]["secret_prefix"] == body["secret_prefix"]
