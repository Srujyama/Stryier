"""S1 — token security tests.

Covers the contract the S1 hardening locks in:

* Plaintext bearers are hashed with argon2id and never stored in cleartext.
* ``_resolve_bearer`` finds tokens via the 12-char prefix index + argon2 verify.
* Rotation mints a new token and puts the old one on a 5-minute lease.
* Revocation blocks reuse immediately.
* The legacy ``PlatformConnection.webhook_secret`` plaintext match is gone —
  a bearer that was issued the old way is rejected outright.

Every test runs against an in-memory SQLite DB via the ``db_session`` fixture.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

import mcp_auth
from models import MCPClientToken, PlatformConnection, User, new_id


async def _seed_user_and_client(db) -> tuple[User, PlatformConnection]:
    user = User(
        id=new_id(),
        email=f"u-{new_id()[:8]}@example.com",
        hashed_password="x",
        name="Tester",
        plan="enterprise",
    )
    db.add(user)
    conn = PlatformConnection(
        id=new_id(),
        user_id=user.id,
        platform="claude",
        status="connected",
        webhook_secret=None,
        config={"mcp_client_name": "t", "mcp_client_kind": "custom"},
    )
    db.add(conn)
    await db.commit()
    await db.refresh(user)
    await db.refresh(conn)
    return user, conn


@pytest.mark.asyncio
async def test_generate_token_stores_only_hash(db_session):
    new = mcp_auth.generate_token()
    assert new.plaintext.startswith("stryda_")
    assert len(new.prefix) == 12
    assert new.prefix == new.plaintext[:12]
    # argon2 hashes start with "$argon2id$" — sanity check that we're not
    # accidentally storing plaintext in the hash slot.
    assert new.hash.startswith("$argon2id$")
    assert new.plaintext not in new.hash


@pytest.mark.asyncio
async def test_verify_token_round_trips(db_session):
    new = mcp_auth.generate_token()
    assert mcp_auth.verify_token(new.plaintext, new.hash) is True
    assert mcp_auth.verify_token("whsec_not_the_token", new.hash) is False
    assert mcp_auth.verify_token(new.plaintext, "$argon2id$garbage") is False


@pytest.mark.asyncio
async def test_resolve_token_happy_path(db_session, monkeypatch):
    # This is the one test in the suite that actually verifies the
    # fire-and-forget last_used_at bump runs. conftest.py disables the
    # bump globally for tests (it races CodeBuild's fast teardown);
    # un-set the env var locally so the bump scheduler runs as it
    # would in production.
    monkeypatch.delenv("STRYDA_DISABLE_LAST_USED_BUMP", raising=False)

    user, conn = await _seed_user_and_client(db_session)
    new = mcp_auth.generate_token()
    row = MCPClientToken(
        id=new_id(),
        user_id=user.id,
        client_id=conn.id,
        token_hash=new.hash,
        token_prefix=new.prefix,
    )
    db_session.add(row)
    await db_session.commit()

    resolved = await mcp_auth.resolve_token(db_session, new.plaintext)
    assert resolved is not None
    assert resolved.id == row.id

    # last_used_at is stamped by a fire-and-forget background task
    # (see mcp_auth._schedule_last_used_bump). Give it a turn to run,
    # then re-read from a fresh session — the test's own ``db_session``
    # holds a snapshot that doesn't see the bump on the other session.
    import asyncio
    from database import async_session
    for _ in range(20):
        await asyncio.sleep(0.05)
        async with async_session() as s:
            refreshed = await s.get(MCPClientToken, row.id)
            if refreshed is not None and refreshed.last_used_at is not None:
                break
    else:
        raise AssertionError("last_used_at was not bumped within 1s")

    # Same bump also mirrors onto the parent PlatformConnection so the
    # MCP clients page's "last used" column reflects pipeline activity.
    # Without this mirror, last_sync_at stays NULL forever and the UI
    # prints "never" no matter how many tool calls the agent has made.
    async with async_session() as s:
        refreshed_conn = await s.get(PlatformConnection, conn.id)
        assert refreshed_conn is not None
        assert refreshed_conn.last_sync_at is not None, (
            "PlatformConnection.last_sync_at was not mirrored from the bump"
        )

    # Drain the bump task (if it's still pending after the 1s window)
    # before yielding back to the conftest teardown — avoids the same
    # race that the env-var disable is preventing in every other test.
    import asyncio as _asyncio
    pending = [t for t in _asyncio.all_tasks(_asyncio.get_event_loop())
               if not t.done() and t is not _asyncio.current_task()]
    if pending:
        try:
            await _asyncio.wait(pending, timeout=2.0)
        except Exception:
            pass


@pytest.mark.asyncio
async def test_resolve_token_rejects_wrong_plaintext(db_session):
    user, conn = await _seed_user_and_client(db_session)
    new = mcp_auth.generate_token()
    db_session.add(MCPClientToken(
        id=new_id(), user_id=user.id, client_id=conn.id,
        token_hash=new.hash, token_prefix=new.prefix,
    ))
    await db_session.commit()

    # Same prefix, different suffix — must not resolve even though the prefix
    # index narrows to the row we just inserted.
    forged = new.plaintext[:12] + "xxxxxxxxxxxx"
    assert await mcp_auth.resolve_token(db_session, forged) is None


@pytest.mark.asyncio
async def test_resolve_token_rejects_revoked(db_session):
    user, conn = await _seed_user_and_client(db_session)
    new = mcp_auth.generate_token()
    db_session.add(MCPClientToken(
        id=new_id(), user_id=user.id, client_id=conn.id,
        token_hash=new.hash, token_prefix=new.prefix,
        revoked_at=datetime.now(timezone.utc),
    ))
    await db_session.commit()

    assert await mcp_auth.resolve_token(db_session, new.plaintext) is None


@pytest.mark.asyncio
async def test_resolve_token_rejects_expired(db_session):
    user, conn = await _seed_user_and_client(db_session)
    new = mcp_auth.generate_token()
    db_session.add(MCPClientToken(
        id=new_id(), user_id=user.id, client_id=conn.id,
        token_hash=new.hash, token_prefix=new.prefix,
        expires_at=datetime.now(timezone.utc) - timedelta(seconds=1),
    ))
    await db_session.commit()

    assert await mcp_auth.resolve_token(db_session, new.plaintext) is None


@pytest.mark.asyncio
async def test_resolve_token_honors_rotation_overlap(db_session):
    """During rotation, the previous token gets ``expires_at`` set 5 min in
    the future. It should still resolve until that timestamp passes."""
    user, conn = await _seed_user_and_client(db_session)
    old = mcp_auth.generate_token()
    db_session.add(MCPClientToken(
        id=new_id(), user_id=user.id, client_id=conn.id,
        token_hash=old.hash, token_prefix=old.prefix,
        expires_at=datetime.now(timezone.utc) + timedelta(minutes=5),
    ))
    await db_session.commit()

    resolved = await mcp_auth.resolve_token(db_session, old.plaintext)
    assert resolved is not None


@pytest.mark.asyncio
async def test_legacy_plaintext_bearer_no_longer_resolves(db_session):
    """The pre-S1 flow matched PlatformConnection.webhook_secret by equality.
    After S1, that column may still hold a legacy value — but it must never
    authenticate. Only MCPClientToken rows are trusted."""
    user, conn = await _seed_user_and_client(db_session)
    # Planted legacy plaintext.
    conn.webhook_secret = "whsec_legacy_plaintext"
    await db_session.commit()

    assert await mcp_auth.resolve_token(db_session, "whsec_legacy_plaintext") is None


@pytest.mark.asyncio
async def test_prefix_collision_picks_matching_hash(db_session):
    """Two tokens can accidentally share a prefix (collision probability is
    tiny, but we defend against it). resolve must argon2-verify each candidate
    until one matches — not just pick the first row."""
    user, conn = await _seed_user_and_client(db_session)
    shared = mcp_auth.generate_token()

    # Synthesize a sibling row with the same prefix but a different hash.
    # We fake the hash by computing argon2 for a different plaintext — that
    # plaintext must not resolve via our real plaintext below.
    other = mcp_auth.generate_token()
    db_session.add(MCPClientToken(
        id=new_id(), user_id=user.id, client_id=conn.id,
        token_hash=other.hash, token_prefix=shared.prefix,
    ))
    correct = MCPClientToken(
        id=new_id(), user_id=user.id, client_id=conn.id,
        token_hash=shared.hash, token_prefix=shared.prefix,
    )
    db_session.add(correct)
    await db_session.commit()

    resolved = await mcp_auth.resolve_token(db_session, shared.plaintext)
    assert resolved is not None
    assert resolved.id == correct.id


@pytest.mark.asyncio
async def test_deleted_token_reuse_rejected(db_session):
    """A token that was issued then revoked must not resolve even if the
    plaintext is replayed later."""
    user, conn = await _seed_user_and_client(db_session)
    new = mcp_auth.generate_token()
    row = MCPClientToken(
        id=new_id(), user_id=user.id, client_id=conn.id,
        token_hash=new.hash, token_prefix=new.prefix,
    )
    db_session.add(row)
    await db_session.commit()

    # Confirm it works…
    assert await mcp_auth.resolve_token(db_session, new.plaintext) is not None

    # …then revoke and confirm replay fails.
    row.revoked_at = datetime.now(timezone.utc)
    await db_session.commit()
    assert await mcp_auth.resolve_token(db_session, new.plaintext) is None


@pytest.mark.asyncio
async def test_argon2_parameters_match_agreed_defaults():
    """S1 locked in time_cost=2, memory_cost=19456, parallelism=1. If these
    ever drift we want the test suite to flag it so we can document the
    change in STRYDA_HARDENING §8 Q5."""
    ph = mcp_auth._hasher
    assert ph.time_cost == 2
    assert ph.memory_cost == 19456
    assert ph.parallelism == 1
