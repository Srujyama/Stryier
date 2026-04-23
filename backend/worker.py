"""Stryda worker — runs background loops outside the API process.

Why this exists
---------------
Phase 5 extracts the ``asyncio`` background loops that used to live in
``main.py`` so the API tier can scale horizontally without double-firing
ticks. Two things the worker owns today:

1. ``_escalation_expiry_loop`` — flip ``Escalation`` rows whose
   ``expires_at`` has passed to ``status='expired'`` so stale
   approvals don't sit pending forever.
2. ``_token_expiry_warning_loop`` — email users whose OAuth integration
   tokens are about to expire.

Leader election
---------------
A Postgres advisory lock (``pg_advisory_lock``) guarantees only one
worker replica is active at a time. On SQLite (dev) the lock is a
file-based exclusive flock — same contract, different primitive.
Workers that fail to acquire the lock sleep and retry; this is what
makes N=2 worker replicas safe without a leader election service.

Run with
--------
    python -m backend.worker

or in ECS / Fargate::

    command: ["python", "-m", "backend.worker"]
    environment: [{"name":"STRYDA_ROLE","value":"worker"}]

The API tier sets ``STRYDA_ROLE=api`` and does NOT start these loops.
"""

from __future__ import annotations

import asyncio
import logging
import os
import signal
from contextlib import suppress
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import text, update
from sqlalchemy.ext.asyncio import AsyncSession

# Initialise JSON logging before any module-level code logs anything.
from logging_config import configure_logging
configure_logging()

from config import DATABASE_URL, validate_config
from database import async_session, init_db
from models import Escalation


logger = logging.getLogger("stryda.worker")

# Lock identifiers. For Postgres the advisory lock takes a 64-bit int;
# picked as a fixed constant (stryda + worker). SQLite uses a lock file.
_POSTGRES_LOCK_ID = 0x53545259_444E_5731  # hex "STRY DNW1"
_SQLITE_LOCK_PATH = Path(os.getenv("STRYDA_WORKER_LOCK_PATH", "/tmp/stryda-worker.lock"))  # nosec B108 — path is overridable via env; /tmp is the container-appropriate default


# ── Leader election ─────────────────────────────────────────────────────────


async def _acquire_pg_lock(session: AsyncSession) -> bool:
    result = await session.execute(
        text("SELECT pg_try_advisory_lock(:key)"), {"key": _POSTGRES_LOCK_ID}
    )
    got = bool(result.scalar())
    if not got:
        # No need to hold the aborted transaction open.
        await session.rollback()
    return got


class _SqliteFileLock:
    """Dev-mode file lock. Not production-grade — only used when
    ``DATABASE_URL`` is SQLite, which is itself a dev-mode choice."""

    def __init__(self, path: Path):
        self.path = path
        self._fd: int | None = None

    def acquire(self) -> bool:
        import fcntl
        self.path.parent.mkdir(parents=True, exist_ok=True)
        fd = os.open(str(self.path), os.O_CREAT | os.O_RDWR, 0o600)
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            os.close(fd)
            return False
        self._fd = fd
        return True

    def release(self) -> None:
        if self._fd is not None:
            import fcntl
            with suppress(OSError):
                fcntl.flock(self._fd, fcntl.LOCK_UN)
            with suppress(OSError):
                os.close(self._fd)
            self._fd = None


# ── Background loops ────────────────────────────────────────────────────────


async def _escalation_expiry_loop() -> None:
    interval = int(os.getenv("STRYDA_ESCALATION_EXPIRY_INTERVAL_SECONDS", "60"))
    while True:
        try:
            now = datetime.now(timezone.utc)
            async with async_session() as db:
                result = await db.execute(
                    update(Escalation)
                    .where(
                        Escalation.status == "pending",
                        Escalation.expires_at.is_not(None),
                        Escalation.expires_at < now,
                    )
                    .values(status="expired", decided_at=now)
                    .returning(Escalation.id)
                )
                ids = [row[0] for row in result.all()]
                if ids:
                    await db.commit()
                    logger.info("Escalation expiry: marked %d expired", len(ids))
            await asyncio.sleep(interval)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Escalation expiry tick failed")
            await asyncio.sleep(10)


async def _token_expiry_warning_loop() -> None:
    interval = int(os.getenv("STRYDA_TOKEN_EXPIRY_INTERVAL_SECONDS", str(6 * 60 * 60)))
    # Stagger first run so a rolling deploy doesn't spam.
    await asyncio.sleep(60)
    while True:
        try:
            async with async_session() as db:
                from routes_integrations import check_and_notify_expiring_tokens
                summary = await check_and_notify_expiring_tokens(db)
            if summary and summary.get("sent"):
                logger.info("Token expiry warnings: %s", summary)
            await asyncio.sleep(interval)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Token expiry warning tick failed")
            await asyncio.sleep(600)


async def _compliance_export_sweep_loop() -> None:
    """Delete compliance audit exports older than EXPORT_RETENTION_DAYS.

    Runs once a day. The artifact directory holds potentially sensitive
    ledger data so a short retention window is part of the feature's
    GDPR story. A missed tick is fine — the next one catches the same
    rows, the sweeper is idempotent.
    """
    interval = int(os.getenv("STRYDA_EXPORT_SWEEP_INTERVAL_SECONDS", str(24 * 60 * 60)))
    # Stagger first run so a rolling deploy doesn't burst expensive disk IO.
    await asyncio.sleep(300)
    while True:
        try:
            async with async_session() as db:
                from compliance_export import sweep_expired_exports

                summary = await sweep_expired_exports(db)
            if summary and summary.get("deleted_rows"):
                logger.info("Compliance export sweep: %s", summary)
            await asyncio.sleep(interval)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Compliance export sweep failed")
            await asyncio.sleep(600)


