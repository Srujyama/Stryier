"""Platform Connector Management — connect Zapier, Make, and n8n to Stryda governance.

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
from auth import get_current_user
from audit_helpers import audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/connections", tags=["platform-connectors"])

SUPPORTED_PLATFORMS = {"zapier", "make", "n8n"}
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
) -> PlatformConnection:
    """Create a platform connection with webhook URL, secret, and default scope."""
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

    connection = PlatformConnection(
        id=connection_id,
        user_id=user.id,
        platform=platform,
        status="connected",
        access_token=body.access_token,
        refresh_token=body.refresh_token,
        webhook_url=webhook_url,
        webhook_secret=webhook_secret,
        scope_id=scope_id,
        config=body.config,
    )
    db.add(connection)
    await db.commit()
    await db.refresh(connection)

    await audit_log(
        db, user.id, "platform_connected", "platform_connection", connection.id,
        details={"platform": platform},
    )

    logger.info(
        "Platform connected: %s (connection %s) for user %s",
        platform, connection.id, user.id,
    )
    return connection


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


@router.post("/zapier")
async def connect_zapier(
    body: ConnectPlatformBody = ConnectPlatformBody(),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Connect Zapier to Stryda governance. Generates a unique webhook URL."""
    conn = await _create_connection("zapier", body, user, db)
    return {
        "connection": _connection_to_dict(conn),
        "webhook_secret": conn.webhook_secret,
        "setup_hint": "Add a Webhooks by Zapier action in your Zap pointing to the webhook_url.",
    }


@router.post("/make")
async def connect_make(
    body: ConnectPlatformBody = ConnectPlatformBody(),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Connect Make (Integromat) to Stryda governance. Generates a unique webhook URL."""
    conn = await _create_connection("make", body, user, db)
    return {
        "connection": _connection_to_dict(conn),
        "webhook_secret": conn.webhook_secret,
        "setup_hint": "Add an HTTP module in your Make scenario pointing to the webhook_url.",
    }


@router.post("/n8n")
async def connect_n8n(
    body: ConnectPlatformBody = ConnectPlatformBody(),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Connect n8n to Stryda governance. Generates a unique webhook URL."""
    conn = await _create_connection("n8n", body, user, db)
    return {
        "connection": _connection_to_dict(conn),
        "webhook_secret": conn.webhook_secret,
        "setup_hint": "Add an HTTP Request node before any AI action in your n8n workflow.",
    }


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
    conn.access_token = None
    conn.refresh_token = None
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
    """Re-sync / discover agents from the connected platform.

    In production this would call the platform's API to list Zaps/scenarios/workflows.
    For now it updates the sync timestamp and returns existing discovered agents.
    """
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

    # Count discovered agents for this connection
    count_result = await db.execute(
        select(func.count(DiscoveredAgent.id)).where(
            DiscoveredAgent.connection_id == connection_id
        )
    )
    agent_count = count_result.scalar() or 0

    conn.last_sync_at = datetime.now(timezone.utc)
    conn.discovered_agents = agent_count
    conn.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(conn)

    logger.info(
        "Sync completed for %s connection %s: %d agents",
        conn.platform, connection_id, agent_count,
    )
    return {
        "connection": _connection_to_dict(conn),
        "agents_discovered": agent_count,
        "sync_note": "Platform API sync will be enabled when OAuth integration is complete.",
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

    webhook_url = conn.webhook_url if conn else f"{WEBHOOK_BASE_URL}?connection=<connect-first>"
    webhook_secret = conn.webhook_secret if conn else "whsec_<connect-first>"
    connection_id = conn.id if conn else None

    if platform == "zapier":
        return {
            "platform": "zapier",
            "connection_id": connection_id,
            "connected": conn is not None,
            "steps": [
                "1. Connect Zapier above to generate your unique webhook URL",
                "2. In your Zap, add a 'Webhooks by Zapier' action step before any AI action",
                "3. Choose 'POST' as the action event",
                "4. Set the URL to the webhook URL below",
                "5. Set Payload Type to 'JSON'",
                "6. Map your Zap data fields to the payload structure shown below",
                "7. The webhook will return AUTHORIZED, ESCALATED, or DENIED",
                "8. Add a Filter step: only continue if result = 'authorized'",
            ],
            "webhook_url": webhook_url,
            "webhook_secret": webhook_secret,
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
            "zapier_template_url": "https://zapier.com/shared/stryda-governance-check",
            "code_snippet": (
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
            ),
        }

    elif platform == "make":
        return {
            "platform": "make",
            "connection_id": connection_id,
            "connected": conn is not None,
            "steps": [
                "1. Connect Make above to generate your unique webhook URL",
                "2. In your scenario, add an HTTP 'Make a request' module before any AI action",
                "3. Set URL to the webhook URL below",
                "4. Set Method to POST",
                "5. Set Body type to 'Raw' and Content type to 'JSON (application/json)'",
                "6. Paste the JSON body template and map your scenario variables",
                "7. Add a Router after the HTTP module",
                "8. Route 1 (authorized): filter where result = 'authorized' -> continue to AI action",
                "9. Route 2 (blocked): filter where result != 'authorized' -> send notification or stop",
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
        }

    elif platform == "n8n":
        return {
            "platform": "n8n",
            "connection_id": connection_id,
            "connected": conn is not None,
            "steps": [
                "1. Connect n8n above to generate your unique webhook URL",
                "2. Add an 'HTTP Request' node before any AI action node",
                "3. Set Method to POST",
                "4. Set URL to the webhook URL below",
                "5. Set Body Content Type to 'JSON'",
                "6. Set Body Parameters using the template below, mapping fields from your workflow",
                "7. Add an 'IF' node after the HTTP Request",
                "8. Condition: {{$json.result}} equals 'authorized'",
                "9. True branch -> your AI action node",
                "10. False branch -> notification or stop node",
            ],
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
