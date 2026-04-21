import asyncio
import json
import logging
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select, func, update
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Agent, AgentRun, AgentActionLog, AgentApproval, AISystemRegistry, new_id
from auth import get_current_user
from agent_engine import execute_agent

logger = logging.getLogger(__name__)

VALID_MODELS = {"claude-sonnet-4-20250514", "claude-haiku-4-20250414", "gpt-4o", "gpt-4o-mini", "gpt-3.5-turbo"}
VALID_TRIGGERS = {"manual", "schedule", "webhook", "event"}

router = APIRouter(prefix="/api/agents", tags=["agents"])


class GenerateAgentRequest(BaseModel):
    description: str = Field(min_length=1, max_length=4000)

    @field_validator("description")
    @classmethod
    def _strip(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("description is required")
        return v


@router.post("/generate")
async def generate_agent(
    req: GenerateAgentRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """AI generates an agent configuration from a description."""
    from engine import _get_user_provider_key
    from ai_service import call_ai
    description = req.description

    user_api_key = await _get_user_provider_key(user.id, "claude-sonnet-4-20250514", db)

    system_prompt = """Generate an AI agent configuration as JSON:
{"name": "...", "goal": "...", "instructions": "detailed instructions", "model": "claude-sonnet-4-20250514", "allowed_integrations": ["slack", "gmail"], "max_actions_per_run": 10}
Return ONLY valid JSON."""

    result = await call_ai(system_prompt=system_prompt, user_message=f"Create an agent for: {description}", model="claude-sonnet-4-20250514", max_tokens=1000, user_api_key=user_api_key)

    # Parse JSON from response — be defensive against malformed fences.
    text = (result.get("text") or "").strip()
    if not text:
        raise HTTPException(502, "AI returned empty response; try again.")
    if "```json" in text:
        parts = text.split("```json", 1)
        text = parts[1].split("```", 1)[0].strip() if len(parts) > 1 else text
    elif "```" in text:
        parts = text.split("```", 2)
        text = parts[1].strip() if len(parts) > 2 else text
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        raise HTTPException(502, "AI returned malformed JSON; try again.")


# ── List user's agents ──
@router.get("")
async def list_agents(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    search: str | None = Query(None, description="Search by name or goal"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    base_filter = Agent.user_id == user.id
    q = select(Agent).where(base_filter)
    count_q = select(func.count(Agent.id)).where(base_filter)

    if search:
        search_filter = Agent.name.ilike(f"%{search}%") | Agent.goal.ilike(f"%{search}%")
        q = q.where(search_filter)
        count_q = count_q.where(search_filter)

    total = (await db.execute(count_q)).scalar() or 0
    q = q.order_by(Agent.updated_at.desc()).limit(limit).offset(offset)
    result = await db.execute(q)
    agents = result.scalars().all()

    # Batch run counts in a single query instead of N+1
    agent_ids = [a.id for a in agents]
    run_counts: dict[str, int] = {}
    if agent_ids:
        rc_result = await db.execute(
            select(AgentRun.agent_id, func.count(AgentRun.id))
            .where(AgentRun.agent_id.in_(agent_ids))
            .group_by(AgentRun.agent_id)
        )
        run_counts = dict(rc_result.all())

    out = []
    for agent in agents:
        out.append({
            "id": agent.id,
            "name": agent.name,
            "goal": agent.goal,
            "instructions": agent.instructions,
            "model": agent.model,
            "allowed_integrations": agent.allowed_integrations,
            "allowed_actions": agent.allowed_actions,
            "require_approval": agent.require_approval,
            "max_actions_per_run": agent.max_actions_per_run,
            "max_cost_per_run": agent.max_cost_per_run,
            "trigger_type": agent.trigger_type,
            "cron_expression": agent.cron_expression,
            "is_active": agent.is_active,
            "guardrails_config": agent.guardrails_config,
            "sandbox_mode": agent.sandbox_mode,
            "permission_scopes": agent.permission_scopes,
            "kill_switch": agent.kill_switch,
            "dangerous_action_approval": agent.dangerous_action_approval,
            "created_at": agent.created_at.isoformat(),
            "updated_at": agent.updated_at.isoformat(),
            "run_count": run_counts.get(agent.id, 0),
        })
    return {"agents": out, "total": total}


# ── Registration-wizard sub-shapes ──
# These mirror the Register Agent UI so the frontend can POST the whole
# wizard payload in one call. We don't add SQL columns for each — budget
# and escalation settings live in Agent.guardrails_config (JSON) so we
# don't need a live-DB migration for every tweak.

VALID_SOURCE_PLATFORMS = {"zapier", "n8n", "make", "gumloop", "elevenlabs", "api", "manual"}
VALID_TIMEOUT_ACTIONS = {"auto-reject", "auto-approve", "re-escalate"}
VALID_TIMEOUTS = {"1h", "4h", "8h", "24h", "48h"}


class BudgetShape(BaseModel):
    per_run: float = Field(ge=0.0, le=1000.0)
    daily: float = Field(ge=0.0, le=100000.0)
    monthly: float = Field(ge=0.0, le=1000000.0)
    alert_at_80: bool = True


class EscalationShape(BaseModel):
    email: str = Field(min_length=3, max_length=320)
    timeout: str = "4h"
    timeout_action: str = "auto-reject"

    @field_validator("timeout")
    @classmethod
    def _check_timeout(cls, v: str) -> str:
        if v not in VALID_TIMEOUTS:
            raise ValueError(f"Invalid timeout. Must be one of: {', '.join(sorted(VALID_TIMEOUTS))}")
        return v

    @field_validator("timeout_action")
    @classmethod
    def _check_timeout_action(cls, v: str) -> str:
        if v not in VALID_TIMEOUT_ACTIONS:
            raise ValueError(f"Invalid timeout_action. Must be one of: {', '.join(sorted(VALID_TIMEOUT_ACTIONS))}")
        return v


class CreateAgentRequest(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    goal: str | None = Field(default="", max_length=5000)
    instructions: str | None = Field(default="", max_length=50000)
    model: str = "claude-sonnet-4-20250514"
    allowed_integrations: list[str] = Field(default_factory=list, max_length=100)
    allowed_actions: list[str] = Field(default_factory=list, max_length=100)
    require_approval: bool = False
    max_actions_per_run: int = Field(default=10, ge=1, le=1000)
    max_cost_per_run: float = Field(default=1.0, ge=0.0, le=1000.0)
    trigger_type: str = "manual"
    cron_expression: str = Field(default="", max_length=200)
    # ── Register-Agent wizard fields (optional — older callers still work) ──
    source_platform: str | None = Field(default=None, max_length=50)
    scope_id: str | None = Field(default=None, max_length=36)
    budget: BudgetShape | None = None
    escalation: EscalationShape | None = None
    # Per-tool approval list — e.g. ["comms.send_email",
    # "payments.create_refund"]. When set, those tools require a human
    # approval even if require_approval is False. The wizard uses this to
    # implement its "Sensitive only" approval mode.
    dangerous_action_approval: list[str] = Field(default_factory=list, max_length=200)

    @field_validator("name", "goal", "instructions", "cron_expression")
    @classmethod
    def _strip(cls, v: str | None) -> str:
        return (v or "").strip()

    @field_validator("model")
    @classmethod
    def _check_model(cls, v: str) -> str:
        if v not in VALID_MODELS:
            raise ValueError(f"Invalid model. Must be one of: {', '.join(sorted(VALID_MODELS))}")
        return v

    @field_validator("trigger_type")
    @classmethod
    def _check_trigger(cls, v: str) -> str:
        if v not in VALID_TRIGGERS:
            raise ValueError(f"Invalid trigger_type. Must be one of: {', '.join(sorted(VALID_TRIGGERS))}")
        return v

    @field_validator("source_platform")
    @classmethod
    def _check_source(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip().lower()
        if not v:
            return None
        if v not in VALID_SOURCE_PLATFORMS:
            raise ValueError(f"Invalid source_platform. Must be one of: {', '.join(sorted(VALID_SOURCE_PLATFORMS))}")
        return v


# ── Create agent ──
@router.post("")
async def create_agent(
    req: CreateAgentRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not req.name:
        raise HTTPException(status_code=400, detail="Agent name is required")

    # Pack wizard-only fields into guardrails_config so we don't need a live
    # SQL migration every time we add a setting. The Agent model already
    # stores guardrails_config as a JSON blob meant for exactly this.
    guardrails_config: dict = {}
    if req.budget is not None:
        guardrails_config["budget"] = req.budget.model_dump()
    if req.escalation is not None:
        guardrails_config["escalation"] = req.escalation.model_dump()
    if req.source_platform:
        guardrails_config["source_platform"] = req.source_platform
    if req.scope_id:
        guardrails_config["scope_id"] = req.scope_id

    # Cap per-run cost from the wizard's budget.per_run if the caller didn't
    # pass max_cost_per_run explicitly (frontend does pass it, but old
    # callers and /generate still use the default 1.0).
    effective_max_cost = req.max_cost_per_run
    if req.budget and req.max_cost_per_run == 1.0:
        effective_max_cost = req.budget.per_run

    agent = Agent(
        user_id=user.id,
        name=req.name,
        goal=req.goal or "",
        instructions=req.instructions or "",
        model=req.model,
        allowed_integrations=req.allowed_integrations,
        allowed_actions=req.allowed_actions,
        require_approval=req.require_approval,
        max_actions_per_run=req.max_actions_per_run,
        max_cost_per_run=effective_max_cost,
        trigger_type=req.trigger_type,
        cron_expression=req.cron_expression,
        guardrails_config=guardrails_config,
        dangerous_action_approval=req.dangerous_action_approval,
    )
    db.add(agent)
    await db.commit()
    await db.refresh(agent)

    # Auto-register in the AI Registry so the AI Registry page shows the
    # agent immediately. Without this the page is empty even though the
    # agent exists — a frequent confusion in launch-week testing.
    try:
        registry_row = AISystemRegistry(
            id=new_id(),
            user_id=user.id,
            name=agent.name,
            description=agent.goal or "",
            system_type="agent",
            model=agent.model,
            owner=user.email or "",
            risk_level="unassessed",
            status="active",
            has_guardrails=bool(guardrails_config),
            # Registry "has approvals" is true if the agent gates any
            # tool call — globally or per-tool. Previously only the global
            # flag counted which under-reported coverage for users who
            # picked "sensitive only".
            has_approval_gates=bool(agent.require_approval or agent.dangerous_action_approval),
            has_budget_cap=bool(req.budget),
            linked_system_id=agent.id,
        )
        db.add(registry_row)
        await db.commit()
    except Exception as e:
        # Registry is a soft dependency — don't fail agent creation on it.
        logger.warning(f"AI Registry auto-insert failed for agent {agent.id}: {e}")

    # Rich audit details so the UI can render "Created agent 'X' — host:
    # gumloop, cap $1.00/run" inline without the user needing to expand.
    try:
        from routes_audit import log_audit
        audit_details: dict = {
            "agent_id": agent.id,
            "model": agent.model,
            "max_cost_per_run": agent.max_cost_per_run,
            "trigger_type": agent.trigger_type,
        }
        if req.source_platform:
            audit_details["source_platform"] = req.source_platform
        if req.scope_id:
            audit_details["scope_id"] = req.scope_id
        if req.budget:
            audit_details["budget"] = req.budget.model_dump()
        if req.escalation:
            audit_details["escalation_email"] = req.escalation.email
        if req.require_approval:
            audit_details["approvals"] = "all"
        elif req.dangerous_action_approval:
            audit_details["approvals"] = "sensitive"
            audit_details["sensitive_tools"] = req.dangerous_action_approval
        else:
            audit_details["approvals"] = "none"

        await log_audit(
            db=db,
            user_id=user.id,
            action="created",
            resource_type="agent",
            resource_id=agent.id,
            resource_name=agent.name,
            details=audit_details,
        )
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed for agent create: {e}")

    return {
        "id": agent.id,
        "name": agent.name,
        "goal": agent.goal,
        "instructions": agent.instructions,
        "model": agent.model,
        "allowed_integrations": agent.allowed_integrations,
        "allowed_actions": agent.allowed_actions,
        "require_approval": agent.require_approval,
        "max_actions_per_run": agent.max_actions_per_run,
        "max_cost_per_run": agent.max_cost_per_run,
        "trigger_type": agent.trigger_type,
        "cron_expression": agent.cron_expression,
        "is_active": agent.is_active,
        "guardrails_config": agent.guardrails_config,
        "dangerous_action_approval": agent.dangerous_action_approval,
        "created_at": agent.created_at.isoformat(),
        "updated_at": agent.updated_at.isoformat(),
    }


# ── Approvals (must be before /{agent_id} routes) ──

@router.get("/approvals")
async def list_approvals(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    status_filter: str | None = Query(None, alias="status", description="Filter by status: pending, approved, rejected"),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    """List all agent approval requests for the current user.

    Returns { "approvals": [...], "total": N } for pagination support.
    """
    VALID_APPROVAL_STATUSES = {"pending", "approved", "rejected"}
    if status_filter and status_filter not in VALID_APPROVAL_STATUSES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid status '{status_filter}'. Must be one of: {', '.join(sorted(VALID_APPROVAL_STATUSES))}",
        )

    q = select(AgentApproval).where(AgentApproval.user_id == user.id)
    count_q = select(func.count(AgentApproval.id)).where(AgentApproval.user_id == user.id)
    if status_filter:
        q = q.where(AgentApproval.status == status_filter)
        count_q = count_q.where(AgentApproval.status == status_filter)

    total = (await db.execute(count_q)).scalar() or 0
    q = q.order_by(AgentApproval.created_at.desc()).limit(limit).offset(offset)

    result = await db.execute(q)
    approvals = result.scalars().all()

    return {
        "approvals": [
            {
                "id": a.id,
                "run_id": a.run_id,
                "agent_id": a.agent_id,
                "action_type": a.action_type,
                "tool_name": a.tool_name,
                "tool_input": a.tool_input,
                "status": a.status,
                "decided_by": a.decided_by,
                "decided_at": a.decided_at.isoformat() if a.decided_at else None,
                "created_at": a.created_at.isoformat(),
            }
            for a in approvals
        ],
        "total": total,
    }


class DecideApprovalRequest(BaseModel):
    action: str

    @field_validator("action")
    @classmethod
    def _check_action(cls, v: str) -> str:
        if v not in ("approve", "reject"):
            raise ValueError("action must be 'approve' or 'reject'")
        return v


@router.post("/approvals/{approval_id}")
async def decide_approval(
    approval_id: str,
    req: DecideApprovalRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Approve or reject a pending agent action approval."""
    action = req.action

    result = await db.execute(
        select(AgentApproval).where(AgentApproval.id == approval_id, AgentApproval.user_id == user.id)
    )
    approval = result.scalar_one_or_none()
    if not approval:
        raise HTTPException(status_code=404, detail="Approval not found")
    if approval.status != "pending":
        raise HTTPException(status_code=400, detail=f"Approval already {approval.status}")

    from datetime import datetime, timezone
    new_status = "approved" if action == "approve" else "rejected"
    decided_by = user.email or user.id
    decided_at = datetime.now(timezone.utc)

    # Atomic compare-and-swap: only one concurrent request transitions the
    # row away from ``pending``. The loser sees rowcount=0 and a 409 — that
    # prevents two parallel approve clicks from both kicking off downstream
    # side effects (e.g. ``run.status = failed`` flipping back and forth).
    cas_result = await db.execute(
        update(AgentApproval)
        .where(
            AgentApproval.id == approval_id,
            AgentApproval.user_id == user.id,
            AgentApproval.status == "pending",
        )
        .values(status=new_status, decided_by=decided_by, decided_at=decided_at)
    )
    if cas_result.rowcount == 0:
        await db.rollback()
        # Re-fetch to surface the actual finalized state in the error.
        fresh = await db.execute(
            select(AgentApproval).where(AgentApproval.id == approval_id)
        )
        fresh_row = fresh.scalar_one_or_none()
        current = fresh_row.status if fresh_row else "unknown"
        raise HTTPException(
            status_code=409,
            detail=f"Approval was already {current} (concurrent decision)",
        )
    await db.refresh(approval)

    # If rejected, mark the run as failed
    if new_status == "rejected":
        run_result = await db.execute(
            select(AgentRun).where(AgentRun.id == approval.run_id)
        )
        run = run_result.scalar_one_or_none()
        if run and run.status == "awaiting_approval":
            run.status = "failed"
            run.completed_at = datetime.now(timezone.utc)

    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action=f"approval_{action}d", resource_type="agent_approval", resource_id=approval_id, resource_name=approval.tool_name)
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed: {e}")

    return {"id": approval.id, "status": approval.status, "decided_by": approval.decided_by}


class BulkDeleteAgentsRequest(BaseModel):
    agent_ids: list[str] = Field(min_length=1, max_length=100)


# ── Bulk delete agents (must be before /{agent_id} routes) ──
@router.post("/bulk-delete")
async def bulk_delete_agents(
    req: BulkDeleteAgentsRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete multiple agents by list of IDs."""
    agent_ids = req.agent_ids

    result = await db.execute(
        select(Agent).where(Agent.id.in_(agent_ids), Agent.user_id == user.id)
    )
    agents = result.scalars().all()
    deleted = 0
    for agent in agents:
        await db.delete(agent)
        deleted += 1
    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="bulk_deleted",
            resource_type="agent", resource_id=f"batch:{deleted}",
            resource_name=f"{deleted} agents",
        )
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed for bulk agent delete: {e}")

    return {"deleted": deleted, "requested": len(agent_ids)}


# ── Get agent with run count ──
@router.get("/{agent_id}")
async def get_agent(
    agent_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    agent = result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    count_result = await db.execute(
        select(func.count()).where(AgentRun.agent_id == agent.id)
    )
    run_count = count_result.scalar() or 0

    return {
        "id": agent.id,
        "name": agent.name,
        "goal": agent.goal,
        "instructions": agent.instructions,
        "model": agent.model,
        "allowed_integrations": agent.allowed_integrations,
        "allowed_actions": agent.allowed_actions,
        "require_approval": agent.require_approval,
        "max_actions_per_run": agent.max_actions_per_run,
        "max_cost_per_run": agent.max_cost_per_run,
        "trigger_type": agent.trigger_type,
        "cron_expression": agent.cron_expression,
        "is_active": agent.is_active,
        "guardrails_config": agent.guardrails_config,
        "sandbox_mode": agent.sandbox_mode,
        "permission_scopes": agent.permission_scopes,
        "kill_switch": agent.kill_switch,
        "dangerous_action_approval": agent.dangerous_action_approval,
        "created_at": agent.created_at.isoformat(),
        "updated_at": agent.updated_at.isoformat(),
        "run_count": run_count,
    }


# ── Export agent ──
@router.get("/{agent_id}/export")
async def export_agent_endpoint(
    agent_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Export an agent in Stryda open format."""
    from export_engine import export_agent

    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    agent = result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    return export_agent(agent)


class UpdateAgentRequest(BaseModel):
    """Partial-update payload for an agent. All fields optional; missing fields
    aren't touched. ``exclude_unset`` on model_dump distinguishes "not provided"
    from "explicit null" so we don't clobber values the user didn't send."""
    name: str | None = Field(default=None, max_length=200)
    goal: str | None = Field(default=None, max_length=5000)
    instructions: str | None = Field(default=None, max_length=50000)
    model: str | None = None
    allowed_integrations: list[str] | None = Field(default=None, max_length=100)
    allowed_actions: list[str] | None = Field(default=None, max_length=100)
    require_approval: bool | None = None
    max_actions_per_run: int | None = Field(default=None, ge=1, le=1000)
    max_cost_per_run: float | None = Field(default=None, ge=0.0, le=1000.0)
    trigger_type: str | None = None
    cron_expression: str | None = Field(default=None, max_length=200)
    is_active: bool | None = None
    guardrails_config: dict | None = None
    sandbox_mode: bool | None = None
    permission_scopes: list[str] | None = Field(default=None, max_length=200)
    kill_switch: bool | None = None
    dangerous_action_approval: bool | None = None

    @field_validator("name")
    @classmethod
    def _name_non_empty(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if not v:
            raise ValueError("Agent name is required")
        return v

    @field_validator("model")
    @classmethod
    def _check_model(cls, v: str | None) -> str | None:
        if v is None:
            return None
        if v not in VALID_MODELS:
            raise ValueError(f"Invalid model. Must be one of: {', '.join(sorted(VALID_MODELS))}")
        return v

    @field_validator("trigger_type")
    @classmethod
    def _check_trigger(cls, v: str | None) -> str | None:
        if v is None:
            return None
        if v not in VALID_TRIGGERS:
            raise ValueError(f"Invalid trigger_type. Must be one of: {', '.join(sorted(VALID_TRIGGERS))}")
        return v


# ── Update agent ──
@router.put("/{agent_id}")
async def update_agent(
    agent_id: str,
    req: UpdateAgentRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    agent = result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    for field, value in req.model_dump(exclude_unset=True).items():
        setattr(agent, field, value)

    await db.commit()
    await db.refresh(agent)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="updated", resource_type="agent", resource_id=agent.id, resource_name=agent.name)
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed: {e}")

    return {
        "id": agent.id,
        "name": agent.name,
        "goal": agent.goal,
        "instructions": agent.instructions,
        "model": agent.model,
        "allowed_integrations": agent.allowed_integrations,
        "allowed_actions": agent.allowed_actions,
        "require_approval": agent.require_approval,
        "max_actions_per_run": agent.max_actions_per_run,
        "max_cost_per_run": agent.max_cost_per_run,
        "trigger_type": agent.trigger_type,
        "cron_expression": agent.cron_expression,
        "is_active": agent.is_active,
        "guardrails_config": agent.guardrails_config,
        "sandbox_mode": agent.sandbox_mode,
        "permission_scopes": agent.permission_scopes,
        "kill_switch": agent.kill_switch,
        "dangerous_action_approval": agent.dangerous_action_approval,
        "created_at": agent.created_at.isoformat(),
        "updated_at": agent.updated_at.isoformat(),
    }


# ── Duplicate agent ──
@router.post("/{agent_id}/duplicate")
async def duplicate_agent(
    agent_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    agent = result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    duplicate = Agent(
        user_id=user.id,
        name=f"{agent.name} (Copy)",
        goal=agent.goal,
        instructions=agent.instructions,
        model=agent.model,
        allowed_integrations=agent.allowed_integrations,
        allowed_actions=agent.allowed_actions,
        require_approval=agent.require_approval,
        max_actions_per_run=agent.max_actions_per_run,
        max_cost_per_run=agent.max_cost_per_run,
        trigger_type=agent.trigger_type,
        cron_expression=agent.cron_expression,
        is_active=False,
        guardrails_config=agent.guardrails_config,
        sandbox_mode=agent.sandbox_mode,
        permission_scopes=agent.permission_scopes,
        dangerous_action_approval=agent.dangerous_action_approval,
        kill_switch=agent.kill_switch,
    )
    db.add(duplicate)
    await db.commit()
    await db.refresh(duplicate)

    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id, action="duplicated",
            resource_type="agent", resource_id=duplicate.id,
            resource_name=duplicate.name, details={"source_agent_id": agent.id},
        )
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed for agent duplicate: {e}")

    return {
        "id": duplicate.id,
        "name": duplicate.name,
        "goal": duplicate.goal,
        "instructions": duplicate.instructions,
        "model": duplicate.model,
        "allowed_integrations": duplicate.allowed_integrations,
        "allowed_actions": duplicate.allowed_actions,
        "require_approval": duplicate.require_approval,
        "max_actions_per_run": duplicate.max_actions_per_run,
        "max_cost_per_run": duplicate.max_cost_per_run,
        "trigger_type": duplicate.trigger_type,
        "cron_expression": duplicate.cron_expression,
        "is_active": duplicate.is_active,
        "guardrails_config": duplicate.guardrails_config,
        "sandbox_mode": duplicate.sandbox_mode,
        "permission_scopes": duplicate.permission_scopes,
        "kill_switch": duplicate.kill_switch,
        "dangerous_action_approval": duplicate.dangerous_action_approval,
        "created_at": duplicate.created_at.isoformat(),
        "updated_at": duplicate.updated_at.isoformat(),
        "run_count": 0,
    }


# ── Delete agent ──
@router.delete("/{agent_id}")
async def delete_agent(
    agent_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    agent = result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    agent_name = agent.name
    agent_id_val = agent.id
    await db.delete(agent)
    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="deleted", resource_type="agent", resource_id=agent_id_val, resource_name=agent_name)
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed for agent delete: {e}")

    return {"message": "Deleted"}


class RunAgentRequest(BaseModel):
    input_data: dict = Field(default_factory=dict)


# ── Trigger agent run ──
@router.post("/{agent_id}/run")
async def run_agent(
    agent_id: str,
    req: RunAgentRequest | None = None,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    agent = result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    run = AgentRun(
        agent_id=agent.id,
        status="running",
        trigger="manual",
        input_data=req.input_data if req else {},
    )
    db.add(run)
    await db.commit()
    await db.refresh(run)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="run", resource_type="agent", resource_id=agent.id, resource_name=agent.name, details={"run_id": run.id})
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed: {e}")

    # Execute in background (non-blocking)
    asyncio.create_task(_run_agent_in_background(run.id))

    return {
        "id": run.id,
        "agent_id": run.agent_id,
        "status": run.status,
        "trigger": run.trigger,
        "input_data": run.input_data,
        "steps": run.steps,
        "total_steps": run.total_steps,
        "total_tokens": run.total_tokens,
        "total_cost": run.total_cost,
        "started_at": run.started_at.isoformat(),
        "completed_at": None,
    }


async def _run_agent_in_background(run_id: str):
    """Execute an agent run in the background with its own DB session."""
    import logging
    _logger = logging.getLogger(__name__)
    from database import async_session
    try:
        async with async_session() as db:
            await execute_agent(run_id, db)
    except Exception as e:
        _logger.error(f"Background agent execution failed for run {run_id}: {e}", exc_info=True)
        try:
            async with async_session() as db:
                from sqlalchemy import select
                from models import AgentRun
                result = await db.execute(select(AgentRun).where(AgentRun.id == run_id))
                run = result.scalar_one_or_none()
                if run and run.status == "running":
                    run.status = "failed"
                    run.output = {"error": str(e)}
                    from datetime import datetime, timezone
                    run.completed_at = datetime.now(timezone.utc)
                    await db.commit()
        except Exception:
            logger.warning("Failed to mark agent run %s as failed after execution error", run_id, exc_info=True)


# ── List runs ──
@router.get("/{agent_id}/runs")
async def list_agent_runs(
    agent_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = Query(50, ge=1, le=200),
    offset: int = Query(0, ge=0),
):
    # Verify ownership
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Agent not found")

    total = (await db.execute(
        select(func.count(AgentRun.id)).where(AgentRun.agent_id == agent_id)
    )).scalar() or 0

    result = await db.execute(
        select(AgentRun)
        .where(AgentRun.agent_id == agent_id)
        .order_by(AgentRun.started_at.desc())
        .limit(limit)
        .offset(offset)
    )
    runs = result.scalars().all()
    return {
        "runs": [
            {
                "id": r.id,
                "agent_id": r.agent_id,
                "status": r.status,
                "trigger": r.trigger,
                "total_steps": r.total_steps,
                "total_tokens": r.total_tokens,
                "total_cost": r.total_cost,
                "started_at": r.started_at.isoformat(),
                "completed_at": r.completed_at.isoformat() if r.completed_at else None,
            }
            for r in runs
        ],
        "total": total,
    }


# ── Get run with step log ──
@router.get("/{agent_id}/runs/{run_id}")
async def get_agent_run(
    agent_id: str,
    run_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    # Verify ownership
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Agent not found")

    result = await db.execute(
        select(AgentRun).where(AgentRun.id == run_id, AgentRun.agent_id == agent_id)
    )
    run = result.scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")

    return {
        "id": run.id,
        "agent_id": run.agent_id,
        "status": run.status,
        "trigger": run.trigger,
        "input_data": run.input_data,
        "output": run.output or {},
        "steps": run.steps,
        "total_steps": run.total_steps,
        "total_tokens": run.total_tokens,
        "total_cost": run.total_cost,
        "started_at": run.started_at.isoformat(),
        "completed_at": run.completed_at.isoformat() if run.completed_at else None,
    }


# ── Agent Action Logs ──
@router.get("/{agent_id}/action-logs")
async def list_agent_action_logs(
    agent_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    run_id: str | None = Query(None, description="Filter by run ID"),
    action_type: str | None = Query(None, description="Filter by action type (thought, tool_call, tool_result, error)"),
    status: str | None = Query(None, description="Filter by status (success, error, timeout, blocked)"),
    tool_name: str | None = Query(None, description="Filter by tool name"),
    limit: int = Query(100, ge=1, le=500),
    offset: int = Query(0, ge=0),
):
    """Return queryable action logs for an agent with filtering."""
    # Verify ownership
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Agent not found")

    q = select(AgentActionLog).where(AgentActionLog.agent_id == agent_id)
    count_q = select(func.count(AgentActionLog.id)).where(AgentActionLog.agent_id == agent_id)
    if run_id:
        q = q.where(AgentActionLog.run_id == run_id)
        count_q = count_q.where(AgentActionLog.run_id == run_id)
    if action_type:
        q = q.where(AgentActionLog.action_type == action_type)
        count_q = count_q.where(AgentActionLog.action_type == action_type)
    if status:
        q = q.where(AgentActionLog.status == status)
        count_q = count_q.where(AgentActionLog.status == status)
    if tool_name:
        q = q.where(AgentActionLog.tool_name == tool_name)
        count_q = count_q.where(AgentActionLog.tool_name == tool_name)

    total = (await db.execute(count_q)).scalar() or 0
    q = q.order_by(AgentActionLog.created_at.desc()).limit(limit).offset(offset)
    result = await db.execute(q)
    logs = result.scalars().all()

    return {
        "logs": [
            {
                "id": log.id,
                "run_id": log.run_id,
                "agent_id": log.agent_id,
                "step_number": log.step_number,
                "action_type": log.action_type,
                "tool_name": log.tool_name,
                "tool_input": log.tool_input,
                "tool_output_summary": log.tool_output_summary,
                "status": log.status,
                "error_message": log.error_message,
                "error_category": log.error_category,
                "duration_ms": log.duration_ms,
                "cost": log.cost,
                "input_tokens": log.input_tokens,
                "output_tokens": log.output_tokens,
                "model": log.model,
                "created_at": log.created_at.isoformat(),
            }
            for log in logs
        ],
        "total": total,
    }


# ── Agent Action Stats ──
@router.get("/{agent_id}/action-stats")
async def get_agent_action_stats(
    agent_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    run_id: str | None = Query(None, description="Scope stats to a specific run"),
):
    """Return aggregated stats: total actions, error rate, avg duration, most-used tools, cost breakdown."""
    # Verify ownership
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Agent not found")

    base_filter = AgentActionLog.agent_id == agent_id
    if run_id:
        base_filter = (AgentActionLog.agent_id == agent_id) & (AgentActionLog.run_id == run_id)

    # Total actions
    total_result = await db.execute(
        select(func.count()).where(base_filter)
    )
    total_actions = total_result.scalar() or 0

    # Error count
    error_result = await db.execute(
        select(func.count()).where(base_filter, AgentActionLog.status == "error")
    )
    error_count = error_result.scalar() or 0

    # Average duration (for tool_result entries which have meaningful durations)
    avg_duration_result = await db.execute(
        select(func.avg(AgentActionLog.duration_ms)).where(
            base_filter, AgentActionLog.action_type == "tool_result"
        )
    )
    avg_duration_ms = round(avg_duration_result.scalar() or 0, 1)

    # Total cost
    total_cost_result = await db.execute(
        select(func.sum(AgentActionLog.cost)).where(base_filter)
    )
    total_cost = round(total_cost_result.scalar() or 0, 6)

    # Total tokens
    total_input_tokens_result = await db.execute(
        select(func.sum(AgentActionLog.input_tokens)).where(base_filter)
    )
    total_output_tokens_result = await db.execute(
        select(func.sum(AgentActionLog.output_tokens)).where(base_filter)
    )
    total_input_tokens = total_input_tokens_result.scalar() or 0
    total_output_tokens = total_output_tokens_result.scalar() or 0

    # Most-used tools (top 10)
    tool_usage_result = await db.execute(
        select(
            AgentActionLog.tool_name,
            func.count().label("count"),
        )
        .where(base_filter, AgentActionLog.tool_name != "")
        .group_by(AgentActionLog.tool_name)
        .order_by(func.count().desc())
        .limit(10)
    )
    most_used_tools = [
        {"tool_name": row.tool_name, "count": row.count}
        for row in tool_usage_result.all()
    ]

    # Cost breakdown by tool
    cost_by_tool_result = await db.execute(
        select(
            AgentActionLog.tool_name,
            func.sum(AgentActionLog.cost).label("total_cost"),
            func.count().label("count"),
        )
        .where(base_filter, AgentActionLog.tool_name != "")
        .group_by(AgentActionLog.tool_name)
        .order_by(func.sum(AgentActionLog.cost).desc())
        .limit(10)
    )
    cost_by_tool = [
        {"tool_name": row.tool_name, "total_cost": round(row.total_cost or 0, 6), "count": row.count}
        for row in cost_by_tool_result.all()
    ]

    # Error breakdown by category
    error_by_category_result = await db.execute(
        select(
            AgentActionLog.error_category,
            func.count().label("count"),
        )
        .where(base_filter, AgentActionLog.status == "error", AgentActionLog.error_category != "")
        .group_by(AgentActionLog.error_category)
        .order_by(func.count().desc())
    )
    error_by_category = [
        {"category": row.error_category, "count": row.count}
        for row in error_by_category_result.all()
    ]

    return {
        "total_actions": total_actions,
        "error_count": error_count,
        "error_rate": round(error_count / total_actions, 4) if total_actions > 0 else 0,
        "avg_duration_ms": avg_duration_ms,
        "total_cost": total_cost,
        "total_input_tokens": total_input_tokens,
        "total_output_tokens": total_output_tokens,
        "most_used_tools": most_used_tools,
        "cost_by_tool": cost_by_tool,
        "error_by_category": error_by_category,
    }


# ─── Agent Governance Endpoints ───────────────────────────────────────────────


class UpdateGuardrailsRequest(BaseModel):
    guardrails_config: dict | None = None


@router.put("/{agent_id}/guardrails")
async def update_guardrails(
    agent_id: str,
    req: UpdateGuardrailsRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update an agent's guardrails configuration."""
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    agent = result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    if req.guardrails_config is not None:
        agent.guardrails_config = req.guardrails_config
    await db.commit()
    await db.refresh(agent)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="updated_guardrails", resource_type="agent", resource_id=agent.id, resource_name=agent.name)
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed: {e}")

    return {"id": agent.id, "guardrails_config": agent.guardrails_config}


class UpdatePermissionsRequest(BaseModel):
    permission_scopes: list[str] | None = Field(default=None, max_length=200)
    dangerous_action_approval: bool | None = None


@router.put("/{agent_id}/permissions")
async def update_permissions(
    agent_id: str,
    req: UpdatePermissionsRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update an agent's permission scopes."""
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    agent = result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    if req.permission_scopes is not None:
        agent.permission_scopes = req.permission_scopes
    if req.dangerous_action_approval is not None:
        agent.dangerous_action_approval = req.dangerous_action_approval
    await db.commit()
    await db.refresh(agent)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="updated_permissions", resource_type="agent", resource_id=agent.id, resource_name=agent.name)
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed: {e}")

    return {"id": agent.id, "permission_scopes": agent.permission_scopes, "dangerous_action_approval": agent.dangerous_action_approval}


@router.post("/{agent_id}/kill")
async def kill_agent(
    agent_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Activate the kill switch for an agent and stop any running runs."""
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    agent = result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    agent.kill_switch = True
    # Mark any running runs as killed
    from datetime import datetime, timezone
    running_result = await db.execute(
        select(AgentRun).where(AgentRun.agent_id == agent_id, AgentRun.status == "running")
    )
    running_runs = running_result.scalars().all()
    killed_count = 0
    for run in running_runs:
        run.status = "killed"
        run.completed_at = datetime.now(timezone.utc)
        killed_count += 1

    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="kill_switch_activated", resource_type="agent", resource_id=agent.id, resource_name=agent.name, details={"killed_runs": killed_count})
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed: {e}")

    return {"id": agent.id, "kill_switch": True, "killed_runs": killed_count}


@router.post("/{agent_id}/resume")
async def resume_agent(
    agent_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Deactivate the kill switch for an agent."""
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    agent = result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    agent.kill_switch = False
    await db.commit()

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="kill_switch_deactivated", resource_type="agent", resource_id=agent.id, resource_name=agent.name)
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed: {e}")

    return {"id": agent.id, "kill_switch": False}


class ToggleSandboxRequest(BaseModel):
    sandbox_mode: bool | None = None


@router.put("/{agent_id}/sandbox")
async def toggle_sandbox(
    agent_id: str,
    req: ToggleSandboxRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Toggle sandbox mode for an agent."""
    result = await db.execute(
        select(Agent).where(Agent.id == agent_id, Agent.user_id == user.id)
    )
    agent = result.scalar_one_or_none()
    if not agent:
        raise HTTPException(status_code=404, detail="Agent not found")

    agent.sandbox_mode = req.sandbox_mode if req.sandbox_mode is not None else not agent.sandbox_mode
    await db.commit()
    await db.refresh(agent)

    try:
        from routes_audit import log_audit
        await log_audit(db=db, user_id=user.id, action="toggled_sandbox", resource_type="agent", resource_id=agent.id, resource_name=agent.name, details={"sandbox_mode": agent.sandbox_mode})
        await db.commit()
    except Exception as e:
        logger.warning(f"Audit log failed: {e}")

    return {"id": agent.id, "sandbox_mode": agent.sandbox_mode}
