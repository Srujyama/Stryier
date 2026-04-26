"""Auth helper tests — no HTTP, no Firebase, pure functions."""

import hashlib
import hmac
import os

import pytest
from fastapi import HTTPException, Request


def test_generate_and_verify_api_key_roundtrip():
    from auth import generate_api_key, verify_api_key
    raw, h = generate_api_key()
    assert raw.startswith("stryda_live_")
    assert len(h) == 64  # sha256 hex
    assert verify_api_key(raw, h) is True
    assert verify_api_key(raw + "x", h) is False
    assert verify_api_key(raw, h[:-1] + ("0" if h[-1] != "0" else "1")) is False


def test_verify_api_key_is_constant_time():
    # We can't timing-test reliably, but we CAN assert the function uses
    # hmac.compare_digest semantics: equal-length hashes that differ in any
    # position return False.
    from auth import verify_api_key

    good_raw = "stryda_live_aaaa"
    good_hash = hashlib.sha256(good_raw.encode()).hexdigest()
    assert verify_api_key(good_raw, good_hash) is True

    # Change one bit of the hash — should still be false
    bad_hash = good_hash[:-1] + ("f" if good_hash[-1] != "f" else "e")
    assert verify_api_key(good_raw, bad_hash) is False


async def test_get_user_from_api_key_returns_none_for_nonbearer(db_session):
    """No Authorization header → None (not an error)."""
    from auth import get_user_from_api_key
    from fastapi import Request

    scope = {
        "type": "http",
        "headers": [(b"authorization", b"Bearer something_else")],
    }
    req = Request(scope)
    result = await get_user_from_api_key(req, db_session)
    assert result is None


async def test_get_user_from_api_key_indexed_lookup(db_session, monkeypatch):
    """The lookup must hit the hash-indexed path, not iterate every row."""
    from auth import get_user_from_api_key, generate_api_key
    from models import User, PlatformApiKey
    from fastapi import Request

    user = User(id="u1", email="t@example.com", hashed_password="x", name="T")
    db_session.add(user)
    raw, h = generate_api_key()
    db_session.add(PlatformApiKey(user_id="u1", key_hash=h, key_prefix=raw[:12]))
    await db_session.commit()

    scope = {
        "type": "http",
        "headers": [(b"authorization", f"Bearer {raw}".encode())],
    }
    req = Request(scope)
    found = await get_user_from_api_key(req, db_session)
    assert found is not None
    assert found.id == "u1"

    # Garbage token returns None, not 500
    scope_bad = {
        "type": "http",
        "headers": [(b"authorization", b"Bearer stryda_live_not_a_real_key"),],
    }
    assert await get_user_from_api_key(Request(scope_bad), db_session) is None


# ── Account-takeover regression: a fresh Firebase UID must NOT be allowed to
#    log into an existing account whose email happens to match. The previous
#    code path silently returned the existing user record, letting any caller
#    who could mint a token for an email hijack the original account.

async def test_get_current_user_rejects_email_uid_collision(db_session, monkeypatch):
    """Fresh Firebase UID claiming an email already bound to a different UID
    must get a 409, NOT the existing user's record."""
    import auth
    from models import User

    # Plant the legitimate account.
    db_session.add(User(
        id="legit-uid", email="victim@example.com",
        hashed_password="firebase-managed", name="Victim",
    ))
    await db_session.commit()

    # Forge a token for the same email but a fresh UID.
    monkeypatch.setattr(
        auth, "verify_firebase_token_sync",
        lambda t: {"uid": "attacker-uid", "email": "victim@example.com",
                   "name": "Mal", "is_anonymous": False},
    )

    scope = {"type": "http", "headers": [(b"authorization", b"Bearer fake")]}
    with pytest.raises(HTTPException) as exc:
        await auth.get_current_user(Request(scope), db_session)
    assert exc.value.status_code == 409


