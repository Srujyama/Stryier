"""AI System Registry API — catalog and track all AI systems."""

import logging
from datetime import datetime, timezone
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy import select, func, desc
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import (
    User, AISystemRegistry, Workflow, Agent, Chatbot, new_id,
)
from auth import get_current_user_or_api_key as get_current_user
from audit_helpers import audit_log

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/governance/registry", tags=["governance-registry"])

VALID_SYSTEM_TYPES = {"workflow", "agent", "chatbot", "model", "api", "external"}
VALID_STATUSES = {"active", "inactive", "draft", "archived", "under_review"}
VALID_DATA_CLASSIFICATIONS = {"public", "internal", "confidential", "restricted"}


# ── Pydantic schemas ──

class RegistryCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    description: str = ""
    system_type: str = Field(..., min_length=1)
    model: str = ""
    owner: str = ""
    department: str = ""
    risk_level: str = "unassessed"
    status: str = "active"
    has_guardrails: bool = False
    has_approval_gates: bool = False
    has_budget_cap: bool = False
    is_customer_facing: bool = False
    data_classification: str = "internal"
    compliance_tags: list = []
    linked_system_id: Optional[str] = None


class RegistryUpdate(BaseModel):
    name: Optional[str] = None
    description: Optional[str] = None
    system_type: Optional[str] = None
    model: Optional[str] = None
    owner: Optional[str] = None
    department: Optional[str] = None
    risk_level: Optional[str] = None
    status: Optional[str] = None
    has_guardrails: Optional[bool] = None
    has_approval_gates: Optional[bool] = None
    has_budget_cap: Optional[bool] = None
    is_customer_facing: Optional[bool] = None
    data_classification: Optional[str] = None
    compliance_tags: Optional[list] = None
    linked_system_id: Optional[str] = None


class LinkBody(BaseModel):
    linked_system_id: str


# ── Helpers ──

def _validate_registry_fields(data: dict):
    if "system_type" in data and data["system_type"] not in VALID_SYSTEM_TYPES:
        raise HTTPException(400, f"Invalid system_type. Must be one of: {', '.join(VALID_SYSTEM_TYPES)}")
    if "status" in data and data["status"] not in VALID_STATUSES:
        raise HTTPException(400, f"Invalid status. Must be one of: {', '.join(VALID_STATUSES)}")
    if "data_classification" in data and data["data_classification"] not in VALID_DATA_CLASSIFICATIONS:
        raise HTTPException(400, f"Invalid data_classification. Must be one of: {', '.join(VALID_DATA_CLASSIFICATIONS)}")


def _entry_to_dict(e: AISystemRegistry) -> dict:
    return {
        "id": e.id,
        "name": e.name,
        "description": e.description,
        "system_type": e.system_type,
        "model": e.model,
        "owner": e.owner,
        "department": e.department,
        "risk_level": e.risk_level,
        "status": e.status,
        "has_guardrails": e.has_guardrails,
        "has_approval_gates": e.has_approval_gates,
        "has_budget_cap": e.has_budget_cap,
        "is_customer_facing": e.is_customer_facing,
        "data_classification": e.data_classification,
        "compliance_tags": e.compliance_tags or [],
        "linked_system_id": e.linked_system_id,
        "last_active_at": e.last_active_at.isoformat() if e.last_active_at else None,
        "registered_at": e.registered_at.isoformat() if e.registered_at else None,
        "updated_at": e.updated_at.isoformat() if e.updated_at else None,
    }


# ── Endpoints ──

