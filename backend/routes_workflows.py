"""Workflow REST API — CRUD + execution + governance (versions / policy / approval chain).

Covers the endpoints the React SPA calls via ``src/api/backendApi.ts`` and
``src/pages/WorkflowEditorPage.tsx``. Runs are also exposed on the public
API (``/api/v1/workflows/*``) — this surface is for the authenticated
in-app UI and supports the Firestore → Postgres sync pattern.
"""

from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from sqlalchemy import and_, desc, select
from sqlalchemy.ext.asyncio import AsyncSession

from auth import get_current_user_or_api_key as get_current_user
from database import get_db
from models import (
    User,
    Workflow,
    WorkflowApprovalChain,
    WorkflowRun,
    WorkflowVersion,
    new_id,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/workflows", tags=["workflows"])


# ── Schemas ────────────────────────────────────────────────────────────


class WorkflowUpsertBody(BaseModel):
    name: str
    description: str = ""
    canvas_data: dict = Field(default_factory=dict)
    budget_limit_per_run: float = 1.0
    monthly_budget: float = 50.0
    trigger_type: str = "manual"
    cron_expression: str = ""


class ExecutionPolicyBody(BaseModel):
    rate_limit_per_minute: int = 0
    max_execution_timeout_seconds: int = 300
    retry_policy: dict = Field(default_factory=dict)
    compliance_tags: list[str] = Field(default_factory=list)


class ApprovalStepBody(BaseModel):
    step_order: int
    approver_email: str
    approver_role: str = "specific_user"
    is_required: bool = True
    timeout_minutes: int = 60
    timeout_action: str = "reject"


# ── Helpers ────────────────────────────────────────────────────────────


def _workflow_to_dict(wf: Workflow) -> dict:
    return {
        "id": wf.id,
        "name": wf.name,
        "description": wf.description,
        "canvas_data": wf.canvas_data or {},
        "budget_limit_per_run": wf.budget_limit_per_run,
        "monthly_budget": wf.monthly_budget,
        "is_active": wf.is_active,
        "is_template": wf.is_template,
        "template_category": wf.template_category,
        "trigger_type": wf.trigger_type,
        "cron_expression": wf.cron_expression,
        "status": wf.status,
        "published_canvas_data": wf.published_canvas_data or {},
        "created_at": wf.created_at.isoformat() if wf.created_at else None,
        "updated_at": wf.updated_at.isoformat() if wf.updated_at else None,
    }


def _run_to_dict(run: WorkflowRun, workflow_name: str = "") -> dict:
    return {
        "id": run.id,
        "workflow_id": run.workflow_id,
        "workflow_name": workflow_name,
        "status": run.status,
        "current_node_id": run.current_node_id,
        "input_data": run.input_data or {},
        "output_data": run.output_data or {},
        "node_results": run.node_results or {},
        "total_cost": run.total_cost,
        "total_input_tokens": run.total_input_tokens,
        "total_output_tokens": run.total_output_tokens,
        "started_at": run.started_at.isoformat() if run.started_at else None,
        "completed_at": run.completed_at.isoformat() if run.completed_at else None,
    }


async def _require_workflow(
    db: AsyncSession, workflow_id: str, user_id: str
) -> Workflow:
    result = await db.execute(
        select(Workflow).where(
            and_(Workflow.id == workflow_id, Workflow.user_id == user_id)
        )
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    return wf


# ── CRUD ───────────────────────────────────────────────────────────────


@router.get("")
async def list_workflows(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """List workflows owned by the caller. Empty list for a fresh user."""
    result = await db.execute(
        select(Workflow)
        .where(and_(Workflow.user_id == user.id, Workflow.is_template == False))  # noqa: E712
        .order_by(desc(Workflow.updated_at))
    )
    workflows = result.scalars().all()
    return {
        "workflows": [_workflow_to_dict(w) for w in workflows],
        "total": len(workflows),
    }


@router.post("")
async def create_workflow(
    body: WorkflowUpsertBody,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Create a workflow. Returns the new backend ID — the Firestore caller
    stores it as ``backend_workflow_id`` so future PUTs update in place."""
    wf = Workflow(
        id=new_id(),
        user_id=user.id,
        name=body.name,
        description=body.description,
        canvas_data=body.canvas_data or {},
        budget_limit_per_run=body.budget_limit_per_run,
        monthly_budget=body.monthly_budget,
        trigger_type=body.trigger_type,
        cron_expression=body.cron_expression,
    )
    db.add(wf)
    await db.commit()
    await db.refresh(wf)
    return {"id": wf.id, **_workflow_to_dict(wf)}


@router.get("/{workflow_id}")
async def get_workflow(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    wf = await _require_workflow(db, workflow_id, user.id)
    return _workflow_to_dict(wf)


@router.put("/{workflow_id}")
async def update_workflow(
    workflow_id: str,
    body: WorkflowUpsertBody,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Update an existing workflow in place. Used by the Firestore sync
    pattern — the frontend holds the canonical copy in Firestore and this
    keeps the Postgres mirror current for execution + governance."""
    wf = await _require_workflow(db, workflow_id, user.id)
    wf.name = body.name
    wf.description = body.description
    wf.canvas_data = body.canvas_data or {}
    wf.budget_limit_per_run = body.budget_limit_per_run
    wf.monthly_budget = body.monthly_budget
    wf.trigger_type = body.trigger_type
    wf.cron_expression = body.cron_expression
    wf.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(wf)
    return _workflow_to_dict(wf)


@router.delete("/{workflow_id}")
async def delete_workflow(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Delete a workflow. The ORM cascade covers ``runs`` and ``versions``
    but not ``approval_chains`` (no relationship defined) or the nullable
    ``api_endpoints.connected_workflow_id`` / ``scheduling_pages.connected_workflow_id``
    back-references. We drop the approval chain explicitly and null out
    the loose pointers so the parent delete doesn't trip the FK constraint."""
    from sqlalchemy import update
    from models import ApiEndpoint, SchedulingPage

    wf = await _require_workflow(db, workflow_id, user.id)

    await db.execute(
        WorkflowApprovalChain.__table__.delete().where(
            WorkflowApprovalChain.workflow_id == workflow_id
        )
    )
    await db.execute(
        update(ApiEndpoint)
        .where(ApiEndpoint.connected_workflow_id == workflow_id)
        .values(connected_workflow_id=None)
    )
    await db.execute(
        update(SchedulingPage)
        .where(SchedulingPage.connected_workflow_id == workflow_id)
        .values(connected_workflow_id=None)
    )

    await db.delete(wf)
    await db.commit()
    return {"deleted": True, "id": workflow_id}


# ── Execution ──────────────────────────────────────────────────────────


async def _run_bg(run_id: str) -> None:
    from database import async_session
    from engine import execute_workflow

    try:
        async with async_session() as session:
            await execute_workflow(run_id, session)
    except Exception:  # noqa: BLE001 — last-resort guard so the task doesn't vanish silently
        logger.exception("Background workflow run %s failed", run_id)


@router.post("/{workflow_id}/run")
async def run_workflow(
    workflow_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Kick off a run in the background and return the run record so the
    UI can poll ``/runs/{run_id}`` for status. Budget gate runs before we
    enqueue so pause_new_runs is honored at the dispatch boundary."""
    wf = await _require_workflow(db, workflow_id, user.id)

    try:
        body: dict[str, Any] = await request.json()
    except (ValueError, RuntimeError):
        body = {}

    from budget_service import can_start_run

    allowed, reason = await can_start_run(db, user.id, wf.id)
    if not allowed:
        raise HTTPException(status_code=402, detail=f"Budget exceeded: {reason}")

    run = WorkflowRun(
        id=new_id(),
        workflow_id=wf.id,
        status="running",
        input_data=body.get("input_data", {}) or {},
        node_results={},
        triggered_by="manual",
    )
    db.add(run)
    await db.commit()
    await db.refresh(run)

    asyncio.create_task(_run_bg(run.id))

    return _run_to_dict(run, workflow_name=wf.name)


@router.get("/{workflow_id}/runs")
async def list_runs(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    limit: int = 50,
    offset: int = 0,
):
    wf = await _require_workflow(db, workflow_id, user.id)
    result = await db.execute(
        select(WorkflowRun)
        .where(WorkflowRun.workflow_id == wf.id)
        .order_by(desc(WorkflowRun.started_at))
        .offset(offset)
        .limit(limit)
    )
    runs = result.scalars().all()
    # Frontend accepts both `RunOut[]` and `{items: RunOut[]}` — use the
    # paginated shape so total count is available without a second call.
    return {
        "items": [_run_to_dict(r, workflow_name=wf.name) for r in runs],
        "total": len(runs),
    }


@router.get("/{workflow_id}/runs/{run_id}")
async def get_run(
    workflow_id: str,
    run_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    wf = await _require_workflow(db, workflow_id, user.id)
    result = await db.execute(
        select(WorkflowRun).where(
            and_(WorkflowRun.id == run_id, WorkflowRun.workflow_id == wf.id)
        )
    )
    run = result.scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")
    return _run_to_dict(run, workflow_name=wf.name)


# ── Governance: versions ───────────────────────────────────────────────


@router.get("/{workflow_id}/versions")
async def list_versions(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _require_workflow(db, workflow_id, user.id)
    result = await db.execute(
        select(WorkflowVersion)
        .where(WorkflowVersion.workflow_id == workflow_id)
        .order_by(desc(WorkflowVersion.version_number))
    )
    versions = result.scalars().all()
    return [
        {
            "id": v.id,
            "version_number": v.version_number,
            "published_by": v.published_by,
            "change_summary": v.change_summary,
            "status": v.status,
            "created_at": v.created_at.isoformat() if v.created_at else None,
        }
        for v in versions
    ]


@router.post("/{workflow_id}/versions/{version_id}/rollback")
async def rollback_version(
    workflow_id: str,
    version_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Restore a prior version's canvas_data onto the workflow."""
    wf = await _require_workflow(db, workflow_id, user.id)
    result = await db.execute(
        select(WorkflowVersion).where(
            and_(
                WorkflowVersion.workflow_id == workflow_id,
                WorkflowVersion.id == version_id,
            )
        )
    )
    version = result.scalar_one_or_none()
    if not version:
        raise HTTPException(status_code=404, detail="Version not found")

    wf.canvas_data = version.canvas_data or {}
    wf.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return {"rolled_back_to": version.version_number, "workflow_id": wf.id}


@router.get("/{workflow_id}/versions/{from_id}/diff/{to_id}")
async def diff_versions(
    workflow_id: str,
    from_id: str,
    to_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Return canvas_data for two versions so the UI can render a diff.

    We deliberately return the raw snapshots rather than computing a
    structured diff server-side — the client already has a visual diff
    component tuned to canvas shape, and keeping the server side dumb
    avoids having to keep a diff format in lockstep with the UI.
    """
    await _require_workflow(db, workflow_id, user.id)
    result = await db.execute(
        select(WorkflowVersion).where(
            and_(
                WorkflowVersion.workflow_id == workflow_id,
                WorkflowVersion.id.in_([from_id, to_id]),
            )
        )
    )
    versions = {v.id: v for v in result.scalars().all()}
    if from_id not in versions or to_id not in versions:
        raise HTTPException(status_code=404, detail="Version not found")
    return {
        "from": {
            "id": versions[from_id].id,
            "version_number": versions[from_id].version_number,
            "canvas_data": versions[from_id].canvas_data or {},
        },
        "to": {
            "id": versions[to_id].id,
            "version_number": versions[to_id].version_number,
            "canvas_data": versions[to_id].canvas_data or {},
        },
    }


# ── Governance: execution policy ───────────────────────────────────────


@router.get("/{workflow_id}/policy")
async def get_policy(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    wf = await _require_workflow(db, workflow_id, user.id)
    return {
        "rate_limit_per_minute": wf.rate_limit_per_minute,
        "max_execution_timeout_seconds": wf.max_execution_timeout_seconds,
        "retry_policy": wf.retry_policy or {},
        "compliance_tags": wf.compliance_tags or [],
    }


@router.put("/{workflow_id}/policy")
async def update_policy(
    workflow_id: str,
    body: ExecutionPolicyBody,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    wf = await _require_workflow(db, workflow_id, user.id)
    wf.rate_limit_per_minute = body.rate_limit_per_minute
    wf.max_execution_timeout_seconds = body.max_execution_timeout_seconds
    wf.retry_policy = body.retry_policy or {}
    wf.compliance_tags = body.compliance_tags or []
    wf.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return {
        "rate_limit_per_minute": wf.rate_limit_per_minute,
        "max_execution_timeout_seconds": wf.max_execution_timeout_seconds,
        "retry_policy": wf.retry_policy or {},
        "compliance_tags": wf.compliance_tags or [],
    }


# ── Governance: approval chain ─────────────────────────────────────────


def _approval_to_dict(row: WorkflowApprovalChain) -> dict:
    return {
        "id": row.id,
        "step_order": row.step_order,
        "approver_email": row.approver_email,
        "approver_role": row.approver_role,
        "is_required": row.is_required,
        "timeout_minutes": row.timeout_minutes,
        "timeout_action": row.timeout_action,
    }


@router.get("/{workflow_id}/approval-chain")
async def get_approval_chain(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    await _require_workflow(db, workflow_id, user.id)
    result = await db.execute(
        select(WorkflowApprovalChain)
        .where(WorkflowApprovalChain.workflow_id == workflow_id)
        .order_by(WorkflowApprovalChain.step_order)
    )
    return [_approval_to_dict(row) for row in result.scalars().all()]


@router.put("/{workflow_id}/approval-chain")
async def update_approval_chain(
    workflow_id: str,
    body: list[ApprovalStepBody],
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Replace the approval chain for a workflow atomically. The PUT
    semantics match the client's expectation — it sends the full desired
    state after drag-reorder, so we wipe and re-insert."""
    await _require_workflow(db, workflow_id, user.id)
    existing = await db.execute(
        select(WorkflowApprovalChain).where(
            WorkflowApprovalChain.workflow_id == workflow_id
        )
    )
    for row in existing.scalars().all():
        await db.delete(row)

    new_rows: list[WorkflowApprovalChain] = []
    for step in body:
        row = WorkflowApprovalChain(
            id=new_id(),
            workflow_id=workflow_id,
            step_order=step.step_order,
            approver_email=step.approver_email,
            approver_role=step.approver_role,
            is_required=step.is_required,
            timeout_minutes=step.timeout_minutes,
            timeout_action=step.timeout_action,
        )
        db.add(row)
        new_rows.append(row)

    await db.commit()
    for row in new_rows:
        await db.refresh(row)
    new_rows.sort(key=lambda r: r.step_order)
    return [_approval_to_dict(row) for row in new_rows]


# ── Export ─────────────────────────────────────────────────────────────


@router.get("/{workflow_id}/export")
async def export_workflow(
    workflow_id: str,
    format: str = "stryda",
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Export a workflow as JSON. ``format=stryda`` is the native shape;
    other formats can be added later. The response is a downloadable
    JSON body — the frontend's ``govDownload`` helper writes it to a file."""
    wf = await _require_workflow(db, workflow_id, user.id)
    if format not in ("stryda", "n8n"):
        raise HTTPException(status_code=400, detail="format must be stryda or n8n")

    base = {
        "format": format,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "workflow": _workflow_to_dict(wf),
    }
    if format == "n8n":
        # Placeholder — the n8n export shape isn't finalized yet. Return
        # the native shape with a marker so the client doesn't 404 while
        # the translator lands separately.
        base["_note"] = "n8n export format not yet implemented; returning native shape"
    return base
