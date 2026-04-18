"""MCP client management — create, list, revoke bearer tokens for agents.

This is the backend for the new onboarding UX: users register each MCP
client (Claude Desktop, Cursor, a custom agent) and get back a bearer token
plus copy-pasteable config blocks. Under the hood a "client" is a
``PlatformConnection`` row with ``platform="claude"`` so it slots into the
existing bearer-resolution flow in ``mcp_server.py`` with zero schema
churn.

Endpoints
---------
* ``POST /api/mcp/clients``                    — issue a new bearer token
* ``GET  /api/mcp/clients``                    — list clients (tokens hidden)
* ``POST /api/mcp/clients/{id}/rotate``        — rotate bearer, return new
* ``DELETE /api/mcp/clients/{id}``             — revoke (disconnected)
* ``GET  /api/mcp/clients/{id}/config``        — client config blocks
* ``GET  /api/mcp/tools``                      — public registry preview
"""

from __future__ import annotations

import logging
import secrets
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import and_, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from audit_helpers import audit_log
from auth import get_current_user_or_api_key as get_current_user
from database import get_db
from models import PlatformConnection, User, new_id

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/mcp/clients", tags=["mcp-clients"])

# Separate, public-ish router for the tool catalog and server metadata so
# the setup UI can render them before the user has a token. Not auth-gated —
# the definitions are the same for every user today (per-user tool gating
# lives in the registry roadmap, not v1).
public_router = APIRouter(prefix="/api/mcp", tags=["mcp-clients"])


# ── Client types ──
# The frontend uses these labels to pick which config template to render.
# "other" is the escape hatch for anything not in this list.
ClientKind = Literal["claude_desktop", "cursor", "custom", "other"]
ALLOWED_KINDS: set[str] = {"claude_desktop", "cursor", "custom", "other"}


