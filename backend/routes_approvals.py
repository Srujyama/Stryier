"""Approval routes — list, decide (approve/reject), overdue tracking, and statistics."""

import asyncio
import logging
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select, update, func, case
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Workflow, WorkflowRun, Approval
from auth import get_current_user
from schemas import ApprovalOut, ApprovalDecision
from engine import execute_workflow
from pydantic import BaseModel, Field, field_validator

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/approvals", tags=["approvals"])

# ── Validation constants ──
DEFAULT_SLA_HOURS = 4
MAX_REASON_LENGTH = 2000
MAX_NOTES_LENGTH = 5000
MAX_EDITED_OUTPUT_KEYS = 200
VALID_ACTIONS = {"approve", "reject"}
DEFAULT_LIMIT = 100
MAX_LIMIT = 500


@router.get("")
async def list_pending_approvals(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    search: str | None = Query(default=None, description="Search by node label"),
    limit: int = Query(default=DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    offset: int = Query(default=0, ge=0),
):
    """Get all pending approvals for the current user's workflows."""
    base_filter = [Workflow.user_id == user.id, Approval.status == "pending"]
    q = (
        select(Approval)
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(*base_filter)
    )
    count_q = (
        select(func.count(Approval.id))
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(*base_filter)
    )
    if search:
        pattern = f"%{search}%"
        q = q.where(Approval.node_label.ilike(pattern))
        count_q = count_q.where(Approval.node_label.ilike(pattern))

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(
        q.order_by(Approval.created_at.desc()).limit(limit).offset(offset)
    )
    items = [ApprovalOut.model_validate(a, from_attributes=True) for a in result.scalars().all()]
    return {"items": items, "total": total}


@router.get("/all")
async def list_all_approvals(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    search: str | None = Query(default=None, description="Search by node label"),
    limit: int = Query(default=DEFAULT_LIMIT, ge=1, le=MAX_LIMIT),
    offset: int = Query(default=0, ge=0),
    status: str | None = Query(default=None, description="Filter by status: pending, approved, rejected"),
):
    """Get all approvals (any status) for the current user's workflows."""
    base_filter = [Workflow.user_id == user.id]
    q = (
        select(Approval)
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(*base_filter)
    )
    count_q = (
        select(func.count(Approval.id))
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(*base_filter)
    )
    if status:
        valid_statuses = {"pending", "approved", "rejected"}
        if status not in valid_statuses:
            raise HTTPException(status_code=400, detail=f"Invalid status '{status}'. Valid: {sorted(valid_statuses)}")
        q = q.where(Approval.status == status)
        count_q = count_q.where(Approval.status == status)
    if search:
        pattern = f"%{search}%"
        q = q.where(Approval.node_label.ilike(pattern))
        count_q = count_q.where(Approval.node_label.ilike(pattern))

    total = (await db.execute(count_q)).scalar() or 0
    result = await db.execute(
        q.order_by(Approval.created_at.desc()).limit(limit).offset(offset)
    )
    items = [ApprovalOut.model_validate(a, from_attributes=True) for a in result.scalars().all()]
    return {"items": items, "total": total}


@router.get("/overdue")
async def list_overdue_approvals(
    timeout_hours: float = Query(default=DEFAULT_SLA_HOURS, ge=0.1, le=720, description="SLA timeout in hours (max 30 days)"),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get pending approvals that have exceeded the SLA timeout."""
    now = datetime.now(timezone.utc)
    cutoff = now - timedelta(hours=timeout_hours)

    result = await db.execute(
        select(Approval)
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(
            Workflow.user_id == user.id,
            Approval.status == "pending",
            Approval.created_at <= cutoff,
        )
        .order_by(Approval.created_at.asc())
    )
    approvals = result.scalars().all()

    overdue_list = []
    for a in approvals:
        created = a.created_at
        if created.tzinfo is None:
            created = created.replace(tzinfo=timezone.utc)
        wait_minutes = (now - created).total_seconds() / 60
        entry = ApprovalOut.model_validate(a, from_attributes=True).model_dump()
        entry["wait_time_minutes"] = round(wait_minutes, 1)
        overdue_list.append(entry)

    return {
        "timeout_hours": timeout_hours,
        "count": len(overdue_list),
        "overdue": overdue_list,
    }


@router.get("/stats")
async def approval_stats(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get approval statistics for the current user's workflows."""
    now = datetime.now(timezone.utc)
    sla_cutoff = now - timedelta(hours=DEFAULT_SLA_HOURS)

    # Base query scoped to user's workflows
    base = (
        select(
            func.count().filter(Approval.status == "pending").label("total_pending"),
            func.count().filter(Approval.status != "pending").label("total_decided"),
            func.count().filter(Approval.status == "approved").label("total_approved"),
            func.count().filter(
                Approval.status == "pending",
                Approval.created_at <= sla_cutoff,
            ).label("overdue_count"),
        )
        .select_from(Approval)
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id)
    )
    row = (await db.execute(base)).one_or_none()
    if row is None:
        return {
            "total_pending": 0,
            "total_decided": 0,
            "avg_response_time_minutes": 0.0,
            "approval_rate_percent": 0.0,
            "overdue_count": 0,
        }
    total_pending = row.total_pending
    total_decided = row.total_decided
    total_approved = row.total_approved
    overdue_count = row.overdue_count

    # Average response time for decided approvals
    avg_query = (
        select(func.avg(
            func.julianday(Approval.decided_at) - func.julianday(Approval.created_at)
        ))
        .select_from(Approval)
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(
            Workflow.user_id == user.id,
            Approval.status != "pending",
            Approval.decided_at.isnot(None),
        )
    )
    avg_days = (await db.execute(avg_query)).scalar()
    avg_response_minutes = round(avg_days * 24 * 60, 1) if avg_days else 0.0

    approval_rate = round((total_approved / total_decided) * 100, 1) if total_decided > 0 else 0.0

    return {
        "total_pending": total_pending,
        "total_decided": total_decided,
        "avg_response_time_minutes": avg_response_minutes,
        "approval_rate_percent": approval_rate,
        "overdue_count": overdue_count,
    }


class BulkDecideRequest(BaseModel):
    ids: list[str] = Field(min_length=1, max_length=50)
    action: str
    reason: str | None = None

    @field_validator("action")
    @classmethod
    def _check_action(cls, v: str) -> str:
        if v not in VALID_ACTIONS:
            raise ValueError(f"action must be one of: {sorted(VALID_ACTIONS)}")
        return v

    @field_validator("reason")
    @classmethod
    def _cap_reason(cls, v: str | None) -> str | None:
        if v is None:
            return None
        v = v.strip()
        if len(v) > MAX_REASON_LENGTH:
            raise ValueError(f"reason must be <= {MAX_REASON_LENGTH} characters")
        return v


@router.post("/bulk-decide")
async def bulk_decide_approvals(
    payload: BulkDecideRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Approve or reject multiple pending approvals at once."""
    ids = payload.ids
    action = payload.action
    reason = payload.reason or ""

    if action == "reject" and not reason:
        raise HTTPException(status_code=400, detail="reason is required when rejecting")

    str_ids = [str(i) for i in ids]
    now = datetime.now(timezone.utc)
    new_status = "approved" if action == "approve" else "rejected"

    update_values: dict = {
        "status": new_status,
        "decided_by": user.email,
        "decided_at": now,
    }
    if action == "reject":
        update_values["reject_reason"] = reason

    # Only update approvals belonging to user's workflows that are still pending
    result = await db.execute(
        update(Approval)
        .where(
            Approval.id.in_(str_ids),
            Approval.status == "pending",
            Approval.run_id.in_(
                select(WorkflowRun.id)
                .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
                .where(Workflow.user_id == user.id)
            ),
        )
        .values(**update_values)
    )
    await db.commit()

    # Resume approved runs
    if action == "approve" and result.rowcount > 0:
        approved = await db.execute(
            select(Approval.run_id).where(Approval.id.in_(str_ids), Approval.status == "approved")
        )
        for (run_id,) in approved.all():
            asyncio.create_task(_resume_run(run_id))

    return {"decided": result.rowcount, "action": new_status}


@router.post("/{approval_id}", response_model=ApprovalOut)
async def decide_approval(
    approval_id: str,
    decision: ApprovalDecision,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Approve or reject a pending approval.

    Idempotent: if two users click approve simultaneously, only the first one
    takes effect. The second gets a 400 "already decided" error rather than
    triggering a duplicate resume.

    When rejecting, a `reason` field is required in the request body.
    An optional `notes` field can be provided for either action.
    """
    # Verify the approval belongs to user's workflow
    result = await db.execute(
        select(Approval)
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Approval.id == approval_id, Workflow.user_id == user.id)
    )
    approval = result.scalar_one_or_none()
    if not approval:
        raise HTTPException(status_code=404, detail="Approval not found")

    if approval.status != "pending":
        raise HTTPException(
            status_code=400,
            detail=f"Approval already {approval.status} by {approval.decided_by or 'unknown'}"
        )

    # hard_stop budget pauses cannot be unblocked by approval. The context_data
    # carries an explicit `approvable` flag so the approver can't bypass the
    # cap by clicking Approve. Rejecting is still allowed (cancels the run).
    ctx = approval.context_data or {}
    if (
        approval.reason == "budget_exceeded"
        and decision.action == "approve"
        and ctx.get("approvable") is False
    ):
        raise HTTPException(
            status_code=403,
            detail=(
                "This run was paused by a hard_stop budget. "
                "Raise the budget cap (or switch the scope's enforcement "
                "action to require_approval) and retry — approval alone "
                "will not resume it."
            ),
        )

    if decision.action not in VALID_ACTIONS:
        raise HTTPException(status_code=400, detail=f"Action must be one of: {sorted(VALID_ACTIONS)}")

    # Validate input lengths
    if decision.reason and len(decision.reason) > MAX_REASON_LENGTH:
        raise HTTPException(status_code=400, detail=f"Reason must be under {MAX_REASON_LENGTH} characters")
    if decision.notes and len(decision.notes) > MAX_NOTES_LENGTH:
        raise HTTPException(status_code=400, detail=f"Notes must be under {MAX_NOTES_LENGTH} characters")
    if decision.edited_output and isinstance(decision.edited_output, dict) and len(decision.edited_output) > MAX_EDITED_OUTPUT_KEYS:
        raise HTTPException(status_code=400, detail=f"Edited output must have fewer than {MAX_EDITED_OUTPUT_KEYS} keys")

    # Require reason when rejecting
    if decision.action == "reject" and not decision.reason:
        raise HTTPException(status_code=400, detail="A 'reason' is required when rejecting an approval")

    now = datetime.now(timezone.utc)
    new_status = "approved" if decision.action == "approve" else "rejected"

    # Build update values
    update_values = {
        "status": new_status,
        "decided_by": user.email,
        "decided_at": now,
        "edited_output": decision.edited_output,
        "notes": decision.notes,
    }
    if decision.action == "reject":
        update_values["reject_reason"] = decision.reason

    # Atomic status update: only update if still pending (prevents race condition)
    # This is the idempotency guard: concurrent requests race to set status,
    # only one wins, and we check the result to see if we were the winner.
    update_result = await db.execute(
        update(Approval)
        .where(Approval.id == approval_id, Approval.status == "pending")
        .values(**update_values)
    )
    await db.commit()

    # Check if our update actually changed anything (idempotency check)
    if update_result.rowcount == 0:
        # Someone else got there first — re-fetch from DB to get current state
        fresh_result = await db.execute(
            select(Approval).where(Approval.id == approval_id)
        )
        fresh_approval = fresh_result.scalar_one_or_none()
        current_status = fresh_approval.status if fresh_approval else "unknown"
        decided_by = fresh_approval.decided_by if fresh_approval else "unknown"
        raise HTTPException(
            status_code=400,
            detail=f"Approval was already {current_status} by {decided_by} (concurrent decision)"
        )

    # Refresh to get updated state
    await db.refresh(approval)

    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=user.id,
            action="approved" if approval.status == "approved" else "rejected",
            resource_type="approval",
            resource_id=approval.id,
            resource_name=f"Approval for run {approval.run_id}",
            details={
                "run_id": approval.run_id,
                "node_id": approval.node_id,
                "status": approval.status,
                "notes": decision.notes,
                "reject_reason": decision.reason if decision.action == "reject" else None,
            },
        )
        await db.commit()
    except Exception as e:
        logger.warning(f"Failed to log audit for approval {approval.id}: {e}")

    # If approved, resume the workflow execution
    if approval.status == "approved":
        logger.info(f"Approval {approval_id} approved by {user.email}, resuming run {approval.run_id}")
        asyncio.create_task(_resume_run(approval.run_id))

    # If rejected, mark the run as cancelled
    if approval.status == "rejected":
        logger.info(f"Approval {approval_id} rejected by {user.email}, cancelling run {approval.run_id}")
        run_result = await db.execute(select(WorkflowRun).where(WorkflowRun.id == approval.run_id))
        run = run_result.scalar_one_or_none()
        if run and run.status in ("paused_hitl", "paused_budget"):
            run.status = "cancelled"
            run.output_data = {
                "message": f"Rejected by {user.email} at node {approval.node_id}",
                "reject_reason": decision.reason,
                "rejected_at": approval.node_id,
            }
            run.completed_at = now
            await db.commit()

    return ApprovalOut.model_validate(approval, from_attributes=True)


async def _resume_run(run_id: str):
    """Resume a paused workflow run in a fresh DB session."""
    from database import async_session
    try:
        async with async_session() as db:
            await execute_workflow(run_id, db)
    except Exception as e:
        logger.error(f"Failed to resume run {run_id} after approval: {e}", exc_info=True)
        try:
            async with async_session() as db:
                result = await db.execute(select(WorkflowRun).where(WorkflowRun.id == run_id))
                run = result.scalar_one_or_none()
                if run and run.status == "running":
                    run.status = "failed"
                    run.output_data = {"error": f"Resume failed: {str(e)}"}
                    run.completed_at = datetime.now(timezone.utc)
                    await db.commit()
        except Exception:
            logger.warning("Failed to mark run %s as failed after resume error", run_id, exc_info=True)
