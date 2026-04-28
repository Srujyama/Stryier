"""Integration tests for ``/api/v1/auth/device/*`` — RFC 8628 device flow.

These cover the launch-grade invariants from ``routes_auth_device.py``:

* ``device_code`` is opaque + random; only its hash is persisted.
* ``user_code`` is short, formatted ``XXXX-XXXX``, drawn from the
  restricted alphabet.
* TTL is enforced: an expired code is dead.
* Approve mints a working ``stryda_live_*`` key; that key
  authenticates ``/api/v1/check-action`` (the launch-blocking
  invariant — same one platform-keys had).
* One-shot semantics: the first successful poll returns the key, the
  second returns ``access_denied`` and the plaintext is wiped.
* Replay of a denied/expired/consumed device_code never leaks a key.
"""

from __future__ import annotations

import hashlib
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from auth import get_current_user
from database import get_db
from models import DeviceAuthCode, PlatformApiKey, User, new_id
from routes_auth_device import router as device_router
from routes_platform_keys import router as platform_keys_router
from routes_sdk import router as sdk_router


# ── Fixtures ──────────────────────────────────────────────────────────


@pytest.fixture
async def session_user(db_session):
    user = User(
        id=new_id(),
        email=f"dev-{new_id()[:8]}@example.com",
        hashed_password="!",
        name="Device Test",
        plan="enterprise",
    )
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.fixture
def app(db_session, session_user):
    """Minimal FastAPI app wired with the three routers we need: device,
    platform-keys (so the minted key shows up there), sdk (so we can
    confirm the key authenticates ``/check-action``)."""
    app = FastAPI()
    app.include_router(device_router)
    app.include_router(platform_keys_router)
    app.include_router(sdk_router)

    async def _override_get_db():
        yield db_session

    async def _override_get_current_user():
        return session_user

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_current_user] = _override_get_current_user
    return app


# ── /start ────────────────────────────────────────────────────────────


def test_start_returns_codes_and_persists_only_hash(app, db_session):
    with TestClient(app) as client:
        res = client.post(
            "/api/v1/auth/device/start",
            json={"client_name": "Test CLI"},
        )
    assert res.status_code == 200, res.text
    body = res.json()

    # Surface contract
    assert body["device_code"]
    assert body["user_code"]
    assert body["verification_uri"].endswith("/auth/device")
    assert body["verification_uri_complete"].endswith(f"?user_code={body['user_code']}")
    assert body["expires_in"] == 600  # 10 min
    assert body["interval"] == 5

    # user_code shape: XXXX-XXXX, alphabet restricted
    user_code = body["user_code"]
    assert len(user_code) == 9 and user_code[4] == "-"
    for ch in user_code.replace("-", ""):
        assert ch in "ABCDEFGHJKMNPQRSTUVWXYZ23456789", ch

    # Critical: device_code itself is NEVER stored — only its hash.


async def test_start_persists_only_hash_not_plaintext(app, db_session):
    with TestClient(app) as client:
        res = client.post("/api/v1/auth/device/start", json={"client_name": "Test"})

    body = res.json()
    raw = body["device_code"]
    expected_hash = hashlib.sha256(raw.encode()).hexdigest()

    rows = (await db_session.execute(select(DeviceAuthCode))).scalars().all()
    assert len(rows) == 1
    row = rows[0]
    assert row.device_code_hash == expected_hash
    assert row.device_code_hash != raw  # the plaintext is NOT stored

    # Also: no column on the model holds the device_code plaintext —
    # if a future migration adds one, this assertion catches it.
    columns = {c.name for c in DeviceAuthCode.__table__.columns}
    assert "device_code" not in columns, (
        "device_code plaintext must never be stored on the row"
    )


# ── /approve → /poll happy path ───────────────────────────────────────


