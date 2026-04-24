"""SQLAlchemy async engine + Alembic-driven schema management.

The async engine is shared by the API tier and the worker tier (Phase 5).
Alembic owns schema evolution; the hand-rolled ``ALTER TABLE ADD COLUMN``
block that used to live here is gone. All future schema changes go in
``backend/alembic/versions/``.
"""
from __future__ import annotations

import logging
import os
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase

from config import DATABASE_URL

logger = logging.getLogger(__name__)

# Ensure the database directory exists (important for volume mounts)
if "sqlite" in DATABASE_URL:
    _db_path = DATABASE_URL.split("///", 1)[-1]
    _db_dir = os.path.dirname(os.path.abspath(_db_path))
    Path(_db_dir).mkdir(parents=True, exist_ok=True)
    logger.info(f"SQLite database path: {os.path.abspath(_db_path)}")

_is_sqlite = "sqlite" in DATABASE_URL

# Pool sizing:
#  - SQLite can't share a real pool across async tasks, so NullPool keeps
#    connections cheap without the pool warnings every new session would
#    otherwise emit.
#  - Postgres/MySQL get a proper pool with pre_ping to evict stale connections
#    after the DB bounces (ECS deploy, Fly restart, RDS failover).
_pool_kwargs: dict = {}
if _is_sqlite:
    from sqlalchemy.pool import NullPool
    _pool_kwargs["poolclass"] = NullPool
else:
    _pool_kwargs.update(
        pool_size=int(os.getenv("DB_POOL_SIZE", "10")),
        max_overflow=int(os.getenv("DB_POOL_MAX_OVERFLOW", "20")),
        pool_pre_ping=True,
        pool_recycle=int(os.getenv("DB_POOL_RECYCLE_SECONDS", "1800")),
    )

engine = create_async_engine(
    DATABASE_URL,
    echo=False,
    connect_args={"check_same_thread": False} if _is_sqlite else {},
    **_pool_kwargs,
)

# Enable foreign key enforcement on every SQLite connection
if _is_sqlite:
    from sqlalchemy import event as sa_event

    @sa_event.listens_for(engine.sync_engine, "connect")
    def _set_sqlite_pragma(dbapi_conn, connection_record):  # pragma: no cover
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with async_session() as session:
        yield session


async def _run_alembic_upgrade(fresh: bool) -> None:
    """Apply all pending Alembic migrations to the live database.

    On a ``fresh`` DB (no ``alembic_version`` row present at the moment
    ``init_db`` started) we STAMP to head instead of upgrading. Rationale:
    ``Base.metadata.create_all`` above already produced the latest schema
    from ``models.py``, so re-running each historical migration would
    re-add columns that now exist and crash the boot on a "duplicate
    column" error. Stamp-to-head is the canonical Alembic pattern for
    "the schema is already correct, just record that fact."

    On an existing DB (alembic_version row present) we run ``upgrade head``
    as normal — that's the path for incremental deploys where the prior
    release was running and a new migration needs to land.

    Because our ``alembic/env.py`` spins up its own asyncio loop (Alembic
    command entrypoints are sync but our engine is async), we offload the
    whole operation onto a worker thread.
    """
    import asyncio as _asyncio

    def _do_upgrade() -> None:
        from alembic import command
        from alembic.config import Config

        config_path = Path(__file__).resolve().parent / "alembic.ini"
        cfg = Config(str(config_path))
        cfg.set_main_option("script_location", str(config_path.parent / "alembic"))
        cfg.set_main_option("sqlalchemy.url", DATABASE_URL)
        if fresh:
            command.stamp(cfg, "head")
        else:
            command.upgrade(cfg, "head")

    await _asyncio.to_thread(_do_upgrade)
    logger.info("Alembic %s head: OK", "stamp" if fresh else "upgrade")


async def init_db() -> None:
    """Bring the database up to the current schema on boot.

    Two responsibilities:

    1. Build the full schema via ``Base.metadata.create_all`` on a
       brand-new DB (fresh SQLite file, fresh Postgres). Idempotent —
       tables that already exist are skipped.
    2. Hand off to Alembic for any schema deltas. We always run
       ``upgrade head`` so newly-added migrations land on boot. The
       ``create_all`` step in step 1 already handled greenfield schema,
       so the migrations we ship are forward-only evolutions.

    All future column adds MUST go through a migration under
    ``backend/alembic/versions/`` — never touch this function to sneak
    in a hand-rolled ALTER TABLE.
    """
    # Detect fresh DB BEFORE create_all runs (alembic_version doesn't
    # exist yet on a fresh DB, and Alembic only inserts a row when
    # upgrade/stamp runs). If the table exists with a row, the DB was
    # already initialized by a prior boot.
    async with engine.connect() as conn:
        try:
            ver_row = (
                await conn.execute(text("SELECT version_num FROM alembic_version LIMIT 1"))
            ).first()
            fresh_db = ver_row is None
        except Exception:
            fresh_db = True

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        if _is_sqlite:
            await conn.execute(text("PRAGMA journal_mode=WAL"))
            await conn.execute(text("PRAGMA synchronous=NORMAL"))
            await conn.execute(text("PRAGMA cache_size=-8000"))
            logger.info("SQLite WAL mode enabled")

    # Alembic runs OUTSIDE the transaction above because the tool manages
    # its own transactional boundaries. On a fresh DB we stamp-to-head
    # (schema was just produced by create_all); on an existing DB we run
    # normal upgrades for any forward-only deltas.
    try:
        await _run_alembic_upgrade(fresh=fresh_db)
    except Exception as e:
        logger.error("Alembic init failed: %s", e, exc_info=True)
        raise

    # ── AccountabilityLedger hash-chain back-fill ──
    # Walk each user's rows in (created_at, id) order and recompute the
    # canonical chain hash (see backend/ledger_verify.py). Idempotent —
    # rows that already carry the expected previous_hash + integrity_hash
    # are left untouched.
    try:
        from ledger_verify import backfill_all_chains
        async with async_session() as session:
            summary = await backfill_all_chains(session)
            if summary["rows_updated"]:
                await session.commit()
                logger.info(
                    "Ledger chain back-fill: %d user(s), %d row(s) updated of %d scanned",
                    summary["users"], summary["rows_updated"], summary["rows_scanned"],
                )
            else:
                logger.info(
                    "Ledger chain back-fill: %d user(s), %d row(s) scanned, nothing to update",
                    summary["users"], summary["rows_scanned"],
                )
    except Exception as e:
        logger.warning(f"Ledger chain back-fill skipped: {e}")
