"""Callback URL validation + HMAC signing — SSRF and signature contract."""

from __future__ import annotations

import time
from unittest.mock import patch

import pytest

from callback_client import (
    CallbackUrlError,
    DEFAULT_MAX_SKEW_SECONDS,
    ROTATION_OVERLAP_SECONDS,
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