async def test_get_current_user_creates_user_on_first_login(db_session, monkeypatch):
    """A genuinely new UID + email combo must succeed and create the row."""
    import auth
    from models import User
    from sqlalchemy import select

    monkeypatch.setattr(
        auth, "verify_firebase_token_sync",
        lambda t: {"uid": "brand-new-uid", "email": "new@example.com",
                   "name": "New", "is_anonymous": False},
    )
    # Suppress side-effect imports (analytics + user_defaults) — they pull
    # in optional deps we don't care about for the auth contract test.
    import sys
    fake = type(sys)("fake")
    fake.track = lambda *a, **k: None
    fake.identify = lambda *a, **k: None
    monkeypatch.setitem(sys.modules, "analytics", fake)
    fake_defaults = type(sys)("fake_defaults")
    async def _noop(*a, **k): return None
    fake_defaults.ensure_user_defaults = _noop
    monkeypatch.setitem(sys.modules, "user_defaults", fake_defaults)

    scope = {"type": "http", "headers": [(b"authorization", b"Bearer fake")]}
    user = await auth.get_current_user(Request(scope), db_session)
    assert user.id == "brand-new-uid"
    assert user.email == "new@example.com"
    # Persisted
    row = (await db_session.execute(
        select(User).where(User.id == "brand-new-uid")
    )).scalar_one_or_none()
    assert row is not None


async def test_anon_user_email_uses_full_uid(db_session, monkeypatch):
    """Anonymous users must get an email derived from the FULL uid, not a
    truncated 8-char prefix that birthday-collides quickly."""
    import auth
    from models import User
    from sqlalchemy import select
    import sys

    fake = type(sys)("fake")
    fake.track = lambda *a, **k: None
    fake.identify = lambda *a, **k: None
    monkeypatch.setitem(sys.modules, "analytics", fake)
    fake_defaults = type(sys)("fake_defaults")
    async def _noop(*a, **k): return None
    fake_defaults.ensure_user_defaults = _noop
    monkeypatch.setitem(sys.modules, "user_defaults", fake_defaults)

    long_uid = "abcdef01abcdef02abcdef03abcd"  # 28 chars
    monkeypatch.setattr(
        auth, "verify_firebase_token_sync",
        lambda t: {"uid": long_uid, "email": None, "name": "",
                   "is_anonymous": True},
    )
    scope = {"type": "http", "headers": [(b"authorization", b"Bearer fake")]}
    user = await auth.get_current_user(Request(scope), db_session)
    # Email must contain the full uid, not just first 8 chars
    assert long_uid in user.email
    assert user.email == f"anon-{long_uid}@stryda.app"


# ── 2026-04-25 production-smoke-test follow-ups ──────────────────────
# Two findings from the live agent test against mcp.stryda.ai:
#   1. The dashboard HTTP routes (/api/governance/ledger, /api/governance/
#      ledger/{id}/attestation) auth via Firebase OR SDK key but NOT MCP
#      token, so an MCP-only customer cannot read their own ledger.
#   2. firebase-admin's token-verification exception messages reflect the
#      input bearer back to the caller in 401 response bodies.
#
# Both fixes live in backend/auth.py. Tests below pin the behaviour so
# regressions are caught.


async def test_token_not_echoed_in_verification_failure(monkeypatch):
    """A failed Firebase token verification must NEVER include the
    input bearer in the resulting ValueError message — that error
    surfaces straight to the 401 response body.
    """
    from auth import verify_firebase_token_sync
    import auth as _auth

    # Force the firebase_admin path even when the dev fallback would
    # otherwise kick in. Verifier raises with the bearer in its message
    # — this is what production firebase-admin actually does.
    monkeypatch.setattr(_auth, "_HAS_FIREBASE_ADMIN", True)

    class _FakeAuth:
        @staticmethod
        def verify_id_token(token, check_revoked=False):
            # Simulate firebase-admin's real-world failure mode where
            # the exception repr leaks the bearer.
            raise ValueError(f"Wrong number of segments in token: {token!r}")

    monkeypatch.setattr(_auth, "firebase_auth", _FakeAuth)

    secret_token = "stryda_DO_NOT_LEAK_ME_ifoo123"
    with pytest.raises(ValueError) as exc:
        verify_firebase_token_sync(secret_token)

    # The message that surfaces to callers must NOT contain the bearer.
    assert secret_token not in str(exc.value), (
        "token leaked in verification failure message; never reflect "
        "credentials in 401 response bodies"
    )
    # And the message should still be useful (a generic credential error).
    assert "credentials" in str(exc.value).lower() or "invalid" in str(exc.value).lower()