async def _overage_billing_loop() -> None:
    """End-of-month usage-record sweep for metered tool-call overage.

    Policy (2026-04-23 ladder):
    * Starter includes 50K tool calls/mo; $2 / 10K over.
    * Governance includes 500K/mo; $1.50 / 10K over.
    * Compliance includes 5M/mo; $1 / 10K over.

    Every ``STRYDA_OVERAGE_SWEEP_INTERVAL_SECONDS`` (default 1h) the
    loop looks for users whose billing period ended but whose
    ``ToolCallUsageSnapshot`` for that period has no ``reported_at``.
    For each such user we count tool calls in the period, compute
    overage units (``max(0, total - included) // 10_000``), and post
    a usage record against their metered subscription item using a
    stable idempotency key so a retried sweep doesn't double-bill.

    Running every hour (rather than once a month) means a missed
    month-end tick doesn't strand a user's usage record. Each call is
    gated on ``reported_at is NULL`` so already-reported periods are a
    no-op.
    """
    interval = int(os.getenv("STRYDA_OVERAGE_SWEEP_INTERVAL_SECONDS", str(60 * 60)))
    # Stagger first run so rolling deploys don't burst Stripe API calls.
    await asyncio.sleep(120)
    while True:
        try:
            async with async_session() as db:
                from billing_overage import sweep_overage_once

                summary = await sweep_overage_once(db)
            if summary and summary.get("reported"):
                logger.info("Overage sweep: %s", summary)
            await asyncio.sleep(interval)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Overage billing sweep failed")
            await asyncio.sleep(600)


async def _audit_retry_drain_loop() -> None:
    """Periodically drain the audit retry queue.

    ``mcp.audit`` appends rows to a bounded file-backed queue when DB
    writes fail. This loop replays them via the same entrypoint
    ``backend/scripts/reconcile_audit.py`` uses manually.
    """
    interval = int(os.getenv("STRYDA_AUDIT_DRAIN_INTERVAL_SECONDS", "120"))
    while True:
        try:
            try:
                from scripts.reconcile_audit import drain_once
            except Exception:
                drain_once = None  # type: ignore[assignment]
            if drain_once is not None:
                drained = await drain_once()
                if drained:
                    logger.info("Audit retry drain: %d rows replayed", drained)
            await asyncio.sleep(interval)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Audit retry drain failed")
            await asyncio.sleep(60)


# ── Orchestrator ────────────────────────────────────────────────────────────


async def _wait_for_lock() -> object:
    """Block until we hold the leader lock. Returns the lock handle."""
    if DATABASE_URL.startswith("sqlite"):
        lock = _SqliteFileLock(_SQLITE_LOCK_PATH)
        while not lock.acquire():
            logger.info("Another worker holds the file lock — sleeping")
            await asyncio.sleep(15)
        logger.info("Acquired SQLite file lock at %s", _SQLITE_LOCK_PATH)
        return lock

    # Postgres advisory lock — a single long-lived session holds it for
    # the worker's lifetime. When this session closes the lock releases.
    session = async_session()
    while True:
        got = await _acquire_pg_lock(session)
        if got:
            logger.info("Acquired Postgres advisory lock %s", hex(_POSTGRES_LOCK_ID))
            return session
        await asyncio.sleep(15)


async def _release_lock(handle: object) -> None:
    if isinstance(handle, _SqliteFileLock):
        handle.release()
        return
    # Postgres session holder
    with suppress(Exception):
        await handle.close()  # type: ignore[attr-defined]


async def main() -> None:
    validate_config()
    await init_db()

    # Register an MCP-pipeline invariant check even on the worker so that
    # tool schema drift fails fast in both tiers.
    import mcp.tools  # noqa: F401 — registration side-effect
    from mcp.pipeline import assert_tool_schemas_locked_down
    from mcp.attestation_keys import require_attestation_key
    assert_tool_schemas_locked_down()
    require_attestation_key()

    lock = await _wait_for_lock()
    loops = [
        asyncio.create_task(_escalation_expiry_loop(), name="escalation-expiry"),
        asyncio.create_task(_token_expiry_warning_loop(), name="token-expiry"),
        asyncio.create_task(_audit_retry_drain_loop(), name="audit-drain"),
        asyncio.create_task(
            _compliance_export_sweep_loop(), name="compliance-export-sweep"
        ),
        asyncio.create_task(_overage_billing_loop(), name="overage-billing"),
    ]
    logger.info("Worker started: %d loops", len(loops))

    stop_event = asyncio.Event()

    def _request_stop(*_args) -> None:
        logger.info("Shutdown signal received")
        stop_event.set()

    loop = asyncio.get_running_loop()
    for sig_name in ("SIGINT", "SIGTERM"):
        with suppress(NotImplementedError):  # Windows / restricted envs
            loop.add_signal_handler(getattr(signal, sig_name), _request_stop)

    try:
        await stop_event.wait()
    finally:
        for t in loops:
            t.cancel()
        for t in loops:
            with suppress(asyncio.CancelledError):
                await t
        await _release_lock(lock)
        logger.info("Worker stopped cleanly")


if __name__ == "__main__":
    asyncio.run(main())
