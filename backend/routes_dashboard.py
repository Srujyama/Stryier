from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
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

    # Workflow counts
    result = await db.execute(
        select(func.count()).select_from(Workflow).where(Workflow.user_id == user.id)
    )
    total_workflows = result.scalar() or 0

    result = await db.execute(
        select(func.count()).select_from(Workflow).where(Workflow.user_id == user.id, Workflow.is_active == True)
    )
    active_workflows = result.scalar() or 0

    # Run counts
    result = await db.execute(
        select(func.count())
        .select_from(WorkflowRun)
        .join(Workflow)
        .where(Workflow.user_id == user.id)
    )
    total_runs = result.scalar() or 0

    result = await db.execute(
        select(func.count())
        .select_from(WorkflowRun)
        .join(Workflow)
        .where(Workflow.user_id == user.id, WorkflowRun.started_at >= today_start)
    )
    runs_today = result.scalar() or 0

    # Pending approvals count
    result = await db.execute(
        select(func.count())
        .select_from(Approval)
        .join(WorkflowRun)
        .join(Workflow)
        .where(Workflow.user_id == user.id, Approval.status == "pending")
    )
    pending_approvals = result.scalar() or 0

    # Spend this month
    result = await db.execute(
        select(func.coalesce(func.sum(CostLog.cost), 0.0))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= month_start)
    )
    total_spend = float(result.scalar() or 0.0)

    # Budget
    result = await db.execute(select(BudgetConfig).where(BudgetConfig.user_id == user.id))
    budget = result.scalar_one_or_none()
    budget_limit = budget.global_monthly_budget if budget else 100.0
    budget_remaining = budget_limit - total_spend
    utilization = (total_spend / budget_limit * 100) if budget_limit > 0 else 0

    # Recent runs (with workflow name)
    from sqlalchemy.orm import selectinload
    result = await db.execute(
        select(WorkflowRun)
        .join(Workflow)
        .where(Workflow.user_id == user.id)
        .options(selectinload(WorkflowRun.workflow))
        .order_by(WorkflowRun.started_at.desc())
        .limit(10)
    )
    recent_runs = []
    for r in result.scalars().all():
        run_dict = RunOut.model_validate(r, from_attributes=True)
        run_dict.workflow_name = r.workflow.name if r.workflow else ""
        recent_runs.append(run_dict)

    # Pending approval items
    result = await db.execute(
        select(Approval)
        .join(WorkflowRun)
        .join(Workflow)
        .where(Workflow.user_id == user.id, Approval.status == "pending")
        .order_by(Approval.created_at.desc())
        .limit(10)
    )
    pending_items = [ApprovalOut.model_validate(a, from_attributes=True) for a in result.scalars().all()]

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
