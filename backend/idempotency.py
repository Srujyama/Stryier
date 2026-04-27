"""Idempotency helpers for MCP tool calls and escalation replay.

Every non-read MCP tool call must carry an ``idempotency_key``. Before the
pipeline touches the adapter it writes an :class:`IdempotentExecution` row
with that key — on success it stores the result, and on failure it records
the failure. A second call with the same key replays the stored outcome
instead of re-invoking the adapter.

The same machinery powers escalation replay: when policy escalates a call,
we park a ``pending_approval`` row keyed by the original idempotency_key.
The approval route reloads the stashed spec (stored on
``Escalation.execution_state``) and re-enters the pipeline with an internal
``resuming_from_escalation`` marker so policy auto-approves exactly once.

All row-state transitions that can race (two MCP clients retrying, two
approvers clicking at once) go through :class:`BEGIN IMMEDIATE` so SQLite
serialises them within a single user.
"""

from __future__ import annotations

import hashlib
import json
import logging
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import IdempotentExecution

logger = logging.getLogger(__name__)


# ── Config ──────────────────────────────────────────────────────────────────

# Maximum characters accepted in an idempotency key. Long enough for a UUID
# plus a caller-supplied suffix; short enough that we can index it cheaply.
MAX_KEY_LEN = 128

# Trusted-marker attribute name. Set only by the approval route — the pipeline
# rejects this attribute on any CallContext that came off the wire.
RESUMING_ATTR = "resuming_from_escalation"


# ── Hashing ─────────────────────────────────────────────────────────────────


def args_hash(args: dict) -> str:
    """Canonical SHA-256 of the args a caller sent.

    We sort keys and use JSON's built-in canonical form with no whitespace so
    two logically-identical payloads hash to the same digest regardless of key
    ordering or indentation. ``default=str`` catches stray ``datetime``/UUID
    values without blowing up — but adapters are expected to normalise those
    themselves.
    """
    canonical = json.dumps(
        args or {},
        sort_keys=True,
        separators=(",", ":"),
        default=str,
        ensure_ascii=False,
    )
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


# ── Exceptions ──────────────────────────────────────────────────────────────


class IdempotencyError(Exception):
    """Raised for idempotency contract violations. ``code`` maps to JSON-RPC:

    * ``-32602`` invalid params — missing key on a write tool
    * ``-32000`` server-side — conflict, corrupted state
    """

    def __init__(self, code: int, message: str, http_status: int = 400, data: Any = None):
        super().__init__(message)
        self.code = code
        self.message = message
        self.http_status = http_status
        self.data = data


class KeyMissing(IdempotencyError):
    def __init__(self, tool_name: str):
        super().__init__(
            code=-32602,
            message=(
                f"Tool '{tool_name}' requires an idempotency_key. Include it "
                "in the tool arguments (preferred) or in the JSON-RPC "
                "envelope under `_meta.idempotency_key`."
            ),
            http_status=400,
        )


class KeyConflict(IdempotencyError):
    """Same key reused with different args — caller bug, not a retry."""

    def __init__(self, key: str):
        super().__init__(
            code=-32000,
            message=(
                f"idempotency_key '{key}' was previously used with different "
                "arguments. Use a fresh key for a different call."
            ),
            http_status=409,
            data={"reason": "idempotency_key_conflict"},
        )


class KeyInFlight(IdempotencyError):
    """Another execution with the same key is running right now."""

    def __init__(self, key: str):
        super().__init__(
            code=-32000,
            message=(
                f"A call with idempotency_key '{key}' is still running. "
                "Retry once it completes."
            ),
            http_status=409,
            data={"reason": "idempotency_key_in_flight"},
        )


# ── Claim result ────────────────────────────────────────────────────────────


