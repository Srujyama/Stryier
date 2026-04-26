"""Dashboard — single-query aggregation for fast loading."""

from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from sqlalchemy import select, func, text
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from database import get_db
from models import User, Workflow, WorkflowRun, Approval, Budget, CostLog
from budget_service import get_or_create_account_budget
from auth import get_current_user_or_api_key
from schemas import DashboardStats, RunOut, ApprovalOut

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("", response_model=DashboardStats)
async def get_dashboard(
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    now = datetime.now(timezone.utc)
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    uid = user.id

    # ── QUERY 1: All counts + spend in ONE query using subqueries ──
    counts_q = text("""
        SELECT
            (SELECT COUNT(*) FROM workflows WHERE user_id = :uid) as total_wf,
            -- SQLite stores booleans as 0/1 ints and silently coerces both
            -- ``= 1`` and ``= TRUE``; Postgres is strict and rejects
            -- ``= 1`` against a real BOOLEAN column with
            -- ``UndefinedFunctionError: operator does not exist: boolean = integer``.
            (SELECT COUNT(*) FROM workflows WHERE user_id = :uid AND is_active = TRUE) as active_wf,
            (SELECT COUNT(*) FROM workflow_runs wr JOIN workflows w ON wr.workflow_id = w.id WHERE w.user_id = :uid) as total_runs,
            (SELECT COUNT(*) FROM workflow_runs wr JOIN workflows w ON wr.workflow_id = w.id WHERE w.user_id = :uid AND wr.started_at >= :today) as runs_today,
            (SELECT COUNT(*) FROM approvals a JOIN workflow_runs wr ON a.run_id = wr.id JOIN workflows w ON wr.workflow_id = w.id WHERE w.user_id = :uid AND a.status = 'pending') as pending,
            (SELECT COALESCE(SUM(cl.cost), 0) FROM cost_logs cl JOIN workflow_runs wr ON cl.run_id = wr.id JOIN workflows w ON wr.workflow_id = w.id WHERE w.user_id = :uid AND cl.created_at >= :month_start) as spend
    """)
    result = await db.execute(counts_q, {"uid": uid, "today": today_start.isoformat(), "month_start": month_start.isoformat()})
    row = result.first()
    if row is None:
        total_workflows = active_workflows = total_runs = runs_today = pending_approvals = 0
        total_spend = 0.0
    else:
        total_workflows, active_workflows, total_runs, runs_today, pending_approvals, total_spend = (
            row[0] or 0, row[1] or 0, row[2] or 0, row[3] or 0, row[4] or 0, float(row[5] or 0),
        )

    # ── QUERY 2: Account-scope budget ──
    account = await get_or_create_account_budget(db, uid)
    await db.commit()
    budget_limit = account.amount
    budget_remaining = budget_limit - total_spend
    utilization = (total_spend / budget_limit * 100) if budget_limit > 0 else 0

    # ── QUERY 3: Recent runs (with workflow name via join) ──
    result = await db.execute(
        select(WorkflowRun)
        .join(Workflow)
        .where(Workflow.user_id == uid)
        .options(selectinload(WorkflowRun.workflow))
        .order_by(WorkflowRun.started_at.desc())
        .limit(8)
    )
    recent_runs = []
    for r in result.scalars().all():
        rd = RunOut.model_validate(r, from_attributes=True)
        rd.workflow_name = r.workflow.name if r.workflow else ""
        recent_runs.append(rd)

    # ── QUERY 4: Pending approval items ──
    result = await db.execute(
        select(Approval)
        .join(WorkflowRun).join(Workflow)
        .where(Workflow.user_id == uid, Approval.status == "pending")
        .order_by(Approval.created_at.desc())
        .limit(5)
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
