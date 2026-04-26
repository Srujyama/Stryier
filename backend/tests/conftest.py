"""Shared pytest fixtures for backend unit tests.

Every test runs against an in-memory SQLite database so the suite is fully
self-contained — no Firebase token, no deployed API, no network.
"""

from __future__ import annotations

import asyncio
import os
import sys
from pathlib import Path

import pytest
import pytest_asyncio

# Make the backend package importable without `pip install -e .`
_BACKEND = Path(__file__).resolve().parent.parent
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

# Force SQLite in-memory before any backend module resolves DATABASE_URL.
os.environ.setdefault("DATABASE_URL", "sqlite+aiosqlite:///:memory:")

# Disable mcp_auth.resolve_token's fire-and-forget last_used_at bump
# globally for tests. The bump's own async session can outlive the
# per-test in-memory engine, and under aiosqlite's one-thread-per-
# connection model a stranded bump kills the connection thread —
# which then poisons subsequent tests' teardown as
# ``OperationalError: no active connection`` cascades. Tests that
# specifically need to verify the bump (test_resolve_token_happy_path)
# locally un-set this env var around the call.
os.environ.setdefault("STRYDA_DISABLE_LAST_USED_BUMP", "1")


@pytest.fixture(scope="session")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest_asyncio.fixture
async def db_session(monkeypatch):
    """Brand-new SQLite session + schema per test.

    [SESSION-2] Also rebinds ``database.async_session`` to the same engine so
    code paths that open their *own* session (e.g. ``mcp.audit.record``
    using a dedicated session for durability) see the same rows as the
    ``db_session`` argument handed to tests.
    """
    from sqlalchemy.ext.asyncio import create_async_engine, async_sessionmaker, AsyncSession
    from sqlalchemy.pool import StaticPool

    engine = create_async_engine(
        "sqlite+aiosqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    from database import Base
    # Importing models populates Base.metadata with every table
    import models  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_maker = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    # Redirect the module-level async_session factory so dedicated-session
    # writers (mcp/audit.py) land rows in the same per-test DB.
    import database
    monkeypatch.setattr(database, "async_session", session_maker, raising=True)

    async with session_maker() as session:
        yield session

    # Drain any fire-and-forget background tasks that the test scheduled
    # (e.g. ``mcp_auth._schedule_last_used_bump``). Without this, those
    # tasks race the ``engine.dispose()`` below — on slower local
    # teardown they finish before disposal and the test passes; on
    # CodeBuild's faster teardown they hit a closed connection during
    # their own session's ``__aexit__`` and surface as cascading
    # "ERROR at teardown" lines on subsequent tests in the same file
    # that share the engine setup. Waiting one event-loop turn lets
    # any started task complete its commit before we tear down.
    import asyncio
    pending = [
        t for t in asyncio.all_tasks(asyncio.get_event_loop())
        if not t.done() and t is not asyncio.current_task()
    ]
    if pending:
        try:
            await asyncio.wait(pending, timeout=2.0)
        except Exception:  # noqa: BLE001 — teardown best-effort
            pass

    await engine.dispose()


# ── [SESSION-6: test-harness-obs-scaffold] ─────────────────────────────
# Harness fixtures exposed as pytest fixtures so any session's tests can
# request them by name without importing from backend.tests.harness.
# Keeping the wiring in conftest.py means pytest's auto-discovery picks
# them up in every test file automatically.


@pytest.fixture
def fake_adapter():
    """A FakeAdapter instance fresh per test — see tests/harness/fixtures.py."""
    from tests.harness.fixtures import fake_adapter as _make

    return _make()


@pytest.fixture
def failing_adapter():
    """A FailingAdapter that raises on every call by default."""
    from tests.harness.fixtures import failing_adapter as _make

    return _make()


@pytest.fixture
def slow_adapter():
    """A SlowAdapter with a fast 10ms default so suites stay snappy."""
    from tests.harness.fixtures import slow_adapter as _make

    return _make(delay_seconds=0.01)


@pytest_asyncio.fixture
async def harness_user(db_session):
    """An enterprise-plan user committed to db_session; used by S1–S5."""
    from tests.harness.fixtures import make_user

    return await make_user(db_session)


@pytest_asyncio.fixture
async def harness_mcp_client(db_session, harness_user):
    """(MCPClientStub, plaintext_token) for the default harness_user."""
    from tests.harness.fixtures import make_mcp_client_with_token

    return await make_mcp_client_with_token(db_session, harness_user)


@pytest.fixture
def adversarial():
    """Handy namespace alias so tests read ``adversarial.SSRF_URLS``."""
    from tests.harness import adversarial as _adv

    return _adv


@pytest.fixture
def failure_injection():
    """Namespace alias for the failure-injection context managers."""
    from tests.harness import failure_injection as _fi

    return _fi
# ── [/SESSION-6] ───────────────────────────────────────────────────────
