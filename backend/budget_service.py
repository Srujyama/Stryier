"""Hierarchical budget resolution for the cost-control feature.

Three scopes, evaluated most-specific-first:

  1. run       — a Budget row with scope='run'      and scope_id=<workflow_id>
  2. workflow  — a Budget row with scope='workflow' and scope_id=<workflow_id>
  3. account   — a Budget row with scope='account'  and scope_id NULL

When a workflow has no override at a given scope, the resolver falls back
to the next scope up. The account row is auto-created on first access so
callers never have to special-case first-time users.

``resolve_applicable`` returns every applicable scope in most-specific-first
order — the engine iterates all of them so a run can trigger both the
per-run cap and the account cap in a single check, and the caller can
apply the strictest action (see ``strictest_action``).

``resolve_budget`` remains for back-compat callers that only want the
most-specific effective budget.
"""

from dataclasses import dataclass
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import Budget


Scope = Literal["account", "workflow", "run"]
EnforcementAction = Literal["alert_only", "pause_new_runs", "require_approval", "hard_stop"]

# Strictest-wins ordering. Higher number beats lower.
ACTION_SEVERITY: dict[str, int] = {
    "alert_only": 0,
    "pause_new_runs": 1,
    "require_approval": 2,
    "hard_stop": 3,
}

VALID_ACTIONS: tuple[str, ...] = tuple(ACTION_SEVERITY.keys())
VALID_SCOPES: tuple[str, ...] = ("account", "workflow", "run")
DEFAULT_ACCOUNT_AMOUNT = 100.0
DEFAULT_ALERT_THRESHOLD_PCT = 80


def strictest_action(actions: list[str]) -> str:
    """Return the strictest enforcement action from the given list."""
    if not actions:
        return "alert_only"
    return max(actions, key=lambda a: ACTION_SEVERITY.get(a, -1))


@dataclass(frozen=True)
class ResolvedBudget:
    """Effective budget at one scope, carrying inheritance metadata."""
    scope: Scope
    amount: float
    alert_threshold_pct: int
    enforcement_action: EnforcementAction
    inherited: bool  # True when the caller is falling back from a more specific scope
    budget_id: str | None = None  # None when the row was synthesised on the fly


async def get_or_create_account_budget(db: AsyncSession, user_id: str) -> Budget:
    """Return the account-scope Budget for ``user_id``; create one if missing.

    Two concurrent requests for the same user can both miss the initial SELECT and
    race to INSERT the same ``account-<user_id>`` row. A SAVEPOINT lets the INSERT
    fail in isolation so the outer session/transaction stays alive — ``await
    db.rollback()`` on the outer session would invalidate every ORM instance
    attached to it and break the caller's downstream attribute access.
    """
    from sqlalchemy.exc import IntegrityError

    result = await db.execute(
        select(Budget).where(Budget.user_id == user_id, Budget.scope == "account")
    )
    row = result.scalar_one_or_none()
    if row is not None:
        return row

    row = Budget(
        id=f"account-{user_id}",
        user_id=user_id,
        scope="account",
        scope_id=None,
        amount=DEFAULT_ACCOUNT_AMOUNT,
        alert_threshold_pct=DEFAULT_ALERT_THRESHOLD_PCT,
        enforcement_action="alert_only",
        reset_cadence="monthly",
    )
    db.add(row)
    try:
        async with db.begin_nested():  # SAVEPOINT — isolates the INSERT
            await db.flush()
        return row
    except IntegrityError:
        # Another concurrent request won the race; our row was detached by the
        # SAVEPOINT rollback. Return the winner's row.
        result = await db.execute(
            select(Budget).where(Budget.user_id == user_id, Budget.scope == "account")
        )
        return result.scalar_one()


async def get_workflow_budget(db: AsyncSession, user_id: str, workflow_id: str) -> Budget | None:
    """Return the workflow-scope override, or None if the workflow inherits."""
    result = await db.execute(
        select(Budget).where(
            Budget.user_id == user_id,
            Budget.scope == "workflow",
            Budget.scope_id == workflow_id,
        )
    )
    return result.scalar_one_or_none()


async def get_run_budget(db: AsyncSession, user_id: str, workflow_id: str) -> Budget | None:
    """Return the run-scope (per-task) override for a workflow, or None."""
    result = await db.execute(
        select(Budget).where(
            Budget.user_id == user_id,
            Budget.scope == "run",
            Budget.scope_id == workflow_id,
        )
    )
    return result.scalar_one_or_none()


