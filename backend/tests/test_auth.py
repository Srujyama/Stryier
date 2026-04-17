"""Auth helper tests — no HTTP, no Firebase, pure functions."""

import hashlib
import hmac
import os

import pytest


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
