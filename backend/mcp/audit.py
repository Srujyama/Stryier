"""Structured audit logging for MCP tool calls.

Every call — authorized, escalated, denied, or errored — emits one AuditLog
row with a consistent shape so analytics, exports, and the ``/audit`` UI can
render them uniformly. This is orthogonal to the governance engine's own
``AccountabilityLedger`` write: that captures *policy* decisions, while this
captures the *tool call* lifecycle end-to-end (input → decision → outcome →
latency).

[SESSION-2] Durability contract
-------------------------------
The audit write uses its *own* ``AsyncSession`` rather than the request's
session so a caller rollback never erases the audit row. If the dedicated
session's commit fails (DB down, disk full, WAL checkpoint error…), the
payload is appended to a bounded JSONL retry queue at
``backend/data/audit_retry.jsonl`` and the failure is NEVER propagated to
the caller. The reconciliation script at ``backend/scripts/reconcile_audit.py``
replays the queue idempotently on row id.
"""

from __future__ import annotations

import asyncio
import json
import logging
import os
import threading
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Optional

from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)


def _new_retry_id() -> str:
    return f"audit-retry-{uuid.uuid4().hex}"


# ── Retry queue (bounded, file-backed) ────────────────────────────────

_BACKEND_DIR = Path(__file__).resolve().parent.parent
RETRY_QUEUE_PATH = Path(
    os.environ.get("MCP_AUDIT_RETRY_PATH") or (_BACKEND_DIR / "data" / "audit_retry.jsonl")
)

# Cap the retry queue so a persistent DB outage can't fill the disk. When the
# cap is hit, the oldest entries are dropped and a single WARNING is logged.
_RETRY_QUEUE_MAX_BYTES = int(os.environ.get("MCP_AUDIT_RETRY_MAX_BYTES", str(50 * 1024 * 1024)))
_RETRY_QUEUE_LOCK = threading.Lock()


def _ensure_retry_dir() -> None:
    RETRY_QUEUE_PATH.parent.mkdir(parents=True, exist_ok=True)


def _append_retry(payload: dict) -> None:
    """Append one envelope to the retry queue, dropping oldest on overflow."""
    _ensure_retry_dir()
    line = json.dumps(payload, sort_keys=True, default=str) + "\n"
    with _RETRY_QUEUE_LOCK:
        try:
            RETRY_QUEUE_PATH.touch(exist_ok=True)
            size = RETRY_QUEUE_PATH.stat().st_size
            if size + len(line.encode("utf-8")) > _RETRY_QUEUE_MAX_BYTES:
                # Drop the oldest half of the file to keep the newest entries.
                try:
                    with RETRY_QUEUE_PATH.open("rb") as fh:
                        data = fh.read()
                    # Split on newline boundaries so we never truncate mid-record.
                    lines = data.splitlines(keepends=True)
                    keep_from = len(lines) // 2
                    with RETRY_QUEUE_PATH.open("wb") as fh:
                        fh.writelines(lines[keep_from:])
                    logger.warning(
                        "MCP audit retry queue truncated: dropped %d oldest entries at %s",
                        keep_from, RETRY_QUEUE_PATH,
                    )
                except Exception as e:  # noqa: BLE001
                    logger.error("Failed to truncate retry queue: %s", e)
            with RETRY_QUEUE_PATH.open("a") as fh:
                fh.write(line)
        except Exception as e:  # noqa: BLE001 — audit persistence is best-effort
            logger.error("Failed to append MCP audit retry payload: %s", e)


def retry_queue_depth() -> int:
    """Return the number of pending envelopes in the retry queue.

    Zero when the queue file doesn't exist (fresh deploy / healthy
    system). Used by the Prometheus gauge exported at ``/metrics`` and
    the admin endpoint at ``/api/admin/audit-queue``.
    """
    try:
        with _RETRY_QUEUE_LOCK:
            if not RETRY_QUEUE_PATH.exists():
                return 0
            with RETRY_QUEUE_PATH.open("rb") as fh:
                return sum(1 for _ in fh)
    except Exception:  # noqa: BLE001 — best-effort observability
        return -1


def retry_queue_bytes() -> int:
    """Return the on-disk size of the retry queue in bytes."""
    try:
        with _RETRY_QUEUE_LOCK:
            if not RETRY_QUEUE_PATH.exists():
                return 0
            return RETRY_QUEUE_PATH.stat().st_size
    except Exception:  # noqa: BLE001
        return -1


# ── Public API ───────────────────────────────────────────────────────


@dataclass
class ToolCallRecord:
    user_id: str
    client_id: str              # which MCP client (e.g. Claude Desktop bearer) made the call
    tool_name: str
    input: dict
    decision: str               # "authorized" | "escalated" | "denied"
    outcome: str                # "success" | "error" | "escalated"
    latency_ms: int
    error: Optional[str] = None
    provider_ref: str = ""
    cost_usd: float = 0.0
    extra: dict = field(default_factory=dict)


def _build_details(rec: ToolCallRecord) -> dict[str, Any]:
    details: dict[str, Any] = {
        "client_id": rec.client_id,
        "tool": rec.tool_name,
        "input": rec.input,
        "decision": rec.decision,
        "outcome": rec.outcome,
        "latency_ms": rec.latency_ms,
        "cost_usd": rec.cost_usd,
        "provider_ref": rec.provider_ref,
    }
    if rec.error:
        details["error"] = rec.error[:1000]
    if rec.extra:
        for k, v in rec.extra.items():
            details.setdefault(k, v)
    return details