def _to_resolved(row: Budget, *, inherited: bool) -> ResolvedBudget:
    return ResolvedBudget(
        scope=row.scope,  # type: ignore[arg-type]
        amount=row.amount,
        alert_threshold_pct=row.alert_threshold_pct,
        enforcement_action=row.enforcement_action,  # type: ignore[arg-type]
        inherited=inherited,
        budget_id=row.id,
    )


async def resolve_applicable(
    db: AsyncSession, user_id: str, workflow_id: str,
) -> list[ResolvedBudget]:
    """Return every budget that applies to ``workflow_id``, most-specific-first.

    The list always contains at least the account row (auto-created on
    demand) so callers never receive an empty list for a valid user.
    """
    out: list[ResolvedBudget] = []

    run = await get_run_budget(db, user_id, workflow_id)
    if run is not None:
        out.append(_to_resolved(run, inherited=False))

    wf = await get_workflow_budget(db, user_id, workflow_id)
    if wf is not None:
        out.append(_to_resolved(wf, inherited=False))

    account = await get_or_create_account_budget(db, user_id)
    # account is always inherited unless it's literally the only scope that
    # could apply (which is also true here — account rows are never "own" to
    # a workflow). Flag it so the UI can render the inheritance banner.
    out.append(_to_resolved(account, inherited=True))

    return out


async def resolve_budget(db: AsyncSession, user_id: str, workflow_id: str) -> ResolvedBudget:
    """Return the most-specific budget for ``workflow_id`` (back-compat shim)."""
    applicable = await resolve_applicable(db, user_id, workflow_id)
    # most-specific-first, so head of the list is the effective one
    return applicable[0]


async def list_budgets(db: AsyncSession, user_id: str) -> list[Budget]:
    """Return every budget row for the user, ensuring the account row exists."""
    await get_or_create_account_budget(db, user_id)
    result = await db.execute(select(Budget).where(Budget.user_id == user_id))
    return list(result.scalars().all())


async def can_start_run(
    db: AsyncSession, user_id: str, workflow_id: str,
) -> tuple[bool, str | None]:
    """Dispatch-time gate: should a new run be allowed to start?

    Returns ``(allowed, reason)``. Only returns False when a scope is
    over its cap AND that scope's enforcement_action blocks starting new
    work (``pause_new_runs``, ``require_approval``, or ``hard_stop``).
    ``alert_only`` never blocks — it only affects in-flight alerts.

    Use this from the cron scheduler, webhook dispatcher, and any
    manual-run endpoint. The engine still re-checks per-node during
    execution, so this is the first-line gate, not the only one.
    """
    # Local import to avoid a circular at module load (models.py ↔ service).
    from sqlalchemy import func
    from models import CostLog, WorkflowRun, Workflow

    import datetime as _dt
    now = _dt.datetime.now(_dt.timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    applicable = await resolve_applicable(db, user_id, workflow_id)

    blocking_actions = {"pause_new_runs", "require_approval", "hard_stop"}
    for resolved in applicable:
        if resolved.amount <= 0:
            continue
        if resolved.enforcement_action not in blocking_actions:
            continue

        # Run-scope spend is "cost of the single run" and can't be
        # evaluated at dispatch time (no run exists yet), so run-scope
        # budgets don't gate starts. They only enforce in-flight.
        if resolved.scope == "run":
            continue

        stmt = (
            select(func.coalesce(func.sum(CostLog.cost), 0.0))
            .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
            .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
            .where(Workflow.user_id == user_id, CostLog.created_at >= month_start)
        )
        if resolved.scope == "workflow":
            stmt = stmt.where(Workflow.id == workflow_id)
        q = await db.execute(stmt)
        spend = float(q.scalar() or 0.0)
        if spend >= resolved.amount:
            return False, (
                f"{resolved.scope}-scope budget exceeded "
                f"(${spend:.2f} of ${resolved.amount:.2f}); "
                f"action={resolved.enforcement_action}"
            )

    return True, None


def check_enforcement(budget: ResolvedBudget, spend: float) -> dict:
    """Derive alert + enforcement state for ``spend`` against ``budget``.

    The returned ``action`` field is the scope's own enforcement_action when
    spend is at/over budget, otherwise ``alert_only``. Callers that need the
    strictest across multiple scopes should pass each scope's action through
    ``strictest_action``.
    """
    if budget.amount <= 0:
        return {
            "utilization_pct": 0.0,
            "alert_triggered": False,
            "over_budget": False,
            "action": "alert_only",
        }
    util = spend / budget.amount * 100.0
    over = spend >= budget.amount
    alert = util >= budget.alert_threshold_pct
    action = budget.enforcement_action if over else "alert_only"
    return {
        "utilization_pct": round(util, 1),
        "alert_triggered": alert,
        "over_budget": over,
        "action": action,
    }
