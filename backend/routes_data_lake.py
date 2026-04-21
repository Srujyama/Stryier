"""Data Lake API — query all agent activity stored across platforms.

Every run, step, governance decision, error, and cost from Zapier, Make, n8n,
Gumloop, and ElevenLabs is stored in the agent_data_lake table and queryable here.
"""

import logging
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, func, and_, desc
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from auth import get_current_user_or_api_key as get_current_user
from models import User, AgentDataLake
from redaction import redact_payload

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/data-lake", tags=["data-lake"])


@router.get("")
async def list_data_lake(
    agent_id: Optional[str] = Query(None),
    platform: Optional[str] = Query(None),
    event_type: Optional[str] = Query(None),
    external_run_id: Optional[str] = Query(None),
    date_from: Optional[str] = Query(None),
    date_to: Optional[str] = Query(None),
    limit: int = Query(50, ge=1, le=500),
    offset: int = Query(0, ge=0),
    raw: bool = Query(
        False,
        description=(
            "If True, return un-redacted payloads (PII may be present). "
            "Default is False so the data-lake view is safe to share."
        ),
    ),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Query the data lake with filtering."""
    query = select(AgentDataLake).where(AgentDataLake.user_id == user.id)

    if agent_id:
        query = query.where(AgentDataLake.agent_id == agent_id)
    if platform:
        query = query.where(AgentDataLake.platform == platform)
    if event_type:
        query = query.where(AgentDataLake.event_type == event_type)
    if external_run_id:
        query = query.where(AgentDataLake.external_run_id == external_run_id)
    if date_from:
        from datetime import datetime
        query = query.where(AgentDataLake.created_at >= datetime.fromisoformat(date_from))
    if date_to:
        from datetime import datetime
        query = query.where(AgentDataLake.created_at <= datetime.fromisoformat(date_to))

    # Count
    count_q = select(func.count()).select_from(query.subquery())
    total = (await db.execute(count_q)).scalar() or 0

    # Fetch
    result = await db.execute(
        query.order_by(desc(AgentDataLake.created_at)).offset(offset).limit(limit)
    )
    entries = result.scalars().all()

    return {
        "items": [_entry_to_dict(e, redact=not raw) for e in entries],
        "total": total,
        "limit": limit,
        "offset": offset,
        "redacted": not raw,
    }


@router.get("/stats")
async def data_lake_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Aggregate stats from the data lake."""
    base = AgentDataLake.user_id == user.id

    total = (await db.execute(select(func.count()).where(base))).scalar() or 0

    # By platform
    by_platform = {}
    for platform in ["zapier", "make", "n8n", "gumloop", "elevenlabs", "api"]:
        count = (await db.execute(
            select(func.count()).where(and_(base, AgentDataLake.platform == platform))
        )).scalar() or 0
        if count > 0:
            by_platform[platform] = count

    # By event type
    by_event = {}
    event_rows = await db.execute(
        select(AgentDataLake.event_type, func.count())
        .where(base)
        .group_by(AgentDataLake.event_type)
    )
    for event_type, count in event_rows.all():
        by_event[event_type] = count

    # Total cost
    total_cost = (await db.execute(
        select(func.sum(AgentDataLake.cost_usd)).where(base)
    )).scalar() or 0.0

    # Total tokens
    total_tokens_in = (await db.execute(
        select(func.sum(AgentDataLake.tokens_in)).where(base)
    )).scalar() or 0
    total_tokens_out = (await db.execute(
        select(func.sum(AgentDataLake.tokens_out)).where(base)
    )).scalar() or 0

    # Unique agents
    unique_agents = (await db.execute(
        select(func.count(func.distinct(AgentDataLake.agent_id))).where(base)
    )).scalar() or 0

    return {
        "total_entries": total,
        "by_platform": by_platform,
        "by_event_type": by_event,
        "total_cost_usd": round(total_cost, 4),
        "total_tokens_in": total_tokens_in,
        "total_tokens_out": total_tokens_out,
        "unique_agents": unique_agents,
    }


@router.get("/{entry_id}")
async def get_data_lake_entry(
    entry_id: str,
    raw: bool = Query(
        False,
        description=(
            "If True, return un-redacted payload (PII may be present). "
            "Default is False so the entry view is safe to share."
        ),
    ),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a single data lake entry with full detail."""
    entry = (await db.execute(
        select(AgentDataLake).where(
            and_(AgentDataLake.id == entry_id, AgentDataLake.user_id == user.id)
        )
    )).scalar_one_or_none()
    if not entry:
        raise HTTPException(status_code=404, detail="Entry not found")
    return _entry_to_dict(entry, redact=not raw)


def _maybe_redact(value: dict, *, redact: bool) -> dict:
    """Run the schema-less PII regex pack over a payload when redact=True.

    The data lake captures arbitrary platform payloads (Zapier, Make, n8n,
    ElevenLabs, …) that frequently contain customer email/phone/PAN. Returning
    those raw to a logged-in API consumer is a PII leak even when the consumer
    is the resource owner — they may be sharing the response in a screenshot,
    proxying it to an LLM, etc. Default to redacted; expose `?raw=true` for
    operators that explicitly need the unredacted bytes.
    """
    if not redact:
        return value or {}
    return redact_payload(value or {})


def _entry_to_dict(e: AgentDataLake, *, redact: bool = True) -> dict:
    return {
        "id": e.id,
        "agent_id": e.agent_id,
        "connection_id": e.connection_id,
        "platform": e.platform,
        "external_run_id": e.external_run_id,
        "external_agent_id": e.external_agent_id,
        "event_type": e.event_type,
        "run_status": e.run_status,
        "run_started_at": e.run_started_at.isoformat() if e.run_started_at else None,
        "run_completed_at": e.run_completed_at.isoformat() if e.run_completed_at else None,
        "run_duration_ms": e.run_duration_ms,
        "total_steps": e.total_steps,
        "step_number": e.step_number,
        "step_name": e.step_name,
        "action_type": e.action_type,
        "input_data": _maybe_redact(e.input_data, redact=redact),
        "output_data": _maybe_redact(e.output_data, redact=redact),
        "error_data": _maybe_redact(e.error_data, redact=redact),
        "cost_usd": e.cost_usd,
        "tokens_in": e.tokens_in,
        "tokens_out": e.tokens_out,
        "model_used": e.model_used,
        "governance_result": e.governance_result,
        "governance_reason": e.governance_reason,
        "ledger_entry_id": e.ledger_entry_id,
        "scope_id": e.scope_id,
        "raw_payload": _maybe_redact(e.raw_payload, redact=redact),
        "metadata": e.metadata_ or {},
        "data_hash": e.data_hash,
        "created_at": e.created_at.isoformat() if e.created_at else None,
        "redacted": redact,
    }
