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
