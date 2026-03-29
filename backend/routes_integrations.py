"""Integration routes — browse catalog, connect/disconnect apps.

OAuth flow: Platform-level Client ID/Secret stored as Fly secrets.
Users just click Connect → authorize on the provider → redirected back.
API key flow: User enters their API key, stored encrypted.
"""

import os
import logging
from datetime import datetime, timezone, timedelta
from urllib.parse import urlencode
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Integration
from auth import get_current_user
from encryption import encrypt_value
from integrations_catalog import get_all_apps, get_app, get_categories, search_apps
from pydantic import BaseModel

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/integrations", tags=["integrations"])


# ── Catalog ──

@router.get("/catalog")
async def list_catalog(
    category: str | None = None,
    search: str | None = None,
    popular_only: bool = False,
    user: User = Depends(get_current_user),
):
    apps = get_all_apps()
    if category:
        apps = [a for a in apps if a.category == category]
    if search:
        apps = search_apps(search)
    if popular_only:
        apps = [a for a in apps if a.is_popular]

    # Check which OAuth apps have platform-level creds configured
    def is_oauth_ready(a) -> bool:
        if a.auth_type != "oauth2":
            return True  # API key and webhook apps are always connectable
        cid = os.getenv(f"{a.id.upper()}_CLIENT_ID", "")
        return bool(cid)

    return [{
        "id": a.id, "name": a.name, "description": a.description,
        "category": a.category, "icon_url": a.icon_url, "color": a.color,
        "auth_type": a.auth_type, "is_available": is_oauth_ready(a),
        "is_popular": a.is_popular, "api_key_url": a.api_key_url or None,
        "actions": [{"key": ac.key, "label": ac.label, "description": ac.description, "type": ac.type} for ac in a.actions],
        "action_count": len([ac for ac in a.actions if ac.type == "action"]),
        "trigger_count": len([ac for ac in a.actions if ac.type == "trigger"]),
    } for a in apps]


@router.get("/categories")
async def list_categories(user: User = Depends(get_current_user)):
    cats = get_categories()
    apps = get_all_apps()
    return [{"name": c, "count": len([a for a in apps if a.category == c])} for c in cats]


# ── User connections ──

@router.get("/connections")
async def list_connections(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Integration).where(Integration.user_id == user.id).order_by(Integration.connected_at.desc())
    )
    return [{
        "id": c.id, "provider": c.provider, "status": c.status,
        "scopes": c.scopes, "metadata": c.provider_metadata,
        "connected_at": c.connected_at.isoformat(),
        "token_expires_at": c.token_expires_at.isoformat() if c.token_expires_at else None,
    } for c in result.scalars().all()]


# ── Connect with API key ──

class ConnectApiKeyRequest(BaseModel):
    app_id: str
    api_key: str
    metadata: dict = {}


@router.post("/connect/api-key")
async def connect_with_api_key(
    req: ConnectApiKeyRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    app_def = get_app(req.app_id)
    if not app_def:
        raise HTTPException(status_code=404, detail=f"App '{req.app_id}' not found")

    result = await db.execute(
        select(Integration).where(Integration.user_id == user.id, Integration.provider == req.app_id)
    )
    existing = result.scalar_one_or_none()
    encrypted_key = encrypt_value(req.api_key)

    if existing:
        existing.access_token_encrypted = encrypted_key
        existing.status = "connected"
        existing.provider_metadata = req.metadata
        existing.connected_at = datetime.now(timezone.utc)
    else:
        db.add(Integration(
            user_id=user.id, provider=req.app_id, status="connected",
            access_token_encrypted=encrypted_key, scopes="",
            provider_metadata=req.metadata,
        ))

    await db.commit()
    return {"status": "connected", "app_id": req.app_id}


# ── OAuth flow ──

@router.get("/oauth/authorize-url/{app_id}")
async def get_oauth_authorize_url(
    app_id: str,
    redirect_uri: str,
    user: User = Depends(get_current_user),
):
    """Get the OAuth authorize URL. User clicks Connect → redirected to provider login."""
    app_def = get_app(app_id)
    if not app_def:
        raise HTTPException(status_code=404, detail=f"App '{app_id}' not found")
    if app_def.auth_type != "oauth2":
        raise HTTPException(status_code=400, detail=f"App '{app_id}' does not use OAuth2")

    client_id = os.getenv(f"{app_id.upper()}_CLIENT_ID", "")
    if not client_id:
        raise HTTPException(
            status_code=503,
            detail=f"{app_def.name} integration is not yet available. Contact support to request it."
        )

    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": " ".join(app_def.oauth_scopes),
        "state": f"{user.id}:{app_id}",
    }
    return {"authorize_url": f"{app_def.oauth_authorize_url}?{urlencode(params)}"}


