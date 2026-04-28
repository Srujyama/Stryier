"""MCP bearer token helpers — argon2id hashing + prefix-indexed lookup.

Plaintext tokens are never persisted. The hot path is:

1. Client sends ``Authorization: Bearer <plaintext>``.
2. ``token_prefix`` = first 12 chars of the plaintext. Narrow to candidate
   rows with ``WHERE token_prefix = ? AND revoked_at IS NULL`` (indexed).
3. For each candidate (at most a handful per user under normal rotation),
   run ``argon2.PasswordHasher.verify`` once. First match wins.

Argon2id parameters (documented in STRYDA_HARDENING.md §8 Q5):

* time_cost    = 2
* memory_cost  = 19456 KiB  (~19 MB)
* parallelism  = 1

These match the OWASP 2024 recommendation for interactive auth with
aggressive memory use — a token lookup runs once per MCP request and
should stay well under 100 ms on commodity hardware.
"""

from __future__ import annotations

import secrets
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Optional

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHash, VerifyMismatchError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession


TOKEN_PREFIX_LEN = 12
# Token body shape: f"stryda_{32-byte-urlsafe}". Previously ``whsec_`` which
# read as a Stripe-webhook secret and muddied the MCP-is-not-webhooks story
# (2026-04-20 rename). Existing tokens minted with the old prefix keep
# working — ``resolve_token`` uses the first 12 chars for indexed lookup,
# and any plaintext that verifies against the stored argon2 hash is
# accepted regardless of prefix.
TOKEN_BODY_LEN = 32


_hasher = PasswordHasher(
    time_cost=2,
    memory_cost=19456,
    parallelism=1,
)


@dataclass
class NewToken:
    """Return value of :func:`generate_token`.

    ``plaintext`` is only available at creation/rotation time; the caller is
    expected to return it to the user once and never store it."""

    plaintext: str
    prefix: str
    hash: str


def generate_token() -> NewToken:
    """Mint a fresh bearer. The plaintext goes to the user once; we persist
    only ``hash`` and ``prefix``."""
    body = secrets.token_urlsafe(TOKEN_BODY_LEN)
    plaintext = f"stryda_{body}"
    prefix = plaintext[:TOKEN_PREFIX_LEN]
    return NewToken(plaintext=plaintext, prefix=prefix, hash=_hasher.hash(plaintext))


def token_prefix(plaintext: str) -> str:
    """Return the 12-char prefix used for indexed lookup."""
    return plaintext[:TOKEN_PREFIX_LEN]


def verify_token(plaintext: str, stored_hash: str) -> bool:
    """Constant-time argon2 verify. Returns False on mismatch OR on a hash
    that argon2 cannot parse (we refuse to silently upgrade legacy plaintext
    rows here — those were deliberately removed in the S1 rewrite)."""
    try:
        return _hasher.verify(stored_hash, plaintext)
    except (VerifyMismatchError, InvalidHash):
        return False
    except Exception:  # noqa: BLE001 — defensive: never 500 on a bad hash column
        return False


async def resolve_token(
    db: AsyncSession,
    plaintext: str,
) -> Optional["MCPClientToken"]:  # type: ignore[name-defined]
    """Find the MCPClientToken that matches ``plaintext``, or None.

    Performs prefix-indexed SELECT, then argon2 verify on each candidate.
    Rejects revoked or expired tokens. Updates ``last_used_at`` on success
    as a side effect (committed by the caller — we stay inside the caller's
    transaction so auth and the request share one commit point).
    """
    # Local import avoids an import cycle: models imports database, and
    # database imports nothing from here — but this module is imported from
    # routes that also transitively hit models.
    from models import MCPClientToken

    if not plaintext:
        return None

    prefix = token_prefix(plaintext)
    rows = (await db.execute(
        select(MCPClientToken).where(
            MCPClientToken.token_prefix == prefix,
            MCPClientToken.revoked_at.is_(None),
        )
    )).scalars().all()

    now = datetime.now(timezone.utc)
    for row in rows:
        # Expiry check before verify: avoids wasting argon2 cycles on rows
        # that would be rejected anyway. SQLite stores DateTime columns as
        # naive UTC strings, so normalize before comparing to an aware
        # ``now`` — otherwise we'd hit TypeError on production's SQLite.
        exp = row.expires_at
        if exp is not None:
            if exp.tzinfo is None:
                exp = exp.replace(tzinfo=timezone.utc)
            if exp <= now:
                continue
        if verify_token(plaintext, row.token_hash):
            # Previously we'd set row.last_used_at here and let the session
            # flush it inline. Under concurrent MCP load on SQLite that
            # serialised every auth through the single-writer lock and
            # produced 500s (OperationalError: database is locked). Now we
            # schedule a fire-and-forget UPDATE on a fresh session so
            # telemetry never blocks a request. A missed bump is cheaper
            # than a rejected governed call.
            _schedule_last_used_bump(row.id, now)
            return row

    return None


def _schedule_last_used_bump(token_id: str, when: datetime) -> None:
    """Fire-and-forget background write of ``last_used_at``.

    Uses its own async session so we don't tangle with the caller's
    transaction, and swallows any DB error — this is pure telemetry.
    If a race drops one bump, the next request stamps it again.

    The double try/except is deliberate: the inner one catches
    SQLAlchemy / aiosqlite errors from the body (e.g. row gone, txn
    aborted), and the outer one catches errors raised by the context
    manager's ``__aexit__`` itself.

    **Disable hook for tests.** When ``STRYDA_DISABLE_LAST_USED_BUMP=1``
    is set, the bump is skipped. ``backend/tests/conftest.py`` sets this
    by default for every test so the fire-and-forget background task
    can't outlive the per-test in-memory engine — under aiosqlite's
    one-thread-per-connection model, a bump that lands after pytest
    starts tearing down the engine leaves the connection thread dead,
    which then poisons the teardown of subsequent tests in the same
    file as ``OperationalError: no active connection`` cascades.
    Production never sets this env var. The single test that asserts
    ``last_used_at`` actually got bumped (``test_resolve_token_happy_path``)
    locally un-sets the env var around the resolve call.
    """
    import asyncio
    import os

    if os.environ.get("STRYDA_DISABLE_LAST_USED_BUMP") == "1":
        return

    async def _bump() -> None:
        from database import async_session
        from models import MCPClientToken, PlatformConnection
        from sqlalchemy import update

        try:
            try:
                async with async_session() as s:
                    await s.execute(
                        update(MCPClientToken)
                        .where(MCPClientToken.id == token_id)
                        .values(last_used_at=when)
                    )
                    # Mirror onto the parent PlatformConnection so the MCP
                    # clients page's "last used" column reflects pipeline
                    # activity. Without this, last_sync_at stays NULL forever
                    # and the UI prints "never" no matter how many tool calls
                    # the agent has made.
                    await s.execute(
                        update(PlatformConnection)
                        .where(
                            PlatformConnection.id
                            == select(MCPClientToken.client_id)
                            .where(MCPClientToken.id == token_id)
                            .scalar_subquery()
                        )
                        .values(last_sync_at=when)
                    )
                    await s.commit()
            except Exception:  # noqa: BLE001 — telemetry, not security
                pass
        except Exception:  # noqa: BLE001 — context-manager exit raised
            pass

    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return
    loop.create_task(_bump())
