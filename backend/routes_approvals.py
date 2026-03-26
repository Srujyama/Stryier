import asyncio
from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Workflow, WorkflowRun, Approval
from auth import get_current_user
from schemas import ApprovalOut, ApprovalDecision
from engine import execute_workflow

router = APIRouter(prefix="/api/approvals", tags=["approvals"])


@router.get("", response_model=list[ApprovalOut])
async def list_pending_approvals(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get all pending approvals for the current user's workflows."""
    result = await db.execute(
        select(Approval)
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, Approval.status == "pending")
        .order_by(Approval.created_at.desc())
    )
    return [ApprovalOut.model_validate(a, from_attributes=True) for a in result.scalars().all()]


@router.get("/all", response_model=list[ApprovalOut])
async def list_all_approvals(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get all approvals (any status) for the current user's workflows."""
    result = await db.execute(
        select(Approval)
        .join(WorkflowRun, Approval.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id)
        .order_by(Approval.created_at.desc())
    )
    return [ApprovalOut.model_validate(a, from_attributes=True) for a in result.scalars().all()]


@router.post("/{approval_id}", response_model=ApprovalOut)
async def decide_approval(
    approval_id: str,
    decision: ApprovalDecision,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Approve or reject a pending approval."""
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
        raise HTTPException(status_code=400, detail=f"Approval already {approval.status}")

    if decision.action not in ("approve", "reject"):
        raise HTTPException(status_code=400, detail="Action must be 'approve' or 'reject'")

    approval.status = "approved" if decision.action == "approve" else "rejected"
    approval.decided_by = user.email
    approval.decided_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(approval)

    # If approved, resume the workflow execution
    if approval.status == "approved":
        asyncio.create_task(_resume_run(approval.run_id))

    # If rejected, mark the run as cancelled
    if approval.status == "rejected":
        run_result = await db.execute(select(WorkflowRun).where(WorkflowRun.id == approval.run_id))
        run = run_result.scalar_one_or_none()
        if run:
            run.status = "cancelled"
            run.completed_at = datetime.now(timezone.utc)
            await db.commit()

    return ApprovalOut.model_validate(approval, from_attributes=True)


async def _resume_run(run_id: str):
    """Resume a paused workflow run."""
    from database import async_session
    async with async_session() as db:
        await execute_workflow(run_id, db)
