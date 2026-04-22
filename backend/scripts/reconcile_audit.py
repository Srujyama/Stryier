"""Replay the MCP audit retry queue into the AuditLog table.

Usage:
    python -m backend.scripts.reconcile_audit [--dry-run] [--path PATH]

Idempotency is provided by a ``_retry_id`` marker embedded in each envelope's
``details`` dict when the retry queue was written. On replay we check whether
a row already carries the marker in its ``details`` JSON — if so, the entry
is skipped. Successfully-replayed entries are stripped from the queue file
in-place; failures stay in the file for the next pass.

Safe to run repeatedly. Intended to be invoked from a cron or after the DB
comes back up.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import os
import sys
from pathlib import Path

# Allow running as ``python -m backend.scripts.reconcile_audit`` or directly.
_BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession

from database import async_session
from models import AuditLog
from mcp.audit import RETRY_QUEUE_PATH, _RETRY_QUEUE_LOCK

logger = logging.getLogger("reconcile_audit")


async def _already_replayed_portable(db: AsyncSession, retry_id: str) -> bool:
    """Portable existence check — compares the serialized ``details`` JSON
    to a substring that contains the marker. Works on SQLite and Postgres
    without json1/JSONB extensions enabled.
    """
    if not retry_id:
        return False
    from sqlalchemy import cast, String, literal

    like = f'%"_retry_id": "{retry_id}"%'
    q = select(func.count()).select_from(AuditLog).where(
        cast(AuditLog.details, String).like(literal(like))
    )
    result = await db.execute(q)
    return (result.scalar() or 0) > 0


async def _insert_entry(db: AsyncSession, envelope: dict) -> None:
    """Insert one AuditLog row from a retry envelope.

    We bypass ``log_audit`` here because that helper recomputes an HMAC hash
    from the *current* created_at, which would produce a different hash each
    replay. Instead, we reconstruct the row directly and let the existing
    default for ``created_at`` stamp the replay time — the ``_retry_id``
    marker in ``details`` provides the idempotence guarantee.
    """
    entry = AuditLog(
        user_id=envelope["user_id"],
        action=envelope["action"],
        resource_type=envelope["resource_type"],
        resource_id=envelope.get("resource_id", ""),
        resource_name=envelope.get("resource_name", ""),
        details=envelope.get("details", {}) or {},
        ip_address=envelope.get("ip_address", ""),
        user_agent=envelope.get("user_agent", ""),
    )
    db.add(entry)
    await db.flush()


async def reconcile(path: Path, *, dry_run: bool = False) -> dict:
    """Replay every envelope in ``path``. Returns a summary dict.

    Safe to call concurrently with audit writes — holds the same lock as
    ``mcp.audit._append_retry`` while reading/truncating the file.
    """
    if not path.exists():
        return {"path": str(path), "queued": 0, "replayed": 0, "deduped": 0, "failed": 0}

    with _RETRY_QUEUE_LOCK:
        with path.open("r") as fh:
            raw_lines = fh.readlines()

    envelopes: list[tuple[int, dict]] = []
    malformed = 0
    for idx, line in enumerate(raw_lines):
        line = line.strip()
        if not line:
            continue
        try:
            envelopes.append((idx, json.loads(line)))
        except Exception:
            malformed += 1

    replayed = 0
    deduped = 0
    failed = 0
    keep_indices: set[int] = set()

    async with async_session() as db:
        for idx, envelope in envelopes:
            retry_id = envelope.get("retry_id") or (envelope.get("details") or {}).get("_retry_id") or ""
            try:
                if await _already_replayed_portable(db, retry_id):
                    deduped += 1
                    continue
                if dry_run:
                    replayed += 1
                    continue
                await _insert_entry(db, envelope)
                await db.commit()
                replayed += 1
            except Exception as e:  # noqa: BLE001
                await db.rollback()
                logger.warning("Reconcile failed for %s: %s", retry_id[:24], e)
                failed += 1
                keep_indices.add(idx)

    if not dry_run:
        # Rewrite the queue keeping only failed entries so successful ones
        # don't get replayed again on the next pass.
        with _RETRY_QUEUE_LOCK:
            kept_lines = [raw_lines[i] for i in sorted(keep_indices)]
            with path.open("w") as fh:
                fh.writelines(kept_lines)

    return {
        "path": str(path),
        "queued": len(envelopes),
        "replayed": replayed,
        "deduped": deduped,
        "failed": failed,
        "malformed": malformed,
        "dry_run": dry_run,
    }


async def drain_once() -> int:
    """Thin wrapper over :func:`reconcile` for in-process callers.

    Used by the worker's periodic drain loop and by
    ``/api/admin/audit-queue/drain``. Returns the number of rows
    replayed on this pass.
    """
    from mcp.audit import RETRY_QUEUE_PATH
    summary = await reconcile(Path(RETRY_QUEUE_PATH))
    return int(summary.get("replayed", 0))


def _cli() -> int:
    parser = argparse.ArgumentParser(description="Replay the MCP audit retry queue.")
    parser.add_argument("--path", default=str(RETRY_QUEUE_PATH))
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--verbose", "-v", action="store_true")
    args = parser.parse_args()

    logging.basicConfig(
        level=logging.DEBUG if args.verbose else logging.INFO,
        format="%(levelname)s %(message)s",
    )

    summary = asyncio.run(reconcile(Path(args.path), dry_run=args.dry_run))
    print(json.dumps(summary, indent=2))
    return 0 if summary.get("failed", 0) == 0 else 1


if __name__ == "__main__":
    raise SystemExit(_cli())
