"""Platform Connector Management — connect Zapier, Make, n8n, Gumloop, and ElevenLabs to Stryda governance.

Users connect their automation platform accounts here. Each connection gets a
unique webhook URL that the platform sends action events to for governance
evaluation. The connector also discovers agents (Zaps, scenarios, workflows)
on the platform so users can assign governance scopes to each one.
"""

import logging
import secrets
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select, and_, desc, func
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import (
    User,
    PlatformConnection,
    DiscoveredAgent,
    AuthorizationScope,
    new_id,
)
from auth import get_current_user_or_api_key as get_current_user
from audit_helpers import audit_log
from credential_validators import validate_credentials, ValidationResult
from platform_connection_tokens import (
    get_access_token,
    set_access_token,
    set_refresh_token,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/connections", tags=["platform-connectors"])

SUPPORTED_PLATFORMS = {"zapier", "make", "n8n", "gumloop", "elevenlabs", "claude"}
WEBHOOK_BASE_URL = "https://stryda.ai/api/governance/webhook/ingest"


# ── Schemas ──


class ConnectPlatformBody(BaseModel):
    access_token: Optional[str] = None
    refresh_token: Optional[str] = None
    config: dict = Field(default_factory=dict)
    scope_id: Optional[str] = None


class AssignScopeBody(BaseModel):
    scope_id: str


# ── Helpers ──


def _generate_webhook_secret() -> str:
    """Generate an HMAC webhook verification secret."""
    return f"whsec_{secrets.token_urlsafe(32)}"


def _build_webhook_url(connection_id: str) -> str:
    return f"{WEBHOOK_BASE_URL}?connection={connection_id}"


def _connection_to_dict(c: PlatformConnection) -> dict:
    return {
        "id": c.id,
        "user_id": c.user_id,
        "platform": c.platform,
        "status": c.status,
        "webhook_url": c.webhook_url,
        "discovered_agents": c.discovered_agents,
        "last_sync_at": c.last_sync_at.isoformat() if c.last_sync_at else None,
        "scope_id": c.scope_id,
        "config": c.config or {},
        "created_at": c.created_at.isoformat() if c.created_at else None,
        "updated_at": c.updated_at.isoformat() if c.updated_at else None,
    }


def _agent_to_dict(a: DiscoveredAgent) -> dict:
    return {
        "id": a.id,
        "user_id": a.user_id,
        "connection_id": a.connection_id,
        "platform": a.platform,
        "external_id": a.external_id,
        "name": a.name,
        "description": a.description,
        "status": a.status,
        "scope_id": a.scope_id,
        "action_count": a.action_count,
        "last_action_at": a.last_action_at.isoformat() if a.last_action_at else None,
        "cost_total": a.cost_total,
        "risk_level": a.risk_level,
        "metadata": a.metadata_ or {},
        "created_at": a.created_at.isoformat() if a.created_at else None,
    }


async def _create_connection(
    platform: str,
    body: ConnectPlatformBody,
    user: User,
    db: AsyncSession,
) -> tuple[PlatformConnection, ValidationResult]:
    """Create a platform connection with webhook URL, secret, and default scope.

    Before any DB write we probe the supplied credential against the
    platform's real API via ``validate_credentials``. Explicit 401/403/
    bad-config rejections surface as HTTP 400 so the frontend can display
    the real reason instead of silently recording a dead connection.
    Provider outages (timeouts, 5xx) are logged but do not block creation —
    the connection is recorded with a degraded flag so the user can retry
    sync later.
    """
    # Probe credentials BEFORE any DB work. No-op for claude and unknown
    # platforms — the dispatcher returns ok in those cases.
    validation = await validate_credentials(platform, body.access_token, body.config or {})
    if not validation.ok:
        raise HTTPException(status_code=400, detail=validation.error or "Credential validation failed")

    # Check for existing active connection to this platform
    result = await db.execute(
        select(PlatformConnection).where(
            and_(
                PlatformConnection.user_id == user.id,
                PlatformConnection.platform == platform,
                PlatformConnection.status == "connected",
            )
        )
    )
    existing = result.scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=409,
            detail=f"Already connected to {platform}. Disconnect first to reconnect.",
        )

    connection_id = new_id()
    webhook_url = _build_webhook_url(connection_id)
    webhook_secret = _generate_webhook_secret()

    # Resolve or create default scope
    scope_id = body.scope_id
    if not scope_id:
        # Check if user has a default scope
        scope_result = await db.execute(
            select(AuthorizationScope).where(
                and_(
                    AuthorizationScope.user_id == user.id,
                    AuthorizationScope.is_default == True,
                )
            )
        )
        default_scope = scope_result.scalar_one_or_none()

        if not default_scope:
            # Create the standard default scope
            default_scope = AuthorizationScope(
                id=new_id(),
                user_id=user.id,
                name="Standard Scope",
                description="Balanced default: CRM reads auto-approved, email sends require approval, deletes denied",
                is_default=True,
                rules=[
                    {"action_type": "crm_read", "permission": "auto_approve"},
                    {"action_type": "crm_write", "permission": "auto_approve", "cost_limit": 2.0},
                    {"action_type": "email_read", "permission": "auto_approve"},
                    {"action_type": "email_send", "permission": "require_approval"},
                    {"action_type": "delete_*", "permission": "deny"},
                    {"action_type": "api_call", "permission": "auto_approve", "cost_limit": 5.0},
                    {"action_type": "payment_*", "permission": "require_approval"},
                    {"action_type": "data_export", "permission": "require_approval"},
                ],
                cost_caps={"per_run": 5.0, "daily": 25.0, "monthly": 500.0},
            )
            db.add(default_scope)

        scope_id = default_scope.id

    # Merge validation metadata into config so downstream discovery knows
    # the confirmed base_url / zone / user_id without re-probing. Never store
    # the token itself in config — access_token is the secured column.
    merged_config = dict(body.config or {})
    if validation.metadata:
        for key, value in validation.metadata.items():
            if value is None:
                continue
            merged_config.setdefault(key, value)
    if validation.provider_unreachable:
        merged_config["_validation_degraded"] = True

    connection = PlatformConnection(
        id=connection_id,
        user_id=user.id,
        platform=platform,
        status="connected",
        webhook_url=webhook_url,
        webhook_secret=webhook_secret,
        scope_id=scope_id,
        config=merged_config,
    )
    set_access_token(connection, body.access_token)
    set_refresh_token(connection, body.refresh_token)
    db.add(connection)
    await db.commit()
    await db.refresh(connection)

    await audit_log(
        db, user.id, "platform_connected", "platform_connection", connection.id,
        details={"platform": platform, "provider_reachable": not validation.provider_unreachable},
    )

    logger.info(
        "Platform connected: %s (connection %s) for user %s",
        platform, connection.id, user.id,
    )
    return connection, validation


