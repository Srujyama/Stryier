"""Dashboard route — aggregated stats in a single fast endpoint."""

from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from database import get_db
from models import User, Workflow, WorkflowRun, Approval, BudgetConfig, CostLog
from auth import get_current_user
from schemas import DashboardStats, RunOut, ApprovalOut

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("", response_model=DashboardStats)
async def get_dashboard(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    uid = user.id

    # Run ALL queries concurrently (not sequentially)
    # SQLite serializes writes but reads can overlap in the event loop
    import asyncio

    async def q_total_workflows():
        r = await db.execute(select(func.count()).select_from(Workflow).where(Workflow.user_id == uid))
        return r.scalar() or 0

    async def q_active_workflows():
        r = await db.execute(select(func.count()).select_from(Workflow).where(Workflow.user_id == uid, Workflow.is_active == True))
        return r.scalar() or 0

    async def q_total_runs():
        r = await db.execute(select(func.count()).select_from(WorkflowRun).join(Workflow).where(Workflow.user_id == uid))
        return r.scalar() or 0

    async def q_runs_today():
        r = await db.execute(select(func.count()).select_from(WorkflowRun).join(Workflow).where(Workflow.user_id == uid, WorkflowRun.started_at >= today_start))
        return r.scalar() or 0

    async def q_pending_count():
        r = await db.execute(select(func.count()).select_from(Approval).join(WorkflowRun).join(Workflow).where(Workflow.user_id == uid, Approval.status == "pending"))
        return r.scalar() or 0

    async def q_spend():
        r = await db.execute(
            select(func.coalesce(func.sum(CostLog.cost), 0.0))
            .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
            .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
            .where(Workflow.user_id == uid, CostLog.created_at >= month_start)
        )
        return float(r.scalar() or 0.0)

    async def q_budget():
        r = await db.execute(select(BudgetConfig).where(BudgetConfig.user_id == uid))
        return r.scalar_one_or_none()

    async def q_recent_runs():
        r = await db.execute(
            select(WorkflowRun).join(Workflow).where(Workflow.user_id == uid)
            .options(selectinload(WorkflowRun.workflow))
            .order_by(WorkflowRun.started_at.desc()).limit(10)
        )
        runs = []
        for run in r.scalars().all():
            rd = RunOut.model_validate(run, from_attributes=True)
            rd.workflow_name = run.workflow.name if run.workflow else ""
            runs.append(rd)
        return runs

    async def q_pending_items():
        r = await db.execute(
            select(Approval).join(WorkflowRun).join(Workflow)
            .where(Workflow.user_id == uid, Approval.status == "pending")
            .order_by(Approval.created_at.desc()).limit(10)
        )
        return [ApprovalOut.model_validate(a, from_attributes=True) for a in r.scalars().all()]

    # Fire all queries at once
    (total_workflows, active_workflows, total_runs, runs_today,
     pending_approvals, total_spend, budget, recent_runs, pending_items) = await asyncio.gather(
        q_total_workflows(), q_active_workflows(), q_total_runs(), q_runs_today(),
        q_pending_count(), q_spend(), q_budget(), q_recent_runs(), q_pending_items(),
    )

    budget_limit = budget.global_monthly_budget if budget else 100.0
    budget_remaining = budget_limit - total_spend
    utilization = (total_spend / budget_limit * 100) if budget_limit > 0 else 0

    return DashboardStats(
        total_workflows=total_workflows,
        active_workflows=active_workflows,
        total_runs=total_runs,
        runs_today=runs_today,
        pending_approvals=pending_approvals,
        total_spend_this_month=round(total_spend, 4),
        budget_remaining=round(budget_remaining, 4),
        budget_utilization_pct=round(utilization, 1),
        recent_runs=recent_runs,
        pending_approval_items=pending_items,
    )
