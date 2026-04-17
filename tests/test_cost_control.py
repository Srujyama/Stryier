"""
Self-contained test for the cost-control rollups.

Verifies three levels of aggregation the UI relies on:

  1. Per task      — CostLog rows grouped by (workflow, node_id)
  2. Per workflow  — CostLog rows grouped by workflow
  3. Aggregate     — SUM(cost) vs the account-level monthly budget

The test spins up an in-memory SQLite DB, creates the schema directly
from the SQLAlchemy models (skipping the inline ALTER migrations in
database.py so this test stays isolated), seeds a user with two
workflows and several cost events, and then runs the same SELECT
queries that back the /api/budget/spend endpoint.

Run:
    python tests/test_cost_control.py
"""

import asyncio
import os
import sys
from datetime import datetime, timezone

# Force an in-memory SQLite BEFORE we import backend modules, so
# config.py picks it up and database.py builds the right engine.
os.environ["DATABASE_URL"] = "sqlite+aiosqlite:///:memory:"

# Make `backend/` importable regardless of where the test is invoked from.
HERE = os.path.dirname(os.path.abspath(__file__))
BACKEND = os.path.normpath(os.path.join(HERE, "..", "backend"))
sys.path.insert(0, BACKEND)

from sqlalchemy import select, func  # noqa: E402
from database import Base, engine, async_session  # noqa: E402
from models import User, Workflow, WorkflowRun, CostLog, BudgetConfig, Budget  # noqa: E402
from budget_service import (  # noqa: E402
    get_or_create_account_budget, resolve_budget, check_enforcement,
)


ACCOUNT_BUDGET = 100.0
ALERT_THRESHOLD_PCT = 80

# ── Seed plan ──────────────────────────────────────────────────────────
# Two workflows, each with one run. Each run has 3 node-level cost logs
# (one per "task"). Numbers are chosen so every rollup level has a
# distinct, easy-to-eyeball total.
#
#   Refund Agent run           Lead Qualifier run
#     intake     $1.25           fetch      $0.30
#     classify   $3.75           score      $0.60
#     respond   $10.00           notify     $0.10
#     -------                    -------
#     $15.00                     $1.00
#
#   Total spend: $16.00 / $100 budget → 16% utilization.

SEED = {
    "Refund Agent": [
        ("intake",   "claude-sonnet-4", 1200,  800, 1.25),
        ("classify", "claude-sonnet-4", 2000, 1200, 3.75),
        ("respond",  "claude-opus-4",   3000, 4000, 10.00),
    ],
    "Lead Qualifier": [
        ("fetch",    "claude-haiku-4",   500,  200, 0.30),
        ("score",    "claude-haiku-4",   800,  400, 0.60),
        ("notify",   "claude-haiku-4",   200,  100, 0.10),
    ],
}


# ── Assertion helpers ──────────────────────────────────────────────────

PASSED = 0
FAILED = 0


def check(cond, label):
    global PASSED, FAILED
    if cond:
        PASSED += 1
        print(f"  PASS  {label}")
    else:
        FAILED += 1
        print(f"  FAIL  {label}")


def money(n):
    return f"${n:>7.2f}"


# ── Seed + query ───────────────────────────────────────────────────────

async def seed(session):
    user = User(
        email="cost-test@example.com",
        hashed_password="x",
        name="Cost Test",
    )
    session.add(user)
    await session.flush()  # populate user.id before FKs reference it
    session.add(BudgetConfig(
        user_id=user.id,
        global_monthly_budget=ACCOUNT_BUDGET,
        alert_threshold_pct=ALERT_THRESHOLD_PCT,
    ))

    now = datetime.now(timezone.utc)
    for wf_name, nodes in SEED.items():
        wf = Workflow(user_id=user.id, name=wf_name)
        session.add(wf)
        await session.flush()  # assign wf.id
        run = WorkflowRun(
            workflow_id=wf.id,
            status="completed",
            started_at=now,
            completed_at=now,
            total_cost=sum(c for *_rest, c in nodes),
        )
        session.add(run)
        await session.flush()
        for node_id, model, in_tok, out_tok, cost in nodes:
            session.add(CostLog(
                run_id=run.id,
                node_id=node_id,
                provider="anthropic",
                model=model,
                input_tokens=in_tok,
                output_tokens=out_tok,
                cost=cost,
                created_at=now,
            ))
    await session.commit()
    return user


async def per_task(session, user_id):
    """Per-node cost rollup — what the run-detail view would show."""
    stmt = (
        select(
            Workflow.name,
            CostLog.node_id,
            CostLog.model,
            func.sum(CostLog.cost).label("cost"),
            func.sum(CostLog.input_tokens).label("in_tok"),
            func.sum(CostLog.output_tokens).label("out_tok"),
        )
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user_id)
        .group_by(Workflow.name, CostLog.node_id, CostLog.model)
        .order_by(Workflow.name, func.sum(CostLog.cost).desc())
    )
    return (await session.execute(stmt)).all()


