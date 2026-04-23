"""Integration routes — COMPATIBILITY LAYER, not the primary flow.

Legacy catalog + OAuth handshake for the credential-brokering surface
(``backend/integrations_catalog.py``, ``backend/platform_clients.py``,
``backend/credential_validators.py`` — all already banner-tagged). The
MCP-native plane never holds provider credentials; the host executes.

Retained because ``backend/worker.py::check_and_notify_expiring_tokens``
is scheduled against this module to email users whose OAuth tokens are
about to expire. Deleting the route would break that scheduled job.

Do not feature this route in marketing (see ``MISSION.md``), do not
extend it with per-platform adapters, and do not add new surfaces that
hold provider secrets. If the OAuth flow needs to change, change it
inside ``integrations_catalog.py`` instead of adding new routes here.

Notes:
* OAuth flow: Platform-level Client ID/Secret stored as Fly secrets.
  Users click Connect → authorize on the provider → redirected back.
* API key flow: user enters their API key, stored encrypted at rest.
"""

import os
import ipaddress
import logging
import socket
from datetime import datetime, timezone, timedelta
from urllib.parse import urlencode, urlparse
import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select, delete, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Integration
from auth import get_current_user
from encryption import encrypt_value, decrypt_value
from integrations_catalog import get_all_apps, get_app, get_categories, search_apps
from pydantic import BaseModel
from audit_helpers import audit_log
from credential_validators import validate_credentials

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/integrations", tags=["integrations"])

# ── Validation constants ──
MAX_API_KEY_LENGTH = 500
MAX_REDIRECT_URI_LENGTH = 2000
MAX_METADATA_KEYS = 20
MAX_SEARCH_LENGTH = 200
MAX_WEBHOOK_URL_LENGTH = 2048

# Per-app allow-list of valid webhook hosts. ``None`` means "any public host"
# (still SSRF-checked). Apps absent here use the public-host check only.
_WEBHOOK_HOST_ALLOWLIST: dict[str, set[str]] = {
    "discord": {"discord.com", "discordapp.com", "ptb.discord.com", "canary.discord.com"},
}

# Mirror of callback_client._PRIVATE_NETWORKS — kept in sync so the api-key
# webhook path applies the same SSRF defenses as the outbound callback worker.
_BLOCKED_NETWORKS = [
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("169.254.0.0/16"),     # AWS metadata + link-local
    ipaddress.ip_network("100.64.0.0/10"),      # Carrier-grade NAT
    ipaddress.ip_network("0.0.0.0/8"),          # Source-only / unspecified
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
    ipaddress.ip_network("::/128"),
]
_BLOCKED_HOSTS = {"localhost", "ip6-localhost", "ip6-loopback", "broadcasthost"}


def _ip_is_private(addr: str) -> bool:
    try:
        ip = ipaddress.ip_address(addr)
    except ValueError:
        return False
    return any(ip in net for net in _BLOCKED_NETWORKS) or ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast


def _validate_webhook_url(app_id: str, url: str) -> None:
    """Reject webhook URLs that point at private/loopback/link-local IPs or
    a host outside the per-app allow-list. Raises HTTPException(400) on
    failure.

    Runs at *registration* time only — execution time uses the stored URL,
    so there is no DNS-rebind concern (the URL itself is locked in). The IP
    resolution here is best-effort: if DNS fails we fall back to rejecting
    the URL so an unresolvable host can't slip through.
    """
    if len(url) > MAX_WEBHOOK_URL_LENGTH:
        raise HTTPException(status_code=400, detail=f"webhook_url must be {MAX_WEBHOOK_URL_LENGTH} characters or fewer")

    parsed = urlparse(url)
    scheme = (parsed.scheme or "").lower()
    if scheme not in ("http", "https"):
        raise HTTPException(status_code=400, detail="webhook_url must start with http:// or https://")
    host = (parsed.hostname or "").lower()
    if not host:
        raise HTTPException(status_code=400, detail="webhook_url must include a hostname")
    if parsed.username or parsed.password:
        raise HTTPException(status_code=400, detail="webhook_url must not embed credentials")
    if host in _BLOCKED_HOSTS:
        raise HTTPException(status_code=400, detail=f"webhook_url host '{host}' is not allowed")

    allowed_hosts = _WEBHOOK_HOST_ALLOWLIST.get(app_id)
    if allowed_hosts is not None and host not in allowed_hosts:
        raise HTTPException(
            status_code=400,
            detail=f"webhook_url host '{host}' is not a known {app_id} webhook host",
        )

    # IP literal — check directly. Hostname — resolve.
    try:
        ipaddress.ip_address(host)
        candidates = [host]
    except ValueError:
        try:
            infos = socket.getaddrinfo(host, None)
        except socket.gaierror:
            raise HTTPException(status_code=400, detail=f"webhook_url host '{host}' could not be resolved")
        candidates = sorted({info[4][0] for info in infos if info and info[4]})
    for addr in candidates:
        if _ip_is_private(addr):
            raise HTTPException(
                status_code=400,
                detail=f"webhook_url host '{host}' resolves to a private/loopback IP",
            )


