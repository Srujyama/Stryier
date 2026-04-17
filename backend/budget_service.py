"""
Hierarchical budget resolution for the cost-control feature.

Two scopes, evaluated most-specific-first:

  1. workflow  — a Budget row with scope='workflow' and scope_id=<workflow_id>
  2. account   — a Budget row with scope='account' and scope_id NULL

When a workflow has no override, the resolver falls back to the account
row. When neither exists, the resolver creates an account row on the fly
from the legacy ``BudgetConfig`` (or default values) so callers never
have to special-case first-time users.
"""

from dataclasses import dataclass
from typing import Literal

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from models import Budget, BudgetConfig


Scope = Literal["account", "workflow"]
EnforcementAction = Literal["alert_only", "require_approval"]


@dataclass(frozen=True)
class ResolvedBudget:
    """Single effective budget for a workflow, with inheritance metadata."""
    scope: Scope
    amount: float
    alert_threshold_pct: int
    enforcement_action: EnforcementAction
    inherited: bool  # True when the workflow is falling back to the account row

    @property
    def utilization_pct(self) -> float:
        return 0.0  # filled in by the caller that knows the spend


async def get_or_create_account_budget(db: AsyncSession, user_id: str) -> Budget:
    """Return the account-scope Budget for ``user_id``; create one if missing."""
    result = await db.execute(
        select(Budget).where(Budget.user_id == user_id, Budget.scope == "account")
    )
    row = result.scalar_one_or_none()
    if row is not None:
        return row

    # Seed from the legacy BudgetConfig so we don't lose an existing cap.
    cfg_result = await db.execute(select(BudgetConfig).where(BudgetConfig.user_id == user_id))
    cfg = cfg_result.scalar_one_or_none()
    amount = cfg.global_monthly_budget if cfg else 100.0
    threshold = cfg.alert_threshold_pct if cfg else 80

    row = Budget(
        id=f"account-{user_id}",
        user_id=user_id,
        scope="account",
        scope_id=None,
        amount=amount,
        alert_threshold_pct=threshold,
        enforcement_action="alert_only",
    )
    db.add(row)
    await db.flush()
    return row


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


async def resolve_budget(db: AsyncSession, user_id: str, workflow_id: str) -> ResolvedBudget:
    """Resolve the budget that applies to ``workflow_id``.

    Workflow override beats account fallback. An account row is created
    on demand so first-time users still get a ResolvedBudget rather than
    None.
    """
    wf = await get_workflow_budget(db, user_id, workflow_id)
    if wf is not None:
        return ResolvedBudget(
            scope="workflow",
            amount=wf.amount,
            alert_threshold_pct=wf.alert_threshold_pct,
            enforcement_action=wf.enforcement_action,  # type: ignore[arg-type]
            inherited=False,
        )
    account = await get_or_create_account_budget(db, user_id)
    return ResolvedBudget(
        scope="account",
        amount=account.amount,
        alert_threshold_pct=account.alert_threshold_pct,
        enforcement_action=account.enforcement_action,  # type: ignore[arg-type]
        inherited=True,
    )


async def list_budgets(db: AsyncSession, user_id: str) -> list[Budget]:
    """Return every budget row for the user, ensuring the account row exists."""
    await get_or_create_account_budget(db, user_id)
    result = await db.execute(select(Budget).where(Budget.user_id == user_id))
    return list(result.scalars().all())


def check_enforcement(budget: ResolvedBudget, spend: float) -> dict:
    """Derive alert + enforcement state for ``spend`` against ``budget``."""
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
    # 'require_approval' only kicks in once we're fully over-budget; until
    # then it behaves the same as 'alert_only'.
    action = budget.enforcement_action if over else "alert_only"
    return {
        "utilization_pct": round(util, 1),
        "alert_triggered": alert,
        "over_budget": over,
        "action": action,
    }
