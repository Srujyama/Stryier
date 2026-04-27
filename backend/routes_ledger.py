"""Accountability Ledger — tamper-evident log of all governance decisions.

Every action evaluated by the governance engine is recorded in the ledger
with a SHA-256 integrity hash. This provides a complete, verifiable audit
trail for compliance and accountability.
"""

import asyncio
import csv
import io
import json
import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import select, func, and_, desc
from sqlalchemy.ext.asyncio import AsyncSession

import database as _database_module
from database import get_db
from models import User, AccountabilityLedger, new_id
from auth import get_current_user_or_api_key as get_current_user
from governance_engine import compute_integrity_hash, verify_integrity
from redaction import redact_payload

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/ledger", tags=["governance-ledger"])


# ── Helpers ──


def _entry_to_dict(e: AccountabilityLedger) -> dict:
    return {
        "id": e.id,
        "user_id": e.user_id,
        "agent_id": e.agent_id,
        "agent_name": e.agent_name,
        "run_id": e.run_id or "",
        "action_type": e.action_type,
        "action_detail": e.action_detail or {},
        "authorization_result": e.authorization_result,
        "authorization_reason": e.authorization_reason,
        "scope_id": e.scope_id,
        "policy_id": e.policy_id,
        "cost_usd": e.cost_usd,
        "tokens_used": e.tokens_used,
        "model_used": e.model_used,
        "duration_ms": e.duration_ms,
        "input_hash": e.input_hash,
        "output_hash": e.output_hash,
        "integrity_hash": e.integrity_hash,
        # [SESSION-2] Hash chain — links this row to the previous row in the user's chain.
        "previous_hash": e.previous_hash or "",
        # [PLAN #1.6] Forensics evidence + chain payload version. Pre-0006
        # rows return policy_evidence=None and payload_version=1; rows
        # written after the migration return the full evidence dict at
        # version=2. The verifier branches on payload_version per row, so
        # the API contract for older rows stays honest (no fabricated
        # evidence).
        "policy_evidence": getattr(e, "policy_evidence", None),
        "payload_version": int(getattr(e, "payload_version", None) or 1),
        "human_reviewer": e.human_reviewer,
        "source_platform": e.source_platform,
        "ip_address": e.ip_address,
        "created_at": e.created_at.isoformat() if e.created_at else None,
    }


# ── Endpoints ──


