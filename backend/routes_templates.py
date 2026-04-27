"""Starter-template routes — list + apply.

Two endpoints:

  * ``GET  /api/templates`` — list all available starter templates
  * ``POST /api/templates/apply`` — apply one to the caller's account

Both accept Firebase auth, SDK API key (``stryda_live_*``), or MCP
client token (``stryda_*``) — same unified-auth path as
``/api/governance/ledger`` so a buyer can apply templates from a CI
job using their MCP token without minting a separate key.
"""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user_or_api_key
from database import get_db
from models import User
from starter_templates import apply_template, list_templates


router = APIRouter(prefix="/api/templates", tags=["templates"])


class ApplyRequest(BaseModel):
    template_id: str = Field(..., min_length=1, max_length=64)


@router.get("")
async def list_starter_templates(
    user: User = Depends(get_current_user_or_api_key),
):
    """Return the available starter templates. Auth required so we
    don't leak the catalog to anonymous traffic, but the response is
    identical for every authenticated caller."""
    return {"templates": list_templates()}


@router.post("/apply")
async def apply_starter_template(
    body: ApplyRequest,
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """Apply a template to the caller's account. Idempotent at row
    granularity — re-applying inserts only the rows the user is
    missing (dedup on name).

    Returns counts of rows inserted so the UI can show a confirmation."""
    result = await apply_template(db, user=user, template_id=body.template_id)
    if not result.get("ok"):
        raise HTTPException(status_code=404, detail=result.get("error", "unknown template"))
    return result
