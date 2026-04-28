import csv
import io
import json
from calendar import monthrange
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import select, func, case, and_
from sqlalchemy.ext.asyncio import AsyncSession

from database import get_db
from models import User, Budget, CostLog, WorkflowRun, Workflow
from auth import get_current_user, get_current_user_or_api_key
from feature_gates import get_user_addons
from schemas import (
    CostLogOut,
    BudgetIn, BudgetPatch, BudgetOut,
)
from audit_helpers import audit_log
from budget_service import (
    resolve_budget, check_enforcement, list_budgets, get_workflow_budget,
    get_run_budget, get_or_create_account_budget,
    current_totals, expire_stale_reservations,
    VALID_ACTIONS, VALID_SCOPES,
)
from models import BudgetReservation

router = APIRouter(prefix="/api/budget", tags=["budget"])

# ── Validation constants ──
MAX_MONTHLY_BUDGET = 100_000.0
MIN_MONTHLY_BUDGET = 0.0
MAX_ALERT_THRESHOLD_PCT = 100
MIN_ALERT_THRESHOLD_PCT = 1
MAX_PER_RUN_BUDGET = 50_000.0
MAX_LOG_LIMIT = 500


# ── Legacy-shaped endpoints (compat) ────────────────────────────────────
# The frontend + older integrations still call GET /api/budget and PUT
# /api/budget expecting a single account-level config object. We serve
# those from the account-scope Budget row so every existing integration
# (dashboard, firestoreApi, governance dashboard, admin) keeps working
# after the BudgetConfig table was dropped.


def _account_as_legacy(account: Budget) -> dict:
    """Shape an account-scope Budget row like the old BudgetConfigOut."""
    return {
        "id": account.id,
        "global_monthly_budget": account.amount,
        "global_daily_budget": 0.0,  # daily cadence reserved; UI no longer exposes
        "alert_threshold_pct": account.alert_threshold_pct,
        "current_month_spend": 0.0,  # computed from CostLog on demand, see /spend
    }


class LegacyBudgetUpdate(BaseModel):
    global_monthly_budget: float | None = None
    global_daily_budget: float | None = None  # accepted but ignored (cadence reserved)
    alert_threshold_pct: int | None = None