@router.get("/stats")
async def registry_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Registry statistics."""
    result = await db.execute(
        select(AISystemRegistry).where(AISystemRegistry.user_id == user.id)
    )
    entries = result.scalars().all()

    by_type = {}
    by_risk = {}
    with_guardrails = 0
    with_approval = 0
    with_budget = 0

    for e in entries:
        by_type[e.system_type] = by_type.get(e.system_type, 0) + 1
        by_risk[e.risk_level] = by_risk.get(e.risk_level, 0) + 1
        if e.has_guardrails:
            with_guardrails += 1
        if e.has_approval_gates:
            with_approval += 1
        if e.has_budget_cap:
            with_budget += 1

    total = len(entries)
    return {
        "total": total,
        "by_type": by_type,
        "by_risk_level": by_risk,
        "with_guardrails": with_guardrails,
        "with_approval_gates": with_approval,
        "with_budget_cap": with_budget,
        "guardrail_coverage_pct": round((with_guardrails / total * 100) if total > 0 else 0, 1),
    }


async def _backfill_registry_from_agents(db: AsyncSession, user_id: str) -> None:
    """One-shot backfill for pre-2026-04-20 users: mirror every existing
    ``Agent`` row that has no matching registry entry into
    ``AISystemRegistry`` so the AI Registry page stops reading as empty.

    Idempotent: we key off ``linked_system_id`` so we never double-insert.

    Also backfills MCP clients: every PlatformConnection registered via
    /api/mcp/clients is an agent the user is governing. A user who connects
    Claude Desktop via /onboarding and then runs real ``check_action``
    calls against Stryda should see that agent on the Agents page without
    having to manually click "Register agent" — otherwise Decisions /
    Escalations shows real governance activity while Agents reads empty,
    which looks broken.
    """
    from models import PlatformConnection

    existing_agent_ids = set(
        r[0] for r in (await db.execute(
            select(AISystemRegistry.linked_system_id).where(
                AISystemRegistry.user_id == user_id,
                AISystemRegistry.system_type == "agent",
                AISystemRegistry.linked_system_id.isnot(None),
            )
        )).all()
    )
    existing_mcp_client_ids = set(
        r[0] for r in (await db.execute(
            select(AISystemRegistry.linked_system_id).where(
                AISystemRegistry.user_id == user_id,
                AISystemRegistry.system_type == "mcp_client",
                AISystemRegistry.linked_system_id.isnot(None),
            )
        )).all()
    )
    agents = (await db.execute(
        select(Agent).where(Agent.user_id == user_id)
    )).scalars().all()

    # MCP clients are stored as PlatformConnection rows with platform='claude'
    # and config.mcp_client_name set — see routes_mcp_clients.register_client.
    mcp_clients = (await db.execute(
        select(PlatformConnection).where(
            PlatformConnection.user_id == user_id,
        )
    )).scalars().all()

    inserted = 0
    for a in agents:
        if a.id in existing_agent_ids:
            continue
        db.add(AISystemRegistry(
            id=new_id(),
            user_id=user_id,
            name=a.name,
            description=a.goal or "",
            system_type="agent",
            model=a.model,
            risk_level="unassessed",
            status="active" if a.is_active else "inactive",
            has_guardrails=bool(a.guardrails_config),
            has_approval_gates=a.require_approval,
            has_budget_cap=bool((a.guardrails_config or {}).get("budget")),
            linked_system_id=a.id,
        ))
        inserted += 1

    for conn in mcp_clients:
        cfg = conn.config if isinstance(conn.config, dict) else {}
        name = str(cfg.get("mcp_client_name") or "").strip()
        if not name:
            continue  # Non-MCP PlatformConnection — skip.
        if conn.id in existing_mcp_client_ids:
            continue
        kind = str(cfg.get("mcp_client_kind") or "custom")
        db.add(AISystemRegistry(
            id=new_id(),
            user_id=user_id,
            name=name,
            description=f"MCP client ({kind})",
            system_type="mcp_client",
            model="",
            risk_level="unassessed",
            status="active" if conn.status == "connected" else "inactive",
            has_guardrails=True,  # every MCP call goes through the pipeline
            has_approval_gates=True,  # escalations apply by default
            has_budget_cap=False,
            linked_system_id=conn.id,
        ))
        inserted += 1

    if inserted:
        await db.commit()


@router.get("")
async def list_registry(
    system_type: Optional[str] = None,
    risk_level: Optional[str] = None,
    status: Optional[str] = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List all registered AI systems with filtering."""
    try:
        await _backfill_registry_from_agents(db, user.id)
    except Exception:
        logger.warning("registry backfill failed", exc_info=True)

    query = select(AISystemRegistry).where(AISystemRegistry.user_id == user.id)
    if system_type:
        query = query.where(AISystemRegistry.system_type == system_type)
    if risk_level:
        query = query.where(AISystemRegistry.risk_level == risk_level)
    if status:
        query = query.where(AISystemRegistry.status == status)
    query = query.order_by(desc(AISystemRegistry.registered_at))

    result = await db.execute(query)
    entries = result.scalars().all()
    return {"systems": [_entry_to_dict(e) for e in entries]}