async def per_workflow(session, user_id):
    """Per-workflow cost rollup — what the Cost Control table shows."""
    stmt = (
        select(
            Workflow.id,
            Workflow.name,
            func.sum(CostLog.cost).label("cost"),
            func.count(WorkflowRun.id.distinct()).label("run_count"),
        )
        .join(WorkflowRun, WorkflowRun.workflow_id == Workflow.id)
        .join(CostLog, CostLog.run_id == WorkflowRun.id)
        .where(Workflow.user_id == user_id)
        .group_by(Workflow.id, Workflow.name)
        .order_by(func.sum(CostLog.cost).desc())
    )
    return (await session.execute(stmt)).all()


async def aggregate(session, user_id):
    """Aggregate spend vs the account budget — what the header shows."""
    total_q = (
        select(func.coalesce(func.sum(CostLog.cost), 0.0))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user_id)
    )
    total = float((await session.execute(total_q)).scalar() or 0.0)
    budget_q = select(BudgetConfig).where(BudgetConfig.user_id == user_id)
    bc = (await session.execute(budget_q)).scalar_one()
    util_pct = (total / bc.global_monthly_budget * 100.0) if bc.global_monthly_budget else 0.0
    return {
        "total_spend": round(total, 4),
        "budget": bc.global_monthly_budget,
        "remaining": round(bc.global_monthly_budget - total, 4),
        "utilization_pct": round(util_pct, 1),
        "alert_threshold_pct": bc.alert_threshold_pct,
        "alert_triggered": util_pct >= bc.alert_threshold_pct,
    }


# ── Test driver ────────────────────────────────────────────────────────