@router.get("")
async def list_ledger(
    agent_id: Optional[str] = Query(None),
    action_type: Optional[str] = Query(None),
    result: Optional[str] = Query(None, alias="authorization_result"),
    source_platform: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None, description="ISO date string, e.g. 2024-01-01"),
    date_to: Optional[str] = Query(None, description="ISO date string, e.g. 2024-12-31"),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List ledger entries with filtering."""
    query = select(AccountabilityLedger).where(AccountabilityLedger.user_id == user.id)

    if agent_id:
        query = query.where(AccountabilityLedger.agent_id == agent_id)
    if action_type:
        query = query.where(AccountabilityLedger.action_type == action_type)
    if result:
        if result not in ("authorized", "escalated", "denied"):
            raise HTTPException(400, "Invalid authorization_result filter")
        query = query.where(AccountabilityLedger.authorization_result == result)
    if source_platform:
        query = query.where(AccountabilityLedger.source_platform == source_platform)
    if date_from:
        try:
            dt_from = datetime.fromisoformat(date_from).replace(tzinfo=timezone.utc)
            query = query.where(AccountabilityLedger.created_at >= dt_from)
        except ValueError:
            raise HTTPException(400, "Invalid date_from format")
    if date_to:
        try:
            dt_to = datetime.fromisoformat(date_to).replace(tzinfo=timezone.utc)
            query = query.where(AccountabilityLedger.created_at <= dt_to)
        except ValueError:
            raise HTTPException(400, "Invalid date_to format")

    # Total count (with all filters applied)
    count_q = select(func.count(AccountabilityLedger.id)).where(AccountabilityLedger.user_id == user.id)
    if agent_id:
        count_q = count_q.where(AccountabilityLedger.agent_id == agent_id)
    if action_type:
        count_q = count_q.where(AccountabilityLedger.action_type == action_type)
    if result:
        count_q = count_q.where(AccountabilityLedger.authorization_result == result)
    if source_platform:
        count_q = count_q.where(AccountabilityLedger.source_platform == source_platform)
    if date_from:
        try:
            count_q = count_q.where(AccountabilityLedger.created_at >= datetime.fromisoformat(date_from).replace(tzinfo=timezone.utc))
        except ValueError:
            pass  # Already validated above
    if date_to:
        try:
            count_q = count_q.where(AccountabilityLedger.created_at <= datetime.fromisoformat(date_to).replace(tzinfo=timezone.utc))
        except ValueError:
            pass  # Already validated above
    total = (await db.execute(count_q)).scalar() or 0

    query = query.order_by(desc(AccountabilityLedger.created_at)).offset(offset).limit(limit)
    entries = (await db.execute(query)).scalars().all()

    return {
        "entries": [_entry_to_dict(e) for e in entries],
        "total": total,
        "limit": limit,
        "offset": offset,
    }


@router.get("/stats")
async def ledger_stats(
    days: int = Query(30, ge=1, le=365),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get ledger statistics: total actions, breakdowns by result and action type, cost totals."""
    since = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    from datetime import timedelta
    since = since - timedelta(days=days)

    base = and_(
        AccountabilityLedger.user_id == user.id,
        AccountabilityLedger.created_at >= since,
    )

    # Total actions
    total = (await db.execute(
        select(func.count(AccountabilityLedger.id)).where(base)
    )).scalar() or 0

    # By result
    by_result = {}
    for r in ("authorized", "escalated", "denied"):
        count = (await db.execute(
            select(func.count(AccountabilityLedger.id)).where(
                and_(base, AccountabilityLedger.authorization_result == r)
            )
        )).scalar() or 0
        by_result[r] = count

    # Total cost
    total_cost = (await db.execute(
        select(func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0.0)).where(
            and_(base, AccountabilityLedger.authorization_result == "authorized")
        )
    )).scalar() or 0.0

    # Total tokens
    total_tokens = (await db.execute(
        select(func.coalesce(func.sum(AccountabilityLedger.tokens_used), 0)).where(base)
    )).scalar() or 0

    # Average duration
    avg_duration = (await db.execute(
        select(func.avg(AccountabilityLedger.duration_ms)).where(base)
    )).scalar() or 0

    # By source platform
    by_platform = {}
    for platform in ("zapier", "make", "n8n", "gumloop", "elevenlabs", "api", "manual"):
        count = (await db.execute(
            select(func.count(AccountabilityLedger.id)).where(
                and_(base, AccountabilityLedger.source_platform == platform)
            )
        )).scalar() or 0
        if count > 0:
            by_platform[platform] = count

    return {
        "period_days": days,
        "total_actions": total,
        "by_result": by_result,
        "total_cost_usd": round(float(total_cost), 4),
        "total_tokens": total_tokens,
        "avg_duration_ms": round(float(avg_duration), 1),
        "by_platform": by_platform,
    }


