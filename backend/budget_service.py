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

import asyncio
import datetime as _dt
import logging
from collections import defaultdict
from dataclasses import dataclass
from typing import Literal

from sqlalchemy import select, text, update, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.exc import IntegrityError

from models import Budget, BudgetReservation

logger = logging.getLogger(__name__)

# Per-user in-process lock for the reservation SELECT→INSERT critical section.
# SQLite + BEGIN IMMEDIATE serializes across connections on the write lock, but
# within a single process (the common case in dev + single-worker prod) we
# also serialize coroutine interleavings on a user's budget so the pre-insert
# SUM always sees the latest committed state. Bounded by # of distinct users.
_reservation_locks: dict[str, asyncio.Lock] = defaultdict(asyncio.Lock)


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

    Reservation-aware: spend = settled-this-period + currently-held. A
    CostLog-only read would miss requests that have reserved but not
    settled yet (the exact window a concurrent dispatcher slips through).
    Falls back to the CostLog sum for budgets that pre-date reservations.
    """
    # Local import to avoid a circular at module load (models.py ↔ service).
    from models import CostLog, WorkflowRun, Workflow

    now = _dt.datetime.now(_dt.timezone.utc)
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0).replace(tzinfo=None)
    applicable = await resolve_applicable(db, user_id, workflow_id)

    blocking_actions = {"pause_new_runs", "require_approval", "hard_stop"}

    # Sweep stale rows once per call — every scope's SUM below consults
    # the same table, so a single pass keeps us consistent.
    await expire_stale_reservations(db, user_id=user_id)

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

        # Consistent snapshot: reservations (held + settled) ∪ CostLog
        # sum (legacy). Take the max so we never under-count; the settle
        # path eventually records a CostLog too, but there's a window
        # where only the reservation exists.
        reserved_settled = 0.0
        reserved_held = 0.0
        if resolved.budget_id is not None:
            reserved_settled, reserved_held = await _spent_and_held(
                db, user_id, resolved.budget_id, since=month_start
            )

        stmt = (
            select(func.coalesce(func.sum(CostLog.cost), 0.0))
            .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
            .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
            .where(Workflow.user_id == user_id, CostLog.created_at >= month_start)
        )
        if resolved.scope == "workflow":
            stmt = stmt.where(Workflow.id == workflow_id)
        q = await db.execute(stmt)
        cost_log_spend = float(q.scalar() or 0.0)

        effective_spend = max(cost_log_spend, reserved_settled) + reserved_held
        if effective_spend >= resolved.amount:
            return False, (
                f"{resolved.scope}-scope budget exceeded "
                f"(${effective_spend:.2f} of ${resolved.amount:.2f}); "
                f"action={resolved.enforcement_action}"
            )

    return True, None


# ── Reservation primitives (S5) ────────────────────────────────────────
# Reservations are how we serialize "am I allowed to spend $X?" against
# concurrent callers. The naive pattern — read current spend, decide,
# then spend — races between the read and the write, so N concurrent
# requests of size X can all pass the read even though only ceil(cap/X)
# fit under the cap. A reservation row held under BEGIN IMMEDIATE
# serializes the decision per user: everyone competing for the same
# budget takes turns on the write lock, the loser's SUM already includes
# the winner's HELD row, so only floor(cap/estimate) succeed.
#
# Flow:
#   1. reserve(budget, estimate, idem_key) → returns reservation_id or raises
#   2. On adapter success: settle(reservation_id, actual_cost)
#   3. On adapter failure/timeout: release(reservation_id)
# A stale ``held`` row is expired lazily (``expire_stale_on_read``) so a
# crashed request never permanently blocks the cap — no background job.

RESERVATION_DEFAULT_TTL_SECONDS = 60


class BudgetExceeded(Exception):
    """Raised by reserve() when estimated cost pushes a budget over its cap.

    ``scope``/``amount``/``cap``/``action`` are set so callers can translate
    into an MCP-friendly error without re-querying.
    """

    def __init__(
        self,
        reason: str,
        *,
        scope: str,
        amount: float,
        cap: float,
        action: str = "hard_stop",
    ):
        super().__init__(reason)
        self.reason = reason
        self.scope = scope
        self.amount = amount
        self.cap = cap
        self.action = action


async def _period_start_utc() -> _dt.datetime:
    """Start of the current monthly period (anchored to user-independent UTC)."""
    now = _dt.datetime.now(_dt.timezone.utc)
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0).replace(tzinfo=None)


async def expire_stale_reservations(
    db: AsyncSession, user_id: str | None = None
) -> int:
    """Mark any ``held`` reservation whose ``expires_at`` has passed as ``expired``.

    Returns the number of rows flipped. Idempotent. Run on every read that
    consults reservation totals so a crashed request can't hold the cap
    forever.
    """
    now = _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None)
    stmt = (
        update(BudgetReservation)
        .where(
            BudgetReservation.status == "held",
            BudgetReservation.expires_at < now,
        )
        .values(status="expired")
    )
    if user_id is not None:
        stmt = stmt.where(BudgetReservation.user_id == user_id)
    result = await db.execute(stmt)
    return int(result.rowcount or 0)


async def _spent_and_held(
    db: AsyncSession, user_id: str, budget_id: str, *, since: _dt.datetime
) -> tuple[float, float]:
    """Return (settled_this_period, currently_held) for ``budget_id``.

    ``settled_this_period`` is the sum of ``settled_amount_usd`` for rows
    settled since ``since``. ``currently_held`` is the sum of ``amount_usd``
    for rows still in ``held`` status (expired rows are filtered out by
    the sweeper before this runs — callers must invoke
    ``expire_stale_reservations`` first).
    """
    settled_q = await db.execute(
        select(func.coalesce(func.sum(BudgetReservation.settled_amount_usd), 0.0))
        .where(
            BudgetReservation.user_id == user_id,
            BudgetReservation.budget_id == budget_id,
            BudgetReservation.status == "settled",
            BudgetReservation.settled_at >= since,
        )
    )
    settled = float(settled_q.scalar() or 0.0)

    held_q = await db.execute(
        select(func.coalesce(func.sum(BudgetReservation.amount_usd), 0.0))
        .where(
            BudgetReservation.user_id == user_id,
            BudgetReservation.budget_id == budget_id,
            BudgetReservation.status == "held",
        )
    )
    held = float(held_q.scalar() or 0.0)
    return settled, held


async def reserve(
    db: AsyncSession,
    *,
    user_id: str,
    budget: Budget,
    estimated_cost: float,
    idempotency_key: str | None = None,
    ttl_seconds: int = RESERVATION_DEFAULT_TTL_SECONDS,
) -> BudgetReservation:
    """Atomically reserve ``estimated_cost`` USD against ``budget``.

    * If ``idempotency_key`` matches a prior held/settled reservation for the
      same user, returns that existing row unchanged (S3 replay interop).
    * If ``held + settled + estimated_cost > budget.amount``, raises
      :class:`BudgetExceeded`.
    * Otherwise inserts a row with status ``held`` and returns it.

    The SELECT-then-INSERT is wrapped in ``BEGIN IMMEDIATE`` (SQLite) / an
    explicit transaction so concurrent callers serialize on the write lock.
    """
    if estimated_cost < 0:
        raise ValueError("estimated_cost must be >= 0")

    # S3 interop: a replay (same idempotency_key) must return the prior
    # reservation instead of double-charging. We check outside the immediate
    # txn so a fast hit doesn't contend with competing reservers.
    if idempotency_key:
        existing_q = await db.execute(
            select(BudgetReservation).where(
                BudgetReservation.user_id == user_id,
                BudgetReservation.idempotency_key == idempotency_key,
            )
        )
        existing = existing_q.scalar_one_or_none()
        if existing is not None:
            return existing

    now = _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None)
    expires_at = now + _dt.timedelta(seconds=ttl_seconds)
    period_start = await _period_start_utc()

    # Serialize competitors:
    #   1. Per-user asyncio.Lock — keeps coroutine interleavings ordered
    #      inside a single worker (the common case). Cheap, bounded.
    #   2. BEGIN IMMEDIATE on SQLite — serializes across workers (sharing
    #      one DB file) and across connections inside this worker. On
    #      Postgres/MySQL the default isolation level + row locks from
    #      the SUM are enough; BEGIN IMMEDIATE is a no-op there.
    lock = _reservation_locks[user_id]
    async with lock:
        bind = db.get_bind()
        dialect = bind.dialect.name if bind is not None else ""
        begin_sql = "BEGIN IMMEDIATE" if dialect == "sqlite" else None

        if begin_sql:
            # SQLAlchemy auto-begins on first statement; BEGIN IMMEDIATE must
            # run before any read. If a txn is already open, skip — the outer
            # caller owns locking semantics.
            try:
                await db.execute(text(begin_sql))
            except Exception:
                pass  # already in a txn

        # Sweep stale rows so our SUM is accurate.
        await expire_stale_reservations(db, user_id=user_id)
        settled, held = await _spent_and_held(
            db, user_id, budget.id, since=period_start
        )

        # Account-scope budgets cover MCP tool calls, which write to
        # AccountabilityLedger instead of CostLog and pre-date reservations.
        # Fold that spend in so a user who has already burned through their
        # cap via MCP can't slip a fresh tool call past the gate just
        # because no reservation row exists for the old ledger entries.
        # Workflow/run-scope budgets stay narrow (CostLog is the canonical
        # signal there — MCP calls aren't scoped to a workflow).
        #
        # F23: only count rows that represent ACTUAL executed cost
        # (governance_record from record_outcome), NOT planning estimates
        # from check_action. Pre-fix the budget tracker treated
        # cost_estimate_usd at decision time as a debit, so a planning
        # request for "$1,000,000" inflated the cap forever even though
        # no real cost was incurred. Now we count settled cost only.
        ledger_spend = 0.0
        if budget.scope == "account":
            from models import AccountabilityLedger  # local import — avoid circular
            ledger_q = await db.execute(
                select(func.coalesce(func.sum(AccountabilityLedger.cost_usd), 0.0))
                .where(
                    AccountabilityLedger.user_id == user_id,
                    AccountabilityLedger.created_at >= period_start,
                    AccountabilityLedger.action_type == "governance_record",
                )
            )
            ledger_spend = float(ledger_q.scalar() or 0.0)

        if budget.amount > 0 and (settled + held + ledger_spend + estimated_cost) > budget.amount + 1e-9:
            # No writes happened yet; leave the txn to the caller's next
            # commit/rollback. An explicit rollback here would race with
            # the greenlet in the exception path.
            ledger_frag = f" + ${ledger_spend:.4f} mcp" if ledger_spend else ""
            raise BudgetExceeded(
                f"{budget.scope}-scope budget exceeded "
                f"(${settled:.4f} settled + ${held:.4f} held{ledger_frag} + "
                f"${estimated_cost:.4f} requested > ${budget.amount:.2f} cap)",
                scope=budget.scope,
                amount=settled + held + ledger_spend + estimated_cost,
                cap=budget.amount,
                action=budget.enforcement_action,
            )

        row = BudgetReservation(
            user_id=user_id,
            budget_id=budget.id,
            amount_usd=float(estimated_cost),
            status="held",
            idempotency_key=idempotency_key,
            created_at=now,
            expires_at=expires_at,
        )
        db.add(row)
        try:
            await db.flush()
        except IntegrityError:
            # Lost the race on the idempotency_key unique index — pull the winner.
            await db.rollback()
            existing_q = await db.execute(
                select(BudgetReservation).where(
                    BudgetReservation.user_id == user_id,
                    BudgetReservation.idempotency_key == idempotency_key,
                )
            )
            winner = existing_q.scalar_one_or_none()
            if winner is None:
                raise
            return winner
        await db.commit()
        return row


async def settle(
    db: AsyncSession, reservation_id: str, actual_cost: float
) -> BudgetReservation:
    """Mark a ``held`` reservation as ``settled`` with its real cost.

    Idempotent: calling settle twice with the same actual_cost is a no-op.
    Calling after release/expire raises ValueError so callers notice when a
    sweeper overtook them.
    """
    row_q = await db.execute(
        select(BudgetReservation).where(BudgetReservation.id == reservation_id)
    )
    row = row_q.scalar_one_or_none()
    if row is None:
        raise ValueError(f"reservation {reservation_id} not found")
    if row.status == "settled":
        return row
    if row.status != "held":
        raise ValueError(
            f"reservation {reservation_id} is {row.status}, cannot settle"
        )
    row.status = "settled"
    row.settled_amount_usd = float(actual_cost)
    row.settled_at = _dt.datetime.now(_dt.timezone.utc).replace(tzinfo=None)
    await db.commit()
    return row


async def release(
    db: AsyncSession, reservation_id: str
) -> BudgetReservation | None:
    """Mark a ``held`` reservation as ``released``.

    Returns the row, or None if it does not exist. Idempotent on already-
    released/expired rows — release is always safe to call from a finally:
    block.
    """
    row_q = await db.execute(
        select(BudgetReservation).where(BudgetReservation.id == reservation_id)
    )
    row = row_q.scalar_one_or_none()
    if row is None:
        return None
    if row.status == "held":
        row.status = "released"
        await db.commit()
    return row


async def current_totals(
    db: AsyncSession, user_id: str, budget_id: str
) -> dict:
    """Return {held_usd, settled_usd, period_start} for ``budget_id``.

    Used by the UI to render the held-vs-settled split on the cost control
    page. Sweeps stale held rows first so the numbers are never misleading.
    """
    await expire_stale_reservations(db, user_id=user_id)
    period_start = await _period_start_utc()
    settled, held = await _spent_and_held(db, user_id, budget_id, since=period_start)
    return {
        "held_usd": round(held, 6),
        "settled_usd": round(settled, 6),
        "period_start": period_start.isoformat(),
    }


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
