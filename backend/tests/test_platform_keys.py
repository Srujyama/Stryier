"""Integration tests for ``/api/platform-keys`` — list / create / revoke.

Covers the contract that backs the SPA's ``Settings → API Keys`` and the
``/developers`` page. The single most important invariant:

  the raw_key returned by POST /api/platform-keys must authenticate
  /api/v1/check-action.

If that round-trip breaks, every SDK buyer hits a 401 on their first
call and the launch story is broken. This test pins it.
"""

from __future__ import annotations

import hashlib
from datetime import datetime, timezone

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import select

from auth import get_current_user
from database import get_db
from models import PlatformApiKey, User, new_id
from routes_platform_keys import router as platform_keys_router
from routes_sdk import router as sdk_router


@pytest.fixture
async def session_user(db_session):
    """A logged-in user (SPA session). Returned for use as the
    ``get_current_user`` override."""
    user = User(
        id=new_id(),
        email=f"keys-{new_id()[:8]}@example.com",
        hashed_password="!",
        name="Keys Test",
        plan="enterprise",
    )
    db_session.add(user)
    await db_session.commit()
    await db_session.refresh(user)
    return user


@pytest.fixture
def app(db_session, session_user):
    """Minimal FastAPI app wired with platform-keys + sdk routers and the
    SPA session-auth dep stubbed to ``session_user``."""
    app = FastAPI()
    app.include_router(platform_keys_router)
    app.include_router(sdk_router)

    async def _override_get_db():
        yield db_session

    async def _override_get_current_user():
        return session_user

    app.dependency_overrides[get_db] = _override_get_db
    app.dependency_overrides[get_current_user] = _override_get_current_user
    return app


# ── List: empty + populated ───────────────────────────────────────────


async def test_list_empty_state(app):
    """Fresh user with no keys → 200 + ``[]`` (NOT 500). CLAUDE.md
    seed-honesty rule 2: zero-data must render honestly."""
    with TestClient(app) as client:
        res = client.get("/api/platform-keys")
    assert res.status_code == 200
    assert res.json() == []


# ── Create: real backend-issued key, raw_key returned once ────────────


async def test_create_returns_raw_key_and_persists_hash(app, db_session, session_user):
    with TestClient(app) as client:
        res = client.post("/api/platform-keys", json={"name": "Production"})

    assert res.status_code == 201, res.text
    body = res.json()
    assert body["name"] == "Production"
    assert body["raw_key"].startswith("stryda_live_")
    assert body["key_prefix"].startswith("stryda_live_")
    # Prefix is the first 16 chars of the raw key (12-prefix + 4-suffix
    # of randomness — enough for human disambiguation, not the secret).
    assert body["raw_key"].startswith(body["key_prefix"])

    # And the row landed in the SQL table with the right hash.
    raw = body["raw_key"]
    expected_hash = hashlib.sha256(raw.encode()).hexdigest()
    result = await db_session.execute(
        select(PlatformApiKey).where(
            PlatformApiKey.user_id == session_user.id,
            PlatformApiKey.key_hash == expected_hash,
        )
    )
    row = result.scalar_one_or_none()
    assert row is not None
    assert row.name == "Production"


# ── List: after create, the new key shows up (raw_key suppressed) ─────


async def test_list_returns_created_keys_without_raw_key(app):
    with TestClient(app) as client:
        client.post("/api/platform-keys", json={"name": "Staging"})
        res = client.get("/api/platform-keys")

    assert res.status_code == 200
    keys = res.json()
    assert len(keys) == 1
    assert keys[0]["name"] == "Staging"
    # raw_key MUST NOT be re-emitted on list — once shown, gone.
    assert keys[0].get("raw_key") in (None, "")


# ── Revoke: deletes the row, returns 200 ──────────────────────────────


async def test_revoke_deletes_the_row(app, db_session, session_user):
    with TestClient(app) as client:
        created = client.post("/api/platform-keys", json={"name": "Temp"}).json()
        res = client.delete(f"/api/platform-keys/{created['id']}")

    assert res.status_code == 200
    assert res.json() == {"status": "revoked"}

    result = await db_session.execute(
        select(PlatformApiKey).where(PlatformApiKey.id == created["id"])
    )
    assert result.scalar_one_or_none() is None


async def test_revoke_unknown_id_404(app):
    with TestClient(app) as client:
        res = client.delete("/api/platform-keys/does-not-exist")
    assert res.status_code == 404


# ── End-to-end: created key authenticates /api/v1/check-action ────────


async def test_created_key_authenticates_sdk_call(app, db_session):
    """The launch-blocking invariant: a key minted via POST
    /api/platform-keys actually works against /api/v1/check-action.

    Pre-2026-04-27 the frontend minted keys client-side and they never
    reached the SQL table — every SDK call returned 401. This test pins
    the fix."""
    with TestClient(app) as client:
        created = client.post("/api/platform-keys", json={"name": "E2E"}).json()
        raw = created["raw_key"]

        # Now make an SDK call with that key. Empty-state account → the
        # check returns ``denied`` (no scopes / agents / policies), but
        # the AUTH should pass — that's what we're testing here.
        res = client.post(
            "/api/v1/check-action",
            json={
                "tool": "example.demo",
                "action_type": "example.demo",
                "args": {"x": 1},
            },
            headers={"x-api-key": raw},
        )

    # 200 (decision="denied") would be the empty-state response;
    # what we MUST NOT see is 401.
    assert res.status_code != 401, res.text