async def main():
    # Use Base.metadata.create_all directly — skips the inline ALTER list
    # in init_db() which targets an existing file DB.
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with async_session() as session:
        user = await seed(session)
        tasks = await per_task(session, user.id)
        wfs = await per_workflow(session, user.id)
        agg = await aggregate(session, user.id)

    # ── Print the rollups ─────────────────────────────────────────────
    print("\n" + "=" * 70)
    print("  Per-task costs")
    print("=" * 70)
    print(f"  {'Workflow':<18} {'Task':<10} {'Model':<22} {'Cost':>8} {'Tokens':>10}")
    print(f"  {'-'*18} {'-'*10} {'-'*22} {'-'*8} {'-'*10}")
    for wf_name, node_id, model, cost, in_tok, out_tok in tasks:
        tokens = int((in_tok or 0) + (out_tok or 0))
        print(f"  {wf_name:<18} {node_id:<10} {model:<22} {money(float(cost))} {tokens:>10,}")

    print("\n" + "=" * 70)
    print("  Per-workflow costs")
    print("=" * 70)
    print(f"  {'Workflow':<18} {'Runs':>5} {'Total':>10} {'% of aggregate':>18}")
    print(f"  {'-'*18} {'-'*5} {'-'*10} {'-'*18}")
    for _wf_id, wf_name, cost, runs in wfs:
        share = (float(cost) / agg["total_spend"] * 100.0) if agg["total_spend"] else 0
        print(f"  {wf_name:<18} {int(runs):>5} {money(float(cost))} {share:>17.1f}%")

    print("\n" + "=" * 70)
    print("  Aggregate vs budget")
    print("=" * 70)
    alert_state = "TRIGGERED" if agg["alert_triggered"] else "ok"
    print(f"  Total spend (all workflows) : {money(agg['total_spend'])}")
    print(f"  Monthly account budget      : {money(agg['budget'])}")
    print(f"  Remaining                   : {money(agg['remaining'])}")
    print(f"  Utilization                 : {agg['utilization_pct']:>6.1f}%")
    print(f"  Alert threshold             : {agg['alert_threshold_pct']:>6}% ({alert_state})")

    # ── Assertions ────────────────────────────────────────────────────
    print("\n" + "=" * 70)
    print("  Assertions")
    print("=" * 70)

    # 1. Per-task: every seeded (workflow, node) pair came back with the right cost.
    task_map = {(wf, node): float(cost) for wf, node, _model, cost, _i, _o in tasks}
    for wf_name, nodes in SEED.items():
        for node_id, _model, _in, _out, expected_cost in nodes:
            got = task_map.get((wf_name, node_id))
            check(
                got is not None and abs(got - expected_cost) < 1e-6,
                f"per-task cost: {wf_name}/{node_id} = {money(expected_cost)} (got {money(got or 0)})",
            )

    # 2. Per-workflow: workflow-level sum equals sum of its node costs.
    wf_map = {name: float(cost) for _id, name, cost, _runs in wfs}
    for wf_name, nodes in SEED.items():
        expected = sum(c for *_rest, c in nodes)
        got = wf_map.get(wf_name)
        check(
            got is not None and abs(got - expected) < 1e-6,
            f"per-workflow total: {wf_name} = {money(expected)} (got {money(got or 0)})",
        )

    # 3. Aggregate equals sum of all seeded costs.
    expected_total = sum(c for nodes in SEED.values() for *_rest, c in nodes)
    check(
        abs(agg["total_spend"] - expected_total) < 1e-6,
        f"aggregate total = {money(expected_total)} (got {money(agg['total_spend'])})",
    )
    check(
        abs(agg["remaining"] - (ACCOUNT_BUDGET - expected_total)) < 1e-6,
        f"remaining budget = {money(ACCOUNT_BUDGET - expected_total)}",
    )
    check(
        agg["alert_triggered"] is (expected_total / ACCOUNT_BUDGET * 100.0 >= ALERT_THRESHOLD_PCT),
        f"alert state correct for {agg['utilization_pct']}% vs {ALERT_THRESHOLD_PCT}% threshold",
    )

    # 4. The per-workflow shares sum back to the aggregate (within float tolerance).
    check(
        abs(sum(wf_map.values()) - agg["total_spend"]) < 1e-6,
        "workflow totals reconcile with aggregate spend",
    )

    # ── 5. Hierarchical budget resolution ─────────────────────────────
    # Seed an account-scope Budget (via the service, same path the API
    # takes), then add a tight per-workflow override on Refund Agent and
    # verify the resolver + enforcement pipeline behaves correctly.
    print("\n" + "=" * 70)
    print("  Hierarchical budget resolution (account → workflow)")
    print("=" * 70)

    async with async_session() as session:
        # Fetch workflow ids by name for overrides.
        wf_rows = (await session.execute(
            select(Workflow.id, Workflow.name).where(Workflow.user_id == user.id)
        )).all()
        wf_by_name = {name: wf_id for wf_id, name in wf_rows}

        # Initialize account budget from BudgetConfig.
        account = await get_or_create_account_budget(session, user.id)
        await session.commit()
        check(
            account.scope == "account" and account.amount == ACCOUNT_BUDGET,
            f"account budget seeded from BudgetConfig ({money(account.amount)})",
        )

        # No workflow override yet → Refund Agent inherits the account cap.
        resolved = await resolve_budget(session, user.id, wf_by_name["Refund Agent"])
        check(
            resolved.inherited is True
            and resolved.scope == "account"
            and resolved.amount == ACCOUNT_BUDGET,
            f"Refund Agent inherits account budget ({money(resolved.amount)})",
        )

        # Add a per-workflow override of $10 on Refund Agent. Its
        # current spend is $15.00 → over budget, should trigger
        # require_approval.
        session.add(Budget(
            user_id=user.id,
            scope="workflow",
            scope_id=wf_by_name["Refund Agent"],
            amount=10.0,
            alert_threshold_pct=80,
            enforcement_action="require_approval",
        ))
        await session.commit()

        resolved = await resolve_budget(session, user.id, wf_by_name["Refund Agent"])
        check(
            resolved.inherited is False
            and resolved.scope == "workflow"
            and resolved.amount == 10.0
            and resolved.enforcement_action == "require_approval",
            f"Refund Agent now has a workflow override ({money(resolved.amount)}, require_approval)",
        )

        # Enforcement check at $15 spend against $10 cap.
        refund_spend = wf_map["Refund Agent"]
        enforcement = check_enforcement(resolved, refund_spend)
        print(
            f"    Refund Agent: spend {money(refund_spend)} vs cap {money(resolved.amount)} "
            f"→ {enforcement['utilization_pct']}% utilization, action={enforcement['action']}"
        )
        check(
            enforcement["over_budget"] is True
            and enforcement["alert_triggered"] is True
            and enforcement["action"] == "require_approval",
            "Refund Agent: enforcement triggers require_approval (spend exceeds workflow cap)",
        )

        # Lead Qualifier has no override → still inherits account ($100).
        # Spend is $1, so not over budget, no alert.
        resolved_lq = await resolve_budget(session, user.id, wf_by_name["Lead Qualifier"])
        enforcement_lq = check_enforcement(resolved_lq, wf_map["Lead Qualifier"])
        check(
            resolved_lq.inherited is True
            and enforcement_lq["over_budget"] is False
            and enforcement_lq["alert_triggered"] is False,
            "Lead Qualifier: inherits account, still under budget (no alert)",
        )

        # Workflow override is user-scoped. Sanity: another user's query
        # must not see our overrides.
        other_user = User(email="other@example.com", hashed_password="x", name="Other")
        session.add(other_user)
        await session.flush()
        resolved_other = await resolve_budget(session, other_user.id, wf_by_name["Refund Agent"])
        check(
            resolved_other.scope == "account" and resolved_other.inherited is True,
            "cross-user isolation: other user doesn't see Refund Agent override",
        )
        await session.commit()

    print("\n" + "=" * 70)
    print(f"  {PASSED} passed, {FAILED} failed")
    print("=" * 70)
    return 0 if FAILED == 0 else 1


if __name__ == "__main__":
    sys.exit(asyncio.run(main()))