# ── Endpoints ──


@router.get("")
async def list_connections(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all platform connections for the current user."""
    result = await db.execute(
        select(PlatformConnection)
        .where(PlatformConnection.user_id == user.id)
        .order_by(desc(PlatformConnection.created_at))
    )
    connections = result.scalars().all()
    return {"connections": [_connection_to_dict(c) for c in connections]}


async def _auto_sync_on_connect(conn: PlatformConnection, user: User, db: AsyncSession) -> dict:
    """Best-effort agent discovery right after a successful connect.

    Non-fatal: if the platform's list endpoint fails we return counts=0 and
    let the user trigger a manual sync later. Runs only when we have an
    access_token — there's nothing to discover without one.
    """
    from platform_clients import discover_agents as _discover

    token = get_access_token(conn)
    if not token or conn.platform not in ("zapier", "make", "n8n", "elevenlabs", "gumloop"):
        return {"agents_discovered": 0, "agents_created": 0}

    try:
        discovered = await _discover(conn.platform, token, conn.config or {})
    except Exception as e:  # noqa: BLE001 — best-effort
        logger.warning("Auto-sync for %s failed: %s", conn.platform, e)
        return {"agents_discovered": 0, "agents_created": 0, "sync_error": str(e)[:200]}

    created = 0
    for agent_data in discovered:
        ext_id = agent_data.get("external_id", "")
        if not ext_id:
            continue
        existing = (await db.execute(
            select(DiscoveredAgent).where(
                and_(
                    DiscoveredAgent.connection_id == conn.id,
                    DiscoveredAgent.external_id == ext_id,
                )
            )
        )).scalar_one_or_none()
        if existing:
            continue
        db.add(DiscoveredAgent(
            id=new_id(),
            user_id=user.id,
            connection_id=conn.id,
            platform=conn.platform,
            external_id=ext_id,
            name=agent_data.get("name", "Unknown"),
            description=agent_data.get("description", ""),
            status=agent_data.get("status", "active"),
            metadata_=agent_data.get("metadata", {}),
        ))
        created += 1

    conn.last_sync_at = datetime.now(timezone.utc)
    conn.discovered_agents = (conn.discovered_agents or 0) + created
    await db.commit()
    await db.refresh(conn)
    return {"agents_discovered": len(discovered), "agents_created": created}


def _connect_response(conn: PlatformConnection, validation: ValidationResult, sync: dict, hint: str) -> dict:
    payload = {
        "connection": _connection_to_dict(conn),
        "webhook_secret": conn.webhook_secret,
        "setup_hint": hint,
        "validated": not validation.provider_unreachable,
        "agents_discovered": sync.get("agents_discovered", 0),
        "agents_created": sync.get("agents_created", 0),
    }
    if validation.provider_unreachable:
        payload["warning"] = (
            f"Could not reach {conn.platform} to verify the credential — "
            "connection saved. Click Sync once the provider is reachable."
        )
    if sync.get("sync_error"):
        payload["sync_error"] = sync["sync_error"]
    return payload


@router.post("/zapier")
async def connect_zapier(
    body: ConnectPlatformBody = ConnectPlatformBody(),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Connect Zapier to Stryda governance. Validates the API key against
    Zapier's REST API, then discovers Zaps."""
    conn, validation = await _create_connection("zapier", body, user, db)
    sync = await _auto_sync_on_connect(conn, user, db)
    return _connect_response(
        conn, validation, sync,
        "Add a Webhooks by Zapier action in your Zap pointing to the webhook_url.",
    )


@router.post("/make")
async def connect_make(
    body: ConnectPlatformBody = ConnectPlatformBody(),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Connect Make to Stryda governance. Validates the zone-scoped API
    token against Make, then discovers scenarios."""
    conn, validation = await _create_connection("make", body, user, db)
    sync = await _auto_sync_on_connect(conn, user, db)
    return _connect_response(
        conn, validation, sync,
        "Add an HTTP module in your Make scenario pointing to the webhook_url.",
    )


@router.post("/n8n")
async def connect_n8n(
    body: ConnectPlatformBody = ConnectPlatformBody(),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Connect an n8n instance (Cloud or self-hosted). Validates the API
    key against the instance's /api/v1/workflows endpoint."""
    conn, validation = await _create_connection("n8n", body, user, db)
    sync = await _auto_sync_on_connect(conn, user, db)
    return _connect_response(
        conn, validation, sync,
        "Add an HTTP Request node before any AI action in your n8n workflow.",
    )


@router.post("/gumloop")
async def connect_gumloop(
    body: ConnectPlatformBody = ConnectPlatformBody(),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Connect Gumloop to Stryda governance. Gumloop's API surface is
    evolving, so validation is best-effort — a degraded warning is surfaced
    if probing fails."""
    conn, validation = await _create_connection("gumloop", body, user, db)
    sync = await _auto_sync_on_connect(conn, user, db)
    return _connect_response(
        conn, validation, sync,
        "Add an HTTP Request node in your Gumloop flow pointing to the webhook_url.",
    )


@router.post("/elevenlabs")
async def connect_elevenlabs(
    body: ConnectPlatformBody = ConnectPlatformBody(),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Connect ElevenLabs to Stryda governance. Validates the xi-api-key
    header against /v1/user, then discovers agents and voices."""
    conn, validation = await _create_connection("elevenlabs", body, user, db)
    sync = await _auto_sync_on_connect(conn, user, db)
    return _connect_response(
        conn, validation, sync,
        "Add a webhook URL in your ElevenLabs agent settings pointing to the webhook_url.",
    )


@router.post("/claude")
async def connect_claude(
    body: ConnectPlatformBody = ConnectPlatformBody(),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Register Claude as an MCP client. Issues a bearer token that Claude
    Desktop / Cursor uses to authenticate against /api/mcp/*."""
    conn, validation = await _create_connection("claude", body, user, db)
    return _connect_response(
        conn, validation, {},
        "Paste the MCP server URL (https://mcp.stryda.ai/api/mcp) and bearer token into Claude's MCP Servers settings.",
    )


@router.delete("/{connection_id}")
async def disconnect_platform(
    connection_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Disconnect a platform connection."""
    result = await db.execute(
        select(PlatformConnection).where(
            and_(
                PlatformConnection.id == connection_id,
                PlatformConnection.user_id == user.id,
            )
        )
    )
    conn = result.scalar_one_or_none()
    if not conn:
        raise HTTPException(status_code=404, detail="Connection not found")

    conn.status = "disconnected"
    set_access_token(conn, None)
    set_refresh_token(conn, None)
    conn.updated_at = datetime.now(timezone.utc)
    await db.commit()

    await audit_log(
        db, user.id, "platform_disconnected", "platform_connection", connection_id,
        details={"platform": conn.platform},
    )

    logger.info("Platform disconnected: %s (%s)", conn.platform, connection_id)
    return {"disconnected": True, "id": connection_id, "platform": conn.platform}


@router.post("/{connection_id}/sync")
async def sync_agents(
    connection_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Discover agents from the connected platform via its API.

    Calls the platform's real API (Zapier, Make, n8n, ElevenLabs, Gumloop)
    to list agents/workflows/voices. Creates or updates DiscoveredAgent records
    for each one found. Requires a valid access_token on the connection.
    """
    from platform_clients import discover_agents as _discover

    result = await db.execute(
        select(PlatformConnection).where(
            and_(
                PlatformConnection.id == connection_id,
                PlatformConnection.user_id == user.id,
            )
        )
    )
    conn = result.scalar_one_or_none()
    if not conn:
        raise HTTPException(status_code=404, detail="Connection not found")
    if conn.status != "connected":
        raise HTTPException(status_code=400, detail="Connection is not active")

    access_token = get_access_token(conn)
    config = conn.config or {}

    # Call the platform's real API to discover agents
    discovered = []
    api_error = None
    try:
        discovered = await _discover(conn.platform, access_token, config)
    except Exception as e:
        api_error = str(e)[:200]
        logger.error(f"Platform sync failed for {conn.platform}: {e}")

    # Upsert discovered agents into the database
    created_count = 0
    updated_count = 0
    for agent_data in discovered:
        ext_id = agent_data.get("external_id", "")
        if not ext_id:
            continue

        # Check if already exists
        existing = await db.execute(
            select(DiscoveredAgent).where(
                and_(
                    DiscoveredAgent.connection_id == connection_id,
                    DiscoveredAgent.external_id == ext_id,
                )
            )
        )
        existing_agent = existing.scalar_one_or_none()

        if existing_agent:
            # Update existing
            existing_agent.name = agent_data.get("name", existing_agent.name)
            existing_agent.description = agent_data.get("description", existing_agent.description)
            existing_agent.status = agent_data.get("status", existing_agent.status)
            existing_agent.metadata_ = agent_data.get("metadata", existing_agent.metadata_)
            updated_count += 1
        else:
            # Create new
            new_agent = DiscoveredAgent(
                id=new_id(),
                user_id=user.id,
                connection_id=connection_id,
                platform=conn.platform,
                external_id=ext_id,
                name=agent_data.get("name", "Unknown"),
                description=agent_data.get("description", ""),
                status=agent_data.get("status", "active"),
                metadata_=agent_data.get("metadata", {}),
            )
            db.add(new_agent)
            created_count += 1

    # Update connection sync metadata. SQLAlchemy autoflushes pending
    # ``db.add`` rows before any subsequent ``execute()``, so the COUNT
    # below already includes the newly-created agents — adding
    # ``created_count`` on top of it would double-count.
    total_count = await db.execute(
        select(func.count(DiscoveredAgent.id)).where(
            DiscoveredAgent.connection_id == connection_id
        )
    )
    agent_count = total_count.scalar() or 0

    conn.last_sync_at = datetime.now(timezone.utc)
    conn.discovered_agents = agent_count
    conn.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(conn)

    logger.info(
        "Sync completed for %s connection %s: %d discovered (%d new, %d updated)",
        conn.platform, connection_id, len(discovered), created_count, updated_count,
    )

    response = {
        "connection": _connection_to_dict(conn),
        "agents_discovered": len(discovered),
        "agents_created": created_count,
        "agents_updated": updated_count,
        "total_agents": agent_count,
    }
    if api_error:
        response["api_error"] = api_error
    if not access_token:
        response["warning"] = (
            f"No access token configured for this {conn.platform} connection. "
            f"Add your {conn.platform} API key via the connection settings to enable agent discovery."
        )

    return response


@router.post("/{connection_id}/agents/{agent_id}/pull-runs")
async def pull_agent_runs(
    connection_id: str,
    agent_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Pull recent run history for a discovered agent from the platform API.

    Fetches execution logs, errors, and costs from the external platform
    and stores them in the accountability ledger for governance tracking.
    """
    from platform_clients import pull_runs as _pull_runs
    from models import AccountabilityLedger

    # Verify connection
    conn = (await db.execute(
        select(PlatformConnection).where(
            and_(PlatformConnection.id == connection_id, PlatformConnection.user_id == user.id)
        )
    )).scalar_one_or_none()
    if not conn:
        raise HTTPException(status_code=404, detail="Connection not found")

    # Verify agent
    agent = (await db.execute(
        select(DiscoveredAgent).where(
            and_(DiscoveredAgent.id == agent_id, DiscoveredAgent.connection_id == connection_id)
        )
    )).scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    access_token = get_access_token(conn)
    config = conn.config or {}

    if not access_token:
        return {
            "warning": f"No access token for {conn.platform}. Add your API key to pull run data.",
            "runs_imported": 0,
        }

    # Pull runs from platform API
    runs = []
    try:
        runs = await _pull_runs(
            conn.platform, access_token, agent.external_id, config,
            since=agent.last_action_at,
        )
    except Exception as e:
        logger.error(f"Pull runs failed for {conn.platform} agent {agent.external_id}: {e}")
        return {"error": str(e)[:200], "runs_imported": 0}

    # Import runs as ledger entries + data lake for full storage
    from models import AgentDataLake
    import hashlib as _hashlib, json as _json

    imported = 0
    for run_data in runs:
        ext_id = run_data.get("external_id", "")
        run_status = run_data.get("status", "unknown")
        run_detail = {
            "external_run_id": ext_id,
            "steps": run_data.get("steps", 0),
            "error": run_data.get("error"),
            "started_at": run_data.get("started_at"),
            "completed_at": run_data.get("completed_at"),
            "metadata": run_data.get("metadata", {}),
        }

        # F8 fix (2026-04-26): route through append_observation so the row
        # lands on the per-user hash chain with correct integrity_hash +
        # previous_hash. The previous direct construction here didn't set
        # integrity_hash at all, silently breaking /api/ledger/verify for
        # every user with imported runs.
        from governance_engine import append_observation
        await append_observation(
            db,
            user_id=user.id,
            agent_id=agent.external_id,
            agent_name=agent.name,
            action_type=f"platform_run_{run_status}",
            action_detail=run_detail,
            source_platform=conn.platform,
            authorization_reason=f"Imported from {conn.platform} run history",
            cost_usd=run_data.get("cost_estimate", 0.0),
        )

        # Store full run data in data lake
        lake_hash = _hashlib.sha256(
            _json.dumps(run_data, sort_keys=True, default=str).encode()
        ).hexdigest()
        lake_entry = AgentDataLake(
            id=new_id(),
            user_id=user.id,
            agent_id=agent.id,
            connection_id=connection_id,
            platform=conn.platform,
            external_run_id=ext_id,
            external_agent_id=agent.external_id,
            event_type="run_completed" if run_status == "completed" else f"run_{run_status}",
            run_status=run_status,
            run_started_at=datetime.fromisoformat(run_data["started_at"]) if run_data.get("started_at") else None,
            run_completed_at=datetime.fromisoformat(run_data["completed_at"]) if run_data.get("completed_at") else None,
            total_steps=run_data.get("steps", 0),
            input_data=run_detail,
            output_data=run_data.get("metadata", {}),
            error_data={"error": run_data.get("error")} if run_data.get("error") else {},
            cost_usd=run_data.get("cost_estimate", 0.0),
            raw_payload=run_data,
            data_hash=lake_hash,
        )
        db.add(lake_entry)
        imported += 1

    # Update agent stats
    if runs:
        agent.action_count = (agent.action_count or 0) + imported
        agent.last_action_at = datetime.now(timezone.utc)
        total_cost = sum(r.get("cost_estimate", 0.0) for r in runs)
        agent.cost_total = (agent.cost_total or 0.0) + total_cost

    await db.commit()

    return {
        "runs_imported": imported,
        "total_runs_found": len(runs),
        "agent": _agent_to_dict(agent),
        "platform": conn.platform,
    }


@router.get("/{connection_id}/agents")
async def list_discovered_agents(
    connection_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all discovered agents for a specific platform connection."""
    # Verify connection belongs to user
    conn_result = await db.execute(
        select(PlatformConnection).where(
            and_(
                PlatformConnection.id == connection_id,
                PlatformConnection.user_id == user.id,
            )
        )
    )
    conn = conn_result.scalar_one_or_none()
    if not conn:
        raise HTTPException(status_code=404, detail="Connection not found")

    result = await db.execute(
        select(DiscoveredAgent)
        .where(
            and_(
                DiscoveredAgent.connection_id == connection_id,
                DiscoveredAgent.user_id == user.id,
            )
        )
        .order_by(desc(DiscoveredAgent.created_at))
    )
    agents = result.scalars().all()
    return {
        "agents": [_agent_to_dict(a) for a in agents],
        "connection_id": connection_id,
        "platform": conn.platform,
    }


@router.put("/{connection_id}/agents/{agent_id}/scope")
async def assign_agent_scope(
    connection_id: str,
    agent_id: str,
    body: AssignScopeBody,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Assign a governance scope to a discovered agent."""
    # Verify connection
    conn_result = await db.execute(
        select(PlatformConnection).where(
            and_(
                PlatformConnection.id == connection_id,
                PlatformConnection.user_id == user.id,
            )
        )
    )
    if not conn_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Connection not found")

    # Find agent
    agent_result = await db.execute(
        select(DiscoveredAgent).where(
            and_(
                DiscoveredAgent.id == agent_id,
                DiscoveredAgent.connection_id == connection_id,
                DiscoveredAgent.user_id == user.id,
            )
        )
    )
    agent = agent_result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    # Verify scope exists and belongs to user
    scope_result = await db.execute(
        select(AuthorizationScope).where(
            and_(
                AuthorizationScope.id == body.scope_id,
                AuthorizationScope.user_id == user.id,
            )
        )
    )
    if not scope_result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Scope not found")

    agent.scope_id = body.scope_id
    await db.commit()
    await db.refresh(agent)

    logger.info(
        "Scope %s assigned to discovered agent %s (%s)",
        body.scope_id, agent.name, agent.id,
    )
    return {"agent": _agent_to_dict(agent)}


@router.get("/setup/{platform}")
async def get_setup_instructions(
    platform: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get platform-specific setup instructions including webhook URL and code snippets."""
    if platform not in SUPPORTED_PLATFORMS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported platform: {platform}. Supported: {', '.join(sorted(SUPPORTED_PLATFORMS))}",
        )

    # Find existing connection or generate preview values
    result = await db.execute(
        select(PlatformConnection).where(
            and_(
                PlatformConnection.user_id == user.id,
                PlatformConnection.platform == platform,
                PlatformConnection.status == "connected",
            )
        )
    )
    conn = result.scalar_one_or_none()

    webhook_url = conn.webhook_url if conn else ""
    webhook_secret = conn.webhook_secret if conn else ""
    connection_id = conn.id if conn else None

    if platform == "zapier":
        if not conn:
            return {
                "platform": "zapier",
                "connection_id": None,
                "connected": False,
                "error": "Click 'Get Webhook URL' above to generate your Stryda webhook URL. No API key needed.",
                "steps": ["1. Click 'Get Webhook URL' above to generate your webhook URL."],
                "webhook_url": "",
                "webhook_secret": "",
            }

        zap_steps = [
                f"1. Open your Zap in the Zapier editor",
                f"2. Add a 'Webhooks by Zapier' action step BEFORE any action you want governed",
                f"3. Choose 'POST' as the action event",
                f"4. Set the URL to: {webhook_url}",
                f"5. Set Payload Type to 'JSON'",
                f"6. Map your Zap data fields to the payload (see Configuration below)",
                f"7. Add a Filter step after the webhook: only continue if result = 'authorized'",
                f"8. If result is 'escalated' or 'denied', the Zap stops — a human reviews in Stryda",
        ]
        zap_snippet = (
                "// Zapier Code step (alternative to Webhooks action)\n"
                "const response = await fetch('" + webhook_url + "', {\n"
                "  method: 'POST',\n"
                "  headers: {\n"
                "    'Content-Type': 'application/json',\n"
                "    'X-Webhook-Secret': '" + webhook_secret + "'\n"
                "  },\n"
                "  body: JSON.stringify({\n"
                "    agent_id: inputData.zap_id,\n"
                "    action_type: inputData.action_type || 'api_call',\n"
                "    action_detail: { description: inputData.description },\n"
                "    cost_estimate: parseFloat(inputData.cost || '0.01'),\n"
                "    source_platform: 'zapier'\n"
                "  })\n"
                "});\n"
                "const result = await response.json();\n"
                "if (result.result !== 'authorized') {\n"
                "  throw new Error(`Action ${result.result}: ${result.reason}`);\n"
                "}\n"
                "return result;"
        )

        return {
            "platform": "zapier",
            "connection_id": connection_id,
            "connected": True,
            "webhook_url": webhook_url,
            "webhook_secret": webhook_secret,
            "description": "Zapier has two products: Zaps (linear workflows) and Zapier Agents (autonomous). Stryda governs both with different integration models.",
            # Flat steps/code_snippet for frontend compatibility
            "steps": zap_steps,
            "code_snippet": zap_snippet,

            # ── For Zaps (linear workflows) — full enforcement ──
            "zaps": {
                "integration_mode": "webhook_step",
                "coverage": "full",
                "description": "Zaps follow a fixed trigger→action sequence. Insert a Stryda webhook step before any action to get real-time governance enforcement.",
                "steps": zap_steps,
                "code_snippet": zap_snippet,
                "example_payload": {
                    "agent_id": "{{zap_id}}",
                    "action_type": "email_send",
                    "action_detail": {
                        "to": "{{email}}",
                        "subject": "{{subject}}",
                        "body_preview": "{{body_preview}}",
                    },
                    "cost_estimate": 0.01,
                    "source_platform": "zapier",
                },
                "example_filter": {
                    "field": "{{webhook_response__result}}",
                    "condition": "Text exactly matches",
                    "value": "authorized",
                },
            },

            # ── For Zapier Agents (autonomous) — tool-call integration ──
            "zapier_agents": {
                "integration_mode": "tool_call",
                "coverage": "partial",
                "description": (
                    "Zapier Agents are autonomous — they reason and decide actions dynamically at runtime. "
                    "You cannot insert a webhook step into their decision loop like you can with Zaps. "
                    "Instead, configure the agent to call Stryda as an external tool before any consequential action."
                ),
                "steps": [
                    "1. Open your Zapier Agent configuration",
                    "2. Add a custom tool / HTTP action to the agent's available tools",
                    f"3. Set the tool URL to: {webhook_url}",
                    "4. Set the tool method to POST with JSON body",
                    "5. In the agent's system prompt, add this instruction:",
                    '   "Before sending any email, modifying any record, touching financial data, or taking any action '
                    'that could affect real systems, you MUST call the Stryda governance tool first. '
                    'Send the action_type and action_detail. Only proceed if the result is authorized. '
                    'If the result is escalated or denied, stop and tell the user why."',
                    "6. Test the agent — it should call Stryda before consequential actions",
                ],
                "limitations": [
                    "Relies on the agent following its system prompt instructions",
                    "The agent could skip the governance check if it reasons around the instruction",
                    "This is middleware integration, not enforced infrastructure",
                    "For mission-critical governance, use Zaps instead of Zapier Agents",
                ],
                "system_prompt_snippet": (
                    "GOVERNANCE RULE: Before taking ANY action that modifies external systems "
                    "(sending emails, updating CRM records, processing payments, deleting data, "
                    "or calling external APIs), you MUST first call the Stryda governance tool.\n\n"
                    "Send a POST request to " + webhook_url + " with:\n"
                    '{"agent_id": "YOUR_AGENT_ID", "action_type": "the_action", '
                    '"action_detail": {"description": "what you are about to do"}, '
                    '"cost_estimate": 0.01, "source_platform": "zapier_agent"}\n\n'
                    "Check the response:\n"
                    "- If result is 'authorized': proceed with the action\n"
                    "- If result is 'escalated': STOP and tell the user a human needs to approve this\n"
                    "- If result is 'denied': STOP and tell the user why the action was blocked"
                ),
            },
        }

    elif platform == "make":
        if not conn:
            return {
                "platform": "make",
                "connection_id": None,
                "connected": False,
                "error": "Click 'Get Webhook URL' above to generate your Stryda webhook URL. No API key needed.",
                "steps": ["1. Click 'Get Webhook URL' above to generate your webhook URL."],
                "webhook_url": "",
                "webhook_secret": "",
            }

        return {
            "platform": "make",
            "connection_id": connection_id,
            "connected": conn is not None,
            "steps": [
                "1. Connect Make.com above to generate your unique webhook URL",
                "2. Open your Make.com scenario in the scenario editor",
                "3. Add an HTTP 'Make a request' module before any AI action module in your scenario",
                "4. Set URL to the webhook URL below",
                "5. Set Method to POST",
                "6. Set Body type to 'Raw' and Content type to 'JSON (application/json)'",
                "7. Paste the JSON body template and map your scenario variables using Make.com's module output mapping (e.g. {{1.scenario_id}})",
                "8. Add a Router module after the HTTP module to branch your scenario",
                "9. Route 1 (authorized): add a filter where {{3.data.result}} equals 'authorized' -> connect to your AI action module",
                "10. Route 2 (blocked): add a filter where {{3.data.result}} does not equal 'authorized' -> connect to a notification module (e.g. Slack, Email) or a flow-control 'Stop' module",
                "11. Click 'Run once' in the scenario editor to test the governance check end-to-end",
            ],
            "webhook_url": webhook_url,
            "webhook_secret": webhook_secret,
            "example_payload": {
                "agent_id": "{{scenario_id}}",
                "action_type": "api_call",
                "action_detail": {
                    "module": "{{module_name}}",
                    "operation": "{{operation}}",
                    "target": "{{target_app}}",
                },
                "cost_estimate": 0.01,
                "source_platform": "make",
            },
            "make_json_body_template": (
                '{\n'
                '  "agent_id": "{{1.scenario_id}}",\n'
                '  "action_type": "{{2.action_type}}",\n'
                '  "action_detail": {\n'
                '    "module": "{{2.module_name}}",\n'
                '    "operation": "{{2.operation}}"\n'
                '  },\n'
                '  "cost_estimate": 0.01,\n'
                '  "source_platform": "make"\n'
                '}'
            ),
            "make_filter_expression": {
                "condition": "{{3.data.result}} equal to authorized",
                "label": "Only if Stryda authorized",
            },
            "code_snippet": (
                "// Make.com scenario — HTTP module configuration\n"
                "// Module: HTTP > Make a request\n"
                "// Place this module before any AI action module in your scenario\n"
                "{\n"
                '  "url": "' + webhook_url + '",\n'
                '  "method": "POST",\n'
                '  "headers": [\n'
                '    { "name": "Content-Type", "value": "application/json" },\n'
                '    { "name": "X-Webhook-Secret", "value": "' + webhook_secret + '" }\n'
                "  ],\n"
                '  "body": "{\\"agent_id\\": \\"{{1.scenario_id}}\\", '
                '\\"action_type\\": \\"{{2.action_type}}\\", '
                '\\"action_detail\\": {\\"module\\": \\"{{2.module_name}}\\", '
                '\\"operation\\": \\"{{2.operation}}\\"}, '
                '\\"cost_estimate\\": 0.01, '
                '\\"source_platform\\": \\"make\\"}"\n'
                "}"
            ),
        }

    elif platform == "n8n":
        if not conn:
            return {
                "platform": "n8n",
                "connection_id": None,
                "connected": False,
                "error": "Click 'Get Webhook URL' above to generate your Stryda webhook URL. No API key needed.",
                "steps": ["1. Click 'Get Webhook URL' above to generate your webhook URL."],
                "webhook_url": "",
                "webhook_secret": "",
            }

        return {
            "platform": "n8n",
            "connection_id": connection_id,
            "connected": True,
            "integration_quality": "best",
            "description": (
                "n8n is the cleanest integration. Every workflow is a sequence of nodes. "
                "Add an HTTP Request node pointing to Stryda before any action node. "
                "n8n also supports native webhooks and callbacks, which means the "
                "pause-and-resume escalation flow works end-to-end — when a human approves "
                "in Stryda, n8n can resume the workflow automatically."
            ),
            "steps": [
                "1. Open your workflow in the n8n editor",
                "2. Add an 'HTTP Request' node BEFORE any action node you want governed",
                "3. Set Method to POST",
                f"4. Set URL to: {webhook_url}",
                "5. Set Body Content Type to 'JSON'",
                "6. Map your workflow fields to the JSON body (see template below)",
                "7. Add an 'IF' node after the HTTP Request",
                "8. Condition: {{$json.result}} equals 'authorized'",
                "9. True branch → connect to your action node (email, CRM update, etc.)",
                "10. False branch → connect to a 'Stop and Error' node or notification",
            ],
            "escalation_callback": {
                "description": (
                    "n8n supports pause-and-resume for escalated actions. When Stryda escalates "
                    "an action, the workflow pauses. When a human approves in Stryda, a callback "
                    "webhook resumes the n8n workflow automatically."
                ),
                "steps": [
                    "1. In the 'IF' node's False branch, add a 'Wait' node",
                    "2. Set the Wait node to 'Resume on webhook call'",
                    "3. Copy the Wait node's webhook URL",
                    "4. In Stryda, go to the agent's escalation settings",
                    "5. Set the callback URL to the Wait node's webhook URL",
                    "6. When a human approves in Stryda, n8n automatically resumes the workflow",
                ],
            },
            "webhook_url": webhook_url,
            "webhook_secret": webhook_secret,
            "example_payload": {
                "agent_id": "={{$workflow.id}}",
                "action_type": "api_call",
                "action_detail": {
                    "workflow_name": "={{$workflow.name}}",
                    "node_name": "={{$node.name}}",
                    "operation": "={{$json.operation}}",
                },
                "cost_estimate": 0.01,
                "source_platform": "n8n",
            },
            "n8n_workflow_template": {
                "name": "Stryda Governance Check",
                "nodes": [
                    {
                        "name": "Stryda Governance",
                        "type": "n8n-nodes-base.httpRequest",
                        "position": [250, 300],
                        "parameters": {
                            "method": "POST",
                            "url": webhook_url,
                            "sendBody": True,
                            "bodyParameters": {
                                "parameters": [
                                    {"name": "agent_id", "value": "={{$workflow.id}}"},
                                    {"name": "action_type", "value": "api_call"},
                                    {"name": "cost_estimate", "value": "0.01"},
                                    {"name": "source_platform", "value": "n8n"},
                                ],
                            },
                            "headerParameters": {
                                "parameters": [
                                    {"name": "X-Webhook-Secret", "value": webhook_secret},
                                ],
                            },
                        },
                    },
                    {
                        "name": "Authorized?",
                        "type": "n8n-nodes-base.if",
                        "position": [450, 300],
                        "parameters": {
                            "conditions": {
                                "string": [
                                    {
                                        "value1": "={{$json.result}}",
                                        "operation": "equal",
                                        "value2": "authorized",
                                    }
                                ],
                            },
                        },
                    },
                ],
                "connections": {
                    "Stryda Governance": {
                        "main": [[{"node": "Authorized?", "type": "main", "index": 0}]]
                    },
                },
            },
            "n8n_code_snippet": (
                "// n8n Function node alternative\n"
                "const response = await $http.request({\n"
                "  method: 'POST',\n"
                "  url: '" + webhook_url + "',\n"
                "  headers: { 'X-Webhook-Secret': '" + webhook_secret + "' },\n"
                "  body: {\n"
                "    agent_id: $workflow.id,\n"
                "    action_type: 'api_call',\n"
                "    action_detail: { node: $node.name },\n"
                "    cost_estimate: 0.01,\n"
                "    source_platform: 'n8n'\n"
                "  }\n"
                "});\n"
                "if (response.result !== 'authorized') {\n"
                "  throw new Error(`Blocked by Stryda: ${response.reason}`);\n"
                "}\n"
                "return [{ json: response }];"
            ),
        }

    elif platform == "gumloop":
        if not conn:
            return {
                "platform": "gumloop",
                "connection_id": None,
                "connected": False,
                "error": "Click 'Get Webhook URL' above to generate your Stryda webhook URL. No API key needed.",
                "steps": ["1. Click 'Get Webhook URL' above to generate your webhook URL."],
                "webhook_url": "",
                "webhook_secret": "",
            }

        return {
            "platform": "gumloop",
            "connection_id": connection_id,
            "connected": True,
            "steps": [
                "1. Connect Gumloop above to generate your unique webhook URL",
                "2. Open your Gumloop flow in the editor",
                "3. Add an HTTP Request node before any AI action node in your flow",
                "4. Set the method to POST",
                "5. Paste the webhook URL below into the URL field",
                "6. Set the body to JSON format and use the payload template below",
                "7. Map your flow variables: agent_id, action_type, action_detail, and cost_estimate",
                "8. Add a conditional node after the HTTP Request node",
                "9. Check if the response result equals 'authorized' before continuing",
                "10. Run a test to verify the governance check works end-to-end",
            ],
            "webhook_url": webhook_url,
            "webhook_secret": webhook_secret,
            "example_payload": {
                "agent_id": "{{flow_id}}",
                "action_type": "api_call",
                "action_detail": {
                    "flow_name": "{{flow_name}}",
                    "node": "{{node_name}}",
                    "operation": "{{operation}}",
                },
                "cost_estimate": 0.01,
                "source_platform": "gumloop",
            },
            "code_snippet": (
                "// Gumloop HTTP Request node configuration\n"
                "// Add this as an HTTP Request node in your Gumloop flow\n"
                "{\n"
                '  "method": "POST",\n'
                '  "url": "' + webhook_url + '",\n'
                '  "headers": {\n'
                '    "Content-Type": "application/json",\n'
                '    "X-Webhook-Secret": "' + webhook_secret + '"\n'
                "  },\n"
                '  "body": {\n'
                '    "agent_id": "{{flow_id}}",\n'
                '    "action_type": "api_call",\n'
                '    "action_detail": {\n'
                '      "flow_name": "{{flow_name}}",\n'
                '      "node": "{{node_name}}",\n'
                '      "operation": "{{operation}}"\n'
                "    },\n"
                '    "cost_estimate": 0.01,\n'
                '    "source_platform": "gumloop"\n'
                "  }\n"
                "}"
            ),
        }

    elif platform == "elevenlabs":
        if not conn:
            return {
                "platform": "elevenlabs",
                "connection_id": None,
                "connected": False,
                "error": "Click 'Get Webhook URL' above to generate your Stryda webhook URL. No API key needed.",
                "steps": ["1. Click 'Get Webhook URL' above to generate your webhook URL."],
                "webhook_url": "",
                "webhook_secret": "",
            }

        return {
            "platform": "elevenlabs",
            "connection_id": connection_id,
            "connected": True,
            "steps": [
                "1. Connect ElevenLabs above to generate your unique webhook URL",
                "2. Go to your ElevenLabs agent settings in the ElevenLabs dashboard",
                "3. Navigate to the webhook configuration section",
                "4. Add a new webhook URL and paste the Stryda webhook URL below",
                "5. Configure the payload to include agent_id, action_type (e.g. 'voice_synthesis', 'text_to_speech'), and action_detail with your voice settings",
                "6. Set the webhook to fire before voice generation actions",
                "7. The webhook will return AUTHORIZED, ESCALATED, or DENIED",
                "8. Configure ElevenLabs to only proceed with voice generation if the result is 'authorized'",
                "9. Test the webhook by triggering a voice synthesis request",
            ],
            "webhook_url": webhook_url,
            "webhook_secret": webhook_secret,
            "example_payload": {
                "agent_id": "{{agent_id}}",
                "action_type": "voice_synthesis",
                "action_detail": {
                    "voice_id": "{{voice_id}}",
                    "voice_name": "{{voice_name}}",
                    "model_id": "{{model_id}}",
                    "text_length": "{{text_length}}",
                    "output_format": "mp3_44100_128",
                },
                "cost_estimate": 0.05,
                "source_platform": "elevenlabs",
            },
            "code_snippet": (
                "// ElevenLabs webhook payload configuration\n"
                "// Configure this in your ElevenLabs agent webhook settings\n"
                "{\n"
                '  "url": "' + webhook_url + '",\n'
                '  "method": "POST",\n'
                '  "headers": {\n'
                '    "Content-Type": "application/json",\n'
                '    "X-Webhook-Secret": "' + webhook_secret + '"\n'
                "  },\n"
                '  "body": {\n'
                '    "agent_id": "{{agent_id}}",\n'
                '    "action_type": "text_to_speech",\n'
                '    "action_detail": {\n'
                '      "voice_id": "{{voice_id}}",\n'
                '      "voice_name": "{{voice_name}}",\n'
                '      "model_id": "eleven_multilingual_v2",\n'
                '      "text_length": 500,\n'
                '      "output_format": "mp3_44100_128"\n'
                "    },\n"
                '    "cost_estimate": 0.05,\n'
                '    "source_platform": "elevenlabs"\n'
                "  }\n"
                "}"
            ),
        }

    if platform == "claude":
        if not conn:
            return {
                "platform": "claude",
                "connection_id": None,
                "connected": False,
                "error": "Click 'Connect' above to generate your Stryda MCP credentials.",
                "steps": ["1. Click Connect above to generate your MCP bearer token."],
                "webhook_url": "",
                "webhook_secret": "",
            }
        return {
            "platform": "claude",
            "connection_id": connection_id,
            "connected": True,
            "webhook_url": webhook_url,
            "webhook_secret": webhook_secret,
            "description": "Claude connects to Stryda natively via MCP — no webhook step required per workflow.",
            "steps": [
                "1. Open Claude settings → MCP Servers",
                "2. Click Add server",
                "3. Paste the MCP Server URL and Bearer Token from above",
                "4. Claude now has access to your Stryda tools natively — every call is governed.",
            ],
            "code_snippet": "",
        }


@router.post("/{connection_id}/regenerate-secret")
async def regenerate_webhook_secret(
    connection_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Rotate the webhook/MCP bearer token. Invalidates the previous secret immediately."""
    result = await db.execute(
        select(PlatformConnection).where(
            and_(
                PlatformConnection.id == connection_id,
                PlatformConnection.user_id == user.id,
            )
        )
    )
    conn = result.scalar_one_or_none()
    if not conn:
        raise HTTPException(status_code=404, detail="Connection not found")

    new_secret = _generate_webhook_secret()
    conn.webhook_secret = new_secret
    conn.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(conn)

    await audit_log(
        db, user.id, "webhook_secret_regenerated", "platform_connection", connection_id,
        details={"platform": conn.platform},
    )

    logger.info("Webhook secret rotated for %s connection %s", conn.platform, connection_id)
    return {
        "connection_id": connection_id,
        "webhook_secret": new_secret,
        "rotated_at": conn.updated_at.isoformat(),
    }


@router.post("/{connection_id}/verify")
async def verify_connection(
    connection_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Verify a platform connection by checking if any webhook events have been received.

    Returns honest status — does NOT fake success. The connection must have
    actually received at least one webhook event from the platform.
    """
    from models import AccountabilityLedger

    result = await db.execute(
        select(PlatformConnection).where(
            and_(
                PlatformConnection.id == connection_id,
                PlatformConnection.user_id == user.id,
            )
        )
    )
    conn = result.scalar_one_or_none()
    if not conn:
        raise HTTPException(status_code=404, detail="Connection not found")

    # Check if ANY ledger entries came through this connection's webhook
    ledger_count = await db.execute(
        select(func.count()).select_from(AccountabilityLedger).where(
            and_(
                AccountabilityLedger.user_id == user.id,
                AccountabilityLedger.source_platform == conn.platform,
            )
        )
    )
    event_count = ledger_count.scalar() or 0

    # Check for discovered agents
    agent_count = await db.execute(
        select(func.count()).select_from(DiscoveredAgent).where(
            DiscoveredAgent.connection_id == connection_id,
        )
    )
    discovered = agent_count.scalar() or 0

    verified = event_count > 0

    return {
        "connection_id": connection_id,
        "platform": conn.platform,
        "verified": verified,
        "webhook_events_received": event_count,
        "discovered_agents": discovered,
        "status": conn.status,
        "message": (
            f"Connection verified — {event_count} events received from {conn.platform}"
            if verified
            else f"No webhook events received yet from {conn.platform}. "
                 f"Make sure you've added the webhook URL to your {conn.platform} "
                 f"workflow and triggered at least one test run."
        ),
    }
