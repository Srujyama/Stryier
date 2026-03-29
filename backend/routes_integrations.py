"""Integration routes — browse catalog, connect/disconnect apps, manage connections."""

import logging
from datetime import datetime, timezone
from dataclasses import asdict
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Integration
from auth import get_current_user
from encryption import encrypt_value, decrypt_value
from integrations_catalog import get_all_apps, get_app, get_categories, search_apps
from pydantic import BaseModel

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/integrations", tags=["integrations"])


# ── Catalog endpoints (public-ish — just need auth) ──

@router.get("/catalog")
async def list_catalog(
    category: str | None = None,
    search: str | None = None,
    popular_only: bool = False,
    user: User = Depends(get_current_user),
):
    """List all available apps in the integration catalog."""
    apps = get_all_apps()
    if category:
        apps = [a for a in apps if a.category == category]
    if search:
        apps = search_apps(search)
    if popular_only:
        apps = [a for a in apps if a.is_popular]

    return [{
        "id": a.id, "name": a.name, "description": a.description,
        "category": a.category, "icon_url": a.icon_url, "color": a.color,
        "auth_type": a.auth_type, "is_available": a.is_available, "is_popular": a.is_popular,
        "api_key_url": a.api_key_url or None,
        "actions": [{"key": ac.key, "label": ac.label, "description": ac.description, "type": ac.type} for ac in a.actions],
        "action_count": len([ac for ac in a.actions if ac.type == "action"]),
        "trigger_count": len([ac for ac in a.actions if ac.type == "trigger"]),
    } for a in apps]


@router.get("/categories")
async def list_categories(user: User = Depends(get_current_user)):
    """List all integration categories."""
    cats = get_categories()
    apps = get_all_apps()
    return [{"name": c, "count": len([a for a in apps if a.category == c])} for c in cats]


# ── User connections ──

@router.get("/connections")
async def list_connections(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all connected integrations for the current user."""
    result = await db.execute(
        select(Integration).where(Integration.user_id == user.id).order_by(Integration.connected_at.desc())
    )
    connections = result.scalars().all()

    return [{
        "id": c.id, "provider": c.provider, "status": c.status,
        "scopes": c.scopes, "metadata": c.provider_metadata,
        "connected_at": c.connected_at.isoformat(),
        "token_expires_at": c.token_expires_at.isoformat() if c.token_expires_at else None,
    } for c in connections]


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
    """Connect an app using an API key (encrypted at rest)."""
    app_def = get_app(req.app_id)
    if not app_def:
        raise HTTPException(status_code=404, detail=f"App '{req.app_id}' not found in catalog")
    if app_def.auth_type != "api_key":
        raise HTTPException(status_code=400, detail=f"App '{req.app_id}' does not use API key auth")

    # Check for existing connection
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
        integration = Integration(
            user_id=user.id, provider=req.app_id, status="connected",
            access_token_encrypted=encrypted_key, scopes="",
            provider_metadata=req.metadata,
        )
        db.add(integration)

    await db.commit()
    return {"status": "connected", "app_id": req.app_id}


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
    """Exchange OAuth authorization code for tokens and store the connection."""
    app_def = get_app(req.app_id)
    if not app_def:
        raise HTTPException(status_code=404, detail=f"App '{req.app_id}' not found")
    if app_def.auth_type != "oauth2":
        raise HTTPException(status_code=400, detail=f"App '{req.app_id}' does not use OAuth2")

    import os
    client_id = os.getenv(f"{req.app_id.upper()}_CLIENT_ID", "")
    client_secret = os.getenv(f"{req.app_id.upper()}_CLIENT_SECRET", "")

    if not client_id or not client_secret:
        raise HTTPException(status_code=503, detail=f"OAuth not configured for {app_def.name}. Set {req.app_id.upper()}_CLIENT_ID and {req.app_id.upper()}_CLIENT_SECRET.")

    # Exchange code for tokens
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
        raise HTTPException(status_code=400, detail=f"Token exchange failed: {token_resp.text[:500]}")

    token_data = token_resp.json()
    access_token = token_data.get("access_token", "")
    refresh_token = token_data.get("refresh_token", "")
    expires_in = token_data.get("expires_in")

    if not access_token:
        raise HTTPException(status_code=400, detail="No access token in response")

    token_expires_at = None
    if expires_in:
        from datetime import timedelta
        token_expires_at = datetime.now(timezone.utc) + timedelta(seconds=int(expires_in))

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
        integration = Integration(
            user_id=user.id, provider=req.app_id, status="connected",
            access_token_encrypted=encrypt_value(access_token),
            refresh_token_encrypted=encrypt_value(refresh_token) if refresh_token else "",
            token_expires_at=token_expires_at,
            scopes=" ".join(app_def.oauth_scopes),
        )
        db.add(integration)

    await db.commit()
    return {"status": "connected", "app_id": req.app_id}


@router.get("/oauth/authorize-url/{app_id}")
async def get_oauth_authorize_url(
    app_id: str,
    redirect_uri: str,
    user: User = Depends(get_current_user),
):
    """Get the OAuth authorization URL for a given app."""
    app_def = get_app(app_id)
    if not app_def:
        raise HTTPException(status_code=404, detail=f"App '{app_id}' not found")
    if app_def.auth_type != "oauth2":
        raise HTTPException(status_code=400, detail=f"App '{app_id}' does not use OAuth2")

    import os
    from urllib.parse import urlencode
    client_id = os.getenv(f"{app_id.upper()}_CLIENT_ID", "")
    if not client_id:
        raise HTTPException(status_code=503, detail=f"OAuth not configured for {app_def.name}")

    params = {
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "response_type": "code",
        "scope": " ".join(app_def.oauth_scopes),
        "state": f"{user.id}:{app_id}",
    }

    url = f"{app_def.oauth_authorize_url}?{urlencode(params)}"
    return {"authorize_url": url}


@router.delete("/connections/{app_id}")
async def disconnect_app(
    app_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Disconnect an app (revoke tokens, remove connection)."""
    result = await db.execute(
        select(Integration).where(Integration.user_id == user.id, Integration.provider == app_id)
    )
    integration = result.scalar_one_or_none()
    if not integration:
        raise HTTPException(status_code=404, detail="Connection not found")

    await db.delete(integration)
    await db.commit()
    return {"status": "disconnected", "app_id": app_id}