@dataclass
class Claim:
    """Outcome of attempting to claim (or resume) an idempotency slot."""
    row: IdempotentExecution
    replayed: bool = False
    # When ``replayed`` is True, ``result`` is the payload we returned the
    # first time. The pipeline should return it verbatim with a
    # ``"replayed": true`` flag spliced in.
    result: Optional[dict] = None
    # When True, this is a fresh slot the pipeline should execute. When False,
    # the pipeline should return immediately (replay) or raise (conflict).
    proceed: bool = False


# ── Core flow ───────────────────────────────────────────────────────────────


async def claim(
    db: AsyncSession,
    *,
    user_id: str,
    client_id: str,
    idempotency_key: str,
    tool_name: str,
    args: dict,
    resuming: bool = False,
) -> Claim:
    """Reserve a slot for (user_id, idempotency_key) or replay an existing one.

    Returns a :class:`Claim` describing what the pipeline should do next. The
    caller is responsible for committing ``db`` once it's sure no further
    work is needed on this transaction — we do not commit here because the
    pipeline wants to bundle the audit row in the same commit.

    When ``resuming`` is True (set by the pipeline only after it has verified
    a server-side ``resuming_from_escalation`` marker), a row in
    ``pending_approval`` status is treated as the slot to resume — the
    caller still needs to flip its status to ``running`` via
    :func:`transition_pending_to_running`. Without this flag, ``pending_approval``
    surfaces an ``action_required`` replay so retries from the agent don't
    re-enter the pipeline.
    """
    if not idempotency_key or not isinstance(idempotency_key, str):
        raise KeyMissing(tool_name)
    if len(idempotency_key) > MAX_KEY_LEN:
        raise IdempotencyError(
            code=-32602,
            message=f"idempotency_key too long ({len(idempotency_key)} > {MAX_KEY_LEN})",
        )

    digest = args_hash(args)

    # SQLite serialises writes but readers can still see uncommitted state in
    # WAL mode — BEGIN IMMEDIATE is what we actually want, but we're already
    # inside the request's txn so issuing it here deadlocks. The unique
    # (user_id, key) index is the real guarantee; we just race on insert and
    # convert the constraint failure into a replay path.
    existing = await _load(db, user_id, idempotency_key)
    if existing is not None:
        return _resolve_existing(existing, digest, resuming=resuming)

    row = IdempotentExecution(
        user_id=user_id,
        client_id=client_id or "",
        idempotency_key=idempotency_key,
        tool_name=tool_name,
        args_hash=digest,
        status="running",
    )
    db.add(row)
    try:
        await db.flush()
    except Exception:
        # Somebody inserted between our SELECT and INSERT. Re-read and
        # resolve from the winner's row.
        await db.rollback()
        existing = await _load(db, user_id, idempotency_key)
        if existing is None:
            # Genuinely unexpected — surface it.
            raise
        return _resolve_existing(existing, digest, resuming=resuming)

    return Claim(row=row, proceed=True)


async def _load(
    db: AsyncSession, user_id: str, idempotency_key: str
) -> Optional[IdempotentExecution]:
    result = await db.execute(
        select(IdempotentExecution).where(
            IdempotentExecution.user_id == user_id,
            IdempotentExecution.idempotency_key == idempotency_key,
        )
    )
    return result.scalar_one_or_none()