class ConnectOAuthCallbackRequest(BaseModel):
    app_id: str
    code: str
    redirect_uri: str


@router.post("/connect/oauth/callback")
async def connect_oauth_callback(
    req: ConnectOAuthCallbackRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Exchange the authorization code for tokens after user authorizes."""
    app_def = get_app(req.app_id)
    if not app_def:
        raise HTTPException(status_code=404, detail=f"App '{req.app_id}' not found")

    client_id = os.getenv(f"{req.app_id.upper()}_CLIENT_ID", "")
    client_secret = os.getenv(f"{req.app_id.upper()}_CLIENT_SECRET", "")
    if not client_id or not client_secret:
        raise HTTPException(status_code=503, detail=f"{app_def.name} OAuth credentials not configured on server")

    import httpx
    async with httpx.AsyncClient(timeout=15) as client:
        token_resp = await client.post(
            app_def.oauth_token_url,
            data={
                "grant_type": "authorization_code",
                "client_id": client_id,
                "client_secret": client_secret,
                "code": req.code,
                "redirect_uri": req.redirect_uri,
            },
            headers={"Accept": "application/json"},
        )

    if token_resp.status_code != 200:
        raise HTTPException(status_code=400, detail=f"Authorization failed: {token_resp.text[:300]}")

    token_data = token_resp.json()
    access_token = token_data.get("access_token", "")
    refresh_token = token_data.get("refresh_token", "")
    expires_in = token_data.get("expires_in")

    if not access_token:
        raise HTTPException(status_code=400, detail="No access token received")

    token_expires_at = datetime.now(timezone.utc) + timedelta(seconds=int(expires_in)) if expires_in else None

    # Upsert connection
    result = await db.execute(
        select(Integration).where(Integration.user_id == user.id, Integration.provider == req.app_id)
    )
    existing = result.scalar_one_or_none()

    if existing:
        existing.access_token_encrypted = encrypt_value(access_token)
        existing.refresh_token_encrypted = encrypt_value(refresh_token) if refresh_token else ""
        existing.token_expires_at = token_expires_at
        existing.status = "connected"
        existing.scopes = " ".join(app_def.oauth_scopes)
        existing.connected_at = datetime.now(timezone.utc)
    else:
        db.add(Integration(
            user_id=user.id, provider=req.app_id, status="connected",
            access_token_encrypted=encrypt_value(access_token),
            refresh_token_encrypted=encrypt_value(refresh_token) if refresh_token else "",
            token_expires_at=token_expires_at,
            scopes=" ".join(app_def.oauth_scopes),
        ))

    await db.commit()
    return {"status": "connected", "app_id": req.app_id}


# ── Disconnect ──

@router.delete("/connections/{app_id}")
async def disconnect_app(
    app_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Integration).where(Integration.user_id == user.id, Integration.provider == app_id)
    )
    integration = result.scalar_one_or_none()
    if not integration:
        raise HTTPException(status_code=404, detail="Connection not found")

    await db.delete(integration)
    await db.commit()
    return {"status": "disconnected", "app_id": app_id}