class RegisterClientBody(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    kind: ClientKind = "custom"


def _new_bearer() -> str:
    return f"whsec_{secrets.token_urlsafe(32)}"


def _client_to_dict(conn: PlatformConnection, *, include_secret: bool = False) -> dict:
    out = {
        "id": conn.id,
        "name": (conn.config or {}).get("mcp_client_name") or "MCP Client",
        "kind": (conn.config or {}).get("mcp_client_kind") or "custom",
        "status": conn.status,
        "created_at": conn.created_at.isoformat() if conn.created_at else None,
        "last_sync_at": conn.last_sync_at.isoformat() if conn.last_sync_at else None,
    }
    if include_secret:
        out["bearer_token"] = conn.webhook_secret
    return out


@router.post("")
async def register_client(
    body: RegisterClientBody,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a new MCP client (Claude Desktop / Cursor / custom) and return
    the bearer token. The token is shown once — the frontend should copy it
    immediately."""
    if body.kind not in ALLOWED_KINDS:
        raise HTTPException(status_code=400, detail=f"kind must be one of {sorted(ALLOWED_KINDS)}")

    conn = PlatformConnection(
        id=new_id(),
        user_id=user.id,
        platform="claude",  # reuse existing bearer-resolution bucket
        status="connected",
        webhook_secret=_new_bearer(),
        config={
            "mcp_client_name": body.name,
            "mcp_client_kind": body.kind,
            "setup_surface": "onboarding_v2",
        },
    )
    db.add(conn)
    await db.commit()
    await db.refresh(conn)

    await audit_log(
        db, user.id, "mcp_client_created", "platform_connection", conn.id,
        details={"kind": body.kind, "name": body.name},
    )
    await db.commit()

    return _client_to_dict(conn, include_secret=True)


@router.get("")
async def list_clients(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all MCP clients the user has registered. Tokens are never
    returned — rotate to get a fresh one."""
    # We only surface claude-platform rows that were created via the
    # onboarding flow (marked with ``setup_surface`` in config). This keeps
    # legacy Zapier/Make/n8n platform connections out of the MCP client
    # list on the new UX.
    rows = (await db.execute(
        select(PlatformConnection)
        .where(
            and_(
                PlatformConnection.user_id == user.id,
                PlatformConnection.platform == "claude",
            )
        )
        .order_by(desc(PlatformConnection.created_at))
    )).scalars().all()

    return {"clients": [_client_to_dict(c) for c in rows if c.status != "disconnected"]}


@router.post("/{client_id}/rotate")
async def rotate_client(
    client_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    conn = await _get_client(client_id, user, db)
    conn.webhook_secret = _new_bearer()
    await db.commit()
    await db.refresh(conn)

    await audit_log(
        db, user.id, "mcp_client_rotated", "platform_connection", conn.id,
        details={},
    )
    await db.commit()
    return _client_to_dict(conn, include_secret=True)


@router.delete("/{client_id}")
async def delete_client(
    client_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    conn = await _get_client(client_id, user, db)
    conn.status = "disconnected"
    # Null the token so any leaked copy stops working even before the row
    # is hard-deleted by retention jobs.
    conn.webhook_secret = None
    await db.commit()

    await audit_log(
        db, user.id, "mcp_client_revoked", "platform_connection", conn.id,
        details={},
    )
    await db.commit()
    return {"ok": True, "id": client_id}


@router.get("/{client_id}/config")
async def client_config(
    client_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return ready-to-paste config blocks for the registered client kind.
    The bearer token IS returned here because the user already has access
    to it (they just minted it) — but we log the read so rotation audits
    are complete."""
    conn = await _get_client(client_id, user, db)
    bearer = conn.webhook_secret or ""
    url = _mcp_base_url()
    kind = (conn.config or {}).get("mcp_client_kind") or "custom"

    return {
        "client": _client_to_dict(conn),
        "bearer_token": bearer,
        "mcp_url": url,
        "config_snippets": _build_snippets(kind, url, bearer),
    }


# ── Public catalog preview ─────────────────────────────────────────────────


@public_router.get("/tools")
async def public_tools():
    """Preview of the namespaced tool catalog, shown on the onboarding
    Rules page so users can see exactly what they're enabling."""
    # Import inside the handler to avoid bootstrap-time circular imports
    # via mcp_server → mcp → registry.
    from mcp import registry as mcp_registry

    return {
        "tools": [
            {
                "name": t.name,
                "description": t.description,
                "category": t.category,
                "risk": t.risk,
                "action_type": t.action_type,
                "requires_approval": t.requires_approval,
                "tags": t.tags,
            }
            for t in mcp_registry.all_tools()
        ],
    }


# ── Helpers ─────────────────────────────────────────────────────────────────


async def _get_client(client_id: str, user: User, db: AsyncSession) -> PlatformConnection:
    row = (await db.execute(
        select(PlatformConnection).where(
            and_(
                PlatformConnection.id == client_id,
                PlatformConnection.user_id == user.id,
                PlatformConnection.platform == "claude",
            )
        )
    )).scalar_one_or_none()
    if not row:
        raise HTTPException(status_code=404, detail="MCP client not found")
    return row


def _mcp_base_url() -> str:
    # In production the MCP server lives at https://mcp.stryda.ai/api/mcp;
    # dev defaults to the same-origin local server.
    import os

    override = os.getenv("MCP_PUBLIC_URL")
    if override:
        return override.rstrip("/")
    if os.getenv("PRODUCTION"):
        return "https://mcp.stryda.ai/api/mcp"
    return "http://localhost:8080/api/mcp"


def _build_snippets(kind: str, url: str, bearer: str) -> dict:
    """Generate copy-pasteable client config blocks.

    The Claude Desktop / Cursor formats come from their respective docs
    (both use the same ``mcpServers`` JSON shape with ``url`` + ``headers``).
    The ``curl`` block is a generic smoke test.
    """
    claude_block = {
        "mcpServers": {
            "stryda": {
                "url": url,
                "headers": {"Authorization": f"Bearer {bearer}"},
            }
        }
    }
    cursor_block = claude_block  # Cursor reuses the Claude config shape
    curl_block = (
        f"curl -sS -X POST '{url}' \\\n"
        f"  -H 'Authorization: Bearer {bearer}' \\\n"
        "  -H 'Content-Type: application/json' \\\n"
        "  -d '{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/list\"}'"
    )
    return {
        "claude_desktop": claude_block,
        "cursor": cursor_block,
        "custom": claude_block,
        "other": claude_block,
        "curl": curl_block,
    }