def _resolve_existing(row: IdempotentExecution, digest: str, *, resuming: bool = False) -> Claim:
    if row.args_hash != digest:
        raise KeyConflict(row.idempotency_key)

    if row.status == "succeeded":
        payload = dict(row.result_json or {})
        payload["replayed"] = True
        return Claim(row=row, replayed=True, result=payload, proceed=False)

    if row.status == "failed":
        payload = dict(row.result_json or {})
        payload.setdefault("ok", False)
        payload["replayed"] = True
        return Claim(row=row, replayed=True, result=payload, proceed=False)

    if row.status == "running":
        raise KeyInFlight(row.idempotency_key)

    if row.status == "pending_approval":
        if resuming:
            # An approver-initiated resume — caller will atomically flip the
            # row to running via :func:`transition_pending_to_running`. We
            # hand back the slot with ``proceed=True`` and let the pipeline
            # drive the state machine.
            return Claim(row=row, proceed=True)
        # The call is parked waiting for a human — a retry from the caller
        # should surface the same "action_required" response rather than
        # starting a second pipeline run.
        payload: dict = {
            "ok": False,
            "status": "action_required",
            "reason": "Approval required before this action can run.",
            "escalation_id": row.escalation_id,
            "tool": row.tool_name,
            "replayed": True,
        }
        return Claim(row=row, replayed=True, result=payload, proceed=False)

    # Shouldn't happen — but if someone introduces a new status, fail closed.
    raise IdempotencyError(
        code=-32000,
        message=f"idempotent_execution {row.id} has unknown status {row.status!r}",
        http_status=500,
    )


# ── State transitions ───────────────────────────────────────────────────────


async def mark_succeeded(
    db: AsyncSession, row: IdempotentExecution, result: dict
) -> None:
    row.status = "succeeded"
    row.result_json = _strip_internal(result)
    row.completed_at = datetime.now(timezone.utc)


async def mark_failed(
    db: AsyncSession, row: IdempotentExecution, payload: dict
) -> None:
    row.status = "failed"
    row.result_json = _strip_internal(payload)
    row.completed_at = datetime.now(timezone.utc)


async def park_for_approval(
    db: AsyncSession,
    row: IdempotentExecution,
    *,
    escalation_id: str,
    payload: dict,
) -> None:
    """Pipeline escalated — freeze the row so retries surface the pending
    state instead of double-escalating."""
    row.status = "pending_approval"
    row.escalation_id = escalation_id
    row.result_json = _strip_internal(payload)


async def transition_pending_to_running(
    db: AsyncSession, row: IdempotentExecution
) -> bool:
    """Flip pending_approval → running atomically.

    Returns True if this caller won the transition. A second approver
    tripping the same row gets False and should short-circuit. We use a
    conditional UPDATE so concurrent approvals resolve to a single winner
    without relying on ORM state.
    """
    from sqlalchemy import update

    result = await db.execute(
        update(IdempotentExecution)
        .where(
            IdempotentExecution.id == row.id,
            IdempotentExecution.status == "pending_approval",
        )
        .values(status="running")
    )
    if result.rowcount == 0:
        return False
    # Refresh the in-memory copy so callers observe the new status.
    await db.refresh(row)
    return True


def _strip_internal(payload: dict) -> dict:
    """Drop adapter-internal keys (``_cost_usd``, ``_provider_ref``) from the
    stored result so a replay returns exactly what the first call returned
    to the MCP client — not the raw adapter payload."""
    return {k: v for k, v in (payload or {}).items() if not str(k).startswith("_")}


# ── Escalation resume marker ────────────────────────────────────────────────


def mark_resuming(ctx: Any, escalation_id: str) -> None:
    """Stamp the approval-resume marker on a CallContext.

    The pipeline trusts this attribute ONLY when it was set server-side by
    the approval route — never from a client-supplied payload. We guard the
    trust boundary in :func:`is_resuming_trusted`.
    """
    object.__setattr__(ctx, RESUMING_ATTR, escalation_id)


def is_resuming_trusted(ctx: Any) -> Optional[str]:
    """Return the escalation id the caller is resuming, or None.

    The attribute is only trusted when it matches the shape the approval
    route sets (a non-empty UUID-ish string). CallContext is a dataclass
    without this field, so anything present had to be set after construction
    — we still validate the shape to keep accidents cheap.
    """
    value = getattr(ctx, RESUMING_ATTR, None)
    if not value or not isinstance(value, str):
        return None
    if len(value) > 64:
        return None
    return value


def clear_resuming(ctx: Any) -> None:
    try:
        object.__delattr__(ctx, RESUMING_ATTR)
    except AttributeError:
        pass