# ── Catalog ──

@router.get("/catalog")
async def list_catalog(
    category: str | None = None,
    search: str | None = None,
    popular_only: bool = False,
):
    if search and len(search) > MAX_SEARCH_LENGTH:
        raise HTTPException(status_code=400, detail=f"Search query must be {MAX_SEARCH_LENGTH} characters or fewer")
    apps = get_all_apps()
    if category:
        apps = [a for a in apps if a.category == category]
    if search:
        apps = search_apps(search)
    if popular_only:
        apps = [a for a in apps if a.is_popular]

    def has_oauth_creds(a) -> bool:
        if a.auth_type != "oauth2":
            return False
        return bool(os.getenv(f"{a.id.upper()}_CLIENT_ID", ""))

    return [{
        "id": a.id, "name": a.name, "description": a.description,
        "category": a.category, "icon_url": a.icon_url, "color": a.color,
        "auth_type": a.auth_type,
        "is_available": True if a.auth_type != "oauth2" else has_oauth_creds(a),
        "is_popular": a.is_popular, "api_key_url": a.api_key_url or None,
        "oauth_configured": has_oauth_creds(a),
        "actions": [{
            "key": ac.key, "label": ac.label, "description": ac.description, "type": ac.type,
            "endpoint": ac.endpoint, "method": ac.method,
            "fields": [{"key": f.key, "label": f.label, "type": f.type, "required": f.required,
                         "default": f.default, "description": f.description, "options": f.options}
                        for f in ac.fields],
        } for ac in a.actions],
        "action_count": len([ac for ac in a.actions if ac.type == "action"]),
        "trigger_count": len([ac for ac in a.actions if ac.type == "trigger"]),
    } for a in apps]


@router.get("/categories")
async def list_categories():
    cats = get_categories()
    apps = get_all_apps()
    return [{"name": c, "count": len([a for a in apps if a.category == c])} for c in cats]


# ── User connections ──

