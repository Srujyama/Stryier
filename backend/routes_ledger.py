"""Accountability Ledger — tamper-evident log of all governance decisions.

Every action evaluated by the governance engine is recorded in the ledger
with a SHA-256 integrity hash. This provides a complete, verifiable audit
trail for compliance and accountability.
"""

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

from database import get_db
from models import User, AccountabilityLedger, new_id
from auth import get_current_user_or_api_key as get_current_user
from governance_engine import compute_integrity_hash, verify_integrity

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
    user_id: str = Query(..., description="Target user whose chain to verify"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Admin-only: verify any user's ledger chain."""
    if not getattr(user, "is_admin", False):
        raise HTTPException(status_code=403, detail="Admin access required")

    from ledger_verify import verify_user_chain

    result = await verify_user_chain(db, user_id)
    return result.to_dict()