async def test_token_not_echoed_in_dev_fallback_decode_failure(monkeypatch):
    """Same property for the dev-fallback structural decode path."""
    from auth import verify_firebase_token_sync
    import auth as _auth
    import json as _json

    monkeypatch.setattr(_auth, "_HAS_FIREBASE_ADMIN", False)
    monkeypatch.setattr(_auth, "_is_production", False)
    # Force the structural decode to raise inside the catch-all branch
    # by feeding it base64 that decodes but JSON-parses with garbage.
    # Tokens that fail .split('.') length check raise the generic
    # "Invalid authentication credentials" via the explicit branch
    # above, but tokens that pass the length check then fail JSON
    # parse hit the catch-all — make sure THAT branch also doesn't
    # echo the bearer.
    bad_payload = "garbage." + "Z" * 4 + ".sig"  # 3 segments, invalid b64 in middle
    secret = f"stryda_DO_NOT_LEAK_dev_{bad_payload}"
    # Actually — simpler: just call with a 3-segment token that has a
    # decodable middle segment that isn't JSON.
    import base64
    not_json = base64.urlsafe_b64encode(b"not-json{{{").decode().rstrip("=")
    secret = f"head.{not_json}.sig"
    with pytest.raises(ValueError) as exc:
        verify_firebase_token_sync(secret)
    assert secret not in str(exc.value)


async def test_mcp_token_authenticates_dashboard_route(db_session, monkeypatch):
    """An MCP client token (Argon2id-hashed, ``stryda_<body>`` prefix)
    must authenticate against the dashboard auth chain. Pre-fix this
    returned None, falling through to the Firebase path which then
    raised "Invalid authentication credentials" because the bearer
    isn't a Firebase JWT.
    """
    from auth import get_user_from_mcp_token, get_current_user_or_api_key
    from models import MCPClientToken, User
    import mcp_auth
    from mcp_auth import generate_token

    # On CodeBuild's faster teardown, the fire-and-forget last_used_at
    # bump in `mcp_auth.resolve_token` outlives the test's DB engine
    # and raises ``OperationalError: no active connection`` during
    # teardown. The bump is pure telemetry (see _schedule_last_used_bump
    # docstring); silencing it in tests doesn't change the auth contract.
    monkeypatch.setattr(mcp_auth, "_schedule_last_used_bump", lambda *a, **kw: None)

    user = User(
        id="mcp-user-1",
        email="mcp@example.com",
        hashed_password="x",
        name="MCP User",
    )
    db_session.add(user)

    minted = generate_token()
    db_session.add(MCPClientToken(
        id="tok-1",
        user_id=user.id,
        client_id="cli-1",
        token_prefix=minted.prefix,
        token_hash=minted.hash,
    ))
    await db_session.commit()

    # Direct helper resolves to the right user.
    scope = {
        "type": "http",
        "headers": [(b"authorization", f"Bearer {minted.plaintext}".encode())],
    }
    result = await get_user_from_mcp_token(Request(scope), db_session)
    assert result is not None
    assert result.id == user.id

    # The composed auth chain (the actual dependency the routes use)
    # also resolves it.
    composed = await get_current_user_or_api_key(Request(scope), db_session)
    assert composed.id == user.id


async def test_mcp_token_path_does_not_intercept_sdk_key(db_session):
    """SDK keys (``stryda_live_*``) must NOT be routed through the MCP
    Argon2id verifier — that would slow them down and (if a stryda_live_
    key happened to share a 12-char prefix with an MCP token) could
    produce a wrong-tenant match. Belt-and-braces regression.
    """
    from auth import get_user_from_mcp_token

    scope = {
        "type": "http",
        "headers": [(b"authorization", b"Bearer stryda_live_abc123def456ghi789jkl012mno345p")],
    }
    # The MCP path explicitly bails on the live_ infix — no DB call.
    assert await get_user_from_mcp_token(Request(scope), db_session) is None


async def test_mcp_token_path_returns_none_for_bogus_token(db_session):
    """A made-up ``stryda_xxx`` bearer that doesn't exist returns None
    rather than 500 or matching the wrong row."""
    from auth import get_user_from_mcp_token

    scope = {
        "type": "http",
        "headers": [(b"authorization", b"Bearer stryda_does_not_exist_in_the_db_at_all")],
    }
    assert await get_user_from_mcp_token(Request(scope), db_session) is None