def test_approve_then_poll_returns_minted_key_once(app, session_user):
    with TestClient(app) as client:
        # 1. CLI starts the flow.
        start = client.post("/api/v1/auth/device/start", json={"client_name": "Dev"}).json()

        # 2. SPA-side: user approves.
        approve = client.post(
            f"/api/v1/auth/device/{start['user_code']}/approve",
            json={},
        )
        assert approve.status_code == 200, approve.text
        assert approve.json()["status"] == "approved"

        # 3. CLI polls — gets the key + the approver's email so it can
        # verify the binding (session-fixation defense).
        poll1 = client.post(
            "/api/v1/auth/device/poll",
            json={"device_code": start["device_code"]},
        ).json()
        assert poll1["status"] == "approved"
        assert poll1["api_key"].startswith("stryda_live_")
        assert poll1["user_email"] == session_user.email

        # 4. Second poll → access_denied (one-shot).
        poll2 = client.post(
            "/api/v1/auth/device/poll",
            json={"device_code": start["device_code"]},
        ).json()
        assert poll2["status"] == "access_denied"
        assert poll2.get("api_key") in (None, "")


# ── Pending state → authorization_pending ─────────────────────────────


def test_poll_before_approve_returns_pending(app):
    with TestClient(app) as client:
        start = client.post("/api/v1/auth/device/start", json={}).json()
        poll = client.post(
            "/api/v1/auth/device/poll",
            json={"device_code": start["device_code"]},
        ).json()
    assert poll["status"] == "authorization_pending"
    assert poll.get("api_key") in (None, "")


# ── /deny ─────────────────────────────────────────────────────────────


def test_deny_then_poll_returns_access_denied(app):
    with TestClient(app) as client:
        start = client.post("/api/v1/auth/device/start", json={}).json()
        client.post(f"/api/v1/auth/device/{start['user_code']}/deny")
        poll = client.post(
            "/api/v1/auth/device/poll",
            json={"device_code": start["device_code"]},
        ).json()
    assert poll["status"] == "access_denied"


# ── Unknown device_code → access_denied (no info leak) ────────────────


def test_poll_with_unknown_device_code_returns_access_denied(app):
    with TestClient(app) as client:
        poll = client.post(
            "/api/v1/auth/device/poll",
            json={"device_code": "this-code-was-never-issued-1234567890"},
        ).json()
    assert poll["status"] == "access_denied"
    # Critically: NOT 404 — that would leak existence info that lets a
    # caller probe the device_code keyspace.


# ── TTL enforcement ───────────────────────────────────────────────────


async def test_expired_code_returns_expired_token(app, db_session):
    with TestClient(app) as client:
        start = client.post("/api/v1/auth/device/start", json={}).json()

    # Backdate the row past expiry.
    row = (await db_session.execute(select(DeviceAuthCode))).scalars().one()
    row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    await db_session.commit()

    with TestClient(app) as client:
        poll = client.post(
            "/api/v1/auth/device/poll",
            json={"device_code": start["device_code"]},
        ).json()
    assert poll["status"] == "expired_token"


async def test_approve_an_expired_code_410(app, db_session):
    with TestClient(app) as client:
        start = client.post("/api/v1/auth/device/start", json={}).json()

    row = (await db_session.execute(select(DeviceAuthCode))).scalars().one()
    row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    await db_session.commit()

    with TestClient(app) as client:
        res = client.post(f"/api/v1/auth/device/{start['user_code']}/approve")
    assert res.status_code == 410


def test_approve_unknown_user_code_404(app):
    with TestClient(app) as client:
        res = client.post("/api/v1/auth/device/QQQQ-QQQQ/approve")
    assert res.status_code == 404


# ── Launch-blocking invariant: minted key authenticates /check-action.