@router.get("/connections")
async def list_connections(
    search: str | None = Query(None, description="Search by provider name"),
    status: str | None = Query(None, description="Filter by status (connected, expired, revoked)"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    q = select(Integration).where(Integration.user_id == user.id)
    count_q = select(func.count(Integration.id)).where(Integration.user_id == user.id)

    if search:
        pattern = f"%{search}%"
        q = q.where(Integration.provider.ilike(pattern))
        count_q = count_q.where(Integration.provider.ilike(pattern))
    if status:
        q = q.where(Integration.status == status)
        count_q = count_q.where(Integration.status == status)

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(
        q.order_by(Integration.connected_at.desc()).limit(limit).offset(offset)
    )
    now = datetime.now(timezone.utc)
    connections_list = []
    for c in result.scalars().all():
        _exp = c.token_expires_at.replace(tzinfo=timezone.utc) if c.token_expires_at and not c.token_expires_at.tzinfo else c.token_expires_at
        is_expired = _exp and _exp < now
        expires_soon = (
            _exp
            and not is_expired
            and _exp < now + timedelta(hours=1)
        )
        connections_list.append({
            "id": c.id, "provider": c.provider,
            "status": "expired" if is_expired else c.status,
            "scopes": c.scopes, "metadata": c.provider_metadata,
            "connected_at": c.connected_at.isoformat() if c.connected_at else None,
            "token_expires_at": c.token_expires_at.isoformat() if c.token_expires_at else None,
            "is_expired": bool(is_expired),
            "expires_soon": bool(expires_soon),
        })
    return {"items": connections_list, "total": total}


# ── Bulk disconnect ──

@router.post("/connections/bulk-delete")
async def bulk_disconnect(
    payload: dict,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Disconnect multiple integrations by provider ID."""
    ids = payload.get("ids", [])
    if not isinstance(ids, list) or len(ids) == 0:
        raise HTTPException(status_code=400, detail="ids must be a non-empty list")
    if len(ids) > 50:
        raise HTTPException(status_code=400, detail="Maximum 50 connections per request")
    str_ids = [str(i) for i in ids]
    result = await db.execute(
        delete(Integration).where(
            Integration.provider.in_(str_ids),
            Integration.user_id == user.id,
        )
    )
    await db.commit()
    await audit_log(db, user.id, "integration_bulk_disconnect", "integration", None, {"count": result.rowcount, "providers": str_ids}, request)
    await db.commit()
    return {"deleted": result.rowcount}


# ── Connect with API key ──

class ConnectApiKeyRequest(BaseModel):
    app_id: str
    api_key: str
    metadata: dict = {}


@router.post("/connect/api-key")
async def connect_with_api_key(
    req: ConnectApiKeyRequest,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not req.app_id.strip():
        raise HTTPException(status_code=400, detail="app_id is required")
    if req.api_key and len(req.api_key) > MAX_API_KEY_LENGTH:
        raise HTTPException(status_code=400, detail=f"API key must be {MAX_API_KEY_LENGTH} characters or fewer")
    if req.metadata and len(req.metadata) > MAX_METADATA_KEYS:
        raise HTTPException(status_code=400, detail=f"metadata cannot exceed {MAX_METADATA_KEYS} keys")

    app_def = get_app(req.app_id)
    if not app_def:
        raise HTTPException(status_code=404, detail=f"App '{req.app_id}' not found")

    # Webhook-style apps (e.g. Discord) store the webhook URL in metadata.webhook_url
    # instead of an API key. Validate it here so bad values fail at connect time, not run time.
    stored_metadata: dict = dict(req.metadata or {})
    if app_def.auth_type == "webhook":
        webhook_url = stored_metadata.get("webhook_url", "").strip()
        if not webhook_url:
            raise HTTPException(status_code=400, detail="metadata.webhook_url is required for webhook integrations")
        # SSRF guard: reject private/loopback IPs and any host outside the
        # per-app allow-list (e.g. Discord webhooks must be on discord.com).
        # Without this an attacker could store http://169.254.169.254/ as a
        # "Discord webhook" and have the engine POST to AWS metadata.
        _validate_webhook_url(req.app_id, webhook_url)
        # Persist the normalized URL so later substitution can't sneak in
        # whitespace shenanigans.
        stored_metadata["webhook_url"] = webhook_url
    elif app_def.auth_type == "api_key":
        if not req.api_key.strip():
            raise HTTPException(status_code=400, detail="api_key is required")
        # Probe the provider so bad keys fail here instead of at first workflow run.
        # Unknown providers short-circuit to ok (see credential_validators.validate_credentials).
        validation = await validate_credentials(req.app_id, req.api_key, stored_metadata)
        if not validation.ok:
            raise HTTPException(status_code=400, detail=validation.error or f"{app_def.name} rejected the API key.")
        if validation.metadata:
            stored_metadata.update(validation.metadata)

    result = await db.execute(
        select(Integration).where(Integration.user_id == user.id, Integration.provider == req.app_id)
    )
    existing = result.scalar_one_or_none()
    encrypted_key = encrypt_value(req.api_key)

    if existing:
        existing.access_token_encrypted = encrypted_key
        existing.status = "connected"
        existing.provider_metadata = stored_metadata
        existing.connected_at = datetime.now(timezone.utc)
    else:
        db.add(Integration(
            user_id=user.id, provider=req.app_id, status="connected",
            access_token_encrypted=encrypted_key, scopes="",
            provider_metadata=stored_metadata,
        ))

    await db.commit()
    await audit_log(db, user.id, "integration_connect", "integration", req.app_id, {"app_id": req.app_id, "auth_type": "api_key"}, request)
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
    if not redirect_uri or len(redirect_uri) > MAX_REDIRECT_URI_LENGTH:
        raise HTTPException(status_code=400, detail=f"redirect_uri is required and must be {MAX_REDIRECT_URI_LENGTH} characters or fewer")
    if not redirect_uri.startswith("http://") and not redirect_uri.startswith("https://"):
        raise HTTPException(status_code=400, detail="redirect_uri must start with http:// or https://")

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
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Exchange the authorization code for tokens after user authorizes."""
    if not req.app_id.strip():
        raise HTTPException(status_code=400, detail="app_id is required")
    if not req.code.strip():
        raise HTTPException(status_code=400, detail="Authorization code is required")
    if not req.redirect_uri or len(req.redirect_uri) > MAX_REDIRECT_URI_LENGTH:
        raise HTTPException(status_code=400, detail=f"redirect_uri is required and must be {MAX_REDIRECT_URI_LENGTH} characters or fewer")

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
        # Log the full provider response for debugging but only surface a
        # short, sanitized hint to the client — provider error bodies have
        # historically echoed back parts of the request (including the
        # client_secret on misconfigured providers).
        logger.warning(
            "OAuth token exchange failed for %s: status=%s body=%s",
            req.app_id, token_resp.status_code, token_resp.text[:500],
        )
        raise HTTPException(
            status_code=400,
            detail=f"{app_def.name} rejected the authorization code (status {token_resp.status_code}). Try reconnecting.",
        )

    token_data = token_resp.json()
    access_token = token_data.get("access_token", "")
    refresh_token = token_data.get("refresh_token", "")
    expires_in = token_data.get("expires_in")

    if not access_token:
        raise HTTPException(status_code=400, detail="No access token received")

    token_expires_at = None
    if expires_in:
        try:
            token_expires_at = datetime.now(timezone.utc) + timedelta(seconds=int(expires_in))
        except (TypeError, ValueError):
            token_expires_at = None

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
    await audit_log(db, user.id, "oauth_callback", "integration", req.app_id, {"app_id": req.app_id, "auth_type": "oauth2"}, request)
    await db.commit()
    return {"status": "connected", "app_id": req.app_id}


# ── Token refresh ──

async def refresh_oauth_token(integration: Integration, app_def, db: AsyncSession) -> bool:
    """Refresh an OAuth token using the stored refresh token.

    Returns True if refresh succeeded (token updated in DB), False otherwise.
    This is called both by the manual refresh endpoint and automatically
    by the execution engine on 401 responses.
    """
    if not integration.refresh_token_encrypted:
        logger.warning(f"No refresh token stored for {integration.provider}")
        return False

    client_id = os.getenv(f"{integration.provider.upper()}_CLIENT_ID", "")
    client_secret = os.getenv(f"{integration.provider.upper()}_CLIENT_SECRET", "")
    if not client_id or not client_secret:
        logger.warning(f"Missing OAuth credentials for {integration.provider}")
        return False

    refresh_token = decrypt_value(integration.refresh_token_encrypted)

    try:
        async with httpx.AsyncClient(timeout=15) as client:
            token_resp = await client.post(
                app_def.oauth_token_url,
                data={
                    "grant_type": "refresh_token",
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "refresh_token": refresh_token,
                },
                headers={"Accept": "application/json"},
            )

        if token_resp.status_code != 200:
            # Body kept short and only in logs — never returned to the client.
            logger.error(
                "Token refresh failed for %s: status=%s body=%s",
                integration.provider, token_resp.status_code, token_resp.text[:300],
            )
            integration.status = "expired"
            await db.commit()
            return False

        token_data = token_resp.json()
        new_access = token_data.get("access_token", "")
        new_refresh = token_data.get("refresh_token", refresh_token)  # Some providers rotate refresh tokens
        expires_in = token_data.get("expires_in")

        if not new_access:
            logger.error(f"No access token in refresh response for {integration.provider}")
            return False

        integration.access_token_encrypted = encrypt_value(new_access)
        if new_refresh != refresh_token:
            integration.refresh_token_encrypted = encrypt_value(new_refresh)
        integration.token_expires_at = (
            datetime.now(timezone.utc) + timedelta(seconds=int(expires_in))
            if expires_in else None
        )
        integration.status = "connected"
        await db.commit()
        logger.info(f"Token refreshed for {integration.provider}")
        return True

    except Exception as e:
        logger.error(f"Token refresh error for {integration.provider}: {e}")
        return False


@router.post("/connections/{app_id}/refresh")
async def refresh_connection(
    app_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Manually refresh an OAuth token for a connected app."""
    app_def = get_app(app_id)
    if not app_def:
        raise HTTPException(status_code=404, detail=f"App '{app_id}' not found")
    if app_def.auth_type != "oauth2":
        raise HTTPException(status_code=400, detail="Only OAuth2 integrations support token refresh")

    result = await db.execute(
        select(Integration).where(Integration.user_id == user.id, Integration.provider == app_id)
    )
    integration = result.scalar_one_or_none()
    if not integration:
        raise HTTPException(status_code=404, detail="Connection not found")

    success = await refresh_oauth_token(integration, app_def, db)
    if not success:
        raise HTTPException(status_code=400, detail="Token refresh failed. Please reconnect the app.")

    return {"status": "connected", "app_id": app_id}


# ── Disconnect ──

@router.delete("/connections/{app_id}")
async def disconnect_app(
    app_id: str,
    request: Request,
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
    await audit_log(db, user.id, "integration_disconnect", "integration", app_id, {"app_id": app_id}, request)
    await db.commit()
    return {"status": "disconnected", "app_id": app_id}


# ── Token-expiry warnings ──

# How close to expiry we notify at. 7 days is the standard "heads-up" horizon:
# long enough for a user to reauthorize on their own schedule, short enough that
# the notification feels relevant.
TOKEN_EXPIRY_WARN_DAYS = 7

# Minimum gap between warning emails for the same integration. Without this, a
# re-run of the background loop would hammer the same user every 6 hours for
# the entire warning window.
TOKEN_EXPIRY_NOTIFY_INTERVAL_DAYS = 3


async def check_and_notify_expiring_tokens(db: AsyncSession) -> dict:
    """Scan for connected OAuth tokens expiring within 7 days and email the
    owner once every ``TOKEN_EXPIRY_NOTIFY_INTERVAL_DAYS`` days per integration.

    Idempotence: the last notification timestamp is stored in
    ``Integration.provider_metadata['expiry_notified_at']`` (ISO-8601 UTC).
    Returns a small summary dict so the caller can log + tests can assert.
    """
    from email_service import render_and_send

    now = datetime.now(timezone.utc)
    warn_cutoff = now + timedelta(days=TOKEN_EXPIRY_WARN_DAYS)
    min_interval = timedelta(days=TOKEN_EXPIRY_NOTIFY_INTERVAL_DAYS)

    result = await db.execute(
        select(Integration).where(
            Integration.status == "connected",
            Integration.token_expires_at.is_not(None),
            Integration.token_expires_at <= warn_cutoff,
            Integration.token_expires_at > now,
        )
    )
    expiring = result.scalars().all()

    sent = 0
    skipped = 0
    for integration in expiring:
        meta = dict(integration.provider_metadata or {})
        prev_iso = meta.get("expiry_notified_at")
        if prev_iso:
            try:
                prev = datetime.fromisoformat(prev_iso)
                if prev.tzinfo is None:
                    prev = prev.replace(tzinfo=timezone.utc)
                if now - prev < min_interval:
                    skipped += 1
                    continue
            except ValueError:
                # Corrupt timestamp — treat as if never notified.
                pass

        user_result = await db.execute(select(User).where(User.id == integration.user_id))
        user = user_result.scalar_one_or_none()
        if not user or not user.email:
            skipped += 1
            continue

        app_def = get_app(integration.provider)
        app_name = app_def.name if app_def else integration.provider
        # SQLite returns naive datetimes even though we wrote UTC-aware values.
        # Normalize before arithmetic so the subtraction doesn't crash.
        expires_at = integration.token_expires_at
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        days_left = max(0, (expires_at - now).days)

        subject = f"Your {app_name} connection expires in {days_left} day{'s' if days_left != 1 else ''}"
        body = (
            f"Your {app_name} connection on Stryda is set to expire on "
            f"{expires_at.strftime('%B %d, %Y at %H:%M UTC')}.\n\n"
            f"Workflows that use {app_name} will stop running after that. "
            f"Reconnect from the Connections page to keep them going."
        )

        try:
            await render_and_send(user.email, subject, body)
            meta["expiry_notified_at"] = now.isoformat()
            integration.provider_metadata = meta
            sent += 1
        except Exception as e:
            logger.error(f"Failed to send expiry warning for {integration.provider} to {user.email}: {e}")
            skipped += 1

    if sent:
        await db.commit()

    return {"checked": len(expiring), "sent": sent, "skipped": skipped}
