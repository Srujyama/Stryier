"""Routes around bad-agent-decision detection.

  GET /api/agent-decisions/scan?window_hours=24
       Returns a structured findings report. Operator can drill
       into each flag's sample_ids for evidence.

Auth: same unified path as the rest of the dashboard — Firebase /
SDK API key / MCP token all work.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from agent_decision_scanner import scan
from auth import get_current_user_or_api_key
from database import get_db
from models import User


router = APIRouter(prefix="/api/agent-decisions", tags=["agent-decisions"])


@router.get("/scan")
async def scan_agent_decisions(
    window_hours: int = Query(24, ge=1, le=720),
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Scan the caller's ledger for suspicious agent decision patterns
    over the last `window_hours` hours (max 30 days)."""
    return await scan(db, user_id=user.id, window_hours=window_hours)