async def test_minted_key_authenticates_sdk_call(app):
    """The full chain: CLI starts → SPA approves → CLI polls → uses
    the returned plaintext against /api/v1/check-action."""
    with TestClient(app) as client:
        start = client.post("/api/v1/auth/device/start", json={}).json()
        client.post(f"/api/v1/auth/device/{start['user_code']}/approve")
        poll = client.post(
            "/api/v1/auth/device/poll",
            json={"device_code": start["device_code"]},
        ).json()
        api_key = poll["api_key"]

        res = client.post(
            "/api/v1/check-action",
            json={"tool": "example.demo", "action_type": "example.demo", "args": {}},
            headers={"x-api-key": api_key},
        )
    assert res.status_code != 401, res.text


# ── Plaintext is wiped after first poll ───────────────────────────────


async def test_minted_key_plaintext_wiped_after_first_poll(app, db_session):
    with TestClient(app) as client:
        start = client.post("/api/v1/auth/device/start", json={}).json()
        client.post(f"/api/v1/auth/device/{start['user_code']}/approve")
        client.post(
            "/api/v1/auth/device/poll",
            json={"device_code": start["device_code"]},
        )

    row = (await db_session.execute(select(DeviceAuthCode))).scalars().one()
    assert row.status == "consumed"
    assert row.minted_key_plaintext is None
    # The hash is still there for audit; the plaintext is gone.
    assert row.minted_key_hash is not None


# ── Approve creates a real PlatformApiKey row ─────────────────────────


async def test_approve_creates_platform_api_key_row(app, db_session, session_user):
    with TestClient(app) as client:
        start = client.post(
            "/api/v1/auth/device/start",
            json={"client_name": "MacBook Pro - Dev"},
        ).json()
        client.post(f"/api/v1/auth/device/{start['user_code']}/approve")

    rows = (
        await db_session.execute(
            select(PlatformApiKey).where(PlatformApiKey.user_id == session_user.id)
        )
    ).scalars().all()
    assert len(rows) == 1
    assert "MacBook Pro - Dev" in rows[0].name
    assert "(CLI)" in rows[0].name
    assert rows[0].key_prefix.startswith("stryda_live_")


# ── /info ─────────────────────────────────────────────────────────────


def test_info_returns_pending_metadata(app):
    with TestClient(app) as client:
        start = client.post(
            "/api/v1/auth/device/start",
            json={"client_name": "MacBook Pro - Dev"},
        ).json()
        info = client.get(f"/api/v1/auth/device/info/{start['user_code']}").json()

    assert info["user_code"] == start["user_code"]
    assert info["client_name"] == "MacBook Pro - Dev"
    assert info["status"] == "pending"


# ── User code without dash still resolves ─────────────────────────────


def test_approve_accepts_user_code_without_dash(app):
    """The SPA may strip the dash before sending. Both shapes must work."""
    with TestClient(app) as client:
        start = client.post("/api/v1/auth/device/start", json={}).json()
        no_dash = start["user_code"].replace("-", "")
        res = client.post(f"/api/v1/auth/device/{no_dash}/approve")
    assert res.status_code == 200


# ── Session-fixation defense (regression for security review F2) ──────


async def test_poll_response_carries_approver_email_for_cli_verification(
    app, session_user
):
    """The /poll response MUST include the approving user's email so
    the CLI can verify the bound identity before writing the key to
    disk. Without this, an attacker who learns the user_code (screencast,
    phishing link, shoulder-surf) can approve the flow from their own
    session and silently hijack the victim's CLI into using a key
    bound to the attacker's account.

    See routes_auth_device.py::DevicePollOut.user_email for the
    threat-model writeup."""
    with TestClient(app) as client:
        start = client.post("/api/v1/auth/device/start", json={}).json()
        client.post(f"/api/v1/auth/device/{start['user_code']}/approve")
        poll = client.post(
            "/api/v1/auth/device/poll",
            json={"device_code": start["device_code"]},
        ).json()

    assert poll["status"] == "approved"
    # The critical invariant: the response identifies whose key this is.
    # CLI compares this to --expected-email or prompts the human to
    # confirm. Without this field, the CLI cannot detect a hijack.
    assert "user_email" in poll
    assert poll["user_email"] == session_user.email
    assert poll["user_email"]  # non-empty