@router.get("/live")
async def live_ledger(
    limit: int = Query(50, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get the latest ledger entries (polling endpoint for real-time updates).

    Returns the most recent entries ordered by creation time. Clients can poll
    this endpoint to display a live feed of governance decisions.
    """
    result = await db.execute(
        select(AccountabilityLedger)
        .where(AccountabilityLedger.user_id == user.id)
        .order_by(desc(AccountabilityLedger.created_at))
        .limit(limit)
    )
    entries = result.scalars().all()
    return {"entries": [_entry_to_dict(e) for e in entries]}


@router.get("/verify/{entry_id}")
async def verify_entry(
    entry_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Verify the integrity hash of a single ledger entry (in-place tamper
    detection). For cross-row chain verification, see GET /api/ledger/verify.
    """
    from ledger_verify import compute_chain_hash, entry_to_hash_dict

    result = await db.execute(
        select(AccountabilityLedger).where(
            and_(AccountabilityLedger.id == entry_id, AccountabilityLedger.user_id == user.id)
        )
    )
    entry = result.scalar_one_or_none()
    if not entry:
        raise HTTPException(status_code=404, detail="Ledger entry not found")

    expected_hash = compute_chain_hash(entry_to_hash_dict(entry))
    stored_hash = entry.integrity_hash or ""
    is_valid = expected_hash == stored_hash

    return {
        "entry_id": entry_id,
        "integrity_valid": is_valid,
        "stored_hash": stored_hash,
        "computed_hash": expected_hash,
        "entry": _entry_to_dict(entry),
    }


@router.get("/{entry_id}")
async def get_entry(
    entry_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a single ledger entry by ID."""
    result = await db.execute(
        select(AccountabilityLedger).where(
            and_(AccountabilityLedger.id == entry_id, AccountabilityLedger.user_id == user.id)
        )
    )
    entry = result.scalar_one_or_none()
    if not entry:
        raise HTTPException(status_code=404, detail="Ledger entry not found")
    return {"entry": _entry_to_dict(entry)}


@router.post("/{entry_id}/attestation")
async def reissue_attestation(
    entry_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Mint a fresh attestation for a ledger row that doesn't have one yet.

    PLAN #5 — when the success path commit fails after the ledger row
    is durable but before the AttestationRecord persists, the response
    is ``ok=false, status="commit_failed"`` carrying the
    ``ledger_entry_id``. The caller can POST here to mint a fresh
    attestation against the now-durable row, completing the
    "ok=true ⇒ AttestationRecord exists" contract retroactively.

    Idempotent: if an AttestationRecord already exists for this row,
    we return it verbatim instead of minting a duplicate. Same EdDSA
    key, same JWKS — verifiers don't need to know whether the row was
    issued in-band or via re-issue.

    Auth: scoped to the row's owner. A 404 (not 403) is returned for
    rows belonging to a different tenant so we don't leak existence.
    """
    from models import AttestationRecord
    from mcp import attestations as attestations_mod
    from mcp.pipeline import _persist_attestation_on_ctx

    # ── Fetch the row, scoped to the owner ──
    row = (await db.execute(
        select(AccountabilityLedger).where(
            and_(
                AccountabilityLedger.id == entry_id,
                AccountabilityLedger.user_id == user.id,
            )
        )
    )).scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="Ledger entry not found")

    # ── Idempotent: existing attestation wins ──
    existing = (await db.execute(
        select(AttestationRecord).where(
            and_(
                AttestationRecord.ledger_entry_id == entry_id,
                AttestationRecord.user_id == user.id,
            )
        )
    )).scalar_one_or_none()
    if existing is not None:
        return {
            "reissued": False,
            "ledger_entry_id": entry_id,
            "attestation": {
                "jwt": existing.jwt,
                "jti": existing.jti,
                "kid": existing.kid,
                "hash_sha256": existing.hash_sha256,
            },
        }

    # ── Mint a fresh attestation against the persisted row ──
    # The input_hash claim binds the attestation to the row's stored
    # input fingerprint so a verifier can detect any drift between the
    # original decision payload and the re-issued attestation.
    att = attestations_mod.issue_attestation(
        user_id=user.id,
        tool_name=row.action_type or "",
        action_type=row.action_type or "",
        decision=row.authorization_result or "",
        input_hash=row.input_hash or "",
        policy_reason=row.authorization_reason or "",
        ledger_entry_id=entry_id,
    )
    # Persist using the shared helper — strict=True so any persistence
    # failure surfaces as a 500 rather than a silent miss. The caller
    # asked us to mint; if we can't, we fail loudly.
    await _persist_attestation_on_ctx(
        db,
        att,
        user_id=user.id,
        tool_name=row.action_type or "",
        action_type=row.action_type or "",
        decision=row.authorization_result or "",
        ledger_entry_id=entry_id,
        strict=True,
    )
    await db.commit()

    return {
        "reissued": True,
        "ledger_entry_id": entry_id,
        "attestation": {
            "jwt": att.jwt,
            "jti": att.jti,
            "kid": att.kid,
            "hash_sha256": att.hash_sha256,
        },
    }


@router.post("/export")
async def export_ledger(
    format: str = Query("json", description="Export format: json or csv"),
    agent_id: Optional[str] = Query(None),
    authorization_result: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Export ledger entries as JSON or CSV for compliance reporting."""
    query = select(AccountabilityLedger).where(AccountabilityLedger.user_id == user.id)

    if agent_id:
        query = query.where(AccountabilityLedger.agent_id == agent_id)
    if authorization_result:
        query = query.where(AccountabilityLedger.authorization_result == authorization_result)
    if date_from:
        try:
            dt_from = datetime.fromisoformat(date_from).replace(tzinfo=timezone.utc)
            query = query.where(AccountabilityLedger.created_at >= dt_from)
        except ValueError:
            raise HTTPException(400, "Invalid date_from format")
    if date_to:
        try:
            dt_to = datetime.fromisoformat(date_to).replace(tzinfo=timezone.utc)
            query = query.where(AccountabilityLedger.created_at <= dt_to)
        except ValueError:
            raise HTTPException(400, "Invalid date_to format")

    query = query.order_by(desc(AccountabilityLedger.created_at)).limit(10000)
    entries = (await db.execute(query)).scalars().all()
    entries_data = [_entry_to_dict(e) for e in entries]

    if format == "csv":
        if not entries_data:
            return StreamingResponse(
                io.StringIO("No entries found"),
                media_type="text/csv",
                headers={"Content-Disposition": "attachment; filename=ledger_export.csv"},
            )

        output = io.StringIO()
        fieldnames = list(entries_data[0].keys())
        writer = csv.DictWriter(output, fieldnames=fieldnames)
        writer.writeheader()
        for entry in entries_data:
            # Flatten dict fields for CSV
            row = {}
            for k, v in entry.items():
                if isinstance(v, dict):
                    row[k] = json.dumps(v)
                else:
                    row[k] = v
            writer.writerow(row)

        output.seek(0)
        return StreamingResponse(
            output,
            media_type="text/csv",
            headers={"Content-Disposition": "attachment; filename=ledger_export.csv"},
        )

    # JSON format (default)
    return {
        "format": "json",
        "count": len(entries_data),
        "entries": entries_data,
        "exported_at": datetime.now(timezone.utc).isoformat(),
    }


# ── [SESSION-2] Hash-chain verification endpoints ─────────────────────
#
# These live at /api/ledger/verify (current user) and
# /api/admin/ledger/verify (admin, any user) per the session 2 spec. They
# are exposed via separate routers because the primary ledger router is
# prefixed /api/governance/ledger and the session 2 contract uses the
# shorter paths.

verify_router = APIRouter(prefix="/api/ledger", tags=["ledger-verify"])
admin_verify_router = APIRouter(prefix="/api/admin/ledger", tags=["ledger-verify-admin"])


@verify_router.get("/verify")
async def verify_chain_current_user(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Walk the current user's ledger chain and return the first row where
    the chain breaks (if any). Empty-state returns ``{ok: true, checked: 0}``.
    """
    from ledger_verify import verify_user_chain

    result = await verify_user_chain(db, user.id)
    return result.to_dict()


@admin_verify_router.get("/verify")
async def verify_chain_admin(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Admin-only: verify the caller's ledger chain.

    This used to accept an arbitrary ``user_id`` query parameter, so any
    user with ``is_admin=True`` could inspect any other tenant's ledger —
    a multi-tenancy-isolation violation masquerading as an admin feature.
    Cross-tenant verification is out of scope until a separate superadmin
    flag exists; today an admin verifies themselves via this route and
    uses GET /api/ledger/verify for the same result on the governance path.
    """
    if not getattr(user, "is_admin", False):
        raise HTTPException(status_code=403, detail="Admin access required")

    from ledger_verify import verify_user_chain

    result = await verify_user_chain(db, user.id)
    return result.to_dict()


# ── Live ledger SSE tail ──────────────────────────────────────────────
#
# Polls the user's AccountabilityLedger in a short cycle and emits each new
# row as a single SSE message. The emitted payload is the full row with
# ``action_detail`` redacted via :func:`redact_payload` so the stream never
# surfaces sensitive argument material (e.g. refund memos, tokens).
#
# Why poll instead of pub/sub: audit writes happen in several call paths
# (governance_engine.py, routes_platform_connectors.py, routes_byok.py) and
# the rules for this task explicitly forbid modifying ``backend/mcp/audit.py``
# and ``governance_engine.py``'s write path. A SELECT-on-cursor poll at 1 Hz
# is cheap (indexed on created_at+id, per-user filter) and avoids touching
# any writer. If Redis becomes available we can swap in pub/sub without
# changing the endpoint's contract.


_LEDGER_POLL_SECONDS = 1.0  # 1 Hz — low-latency enough for "aha", cheap on SQLite.
_LEDGER_HEARTBEAT_SECONDS = 15.0  # SSE keepalive so proxies don't time us out.


async def _latest_row_id(db: AsyncSession, user_id: str) -> Optional[str]:
    """Return the id of the most-recent ledger row for this user, or None
    when the chain is empty. Used as the opening cursor so a just-connected
    client only sees rows created AFTER it subscribed."""
    row = (await db.execute(
        select(AccountabilityLedger.id)
        .where(AccountabilityLedger.user_id == user_id)
        .order_by(
            AccountabilityLedger.created_at.desc(),
            AccountabilityLedger.id.desc(),
        )
        .limit(1)
    )).scalar_one_or_none()
    return row


def _stream_entry(e: AccountabilityLedger) -> dict:
    """Redact ``action_detail`` before emitting over the wire.

    Everything else is metadata already surfaced by the list/verify
    endpoints — we keep the shape identical to ``_entry_to_dict`` so a
    client tailing the stream can diff it against the REST list without
    normalising fields.
    """
    base = _entry_to_dict(e)
    try:
        base["action_detail"] = redact_payload(base.get("action_detail") or {})
    except Exception:
        # Redaction bugs must never stall the stream — caller still sees the
        # row, just with the raw detail. Better-than-nothing surfaces it.
        logger.warning("redact_payload failed for ledger row %s", e.id, exc_info=True)
    return base


async def ledger_stream_generator(user_id: str, is_disconnected):
    """Reusable async generator behind the SSE tail — factored out so tests
    can drive it directly without a real HTTP transport. ``is_disconnected``
    is a callable returning an awaitable-bool; inside a FastAPI route the
    request's own ``request.is_disconnected`` fills this role.
    """
    # Use a dedicated session per connection so a long-lived SSE loop
    # does not hold the request-scoped session across await boundaries
    # (SQLAlchemy explicitly warns against that under high concurrency).
    # Look up ``async_session`` on the module each call so the test
    # harness's monkeypatch (see conftest) lands on the right factory.
    async with _database_module.async_session() as session:
        # F25: Cloudflare/CloudFront/ALB buffer SSE responses until
        # they see ~4-8KB or a flush signal. Emit an 8KB padding
        # comment first so the upstream proxy crosses its threshold
        # and starts flushing chunks. Subsequent event + heartbeat
        # frames then arrive in real time.
        # The padding is an SSE comment (':' prefix) that browsers
        # and SDK clients ignore.
        yield ": " + ("padding " * 1024) + "\n\n"

        last_id = await _latest_row_id(session, user_id)
        yield f"event: cursor\ndata: {json.dumps({'last_id': last_id})}\n\n"

        last_heartbeat = asyncio.get_event_loop().time()

        while True:
            if await is_disconnected():
                return

            q = (
                select(AccountabilityLedger)
                .where(AccountabilityLedger.user_id == user_id)
                .order_by(
                    AccountabilityLedger.created_at.asc(),
                    AccountabilityLedger.id.asc(),
                )
                .limit(50)
            )
            if last_id is not None:
                # Cursor-style: pull anything whose (created_at, id) is
                # lexicographically after the last one we emitted. Two
                # queries instead of a tuple compare so SQLite plays along
                # without needing window functions.
                last_row = (await session.execute(
                    select(AccountabilityLedger.created_at, AccountabilityLedger.id)
                    .where(AccountabilityLedger.id == last_id)
                    .limit(1)
                )).first()
                if last_row is not None:
                    last_created, _ = last_row
                    q = (
                        select(AccountabilityLedger)
                        .where(and_(
                            AccountabilityLedger.user_id == user_id,
                            AccountabilityLedger.created_at >= last_created,
                            AccountabilityLedger.id != last_id,
                        ))
                        .order_by(
                            AccountabilityLedger.created_at.asc(),
                            AccountabilityLedger.id.asc(),
                        )
                        .limit(50)
                    )

            rows = list((await session.execute(q)).scalars().all())
            new_rows = [r for r in rows if last_id is None or r.id != last_id]

            if new_rows:
                for row in new_rows:
                    body = json.dumps(_stream_entry(row), default=str)
                    yield f"event: ledger\ndata: {body}\n\n"
                last_id = new_rows[-1].id
                last_heartbeat = asyncio.get_event_loop().time()
                continue

            now = asyncio.get_event_loop().time()
            if now - last_heartbeat >= _LEDGER_HEARTBEAT_SECONDS:
                # SSE comment line — client ignores it, but proxies (ALB,
                # nginx) see bytes and keep the connection open.
                yield ": keepalive\n\n"
                last_heartbeat = now

            try:
                await asyncio.sleep(_LEDGER_POLL_SECONDS)
            except asyncio.CancelledError:
                return


@verify_router.get("/stream")
async def stream_ledger(
    request: Request,
    user: User = Depends(get_current_user),
):
    """Server-Sent-Events tail of the caller's ledger.

    Per-user only — the chain is already user-scoped and the stream
    never crosses that boundary. The cursor starts at the latest row
    at subscribe time, so an evaluator who runs ``stryda.check_action``
    right after opening the stream sees their decision land in real time.

    Heartbeats every ~15s keep the connection alive behind proxies; the
    loop exits cleanly on client disconnect."""
    return StreamingResponse(
        ledger_stream_generator(user.id, request.is_disconnected),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",  # nginx: disable response buffering.
        },
    )
