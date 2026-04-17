import csv
import io
import json
from calendar import monthrange
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from sqlalchemy import select, func, case, and_
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import User, Budget, BudgetConfig, CostLog, WorkflowRun, Workflow
from auth import get_current_user
from feature_gates import get_user_addons
from schemas import (
    BudgetConfigUpdate, BudgetConfigOut, CostLogOut,
    BudgetIn, BudgetPatch, BudgetOut,
)
from audit_helpers import audit_log
from budget_service import (
    resolve_budget, check_enforcement, list_budgets, get_workflow_budget,
    get_or_create_account_budget,
)

router = APIRouter(prefix="/api/budget", tags=["budget"])

# ── Validation constants ──
MAX_MONTHLY_BUDGET = 100_000.0
MIN_MONTHLY_BUDGET = 0.0
MAX_ALERT_THRESHOLD_PCT = 100
MIN_ALERT_THRESHOLD_PCT = 1
MAX_PER_RUN_BUDGET = 50_000.0
MAX_LOG_LIMIT = 500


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
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(select(BudgetConfig).where(BudgetConfig.user_id == user.id))
    config = result.scalar_one_or_none()
    if not config:
        config = BudgetConfig(user_id=user.id)
        db.add(config)

    old_values = {"global_monthly_budget": config.global_monthly_budget, "alert_threshold_pct": config.alert_threshold_pct}
    changes = req.model_dump(exclude_unset=True)

    # Validate budget values
    if "global_monthly_budget" in changes:
        v = changes["global_monthly_budget"]
        if v is not None and (v < MIN_MONTHLY_BUDGET or v > MAX_MONTHLY_BUDGET):
            raise HTTPException(status_code=400, detail=f"Monthly budget must be between {MIN_MONTHLY_BUDGET} and {MAX_MONTHLY_BUDGET}")
    if "alert_threshold_pct" in changes:
        v = changes["alert_threshold_pct"]
        if v is not None and (v < MIN_ALERT_THRESHOLD_PCT or v > MAX_ALERT_THRESHOLD_PCT):
            raise HTTPException(status_code=400, detail=f"Alert threshold must be between {MIN_ALERT_THRESHOLD_PCT}% and {MAX_ALERT_THRESHOLD_PCT}%")
    if "per_run_budget" in changes:
        v = changes.get("per_run_budget")
        if v is not None and (v < 0 or v > MAX_PER_RUN_BUDGET):
            raise HTTPException(status_code=400, detail=f"Per-run budget must be between 0 and {MAX_PER_RUN_BUDGET}")

    for field, value in changes.items():
        setattr(config, field, value)

    # Dual-write to the new hierarchical store so engine._check_budgets
    # and /api/budget/spend — both of which read from Budget — see the
    # same value a legacy PUT would set here.
    account = await get_or_create_account_budget(db, user.id)
    if "global_monthly_budget" in changes and changes["global_monthly_budget"] is not None:
        account.amount = float(changes["global_monthly_budget"])
    if "alert_threshold_pct" in changes and changes["alert_threshold_pct"] is not None:
        account.alert_threshold_pct = int(changes["alert_threshold_pct"])

    await db.commit()
    await db.refresh(config)
    await audit_log(db, user.id, "budget_update", "budget_config", user.id, {"old": old_values, "changes": changes}, request)
    await db.commit()
    return BudgetConfigOut.model_validate(config, from_attributes=True)


# ── Hierarchical budget CRUD ────────────────────────────────────────────