async def _write_with_dedicated_session(rec: ToolCallRecord, details: dict) -> bool:
    """Write the audit row through a brand-new AsyncSession.

    Importing here (inside the function) keeps the module importable even
    before the database has been initialized and avoids a circular import
    with ``mcp_server`` on module load.
    """
    try:
        from database import async_session
        from routes_audit import log_audit

        async with async_session() as session:
            try:
                await log_audit(
                    db=session,
                    user_id=rec.user_id,
                    action=f"mcp_tool_call:{rec.decision}",
                    resource_type="mcp_tool",
                    resource_id=rec.tool_name,
                    resource_name=rec.tool_name,
                    details=details,
                )
                await session.commit()
                return True
            except Exception:
                await session.rollback()
                raise
    except Exception as e:  # noqa: BLE001
        logger.warning("MCP audit dedicated-session write failed for %s: %s", rec.tool_name, e)
        return False


async def record(db: AsyncSession | None, rec: ToolCallRecord) -> None:
    """Persist a tool-call audit entry. Never raises, never propagates DB
    failures back to the caller.

    The ``db`` argument is kept for signature compatibility with callers that
    were passing the request session, but is intentionally ignored so a
    caller-side rollback cannot erase the audit row.

    Use this on the **failure paths** (denied, escalated, budget exceeded,
    adapter error, generic exception). On those paths the response is
    already ``ok=false`` or an exception, so the dedicated-session
    "audit-survives-rollback" property is what we want.

    For the **success path**, use :func:`record_atomic` instead — it
    writes on the caller's transaction so the audit row is part of the
    same commit as idempotency state and the attestation persistence.
    Without that, the success path can return ``ok=true`` while the
    AuditLog row is still queued on disk (PLAN #5 — the audit gap the
    2026-04-25 forensics flagged).
    """
    details = _build_details(rec)
    try:
        written = await _write_with_dedicated_session(rec, details)
    except Exception as e:  # noqa: BLE001 — belt-and-braces
        logger.warning("MCP audit dedicated-session raised for %s: %s", rec.tool_name, e)
        written = False

    if not written:
        # Fall back to the retry queue so the reconciliation script can
        # replay later. The envelope mirrors the shape log_audit would have
        # inserted so reconcile_audit.py can reconstruct the row exactly.
        # A stable retry_id is embedded in details so the reconciliation
        # script can dedup against rows that were already replayed.
        retry_id = _new_retry_id()
        details_with_marker = dict(details)
        details_with_marker["_retry_id"] = retry_id
        envelope = {
            "retry_id": retry_id,
            "queued_at": datetime.now(timezone.utc).isoformat(),
            "user_id": rec.user_id,
            "action": f"mcp_tool_call:{rec.decision}",
            "resource_type": "mcp_tool",
            "resource_id": rec.tool_name,
            "resource_name": rec.tool_name,
            "details": details_with_marker,
            "ip_address": "",
            "user_agent": "",
        }
        try:
            _append_retry(envelope)
        except Exception as e:  # noqa: BLE001 — last-resort guard
            logger.error("MCP audit retry-queue write failed for %s: %s", rec.tool_name, e)

    # Always emit a structured log line even if the DB write failed so there
    # is still a trail in CloudWatch / the in-memory log buffer.
    logger.info(
        "mcp_tool_call tool=%s user=%s client=%s decision=%s outcome=%s latency_ms=%d cost=%.4f",
        rec.tool_name, rec.user_id, rec.client_id, rec.decision,
        rec.outcome, rec.latency_ms, rec.cost_usd,
    )


# ── Atomic write (PLAN #5 — success-path audit must commit with the rest) ──


class AuditAtomicWriteError(RuntimeError):
    """Raised by :func:`record_atomic` when the audit row cannot be
    persisted in the caller's transaction. Caller MUST treat this as a
    request-level failure (return ``ok=false`` to the client and let the
    transaction roll back) — that's the entire point of the atomic
    write: ``ok=true`` must imply the audit row is durable.

    The dedicated-session retry queue is NOT used as a fallback here.
    Falling back to the queue would defeat atomicity: the client would
    see ``ok=true`` while the audit row sits in a JSONL file on disk,
    which is exactly the gap PLAN #5 closes.
    """


async def record_atomic(db: AsyncSession, rec: ToolCallRecord) -> None:
    """Write the audit row on the caller's session.

    The caller controls the commit boundary; we just stage the row.
    A staged row that the caller subsequently rolls back is gone — that
    is the trade. The dedicated-session retry queue (used by
    :func:`record`) is intentionally bypassed here because falling back
    to it would re-introduce the partial-commit risk this function
    exists to eliminate.

    Use this on the success path (where the response is ``ok=true`` and
    the contract is "audit row exists by the time the client sees this
    response"). For failure paths use :func:`record`.

    Raises :class:`AuditAtomicWriteError` on any failure. The caller must
    catch it, return ``ok=false`` with a recoverable status, and let the
    enclosing transaction roll back.
    """
    details = _build_details(rec)
    try:
        from routes_audit import log_audit

        await log_audit(
            db=db,
            user_id=rec.user_id,
            action=f"mcp_tool_call:{rec.decision}",
            resource_type="mcp_tool",
            resource_id=rec.tool_name,
            resource_name=rec.tool_name,
            details=details,
        )
    except Exception as exc:  # noqa: BLE001
        logger.error(
            "atomic audit write failed for tool=%s user=%s: %s",
            rec.tool_name, rec.user_id, exc,
        )
        raise AuditAtomicWriteError(
            f"audit_atomic_write_failed: {exc}"
        ) from exc

    # Structured log line stays consistent with record() so analytics
    # downstream don't have to differentiate the two modes.
    logger.info(
        "mcp_tool_call tool=%s user=%s client=%s decision=%s outcome=%s latency_ms=%d cost=%.4f atomic=1",
        rec.tool_name, rec.user_id, rec.client_id, rec.decision,
        rec.outcome, rec.latency_ms, rec.cost_usd,
    )
