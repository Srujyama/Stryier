from datetime import datetime, timezone
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, BudgetConfig, CostLog, WorkflowRun, Workflow
from auth import get_current_user
from schemas import BudgetConfigUpdate, BudgetConfigOut, CostLogOut

router = APIRouter(prefix="/api/budget", tags=["budget"])


@router.get("", response_model=BudgetConfigOut)
async def get_budget_config(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(BudgetConfig).where(BudgetConfig.user_id == user.id))
    config = result.scalar_one_or_none()
    if not config:
        config = BudgetConfig(user_id=user.id)
        db.add(config)
        await db.commit()
        await db.refresh(config)
    return BudgetConfigOut.model_validate(config, from_attributes=True)


@router.put("", response_model=BudgetConfigOut)
async def update_budget_config(
    req: BudgetConfigUpdate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(BudgetConfig).where(BudgetConfig.user_id == user.id))
    config = result.scalar_one_or_none()
    if not config:
        config = BudgetConfig(user_id=user.id)
        db.add(config)

    for field, value in req.model_dump(exclude_unset=True).items():
        setattr(config, field, value)

    await db.commit()
    await db.refresh(config)
    return BudgetConfigOut.model_validate(config, from_attributes=True)


@router.get("/spend")
async def get_spend_summary(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get detailed spend breakdown."""
    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)

    # Total spend this month across all workflows
    result = await db.execute(
        select(func.coalesce(func.sum(CostLog.cost), 0.0))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= month_start)
    )
    total_month_spend = float(result.scalar() or 0.0)

    # Spend by workflow this month
    result = await db.execute(
        select(
            Workflow.id,
            Workflow.name,
            func.coalesce(func.sum(CostLog.cost), 0.0).label("spend"),
            func.count(WorkflowRun.id.distinct()).label("run_count"),
        )
        .join(WorkflowRun, WorkflowRun.workflow_id == Workflow.id)
        .join(CostLog, CostLog.run_id == WorkflowRun.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= month_start)
        .group_by(Workflow.id, Workflow.name)
        .order_by(func.sum(CostLog.cost).desc())
    )
    per_workflow = [
        {"workflow_id": r[0], "workflow_name": r[1], "spend": round(r[2], 4), "run_count": r[3]}
        for r in result.all()
    ]

    # Spend by model this month
    result = await db.execute(
        select(
            CostLog.provider,
            CostLog.model,
            func.coalesce(func.sum(CostLog.cost), 0.0).label("spend"),
            func.sum(CostLog.input_tokens).label("input_tokens"),
            func.sum(CostLog.output_tokens).label("output_tokens"),
        )
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= month_start)
        .group_by(CostLog.provider, CostLog.model)
    )
    per_model = [
        {
            "provider": r[0],
            "model": r[1],
            "spend": round(r[2], 4),
            "input_tokens": r[3],
            "output_tokens": r[4],
        }
        for r in result.all()
    ]

    # Daily spend for the current month (for chart)
    result = await db.execute(
        select(
            func.date(CostLog.created_at).label("date"),
            func.coalesce(func.sum(CostLog.cost), 0.0).label("spend"),
        )
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= month_start)
        .group_by(func.date(CostLog.created_at))
        .order_by(func.date(CostLog.created_at))
    )
    daily_spend = [{"date": str(r[0]), "spend": round(r[1], 4)} for r in result.all()]

    # Budget config
    budget_result = await db.execute(select(BudgetConfig).where(BudgetConfig.user_id == user.id))
    budget = budget_result.scalar_one_or_none()
    budget_limit = budget.global_monthly_budget if budget else 100.0
    alert_pct = budget.alert_threshold_pct if budget else 80

    utilization = (total_month_spend / budget_limit * 100) if budget_limit > 0 else 0
    alert_triggered = utilization >= alert_pct

    return {
        "total_month_spend": round(total_month_spend, 4),
        "budget_limit": budget_limit,
        "budget_remaining": round(budget_limit - total_month_spend, 4),
        "utilization_pct": round(utilization, 1),
        "alert_triggered": alert_triggered,
        "per_workflow": per_workflow,
        "per_model": per_model,
        "daily_spend": daily_spend,
    }


@router.get("/logs", response_model=list[CostLogOut])
async def get_cost_logs(
    limit: int = 100,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get recent cost log entries."""
    result = await db.execute(
        select(CostLog)
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id)
        .order_by(CostLog.created_at.desc())
        .limit(limit)
    )
    return [CostLogOut.model_validate(c, from_attributes=True) for c in result.scalars().all()]