@router.get("/budgets", response_model=list[BudgetOut])
async def list_budgets_endpoint(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = await list_budgets(db, user.id)
    await db.commit()  # get_or_create_account_budget may have inserted
    return [BudgetOut.model_validate(r, from_attributes=True) for r in rows]


@router.post("/budgets", response_model=BudgetOut)
async def upsert_budget(
    req: BudgetIn,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if req.scope not in ("account", "workflow"):
        raise HTTPException(status_code=400, detail="scope must be 'account' or 'workflow'")
    if req.scope == "workflow" and not req.scope_id:
        raise HTTPException(status_code=400, detail="scope_id is required when scope='workflow'")
    if req.amount < 0 or req.amount > MAX_MONTHLY_BUDGET:
        raise HTTPException(status_code=400, detail=f"amount must be between 0 and {MAX_MONTHLY_BUDGET}")
    if req.alert_threshold_pct < MIN_ALERT_THRESHOLD_PCT or req.alert_threshold_pct > MAX_ALERT_THRESHOLD_PCT:
        raise HTTPException(status_code=400, detail="alert_threshold_pct must be between 1 and 100")
    if req.enforcement_action not in ("alert_only", "require_approval"):
        raise HTTPException(status_code=400, detail="enforcement_action must be 'alert_only' or 'require_approval'")

    if req.scope == "workflow":
        # Verify the workflow belongs to this user.
        wf_q = await db.execute(select(Workflow).where(Workflow.id == req.scope_id, Workflow.user_id == user.id))
        if wf_q.scalar_one_or_none() is None:
            raise HTTPException(status_code=404, detail="workflow not found")
        existing = await get_workflow_budget(db, user.id, req.scope_id)
    else:
        existing = await get_or_create_account_budget(db, user.id)

    if existing is None:
        row = Budget(
            user_id=user.id,
            scope=req.scope,
            scope_id=req.scope_id if req.scope == "workflow" else None,
            amount=req.amount,
            alert_threshold_pct=req.alert_threshold_pct,
            enforcement_action=req.enforcement_action,
        )
        db.add(row)
    else:
        existing.amount = req.amount
        existing.alert_threshold_pct = req.alert_threshold_pct
        existing.enforcement_action = req.enforcement_action
        row = existing

    await db.commit()
    await db.refresh(row)
    await audit_log(
        db, user.id, "budget_upsert", "budget", row.id,
        {"scope": row.scope, "scope_id": row.scope_id, "amount": row.amount,
         "alert_threshold_pct": row.alert_threshold_pct,
         "enforcement_action": row.enforcement_action},
        request,
    )
    await db.commit()
    return BudgetOut.model_validate(row, from_attributes=True)


@router.patch("/budgets/{budget_id}", response_model=BudgetOut)
async def patch_budget(
    budget_id: str,
    req: BudgetPatch,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    row_q = await db.execute(select(Budget).where(Budget.id == budget_id, Budget.user_id == user.id))
    row = row_q.scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="budget not found")
    changes = req.model_dump(exclude_unset=True)
    if "amount" in changes and changes["amount"] is not None:
        if changes["amount"] < 0 or changes["amount"] > MAX_MONTHLY_BUDGET:
            raise HTTPException(status_code=400, detail="amount out of range")
        row.amount = float(changes["amount"])
    if "alert_threshold_pct" in changes and changes["alert_threshold_pct"] is not None:
        if changes["alert_threshold_pct"] < MIN_ALERT_THRESHOLD_PCT or changes["alert_threshold_pct"] > MAX_ALERT_THRESHOLD_PCT:
            raise HTTPException(status_code=400, detail="alert_threshold_pct out of range")
        row.alert_threshold_pct = int(changes["alert_threshold_pct"])
    if "enforcement_action" in changes and changes["enforcement_action"] is not None:
        if changes["enforcement_action"] not in ("alert_only", "require_approval"):
            raise HTTPException(status_code=400, detail="invalid enforcement_action")
        row.enforcement_action = changes["enforcement_action"]
    await db.commit()
    await db.refresh(row)
    await audit_log(db, user.id, "budget_patch", "budget", row.id, changes, request)
    await db.commit()
    return BudgetOut.model_validate(row, from_attributes=True)


@router.delete("/budgets/{budget_id}")
async def delete_budget(
    budget_id: str,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    row_q = await db.execute(select(Budget).where(Budget.id == budget_id, Budget.user_id == user.id))
    row = row_q.scalar_one_or_none()
    if row is None:
        raise HTTPException(status_code=404, detail="budget not found")
    if row.scope == "account":
        raise HTTPException(status_code=400, detail="cannot delete the account budget; patch it instead")
    await db.delete(row)
    await db.commit()
    await audit_log(db, user.id, "budget_delete", "budget", budget_id, {"scope": row.scope, "scope_id": row.scope_id}, request)
    await db.commit()
    return {"status": "deleted", "id": budget_id}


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
    # Resolve each workflow's effective budget (workflow override → account
    # fallback) and enrich the row with its own utilization. The UI used
    # to divide every row's spend by the global budget — that's the bug
    # this fixes.
    per_workflow = []
    for r in result.all():
        wf_id, wf_name, wf_spend, wf_runs = r[0], r[1], float(r[2]), int(r[3])
        resolved = await resolve_budget(db, user.id, wf_id)
        enforcement = check_enforcement(resolved, wf_spend)
        per_workflow.append({
            "workflow_id": wf_id,
            "workflow_name": wf_name,
            "spend": round(wf_spend, 4),
            "run_count": wf_runs,
            "budget_amount": resolved.amount,
            "budget_inherited": resolved.inherited,
            "utilization_pct": enforcement["utilization_pct"],
            "alert_threshold_pct": resolved.alert_threshold_pct,
            "alert_triggered": enforcement["alert_triggered"],
            "enforcement_action": resolved.enforcement_action,
        })
    # The account row may have been lazily created above; make sure the
    # insert is persisted before we commit further down.
    await db.commit()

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


@router.get("/logs")
async def get_cost_logs(
    provider: str | None = Query(None, description="Filter by provider (anthropic, openai, google)"),
    model: str | None = Query(None, description="Filter by model name (exact match)"),
    workflow_id: str | None = Query(None, description="Filter by workflow ID"),
    limit: int = Query(100, ge=1, le=MAX_LOG_LIMIT),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Get cost log entries with filters, pagination, and total count."""
    base = (
        select(CostLog)
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id)
    )
    count_base = (
        select(func.count(CostLog.id))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id)
    )

    if provider:
        base = base.where(CostLog.provider == provider)
        count_base = count_base.where(CostLog.provider == provider)
    if model:
        base = base.where(CostLog.model == model)
        count_base = count_base.where(CostLog.model == model)
    if workflow_id:
        base = base.where(Workflow.id == workflow_id)
        count_base = count_base.where(Workflow.id == workflow_id)

    total = (await db.execute(count_base)).scalar() or 0
    result = await db.execute(
        base.order_by(CostLog.created_at.desc()).limit(limit).offset(offset)
    )
    items = [CostLogOut.model_validate(c, from_attributes=True) for c in result.scalars().all()]
    return {"items": items, "total": total}


# ── Advanced Analytics (requires advanced_analytics add-on or enterprise) ──


async def _require_analytics(user: User, db: AsyncSession):
    """Check if user has advanced_analytics add-on, enterprise plan, or is admin."""
    if getattr(user, "is_admin", False):
        return
    if user.plan == "enterprise":
        return
    active = await get_user_addons(user.id, db)
    if "advanced_analytics" not in active:
        raise HTTPException(
            status_code=403,
            detail="This feature requires the Advanced Analytics add-on. Upgrade in Settings > Billing.",
        )


@router.get("/analytics")
async def get_analytics(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Advanced analytics: forecasting, trends, ROI, model comparison."""
    await _require_analytics(user, db)

    now = datetime.now(timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    days_in_month = monthrange(now.year, now.month)[1]
    days_elapsed = now.day
    days_remaining = days_in_month - days_elapsed

    # ── Total spend this month ──
    total_q = await db.execute(
        select(func.coalesce(func.sum(CostLog.cost), 0.0))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= month_start)
    )
    total_month_spend = float(total_q.scalar() or 0.0)

    # Budget config
    budget_q = await db.execute(select(BudgetConfig).where(BudgetConfig.user_id == user.id))
    budget = budget_q.scalar_one_or_none()
    budget_limit = budget.global_monthly_budget if budget else 100.0

    # ── Forecast ──
    daily_avg = total_month_spend / max(days_elapsed, 1)
    projected_month_end = daily_avg * days_in_month
    projected_over_budget = projected_month_end > budget_limit
    # Simple confidence: higher if more days have passed
    confidence = round(min(days_elapsed / days_in_month, 0.95), 2)

    # ── Trends: daily spend for last 30 days ──
    thirty_days_ago = now - timedelta(days=30)
    daily_q = await db.execute(
        select(
            func.date(CostLog.created_at).label("date"),
            func.coalesce(func.sum(CostLog.cost), 0.0).label("spend"),
            func.count(CostLog.id).label("runs"),
        )
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= thirty_days_ago)
        .group_by(func.date(CostLog.created_at))
        .order_by(func.date(CostLog.created_at))
    )
    daily_trend = [
        {"date": str(r[0]), "spend": round(float(r[1]), 4), "runs": int(r[2])}
        for r in daily_q.all()
    ]

    # Week-over-week change
    seven_days_ago = now - timedelta(days=7)
    fourteen_days_ago = now - timedelta(days=14)

    this_week_q = await db.execute(
        select(func.coalesce(func.sum(CostLog.cost), 0.0))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= seven_days_ago)
    )
    this_week_spend = float(this_week_q.scalar() or 0.0)

    last_week_q = await db.execute(
        select(func.coalesce(func.sum(CostLog.cost), 0.0))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(
            Workflow.user_id == user.id,
            CostLog.created_at >= fourteen_days_ago,
            CostLog.created_at < seven_days_ago,
        )
    )
    last_week_spend = float(last_week_q.scalar() or 0.0)

    wow_change = ((this_week_spend - last_week_spend) / last_week_spend * 100) if last_week_spend > 0 else 0.0

    # Month-over-month
    last_month_start = (month_start - timedelta(days=1)).replace(day=1)
    last_month_q = await db.execute(
        select(func.coalesce(func.sum(CostLog.cost), 0.0))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(
            Workflow.user_id == user.id,
            CostLog.created_at >= last_month_start,
            CostLog.created_at < month_start,
        )
    )
    last_month_spend = float(last_month_q.scalar() or 0.0)
    mom_change = ((total_month_spend - last_month_spend) / last_month_spend * 100) if last_month_spend > 0 else 0.0

    if wow_change > 5:
        direction = "up"
    elif wow_change < -5:
        direction = "down"
    else:
        direction = "flat"

    # ── Model comparison ──
    model_q = await db.execute(
        select(
            CostLog.model,
            func.coalesce(func.sum(CostLog.cost), 0.0).label("total_spend"),
            func.count(CostLog.id).label("total_runs"),
            func.coalesce(func.avg(CostLog.cost), 0.0).label("avg_cost"),
            func.coalesce(func.avg(CostLog.input_tokens + CostLog.output_tokens), 0).label("avg_tokens"),
            func.coalesce(func.sum(CostLog.output_tokens), 0).label("total_output_tokens"),
        )
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= month_start)
        .group_by(CostLog.model)
        .order_by(func.sum(CostLog.cost).desc())
    )
    model_comparison = []
    for r in model_q.all():
        total_spend_val = float(r[1])
        cost_efficiency = float(r[5]) / total_spend_val if total_spend_val > 0 else 0
        model_comparison.append({
            "model": r[0],
            "total_spend": round(total_spend_val, 4),
            "total_runs": int(r[2]),
            "avg_cost_per_run": round(float(r[3]), 6),
            "avg_tokens_per_run": int(r[4]),
            "avg_latency_ms": 0,  # not tracked in CostLog
            "cost_efficiency": round(cost_efficiency, 2),
        })

    # ── Workflow ROI ──
    workflow_q = await db.execute(
        select(
            Workflow.id,
            Workflow.name,
            func.coalesce(func.sum(CostLog.cost), 0.0).label("total_spend"),
            func.count(WorkflowRun.id.distinct()).label("total_runs"),
            func.coalesce(func.avg(CostLog.cost), 0.0).label("avg_cost"),
            func.sum(
                case((WorkflowRun.status == "completed", 1), else_=0)
            ).label("completed_count"),
        )
        .join(WorkflowRun, WorkflowRun.workflow_id == Workflow.id)
        .join(CostLog, CostLog.run_id == WorkflowRun.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= month_start)
        .group_by(Workflow.id, Workflow.name)
        .order_by(func.sum(CostLog.cost).desc())
    )
    workflow_roi = []
    for r in workflow_q.all():
        total_runs = int(r[3])
        completed = int(r[5]) if r[5] else 0
        success_rate = completed / total_runs if total_runs > 0 else 0
        workflow_roi.append({
            "workflow_id": r[0],
            "workflow_name": r[1],
            "total_spend": round(float(r[2]), 4),
            "total_runs": total_runs,
            "avg_cost_per_run": round(float(r[4]), 6),
            "success_rate": round(success_rate, 2),
            "cost_trend": "flat",  # simplified — would need historical comparison
        })

    # ── Top cost drivers (top 5 by spend) ──
    top_cost_drivers = []
    total_all_spend = total_month_spend if total_month_spend > 0 else 1

    # Add top workflows
    for wf in workflow_roi[:3]:
        top_cost_drivers.append({
            "name": wf["workflow_name"],
            "type": "workflow",
            "spend": wf["total_spend"],
            "pct_of_total": round(wf["total_spend"] / total_all_spend * 100, 1),
        })

    # Add top models
    for m in model_comparison[:3]:
        top_cost_drivers.append({
            "name": m["model"],
            "type": "model",
            "spend": m["total_spend"],
            "pct_of_total": round(m["total_spend"] / total_all_spend * 100, 1),
        })

    # Sort by spend and take top 5
    top_cost_drivers.sort(key=lambda x: x["spend"], reverse=True)
    top_cost_drivers = top_cost_drivers[:5]

    return {
        "forecast": {
            "projected_month_end": round(projected_month_end, 2),
            "daily_avg": round(daily_avg, 4),
            "days_remaining": days_remaining,
            "projected_over_budget": projected_over_budget,
            "confidence": confidence,
        },
        "trends": {
            "week_over_week_change": round(wow_change, 1),
            "month_over_month_change": round(mom_change, 1),
            "direction": direction,
            "daily_trend": daily_trend,
        },
        "model_comparison": model_comparison,
        "workflow_roi": workflow_roi,
        "top_cost_drivers": top_cost_drivers,
    }


@router.get("/export")
async def export_costs(
    format: str = Query("csv", regex="^(csv|json)$"),
    days: int = Query(30, ge=1, le=365),
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Export cost logs as CSV or JSON."""
    await _require_analytics(user, db)

    cutoff = datetime.now(timezone.utc) - timedelta(days=days)

    result = await db.execute(
        select(CostLog)
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user.id, CostLog.created_at >= cutoff)
        .order_by(CostLog.created_at.desc())
    )
    logs = result.scalars().all()

    if format == "json":
        data = [
            {
                "id": log.id,
                "run_id": log.run_id,
                "node_id": log.node_id,
                "provider": log.provider,
                "model": log.model,
                "input_tokens": log.input_tokens,
                "output_tokens": log.output_tokens,
                "cost": log.cost,
                "created_at": log.created_at.isoformat(),
            }
            for log in logs
        ]
        content = json.dumps(data, indent=2)
        return StreamingResponse(
            io.BytesIO(content.encode()),
            media_type="application/json",
            headers={"Content-Disposition": f"attachment; filename=cost_export_{days}d.json"},
        )

    # CSV format
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["id", "run_id", "node_id", "provider", "model", "input_tokens", "output_tokens", "cost", "created_at"])
    for log in logs:
        writer.writerow([
            log.id, log.run_id, log.node_id, log.provider, log.model,
            log.input_tokens, log.output_tokens, log.cost,
            log.created_at.isoformat(),
        ])

    output.seek(0)
    return StreamingResponse(
        io.BytesIO(output.getvalue().encode()),
        media_type="text/csv",
        headers={"Content-Disposition": f"attachment; filename=cost_export_{days}d.csv"},
    )
