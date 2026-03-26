import asyncio
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, Workflow, WorkflowRun
from auth import get_current_user
from schemas import (
    WorkflowCreate, WorkflowUpdate, WorkflowOut,
    RunOut, RunWorkflowRequest,
)
from engine import execute_workflow

router = APIRouter(prefix="/api/workflows", tags=["workflows"])


@router.get("", response_model=list[WorkflowOut])
async def list_workflows(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.user_id == user.id).order_by(Workflow.updated_at.desc())
    )
    return [WorkflowOut.model_validate(w, from_attributes=True) for w in result.scalars().all()]


@router.post("", response_model=WorkflowOut)
async def create_workflow(
    req: WorkflowCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    wf = Workflow(
        user_id=user.id,
        name=req.name,
        description=req.description,
        canvas_data=req.canvas_data,
        budget_limit_per_run=req.budget_limit_per_run,
        monthly_budget=req.monthly_budget,
    )
    db.add(wf)
    await db.commit()
    await db.refresh(wf)
    return WorkflowOut.model_validate(wf, from_attributes=True)


@router.get("/{workflow_id}", response_model=WorkflowOut)
async def get_workflow(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")
    return WorkflowOut.model_validate(wf, from_attributes=True)


@router.put("/{workflow_id}", response_model=WorkflowOut)
async def update_workflow(
    workflow_id: str,
    req: WorkflowUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    for field, value in req.model_dump(exclude_unset=True).items():
        setattr(wf, field, value)

    await db.commit()
    await db.refresh(wf)
    return WorkflowOut.model_validate(wf, from_attributes=True)


@router.delete("/{workflow_id}")
async def delete_workflow(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    await db.delete(wf)
    await db.commit()
    return {"message": "Deleted"}


# ── Run a workflow ──
@router.post("/{workflow_id}/run", response_model=RunOut)
async def run_workflow(
    workflow_id: str,
    req: RunWorkflowRequest,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    wf = result.scalar_one_or_none()
    if not wf:
        raise HTTPException(status_code=404, detail="Workflow not found")

    run = WorkflowRun(
        workflow_id=wf.id,
        input_data=req.input_data,
    )
    db.add(run)
    await db.commit()
    await db.refresh(run)

    # Execute in background (non-blocking)
    asyncio.create_task(_run_in_background(run.id))

    return RunOut.model_validate(run, from_attributes=True)


async def _run_in_background(run_id: str):
    """Execute a workflow run in the background with its own DB session."""
    from database import async_session
    async with async_session() as db:
        await execute_workflow(run_id, db)


@router.get("/{workflow_id}/runs", response_model=list[RunOut])
async def list_runs(
    workflow_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    # Verify ownership
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Workflow not found")

    result = await db.execute(
        select(WorkflowRun).where(WorkflowRun.workflow_id == workflow_id).order_by(WorkflowRun.started_at.desc())
    )
    return [RunOut.model_validate(r, from_attributes=True) for r in result.scalars().all()]


@router.get("/{workflow_id}/runs/{run_id}", response_model=RunOut)
async def get_run(
    workflow_id: str,
    run_id: str,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(
        select(Workflow).where(Workflow.id == workflow_id, Workflow.user_id == user.id)
    )
    if not result.scalar_one_or_none():
        raise HTTPException(status_code=404, detail="Workflow not found")

    result = await db.execute(
        select(WorkflowRun).where(WorkflowRun.id == run_id, WorkflowRun.workflow_id == workflow_id)
    )
    run = result.scalar_one_or_none()
    if not run:
        raise HTTPException(status_code=404, detail="Run not found")
    return RunOut.model_validate(run, from_attributes=True)