@router.post("")
async def create_registry_entry(
    body: RegistryCreate,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Register a new AI system."""
    data = body.model_dump()
    _validate_registry_fields(data)

    entry = AISystemRegistry(
        id=new_id(),
        user_id=user.id,
        **data,
    )
    db.add(entry)
    await db.commit()
    await db.refresh(entry)

    await audit_log(db, user.id, "registry_entry_created", "ai_registry", entry.id, {"name": entry.name, "type": entry.system_type}, request)
    return _entry_to_dict(entry)


@router.get("/{entry_id}")
async def get_registry_entry(
    entry_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get a single registry entry."""
    result = await db.execute(
        select(AISystemRegistry).where(AISystemRegistry.id == entry_id, AISystemRegistry.user_id == user.id)
    )
    entry = result.scalar_one_or_none()
    if not entry:
        raise HTTPException(404, "Registry entry not found")
    return _entry_to_dict(entry)


@router.put("/{entry_id}")
async def update_registry_entry(
    entry_id: str,
    body: RegistryUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update a registry entry."""
    result = await db.execute(
        select(AISystemRegistry).where(AISystemRegistry.id == entry_id, AISystemRegistry.user_id == user.id)
    )
    entry = result.scalar_one_or_none()
    if not entry:
        raise HTTPException(404, "Registry entry not found")

    changes = body.model_dump(exclude_unset=True)
    _validate_registry_fields(changes)

    for field, value in changes.items():
        setattr(entry, field, value)
    entry.updated_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(entry)

    await audit_log(db, user.id, "registry_entry_updated", "ai_registry", entry.id, {"changes": changes}, request)
    return _entry_to_dict(entry)


@router.delete("/{entry_id}")
async def delete_registry_entry(
    entry_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Remove a system from the registry."""
    result = await db.execute(
        select(AISystemRegistry).where(AISystemRegistry.id == entry_id, AISystemRegistry.user_id == user.id)
    )
    entry = result.scalar_one_or_none()
    if not entry:
        raise HTTPException(404, "Registry entry not found")

    entry_name = entry.name
    await db.delete(entry)
    await db.commit()

    await audit_log(db, user.id, "registry_entry_deleted", "ai_registry", entry_id, {"name": entry_name}, request)
    return {"ok": True}


@router.post("/scan")
async def scan_systems(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Auto-discover systems from existing workflows, agents, and chatbots."""
    discovered = []

    # Get existing linked IDs to avoid duplicates
    existing_result = await db.execute(
        select(AISystemRegistry.linked_system_id).where(
            AISystemRegistry.user_id == user.id,
            AISystemRegistry.linked_system_id.isnot(None),
        )
    )
    existing_linked = {row[0] for row in existing_result.all()}

    # Scan workflows
    wf_result = await db.execute(select(Workflow).where(Workflow.user_id == user.id))
    for wf in wf_result.scalars().all():
        if wf.id in existing_linked:
            continue
        entry = AISystemRegistry(
            id=new_id(),
            user_id=user.id,
            name=wf.name,
            description=wf.description or "",
            system_type="workflow",
            has_budget_cap=(wf.budget_limit_per_run > 0 or wf.monthly_budget > 0),
            status="active" if wf.is_active else "inactive",
            linked_system_id=wf.id,
            registered_at=datetime.now(timezone.utc),
        )
        # Check for approval nodes
        canvas = wf.canvas_data or {}
        nodes = canvas.get("nodes", [])
        entry.has_approval_gates = any(
            n.get("type") == "approval" or n.get("data", {}).get("type") == "approval"
            for n in nodes
        )
        db.add(entry)
        discovered.append({"type": "workflow", "name": wf.name, "id": entry.id})

    # Scan agents
    ag_result = await db.execute(select(Agent).where(Agent.user_id == user.id))
    for ag in ag_result.scalars().all():
        if ag.id in existing_linked:
            continue
        entry = AISystemRegistry(
            id=new_id(),
            user_id=user.id,
            name=ag.name,
            description=ag.goal or "",
            system_type="agent",
            model=ag.model or "",
            has_guardrails=bool(ag.guardrails_config) or ag.sandbox_mode,
            has_approval_gates=ag.require_approval,
            has_budget_cap=ag.max_cost_per_run > 0,
            status="active" if ag.is_active else "inactive",
            linked_system_id=ag.id,
            registered_at=datetime.now(timezone.utc),
        )
        db.add(entry)
        discovered.append({"type": "agent", "name": ag.name, "id": entry.id})

    # Scan chatbots
    cb_result = await db.execute(select(Chatbot).where(Chatbot.user_id == user.id))
    for cb in cb_result.scalars().all():
        if cb.id in existing_linked:
            continue
        entry = AISystemRegistry(
            id=new_id(),
            user_id=user.id,
            name=cb.name,
            description="",
            system_type="chatbot",
            model=cb.model or "",
            has_guardrails=cb.moderation_enabled,
            is_customer_facing=True,
            status="active" if cb.is_active else "inactive",
            linked_system_id=cb.id,
            registered_at=datetime.now(timezone.utc),
        )
        db.add(entry)
        discovered.append({"type": "chatbot", "name": cb.name, "id": entry.id})

    await db.commit()

    await audit_log(db, user.id, "registry_scan", "ai_registry", "", {"discovered": len(discovered)}, request)
    return {"discovered": len(discovered), "systems": discovered}


@router.post("/{entry_id}/link")
async def link_registry_entry(
    entry_id: str,
    body: LinkBody,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Link a registry entry to an actual workflow, agent, or chatbot."""
    result = await db.execute(
        select(AISystemRegistry).where(AISystemRegistry.id == entry_id, AISystemRegistry.user_id == user.id)
    )
    entry = result.scalar_one_or_none()
    if not entry:
        raise HTTPException(404, "Registry entry not found")

    entry.linked_system_id = body.linked_system_id
    entry.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(entry)

    await audit_log(db, user.id, "registry_entry_linked", "ai_registry", entry.id, {"linked_to": body.linked_system_id}, request)
    return _entry_to_dict(entry)
