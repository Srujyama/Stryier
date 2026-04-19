"""[SESSION-2] Durability tests for the MCP audit write path.

Covers:
  - The dedicated AsyncSession path persists even if the *caller's* request
    session is rolled back after the audit write.
  - A DB-level failure in the dedicated session falls back to the retry
    queue at backend/data/audit_retry.jsonl and never raises.
  - The reconciliation script replays queued entries idempotently.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from unittest.mock import patch

import pytest
import pytest_asyncio
from sqlalchemy import select

from models import AuditLog, User, new_id


# ── Fixtures ─────────────────────────────────────────────────────────


@pytest_asyncio.fixture
async def seeded_user(db_session):
    u = User(
        id=new_id(),
        email="audit@test.local",
        hashed_password="x" * 16,
        name="Audit Test",
        plan="free",
    )
    db_session.add(u)
    await db_session.flush()
    await db_session.commit()
    return u


@pytest.fixture
def tmp_retry_queue(tmp_path, monkeypatch):
    """Point the audit module's retry queue at a throwaway file.

    We rewrite the module-level ``RETRY_QUEUE_PATH`` constant because
    ``_append_retry`` reads it at call time — not from the environment.
    """
    path = tmp_path / "audit_retry.jsonl"
    from mcp import audit as audit_mod

    monkeypatch.setattr(audit_mod, "RETRY_QUEUE_PATH", path, raising=True)
    return path


# ── Dedicated-session persistence ────────────────────────────────────


@pytest.mark.asyncio
async def test_record_persists_via_dedicated_session(seeded_user, db_session, monkeypatch):
    """The audit write uses its own session, so rolling back the caller's
    request session must NOT erase the audit row.
    """
    from mcp import audit as audit_mod
    from database import async_session as real_async_session

    # Point the dedicated-session factory at the same in-memory DB used by
    # db_session so both see each other's rows. The db_session fixture
    # already binds to an in-memory engine; we re-bind async_session to it.
    engine = db_session.bind
    from sqlalchemy.ext.asyncio import async_sessionmaker, AsyncSession
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    # Patch the database.async_session symbol the audit module reaches for.
    import database
    monkeypatch.setattr(database, "async_session", factory, raising=True)

    rec = audit_mod.ToolCallRecord(
        user_id=seeded_user.id,
        client_id="client-dedicated",
        tool_name="workflow.run_action",
        input={"arg": 1},
        decision="authorized",
        outcome="success",
        latency_ms=42,
    )
    await audit_mod.record(db_session, rec)

    # Now the caller rolls back — this is exactly what an exception in the
    # request handler would do. The audit row must still be in place.
    await db_session.rollback()

    # Re-query via a fresh session because db_session is poisoned post-rollback.
    async with factory() as check:
        result = await check.execute(
            select(AuditLog).where(AuditLog.user_id == seeded_user.id)
        )
        rows = result.scalars().all()
    assert len(rows) == 1, "audit row must survive caller rollback"
    assert rows[0].action == "mcp_tool_call:authorized"
    assert rows[0].resource_id == "workflow.run_action"


# ── Retry-queue fallback ─────────────────────────────────────────────


@pytest.mark.asyncio
async def test_record_queues_envelope_on_dedicated_session_failure(
    seeded_user, tmp_retry_queue, monkeypatch
):
    """If the dedicated session can't commit, the payload lands in the
    JSONL retry queue and ``record`` still returns normally.
    """
    from mcp import audit as audit_mod

    async def _boom(rec, details):
        return False  # simulate every dedicated-session attempt failing

    monkeypatch.setattr(audit_mod, "_write_with_dedicated_session", _boom, raising=True)

    rec = audit_mod.ToolCallRecord(
        user_id=seeded_user.id,
        client_id="client-queue",
        tool_name="payments.refund",
        input={"amount": 1000, "card_number": "4242424242424242"},
        decision="authorized",
        outcome="success",
        latency_ms=13,
    )

    # MUST NOT raise.
    await audit_mod.record(None, rec)

    assert tmp_retry_queue.exists(), "retry queue file should be created"
    lines = [
        json.loads(line) for line in tmp_retry_queue.read_text().splitlines() if line.strip()
    ]
    assert len(lines) == 1
    envelope = lines[0]
    assert envelope["user_id"] == seeded_user.id
    assert envelope["action"] == "mcp_tool_call:authorized"
    assert envelope["resource_id"] == "payments.refund"
    assert envelope["retry_id"].startswith("audit-retry-")
    assert envelope["details"]["_retry_id"] == envelope["retry_id"]


@pytest.mark.asyncio
async def test_record_does_not_propagate_even_if_both_paths_raise(
    seeded_user, tmp_retry_queue, monkeypatch
):
    """Even a filesystem error on the retry queue is swallowed — audit
    failures must NEVER bubble into the request path.
    """
    from mcp import audit as audit_mod

    async def _boom(rec, details):
        raise RuntimeError("DB unavailable")

    def _explode(payload):
        raise OSError("disk full")

    monkeypatch.setattr(audit_mod, "_write_with_dedicated_session", _boom, raising=True)
    monkeypatch.setattr(audit_mod, "_append_retry", _explode, raising=True)

    rec = audit_mod.ToolCallRecord(
        user_id=seeded_user.id,
        client_id="client-total-outage",
        tool_name="payments.refund",
        input={},
        decision="denied",
        outcome="error",
        latency_ms=1,
    )

    # Must return cleanly — the caller's request must not see this failure.
    await audit_mod.record(None, rec)


# ── Reconciliation idempotence ──────────────────────────────────────


@pytest.mark.asyncio
async def test_reconcile_replays_and_is_idempotent(
    seeded_user, tmp_retry_queue, db_session, monkeypatch
):
    """Reconciliation replays queued entries; a second run dedups them."""
    from mcp import audit as audit_mod
    from scripts import reconcile_audit
    from sqlalchemy.ext.asyncio import async_sessionmaker, AsyncSession

    # Point the dedicated session factory at the in-memory DB.
    engine = db_session.bind
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    import database
    monkeypatch.setattr(database, "async_session", factory, raising=True)
    monkeypatch.setattr(reconcile_audit, "async_session", factory, raising=True)

    # Seed the retry queue by running record() with a forced failure.
    async def _boom(rec, details):
        return False

    monkeypatch.setattr(audit_mod, "_write_with_dedicated_session", _boom, raising=True)

    rec = audit_mod.ToolCallRecord(
        user_id=seeded_user.id,
        client_id="client-replay",
        tool_name="comms.send",
        input={"to": "dest@example.com"},
        decision="authorized",
        outcome="success",
        latency_ms=7,
    )
    await audit_mod.record(None, rec)
    queued_lines = tmp_retry_queue.read_text().splitlines()
    assert len(queued_lines) == 1

    # First reconcile — replays the row.
    summary = await reconcile_audit.reconcile(tmp_retry_queue)
    assert summary["replayed"] == 1
    assert summary["deduped"] == 0
    assert summary["failed"] == 0
    # Queue should be drained (only failures stay).
    assert tmp_retry_queue.read_text().strip() == ""

    # Put the same envelope back and reconcile again — should dedup.
    tmp_retry_queue.write_text(queued_lines[0] + "\n")
    summary2 = await reconcile_audit.reconcile(tmp_retry_queue)
    assert summary2["replayed"] == 0
    assert summary2["deduped"] == 1

    # Verify exactly one row exists, independent of the number of replays.
    async with factory() as check:
        result = await check.execute(
            select(AuditLog).where(
                AuditLog.user_id == seeded_user.id,
                AuditLog.resource_id == "comms.send",
            )
        )
        rows = result.scalars().all()
    assert len(rows) == 1
