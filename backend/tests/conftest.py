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

    await engine.dispose()