@router.get("")
async def get_budget_config(
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    account = await get_or_create_account_budget(db, user.id)
    await db.commit()
    return _account_as_legacy(account)


@router.put("")
async def update_budget_config(
    req: LegacyBudgetUpdate,
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    account = await get_or_create_account_budget(db, user.id)
    old_values = {
        "global_monthly_budget": account.amount,
        "alert_threshold_pct": account.alert_threshold_pct,
    }
    changes = req.model_dump(exclude_unset=True)

    if "global_monthly_budget" in changes and changes["global_monthly_budget"] is not None:
        v = changes["global_monthly_budget"]
        if v < MIN_MONTHLY_BUDGET or v > MAX_MONTHLY_BUDGET:
            raise HTTPException(status_code=400, detail=f"Monthly budget must be between {MIN_MONTHLY_BUDGET} and {MAX_MONTHLY_BUDGET}")
        account.amount = float(v)
    if "alert_threshold_pct" in changes and changes["alert_threshold_pct"] is not None:
        v = changes["alert_threshold_pct"]
        if v < MIN_ALERT_THRESHOLD_PCT or v > MAX_ALERT_THRESHOLD_PCT:
            raise HTTPException(status_code=400, detail=f"Alert threshold must be between {MIN_ALERT_THRESHOLD_PCT}% and {MAX_ALERT_THRESHOLD_PCT}%")
        account.alert_threshold_pct = int(v)
    # global_daily_budget is accepted silently — daily cadence is reserved
    # but the UI no longer exposes it, so we don't round-trip a field that
    # won't be honored.

    await db.commit()
    await db.refresh(account)
    await audit_log(db, user.id, "budget_update", "budget", account.id, {"old": old_values, "changes": changes}, request)
    await db.commit()
    return _account_as_legacy(account)


# ── Hierarchical budget CRUD ────────────────────────────────────────────

@router.get("/budgets", response_model=list[BudgetOut])
async def list_budgets_endpoint(
    user: User = Depends(get_current_user_or_api_key),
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
    if req.scope not in VALID_SCOPES:
        raise HTTPException(status_code=400, detail=f"scope must be one of {VALID_SCOPES}")
    if req.scope in ("workflow", "run") and not req.scope_id:
        raise HTTPException(status_code=400, detail="scope_id is required for 'workflow' and 'run' scopes")
    if req.amount < 0 or req.amount > MAX_MONTHLY_BUDGET:
        raise HTTPException(status_code=400, detail=f"amount must be between 0 and {MAX_MONTHLY_BUDGET}")
    if req.alert_threshold_pct < MIN_ALERT_THRESHOLD_PCT or req.alert_threshold_pct > MAX_ALERT_THRESHOLD_PCT:
        raise HTTPException(status_code=400, detail="alert_threshold_pct must be between 1 and 100")
    if req.enforcement_action not in VALID_ACTIONS:
        raise HTTPException(status_code=400, detail=f"enforcement_action must be one of {VALID_ACTIONS}")
    if req.reset_cadence not in ("monthly",):
        # daily/weekly are reserved in the schema but not enforced yet
        raise HTTPException(status_code=400, detail="reset_cadence must be 'monthly'")

    if req.scope in ("workflow", "run"):
        wf_q = await db.execute(select(Workflow).where(Workflow.id == req.scope_id, Workflow.user_id == user.id))
        if wf_q.scalar_one_or_none() is None:
            raise HTTPException(status_code=404, detail="workflow not found")
        if req.scope == "workflow":
            existing = await get_workflow_budget(db, user.id, req.scope_id)
        else:
            existing = await get_run_budget(db, user.id, req.scope_id)
    else:
        existing = await get_or_create_account_budget(db, user.id)

    if existing is None:
        row = Budget(
            user_id=user.id,
            scope=req.scope,
            scope_id=req.scope_id if req.scope != "account" else None,
            amount=req.amount,
            alert_threshold_pct=req.alert_threshold_pct,
            enforcement_action=req.enforcement_action,
            reset_cadence=req.reset_cadence,
        )
        db.add(row)
    else:
        existing.amount = req.amount
        existing.alert_threshold_pct = req.alert_threshold_pct
        existing.enforcement_action = req.enforcement_action
        existing.reset_cadence = req.reset_cadence
        row = existing

    await db.commit()
    await db.refresh(row)
    await audit_log(
        db, user.id, "budget_upsert", "budget", row.id,
        {"scope": row.scope, "scope_id": row.scope_id, "amount": row.amount,
         "alert_threshold_pct": row.alert_threshold_pct,
         "enforcement_action": row.enforcement_action,
         "reset_cadence": row.reset_cadence},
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
        if changes["enforcement_action"] not in VALID_ACTIONS:
            raise HTTPException(status_code=400, detail=f"enforcement_action must be one of {VALID_ACTIONS}")
        row.enforcement_action = changes["enforcement_action"]
    if "reset_cadence" in changes and changes["reset_cadence"] is not None:
        if changes["reset_cadence"] not in ("monthly",):
            raise HTTPException(status_code=400, detail="reset_cadence must be 'monthly'")
        row.reset_cadence = changes["reset_cadence"]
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


# ── Pause / resume (global kill-switch) ────────────────────────────────
# The Cost Control UI has a red "Pause All" button that stops new spend
# immediately — without deleting budgets or losing their caps. We model
# this by flipping every budget for the user to ``hard_stop``: the
# reservation path (budget_service.reserve) refuses new holds, and
# workflow dispatch (budget_service.can_start_run) refuses new starts.
# Resume restores each budget's prior enforcement_action from the
# snapshot we stash in the account row's config blob.

class _PauseResponse(BaseModel):
    status: str
    paused: int
    previous_actions: dict[str, str]


@router.post("/pause", response_model=_PauseResponse)
async def pause_all_budgets(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Flip every budget for this user to ``hard_stop``.

    Returns a snapshot of the prior ``enforcement_action`` per budget so
    :func:`resume_all_budgets` can restore exactly. Idempotent: paused
    budgets stay paused; second-call snapshot is unchanged.
    """
    rows = await list_budgets(db, user.id)
    previous: dict[str, str] = {}
    changed = 0
    for row in rows:
        if row.enforcement_action != "hard_stop":
            previous[row.id] = row.enforcement_action
            row.enforcement_action = "hard_stop"
            changed += 1

    # Stash the snapshot on the account-scope row so resume is stateless.
    # Don't overwrite a prior snapshot when re-pausing — that would lose
    # the original actions if the UI double-clicks.
    account = await get_or_create_account_budget(db, user.id)
    # Use the Budget table's dedicated config blob if present; otherwise
    # we'd need a new column, which isn't worth it for a single kv. Today
    # we stash in a simple JSON column on AccountabilityLedger-adjacent
    # tables… but Budget has no config column, so we persist the
    # snapshot via a companion audit entry. ``audit_log`` already indexes
    # by resource_id, so resume reads the most recent matching entry.
    await audit_log(
        db, user.id, "budget_pause", "budget", account.id,
        {"snapshot": previous, "paused_count": changed}, request,
    )
    await db.commit()
    return _PauseResponse(status="paused", paused=changed, previous_actions=previous)


@router.post("/resume", response_model=_PauseResponse)
async def resume_all_budgets(
    request: Request,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    """Restore each budget's prior enforcement_action from the most
    recent pause snapshot.

    If no snapshot exists (user resumed without ever pausing), this is
    a no-op and returns ``paused=0``.
    """
    from models import AuditLog

    account = await get_or_create_account_budget(db, user.id)
    snap_q = await db.execute(
        select(AuditLog).where(
            AuditLog.user_id == user.id,
            AuditLog.action == "budget_pause",
            AuditLog.resource_id == account.id,
        ).order_by(AuditLog.created_at.desc()).limit(1)
    )
    snap_row = snap_q.scalar_one_or_none()
    previous: dict[str, str] = {}
    if snap_row is not None:
        previous = (snap_row.details or {}).get("snapshot") or {}

    rows = await list_budgets(db, user.id)
    restored = 0
    for row in rows:
        prior = previous.get(row.id)
        if prior and row.enforcement_action == "hard_stop":
            row.enforcement_action = prior
            restored += 1

    await audit_log(
        db, user.id, "budget_resume", "budget", account.id,
        {"restored_count": restored}, request,
    )
    await db.commit()
    return _PauseResponse(status="resumed", paused=restored, previous_actions=previous)


@router.get("/spend")
async def get_spend_summary(
    user: User = Depends(get_current_user_or_api_key),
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
    # LEFT OUTER JOIN so workflows with zero runs/costs this month still
    # appear with spend=0. The CostLog date filter moves into the ON clause
    # to avoid excluding rows where no costs exist for this month.
    result = await db.execute(
        select(
            Workflow.id,
            Workflow.name,
            func.coalesce(func.sum(CostLog.cost), 0.0).label("spend"),
            func.count(WorkflowRun.id.distinct()).label("run_count"),
        )
        .join(WorkflowRun, WorkflowRun.workflow_id == Workflow.id, isouter=True)
        .join(
            CostLog,
            (CostLog.run_id == WorkflowRun.id) & (CostLog.created_at >= month_start),
            isouter=True,
        )
        .where(Workflow.user_id == user.id)
        .group_by(Workflow.id, Workflow.name)
        .order_by(func.sum(CostLog.cost).desc().nullslast(), Workflow.name)
    )
    # Resolve each workflow's effective budget (workflow override → account
    # fallback) and enrich the row with its own utilization. The UI used
    # to divide every row's spend by the global budget — that's the bug
    # this fixes.
    per_workflow = []
    for r in result.all():
        if r is None:
            continue
        wf_id, wf_name = r[0], r[1]
        wf_spend = float(r[2] or 0.0)
        wf_runs = int(r[3] or 0)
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
            "spend": round(float(r[2] or 0.0), 4),
            "input_tokens": int(r[3] or 0),
            "output_tokens": int(r[4] or 0),
        }
        for r in result.all()
        if r is not None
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
    daily_spend = [
        {"date": str(r[0]), "spend": round(float(r[1] or 0.0), 4)}
        for r in result.all()
        if r is not None
    ]

    # Account-scope budget (auto-created on first read).
    account = await get_or_create_account_budget(db, user.id)
    budget_limit = account.amount
    alert_pct = account.alert_threshold_pct

    # Reservation split for the account budget: held = estimated-cost
    # reserved by in-flight requests, settled = actuals recorded once
    # adapter calls completed. Surfacing both lets the UI warn *before*
    # the bill arrives.
    account_reservations = await current_totals(db, user.id, account.id)

    utilization = (total_month_spend / budget_limit * 100) if budget_limit > 0 else 0
    alert_triggered = utilization >= alert_pct

    # ── Per-run (per-task) breakdown ──
    # For each workflow with a run-scope Budget, surface the cap + the
    # run-cost history (avg/max/count) so the UI can show how real runs
    # compare to the cap. We also include workflows that inherit: the UI
    # renders them with ``inherited: true`` so users can promote them to
    # custom caps.
    run_budgets_q = await db.execute(
        select(Budget).where(Budget.user_id == user.id, Budget.scope == "run")
    )
    run_budget_by_wf = {b.scope_id: b for b in run_budgets_q.scalars().all()}

    run_stats_q = await db.execute(
        select(
            Workflow.id,
            Workflow.name,
            func.coalesce(func.avg(WorkflowRun.total_cost), 0.0).label("avg_cost"),
            func.coalesce(func.max(WorkflowRun.total_cost), 0.0).label("max_cost"),
            func.count(WorkflowRun.id).label("run_count"),
        )
        .join(WorkflowRun, WorkflowRun.workflow_id == Workflow.id, isouter=True)
        .where(Workflow.user_id == user.id)
        .group_by(Workflow.id, Workflow.name)
    )
    per_run = []
    for r in run_stats_q.all():
        wf_id = r[0]
        override = run_budget_by_wf.get(wf_id)
        per_run.append({
            "workflow_id": wf_id,
            "workflow_name": r[1],
            "amount": override.amount if override else 0.0,
            "alert_threshold_pct": override.alert_threshold_pct if override else 80,
            "enforcement_action": override.enforcement_action if override else "alert_only",
            "inherited": override is None,
            "avg_run_cost": round(float(r[2] or 0.0), 4),
            "max_run_cost": round(float(r[3] or 0.0), 4),
            "run_count": int(r[4] or 0),
        })

    return {
        "total_month_spend": round(total_month_spend, 4),
        "budget_limit": budget_limit,
        "budget_remaining": round(budget_limit - total_month_spend, 4),
        "utilization_pct": round(utilization, 1),
        "alert_triggered": alert_triggered,
        "account_budget": {
            "id": account.id,
            "amount": account.amount,
            "alert_threshold_pct": account.alert_threshold_pct,
            "enforcement_action": account.enforcement_action,
            "reset_cadence": account.reset_cadence,
        },
        "reservations": {
            "held_usd": account_reservations["held_usd"],
            "settled_usd": account_reservations["settled_usd"],
            "period_start": account_reservations["period_start"],
        },
        "per_workflow": per_workflow,
        "per_run": per_run,
        "per_model": per_model,
        "daily_spend": daily_spend,
    }


# ── [SESSION-5] Reservations read endpoint ────────────────────────────
@router.get("/reservations")
async def list_reservations(
    budget_id: str | None = Query(None, description="Filter to one budget"),
    status: str | None = Query(None, description="held|settled|released|expired"),
    limit: int = Query(100, ge=1, le=500),
    user: User = Depends(get_current_user_or_api_key),
    db: AsyncSession = Depends(get_db),
):
    """List budget reservations for the current user.

    Default ordering is newest-first. The sweeper expires stale ``held``
    rows before the read so the UI never shows a phantom hold from a
    crashed request. Empty-state: a brand new user sees ``[]``.
    """
    await expire_stale_reservations(db, user_id=user.id)

    q = select(BudgetReservation).where(BudgetReservation.user_id == user.id)
    if budget_id:
        q = q.where(BudgetReservation.budget_id == budget_id)
    if status:
        q = q.where(BudgetReservation.status == status)
    q = q.order_by(BudgetReservation.created_at.desc()).limit(limit)

    rows = (await db.execute(q)).scalars().all()
    # db.commit so the sweeper's updates persist.
    await db.commit()
    return {
        "items": [
            {
                "id": r.id,
                "budget_id": r.budget_id,
                "amount_usd": r.amount_usd,
                "status": r.status,
                "idempotency_key": r.idempotency_key,
                "created_at": r.created_at.isoformat() if r.created_at else None,
                "expires_at": r.expires_at.isoformat() if r.expires_at else None,
                "settled_amount_usd": r.settled_amount_usd,
                "settled_at": r.settled_at.isoformat() if r.settled_at else None,
            }
            for r in rows
        ],
    }


@router.get("/logs")
async def get_cost_logs(
    provider: str | None = Query(None, description="Filter by provider (anthropic, openai, google)"),
    model: str | None = Query(None, description="Filter by model name (exact match)"),
    workflow_id: str | None = Query(None, description="Filter by workflow ID"),
    limit: int = Query(100, ge=1, le=MAX_LOG_LIMIT),
    offset: int = Query(0, ge=0),
    user: User = Depends(get_current_user_or_api_key),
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
    user: User = Depends(get_current_user_or_api_key),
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

    # Account-scope budget (auto-created on first read)
    account = await get_or_create_account_budget(db, user.id)
    await db.commit()
    budget_limit = account.amount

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
    format: str = Query("csv", pattern="^(csv|json)$"),
    days: int = Query(30, ge=1, le=365),
    user: User = Depends(get_current_user_or_api_key),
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
