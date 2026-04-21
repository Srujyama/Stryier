"""Workflow execution engine.

Processes workflow nodes in topological order. Supports:
- Full state serialization for pause/resume (HITL + budget gates)
- Idempotent approval processing (safe for concurrent approve attempts)
- Daily and monthly budget enforcement
- Notification delivery on pause events
- Condition-based routing with true/false branches
"""

import json
import asyncio
import logging
from datetime import datetime, timezone, timedelta
from sqlalchemy import select, func
from sqlalchemy.ext.asyncio import AsyncSession
from models import Workflow, WorkflowRun, Approval, CostLog, Budget, BudgetAlertPeriod
from ai_service import call_ai, estimate_node_cost
from execution_policy import enforce_rate_limit, apply_retry_policy, apply_timeout

logger = logging.getLogger(__name__)


# Node types that produce an AccountabilityLedger entry when they complete.
# Every type that performs external IO or spends money is included so the
# compliance export pipeline sees workflow activity alongside MCP +
# agent tool calls. Pure-compute node types (condition, math, formatter,
# merge, split, json_parse, text_template, set_variable, lookup_table,
# code, delay, output, trigger, loop, filter, switch) are excluded — they
# have no external effect and would just be ledger noise.
_LEDGER_TRACKED_NODE_TYPES = frozenset({
    "ai_action", "ai_decision", "ai_transform",
    "ai_summarize", "ai_classify", "ai_extract",
    "ai_sentiment", "ai_generate_image",
    "email_send", "slack", "discord",
    "google_sheets",
    "webhook", "http_request",
    "pdf", "pdf_generate", "generate_pdf",
    "sub_workflow",
})


# ─────────────────────────────────────────────────────────────────────────────
# Error Categorization
# ─────────────────────────────────────────────────────────────────────────────

def categorize_error(error: Exception) -> tuple[str, str]:
    """Categorize an exception and return (category, sanitized_message).

    Categories:
      - api_error: HTTP errors from AI providers (status codes 400-599)
      - auth_error: Invalid API key, expired token
      - rate_limit: 429 Too Many Requests
      - timeout: Connection or read timeouts
      - budget_exceeded: Budget check failures
      - validation: Invalid input, missing fields
      - integration_error: Third-party service failures
      - unknown: Anything else
    """
    import re as _re

    error_str = str(error)
    error_type = type(error).__name__

    # Sanitize: strip anything that looks like an API key (sk-..., key-..., long hex tokens)
    sanitized = _re.sub(
        r'(sk-[A-Za-z0-9_-]{10,}|key-[A-Za-z0-9_-]{10,}|[A-Za-z0-9]{40,})',
        '[REDACTED]',
        error_str,
    )

    # Rate limit (check before generic API errors)
    if '429' in error_str or 'rate limit' in error_str.lower() or 'too many requests' in error_str.lower():
        return ('rate_limit', sanitized)

    # Auth errors
    auth_patterns = ['401', 'unauthorized', 'invalid api key', 'invalid_api_key',
                     'expired token', 'authentication', 'permission denied', '403', 'forbidden']
    if any(p in error_str.lower() for p in auth_patterns):
        return ('auth_error', sanitized)

    # Timeout errors
    timeout_types = ('TimeoutError', 'ConnectTimeoutError', 'ReadTimeout',
                     'WriteTimeout', 'PoolTimeout', 'TimeoutException')
    if error_type in timeout_types or 'timeout' in error_str.lower() or 'timed out' in error_str.lower():
        return ('timeout', sanitized)

    # Budget exceeded
    if 'budget' in error_str.lower() and ('exceeded' in error_str.lower() or 'limit' in error_str.lower()):
        return ('budget_exceeded', sanitized)

    # Validation errors
    validation_types = ('ValueError', 'ValidationError', 'TypeError', 'KeyError')
    validation_patterns = ['missing', 'required', 'invalid', 'must be', 'expected']
    if error_type in validation_types or any(p in error_str.lower() for p in validation_patterns):
        return ('validation', sanitized)

    # HTTP API errors (status codes 400-599)
    status_match = _re.search(r'\b(4\d{2}|5\d{2})\b', error_str)
    if status_match:
        code = int(status_match.group(1))
        if 400 <= code <= 599:
            return ('api_error', sanitized)

    # Integration / third-party errors (httpx, requests, connection errors)
    integration_types = ('HTTPError', 'ConnectionError', 'HTTPStatusError',
                         'RequestError', 'ConnectError')
    if error_type in integration_types or 'connection' in error_str.lower():
        return ('integration_error', sanitized)

    return ('unknown', sanitized)


# ─────────────────────────────────────────────────────────────────────────────
# Public API
# ─────────────────────────────────────────────────────────────────────────────

async def execute_workflow(run_id: str, db: AsyncSession):
    """Execute (or resume) a workflow run.

    This is the main entry point. It:
    1. Loads the run and its serialized state from the database
    2. Rebuilds the execution context from node_results
    3. Walks nodes in topological order, skipping completed ones
    4. On HITL or budget gate: serializes full state, creates Approval, returns
    5. On approval resume: picks up exactly where it left off

    State is never held in memory across pauses. Everything lives in the DB.
    """
    # ── Load run ──
    result = await db.execute(select(WorkflowRun).where(WorkflowRun.id == run_id))
    run = result.scalar_one_or_none()
    if not run:
        logger.error(f"Run {run_id} not found")
        return

    # ── Load workflow ──
    result = await db.execute(select(Workflow).where(Workflow.id == run.workflow_id))
    workflow = result.scalar_one_or_none()
    if not workflow:
        await _fail_run(run, db, "Workflow not found")
        return

    canvas = workflow.canvas_data or {}
    nodes = canvas.get("nodes", [])
    edges = canvas.get("edges", [])

    if not nodes:
        run.status = "completed"
        run.output_data = {"message": "No nodes to execute"}
        run.completed_at = datetime.now(timezone.utc)
        await db.commit()
        return

    # ── Build execution graph ──
    execution_order = _topological_sort(nodes, edges)
    adjacency = _build_adjacency(edges)

    # ── Resolve hierarchical budgets (run → workflow → account) ──
    from budget_service import resolve_applicable
    applicable_budgets = await resolve_applicable(db, workflow.user_id, workflow.id)

    # ── Enforce rate limit ──
    if getattr(workflow, "rate_limit_per_minute", 0) and workflow.rate_limit_per_minute > 0:
        try:
            await enforce_rate_limit(workflow)
        except Exception as e:
            await _fail_run(run, db, str(e))
            return

    # ── Restore serialized state ──
    # node_results is our full state snapshot: {node_id: {status, result}}
    # accumulated_context is rebuilt from node_results + input_data
    node_results: dict = dict(run.node_results) if run.node_results else {}
    accumulated_context: dict = _rebuild_context(run.input_data, node_results)

    # ── Walk nodes (wrapped in execution timeout) ──
    timeout_seconds = getattr(workflow, "max_execution_timeout_seconds", 0) or 0

    async def _run_all_nodes():
        nonlocal node_results, accumulated_context
        await _walk_nodes(
            execution_order, adjacency, node_results, accumulated_context,
            run, workflow, applicable_budgets, db,
        )

    if timeout_seconds > 0:
        try:
            await apply_timeout(lambda: _run_all_nodes(), timeout_seconds)
        except Exception as e:
            if run.status not in ("completed", "failed", "cancelled", "paused"):
                await _fail_run(run, db, f"Execution timeout: {e}")
            return
    else:
        await _run_all_nodes()

    # If the run was paused (HITL/budget gate), don't finalize
    if run.status in ("paused", "paused_hitl", "paused_budget", "waiting_for_approval", "awaiting_approval"):
        return

    # If failed during node walk, don't overwrite
    if run.status == "failed":
        return

    # ── All nodes completed ──
    run.status = "completed"
    # Safe copy to avoid circular references in JSON serialization
    import json as _json
    try:
        run.output_data = _json.loads(_json.dumps(accumulated_context, default=str))
    except (ValueError, TypeError):
        run.output_data = {k: str(v)[:2000] for k, v in accumulated_context.items()}
    run.completed_at = datetime.now(timezone.utc)
    await db.commit()

    # ── Post-run alert pass ──
    # Re-use the hierarchical resolver so we alert against the same scopes
    # enforcement uses. Alerts are deduped per (budget, period) so the same
    # threshold doesn't spam notifications every run.
    try:
        await _fire_post_run_alerts(run, workflow, db)
    except Exception as e:
        logger.warning(f"Failed to fire post-run budget alerts: {e}")

    # Log to audit trail
    try:
        from routes_audit import log_audit
        await log_audit(
            db=db, user_id=workflow.user_id, action="run",
            resource_type="workflow", resource_id=workflow.id, resource_name=workflow.name,
            details={
                "run_id": run.id, "status": run.status,
                "total_cost": run.total_cost, "total_input_tokens": run.total_input_tokens,
                "total_output_tokens": run.total_output_tokens,
                "node_count": len(run.node_results or {}),
                "duration_ms": int((run.completed_at - run.started_at).total_seconds() * 1000) if run.completed_at and run.started_at else 0,
            },
        )
        await db.commit()
    except Exception as e:
        logger.warning(f"Failed to create audit log: {e}")

    # Auto-learn: save AI outputs as memories AND index in Pinecone
    try:
        from models import Memory
        new_memories = []
        for nid, res in (run.node_results or {}).items():
            r = res.get("result", res) if isinstance(res, dict) else {}
            if isinstance(r, str):
                try:
                    import json as _j
                    r = _j.loads(r) if r.startswith("{") else {"text": r}
                except Exception:
                    r = {"text": r}
            if isinstance(r, dict) and r.get("text") and len(r["text"]) > 50:
                mem = Memory(
                    user_id=workflow.user_id,
                    type="agent",
                    content=f"[{workflow.name}] {r['text'][:500]}",
                    tags=[workflow.name.lower().replace(" ", "-"), "auto-learned"],
                    workflow_id=workflow.id,
                    workflow_name=workflow.name,
                )
                db.add(mem)
                await db.flush()  # Get the ID
                new_memories.append(mem)
        await db.commit()

        # Index new memories in Pinecone for semantic search
        if new_memories:
            try:
                from vector_service import upsert_memory
                for mem in new_memories:
                    await upsert_memory(
                        memory_id=mem.id,
                        user_id=workflow.user_id,
                        content=mem.content,
                        metadata={
                            "type": "agent",
                            "workflow": workflow.name,
                            "tags": ",".join(mem.tags or []),
                        },
                    )
            except Exception:
                logger.warning("Pinecone indexing failed for memory in run %s (non-fatal)", run.id, exc_info=True)
    except Exception as e:
        logger.debug(f"Auto-learn memory save skipped: {e}")

    # Track in PostHog
    try:
        from analytics import track
        track(workflow.user_id, "workflow_run_completed", {
            "workflow_id": workflow.id, "workflow_name": workflow.name,
            "run_id": run.id, "status": run.status,
            "cost": run.total_cost, "tokens": run.total_input_tokens + run.total_output_tokens,
        })
    except Exception:
        logger.warning("Failed to track workflow_run_completed analytics for run %s", run.id, exc_info=True)

    logger.info(f"Run {run.id} completed. Cost: ${run.total_cost:.4f}")


# ─────────────────────────────────────────────────────────────────────────────
# Node Walking (extracted for timeout wrapping)
# ─────────────────────────────────────────────────────────────────────────────

async def _walk_nodes(
    execution_order, adjacency, node_results, accumulated_context,
    run, workflow, applicable_budgets, db,
):
    """Walk nodes in topological order, executing each one.

    This is extracted from execute_workflow so it can be wrapped in apply_timeout.
    Modifies node_results and accumulated_context in place.
    """
    retry_policy = getattr(workflow, "retry_policy", None) or {}

    for node in execution_order:
        node_id = node.get("id", "")
        node_data = node.get("data", {})
        node_type = node_data.get("type", "ai_action")

        # Update current position (for UI tracking)
        run.current_node_id = node_id
        run.status = "running"
        await db.commit()

        # Skip already completed nodes (critical for resume correctness)
        if node_id in node_results and node_results[node_id].get("status") == "completed":
            if node_id not in accumulated_context:
                accumulated_context[node_id] = node_results[node_id].get("result", {})
            continue

        # Skip nodes that were skipped by condition routing
        if node_id in node_results and node_results[node_id].get("status") == "skipped":
            continue

        # ── HITL gate check ──
        if node_data.get("requiresApproval", False):
            gate_result = await _check_approval_gate(
                run, node_id, node_data, node_type, accumulated_context, workflow.name, db
            )
            if gate_result == "wait":
                return  # Paused, state is serialized in DB
            elif gate_result == "rejected":
                run.status = "cancelled"
                run.output_data = {
                    "message": f"Rejected at node '{node_data.get('label', node_id)}'",
                    "rejected_at": node_id,
                    **accumulated_context,
                }
                run.completed_at = datetime.now(timezone.utc)
                await db.commit()
                return

        # ── Budget checks (run → workflow → account) before AI nodes ──
        if node_type in ("ai_action", "ai_decision", "ai_transform"):
            budget_result = await _check_budgets(
                run, workflow, applicable_budgets, node_id, node_data, accumulated_context, db
            )
            if budget_result == "wait":
                return  # Paused for budget approval
            elif budget_result == "rejected":
                run.status = "cancelled"
                run.output_data = {"message": f"Budget exceeded and rejected at node '{node_data.get('label', node_id)}'"}
                run.completed_at = datetime.now(timezone.utc)
                await db.commit()
                return

        # ── Governance policy checks before AI nodes ──
        if node_type in ("ai_action", "ai_decision", "ai_transform"):
            try:
                from governance_engine import evaluate_policies
                policy_result = await evaluate_policies(
                    db=db,
                    user_id=workflow.user_id,
                    agent_id=workflow.id,  # Use workflow ID as the "agent" for policy scoping
                    action_type=f"workflow.{node_type}",
                    action_detail={
                        "node_id": node_id,
                        "node_label": node_data.get("label", ""),
                        "model": node_data.get("model", ""),
                        "workflow_id": workflow.id,
                        "workflow_name": workflow.name,
                    },
                    cost_estimate=node_data.get("estimated_cost", 0.01),
                    system_type="workflow",
                )
                if policy_result:
                    if policy_result["result"] == "denied":
                        node_results[node_id] = {
                            "status": "blocked",
                            "result": {"error": policy_result["reason"], "policy": policy_result.get("policy_name")},
                        }
                        run.status = "failed"
                        run.output_data = {"message": f"Governance policy blocked execution: {policy_result['reason']}"}
                        run.completed_at = datetime.now(timezone.utc)
                        run.node_results = node_results
                        await db.commit()
                        return
                    elif policy_result["result"] == "escalated":
                        node_results[node_id] = {
                            "status": "pending_approval",
                            "result": {"reason": policy_result["reason"], "policy": policy_result.get("policy_name")},
                        }
                        run.status = "paused_hitl"
                        run.current_node_id = node_id
                        run.node_results = node_results
                        await db.commit()
                        return  # Paused for governance approval
            except Exception as e:
                logger.warning(f"Governance policy check failed (non-blocking): {e}")

        # ── Execute the node (with retry policy for failures) ──
        try:
            if retry_policy.get("max_retries", 0) > 0:
                # Wrap node execution in retry logic
                async def _exec_node():
                    return await _execute_node(node, accumulated_context, run, workflow, db)
                node_result = await apply_retry_policy(_exec_node, retry_policy)
            else:
                node_result = await _execute_node(node, accumulated_context, run, workflow, db)

            # Condition routing: if condition_met is False, mark downstream as skipped
            if node_type == "condition" and not node_result.get("condition_met", True):
                node_results[node_id] = {"status": "completed", "result": node_result}
                accumulated_context[node_id] = node_result
                run.node_results = node_results
                await db.commit()
                continue

            # Normal completion
            node_results[node_id] = {"status": "completed", "result": node_result}
            accumulated_context[node_id] = node_result

            # Per-node AccountabilityLedger write for consequential nodes.
            # Every action-producing node (email send, Slack post, webhook,
            # google_sheets write, AI call, etc.) gets a ledger row so
            # compliance export sees workflow activity alongside MCP +
            # agent tool calls. Pure-compute nodes (condition, math,
            # formatter, ...) are skipped — they have no external effect
            # and would just be ledger noise.
            if node_type in _LEDGER_TRACKED_NODE_TYPES:
                try:
                    from governance_engine import evaluate_action as _ledger_write

                    cost = 0.0
                    if isinstance(node_result, dict):
                        cost = float(
                            node_result.get("cost_usd")
                            or node_result.get("cost")
                            or 0.0
                        )
                    await _ledger_write(
                        agent_id=workflow.id,
                        action_type=f"workflow.{node_type}",
                        action_detail={
                            "node_id": node_id,
                            "node_label": node_data.get("label", ""),
                            "workflow_id": workflow.id,
                            "workflow_name": workflow.name,
                            "run_id": run.id,
                        },
                        cost_estimate=cost,
                        user_id=workflow.user_id,
                        db=db,
                        model=node_data.get("model", "") or "",
                        source_platform="workflow_engine",
                        run_id=run.id,
                    )
                except Exception:  # noqa: BLE001 — ledger is best-effort post-success
                    logger.exception(
                        "Ledger write failed for node %s in run %s (non-blocking)",
                        node_id, run.id,
                    )

            # Persist state after every node (crash recovery)
            import json as _json
            try:
                run.node_results = _json.loads(_json.dumps(node_results, default=str))
            except (ValueError, TypeError):
                run.node_results = {k: {"status": v.get("status", "unknown"), "result": str(v.get("result", ""))[:2000]} if isinstance(v, dict) else str(v) for k, v in node_results.items()}
            await db.commit()

        except Exception as e:
            error_category, sanitized_msg = categorize_error(e)
            logger.error(
                f"Node {node_id} failed in run {run.id} "
                f"[{error_category}]: {sanitized_msg}",
                exc_info=True,
            )
            node_results[node_id] = {
                "status": "failed",
                "error": sanitized_msg,
                "error_category": error_category,
            }
            run.node_results = node_results
            run.status = "failed"
            run.output_data = {
                "error": sanitized_msg,
                "error_category": error_category,
                "failed_at": node_id,
                "failed_node_label": node_data.get("label", "Unknown"),
                "partial_results": {k: str(v)[:500] for k, v in accumulated_context.items()},
            }
            run.completed_at = datetime.now(timezone.utc)
            await db.commit()

            # Ledger row for the failure so compliance sees the attempted
            # consequential action even when execution blew up. Pure-
            # compute node failures are still skipped as ledger noise.
            if node_type in _LEDGER_TRACKED_NODE_TYPES:
                try:
                    from governance_engine import evaluate_action as _ledger_write

                    await _ledger_write(
                        agent_id=workflow.id,
                        action_type=f"workflow.{node_type}",
                        action_detail={
                            "node_id": node_id,
                            "node_label": node_data.get("label", ""),
                            "workflow_id": workflow.id,
                            "workflow_name": workflow.name,
                            "run_id": run.id,
                            "error": sanitized_msg,
                            "error_category": error_category,
                        },
                        cost_estimate=0.0,
                        user_id=workflow.user_id,
                        db=db,
                        model=node_data.get("model", "") or "",
                        source_platform="workflow_engine",
                        run_id=run.id,
                    )
                except Exception:  # noqa: BLE001 — never let ledger block failure handling
                    logger.exception(
                        "Failure-path ledger write failed for node %s (non-blocking)",
                        node_id,
                    )

            # Send failure notification
            await _notify_run_event(workflow, run, "run_failed", db)
            return


# ─────────────────────────────────────────────────────────────────────────────
# State Management
# ─────────────────────────────────────────────────────────────────────────────

def _rebuild_context(input_data: dict | None, node_results: dict) -> dict:
    """Rebuild accumulated_context from serialized state.

    This is the key to correct pause/resume: we never store accumulated_context
    directly. Instead, we reconstruct it from input_data + node_results on every
    resume. This means node_results is the single source of truth.
    """
    ctx: dict = dict(input_data) if input_data else {}
    for node_id, result_data in node_results.items():
        if result_data.get("status") == "completed":
            ctx[node_id] = result_data.get("result", {})
    return ctx


# ─────────────────────────────────────────────────────────────────────────────
# Approval Gate (HITL)
# ─────────────────────────────────────────────────────────────────────────────

async def _check_approval_gate(
    run: WorkflowRun,
    node_id: str,
    node_data: dict,
    node_type: str,
    context: dict,
    workflow_name: str,
    db: AsyncSession,
) -> str:
    """Check HITL approval gate. Returns 'continue', 'wait', or 'rejected'.

    Idempotent: calling this multiple times for the same node is safe.
    Only creates one Approval per (run_id, node_id) pair.
    """
    # Check for existing approval (idempotent lookup)
    existing = await db.execute(
        select(Approval).where(
            Approval.run_id == run.id,
            Approval.node_id == node_id,
            Approval.reason == "hitl_gate",
        )
    )
    existing_approval = existing.scalar_one_or_none()

    if existing_approval:
        if existing_approval.status == "approved":
            return "continue"
        elif existing_approval.status == "rejected":
            return "rejected"
        else:  # pending
            run.status = "paused_hitl"
            await db.commit()
            return "wait"

    # Create new approval request with full context snapshot
    approval = Approval(
        run_id=run.id,
        node_id=node_id,
        reason="hitl_gate",
        context_data={
            "node_label": node_data.get("label", "Unknown"),
            "node_type": node_type,
            "approval_message": node_data.get("approvalMessage", ""),
            "workflow_name": workflow_name,
            "accumulated_context": _serialize_context(context),
            "run_cost_so_far": run.total_cost,
            "run_tokens_so_far": run.total_input_tokens + run.total_output_tokens,
        },
    )
    db.add(approval)
    run.status = "paused_hitl"
    await db.commit()

    # Fire notification
    await _notify_approval_needed(run, approval, db)
    return "wait"


# ─────────────────────────────────────────────────────────────────────────────
# Budget Checks
# ─────────────────────────────────────────────────────────────────────────────

def _period_key(scope: str, when: datetime, cadence: str = "monthly") -> str:
    """Bucket id for alert idempotency (``YYYY-MM`` for monthly)."""
    if cadence == "daily":
        return when.strftime("%Y-%m-%d")
    if cadence == "weekly":
        iso = when.isocalendar()
        return f"{iso.year}-W{iso.week:02d}"
    return when.strftime("%Y-%m")


async def _spend_for_scope(
    db: AsyncSession, user_id: str, workflow_id: str, scope: str,
    *, run_id: str | None = None, since: datetime | None = None,
) -> float:
    """Month-to-date (or custom window) spend for a given scope.

    - ``run`` scope: spend on this single run from CostLog.
    - ``workflow`` scope: spend across this workflow's runs this month.
    - ``account`` scope: spend across all the user's workflows this month.
    """
    if scope == "run":
        if not run_id:
            return 0.0
        q = await db.execute(
            select(func.coalesce(func.sum(CostLog.cost), 0.0))
            .where(CostLog.run_id == run_id)
        )
        return float(q.scalar() or 0.0)

    window_start = since or datetime.now(timezone.utc).replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    stmt = (
        select(func.coalesce(func.sum(CostLog.cost), 0.0))
        .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
        .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
        .where(Workflow.user_id == user_id, CostLog.created_at >= window_start)
    )
    if scope == "workflow":
        stmt = stmt.where(Workflow.id == workflow_id)
    q = await db.execute(stmt)
    return float(q.scalar() or 0.0)


async def _check_budgets(
    run: WorkflowRun,
    workflow: Workflow,
    applicable_budgets: list,  # list[ResolvedBudget], typed loosely to avoid the cycle
    node_id: str,
    node_data: dict,
    context: dict,
    db: AsyncSession,
) -> str:
    """Walk every applicable budget scope, pick the strictest triggered action.

    Returns 'continue', 'wait', or 'rejected'. When multiple scopes trigger,
    actions are ordered ``hard_stop > require_approval > pause_new_runs >
    alert_only`` and the strictest one wins.
    """
    from budget_service import strictest_action, ACTION_SEVERITY

    prompt_text = node_data.get("prompt", "")
    model = node_data.get("model", "claude-sonnet-4-20250514")
    est_cost = estimate_node_cost(model, len(prompt_text) + len(json.dumps(context, default=str)))

    triggered: list[dict] = []
    for resolved in applicable_budgets:
        if resolved.amount <= 0:
            continue
        spend = await _spend_for_scope(
            db, workflow.user_id, workflow.id, resolved.scope, run_id=run.id,
        )
        # Projected includes run cost (only add it again for non-run scopes,
        # since for run scope the CostLog query already captures this run).
        if resolved.scope == "run":
            projected = spend + est_cost
        else:
            projected = spend + run.total_cost + est_cost

        if projected > resolved.amount:
            triggered.append({
                "scope": resolved.scope,
                "amount": resolved.amount,
                "current_spend": spend,
                "projected": projected,
                "run_cost_so_far": run.total_cost,
                "estimated_additional": est_cost,
                "enforcement_action": resolved.enforcement_action,
                "inherited": resolved.inherited,
                "budget_id": resolved.budget_id,
            })

    # Legacy fallback: honor Workflow.budget_limit_per_run for workflows
    # that never got a scope='run' Budget row (e.g. workflows created
    # before the migration, or workflows still at the 1.0 default that
    # the backfill intentionally skipped). When a scope='run' Budget
    # exists it always wins; this is purely a safety net.
    has_run_scope_budget = any(
        getattr(r, "scope", None) == "run" and r.amount > 0
        for r in applicable_budgets
    )
    legacy_per_run = float(getattr(workflow, "budget_limit_per_run", 0) or 0)
    if (
        not triggered
        and not has_run_scope_budget
        and legacy_per_run > 0
        and (run.total_cost + est_cost) > legacy_per_run
    ):
        triggered.append({
            "scope": "run",
            "amount": legacy_per_run,
            "current_spend": run.total_cost,
            "projected": run.total_cost + est_cost,
            "run_cost_so_far": run.total_cost,
            "estimated_additional": est_cost,
            "enforcement_action": "require_approval",  # the pre-refactor behavior
            "inherited": True,
            "budget_id": None,  # synthetic, no idempotency period row
        })

    if not triggered:
        return "continue"

    # Strictest action across every triggered scope.
    chosen_action = strictest_action([t["enforcement_action"] for t in triggered])
    strictest_trigger = max(
        triggered,
        key=lambda t: ACTION_SEVERITY.get(t["enforcement_action"], -1),
    )
    reason_data = {
        "budget_type": f"monthly_{strictest_trigger['scope']}",
        "current_monthly_spend": strictest_trigger["current_spend"],
        "run_cost_so_far": strictest_trigger["run_cost_so_far"],
        "estimated_additional": strictest_trigger["estimated_additional"],
        "monthly_budget_limit": strictest_trigger["amount"],
        "enforcement_action": chosen_action,
        "inherited_from_account": strictest_trigger["inherited"],
        "triggered_scopes": [t["scope"] for t in triggered],
    }

    # ``alert_only`` and ``pause_new_runs`` let an already-started run keep
    # going — they only gate NEW runs at dispatch time (see
    # budget_service.can_start_run used by the scheduler). For in-flight
    # work they behave the same as 'continue' but emit an alert.
    if chosen_action in ("alert_only", "pause_new_runs"):
        await _fire_threshold_alerts(workflow.user_id, triggered, db)
        return "continue"

    # hard_stop and require_approval both pause the run; the UI distinguishes
    # them by the approval's reason + action fields.
    existing = await db.execute(
        select(Approval).where(
            Approval.run_id == run.id,
            Approval.node_id == node_id,
            Approval.reason == "budget_exceeded",
        )
    )
    existing_approval = existing.scalar_one_or_none()
    if existing_approval:
        if existing_approval.status == "approved" and chosen_action == "require_approval":
            return "continue"
        if existing_approval.status == "rejected":
            return "rejected"
        run.status = "paused_budget"
        await db.commit()
        return "wait"

    # hard_stop pauses the run but cannot be unblocked by approval — the
    # approvals UI renders this as "locked until the cap resets or a human
    # raises the cap." Only require_approval is approvable.
    approvable = chosen_action == "require_approval"
    approval = Approval(
        run_id=run.id,
        node_id=node_id,
        reason="budget_exceeded",
        context_data={
            **reason_data,
            "node_label": node_data.get("label", "Unknown"),
            "workflow_name": workflow.name,
            "approvable": approvable,
        },
    )
    db.add(approval)
    run.status = "paused_budget"
    await db.commit()

    await _notify_approval_needed(run, approval, db)
    return "wait"


async def _fire_threshold_alerts(user_id: str, triggered: list[dict], db: AsyncSession) -> None:
    """Fire at most one notification per (budget, period) while triggered."""
    try:
        from notifications import create_notification
    except Exception:
        return

    now = datetime.now(timezone.utc)
    for t in triggered:
        budget_id = t.get("budget_id")
        if not budget_id:
            continue
        period = _period_key(t["scope"], now)
        existing = await db.execute(
            select(BudgetAlertPeriod).where(
                BudgetAlertPeriod.budget_id == budget_id,
                BudgetAlertPeriod.period_key == period,
            )
        )
        if existing.scalar_one_or_none() is not None:
            continue

        amount = t["amount"]
        spend = t["projected"]
        util_pct = int((spend / amount) * 100) if amount > 0 else 0
        level = "exceeded" if spend >= amount else "approaching"
        try:
            await create_notification(
                db=db,
                user_id=user_id,
                type="budget_alert",
                title=f"Budget alert ({t['scope']}): {util_pct}% of cap",
                body=(
                    f"{t['scope'].capitalize()} budget is at {util_pct}% "
                    f"(${spend:.2f} / ${amount:.2f}). "
                    f"Action: {t['enforcement_action']}."
                ),
                link="/costs",
                metadata={
                    "scope": t["scope"],
                    "usage_pct": util_pct,
                    "spend": spend,
                    "budget": amount,
                    "level": level,
                    "enforcement_action": t["enforcement_action"],
                },
            )
            db.add(BudgetAlertPeriod(budget_id=budget_id, period_key=period))
            await db.commit()
        except Exception as e:
            logger.warning(f"Budget alert fire failed for {budget_id}: {e}")


async def _fire_post_run_alerts(run: WorkflowRun, workflow: Workflow, db: AsyncSession) -> None:
    """After a run completes, check each scope's threshold once and alert."""
    from budget_service import resolve_applicable

    applicable = await resolve_applicable(db, workflow.user_id, workflow.id)
    to_fire: list[dict] = []
    for resolved in applicable:
        if resolved.amount <= 0:
            continue
        spend = await _spend_for_scope(
            db, workflow.user_id, workflow.id, resolved.scope, run_id=run.id,
        )
        if spend <= 0:
            continue
        util_pct = (spend / resolved.amount) * 100.0
        if util_pct >= resolved.alert_threshold_pct:
            to_fire.append({
                "scope": resolved.scope,
                "amount": resolved.amount,
                "projected": spend,
                "enforcement_action": resolved.enforcement_action,
                "inherited": resolved.inherited,
                "budget_id": resolved.budget_id,
                "current_spend": spend,
                "run_cost_so_far": run.total_cost,
                "estimated_additional": 0.0,
            })
    if to_fire:
        await _fire_threshold_alerts(workflow.user_id, to_fire, db)


# ─────────────────────────────────────────────────────────────────────────────
# Generic Integration Executor
# ─────────────────────────────────────────────────────────────────────────────

async def _execute_generic_integration(
    node_type: str,
    data: dict,
    context: dict,
    workflow: "Workflow",
    db: "AsyncSession",
) -> dict | None:
    """Generic executor for any integration in the catalog.

    Looks up the app in the catalog, retrieves stored credentials,
    and makes authenticated HTTP API calls based on the action config.
    Uses action schemas (endpoint, method, fields) when available.
    Auto-refreshes OAuth tokens on 401 responses.
    Returns None if the node_type isn't a known integration.
    """
    from integrations_catalog import get_app

    app = get_app(node_type)
    if app is None:
        return None

    # Get stored credentials for this integration
    creds = await _get_integration_credentials(str(workflow.user_id), node_type, db)
    if not creds:
        return {
            "type": node_type,
            "status": "error",
            "error": f"No credentials found for {app.name}. Connect it in Settings → Connections.",
        }

    action_key = data.get("action", "")
    action_data = data.get("action_data", {})

    # Look up action schema from catalog
    action_def = None
    for a in app.actions:
        if a.key == action_key:
            action_def = a
            break

    # Validate required fields if action schema exists
    if action_def and action_def.fields:
        missing = [f.key for f in action_def.fields if f.required and f.key not in action_data and not f.default]
        if missing:
            return {
                "type": node_type, "app": app.name, "action": action_key,
                "status": "error",
                "error": f"Missing required fields: {', '.join(missing)}",
            }
        # Apply defaults for fields not provided
        for f in action_def.fields:
            if f.key not in action_data and f.default:
                action_data[f.key] = f.default

    # Template any context variables into action_data
    for key, val in action_data.items():
        if isinstance(val, str) and "{{" in val:
            for ctx_key, ctx_val in context.items():
                val = val.replace(f"{{{{{ctx_key}}}}}", str(ctx_val) if not isinstance(ctx_val, str) else ctx_val)
            action_data[key] = val

    import httpx

    # Build authenticated request
    headers = {"Content-Type": "application/json"}
    access_token = creds.get("access_token", "")

    if app.auth_type == "oauth2":
        headers["Authorization"] = f"Bearer {access_token}"
    elif app.auth_type == "api_key":
        header_name = app.api_key_header or "Authorization"
        if header_name == "Authorization":
            headers["Authorization"] = f"Bearer {access_token}"
        else:
            headers[header_name] = access_token

    # Determine endpoint and method — prefer action schema, fall back to overrides
    base_url = app.base_url.rstrip("/")
    if action_def and action_def.endpoint:
        endpoint = action_def.endpoint
        method = action_def.method.upper()
    else:
        endpoint = action_data.pop("_endpoint", f"/{action_key}")
        method = action_data.pop("_method", "POST").upper()

    # Interpolate path parameters like {channel_id} from action_data
    import re as _re
    path_params = _re.findall(r"\{(\w+)\}", endpoint)
    for param in path_params:
        if param in action_data:
            endpoint = endpoint.replace(f"{{{param}}}", str(action_data.pop(param)))

    url = f"{base_url}{endpoint}" if not endpoint.startswith("http") else endpoint

    async def _make_request(client: httpx.AsyncClient, hdrs: dict) -> httpx.Response:
        if method == "GET":
            return await client.get(url, headers=hdrs, params=action_data)
        elif method == "PUT":
            return await client.put(url, headers=hdrs, json=action_data)
        elif method == "PATCH":
            return await client.patch(url, headers=hdrs, json=action_data)
        elif method == "DELETE":
            return await client.delete(url, headers=hdrs, params=action_data)
        else:  # POST (default)
            return await client.post(url, headers=hdrs, json=action_data)

    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            resp = await _make_request(client, headers)

            # Auto-refresh OAuth token on 401 and retry once
            if resp.status_code == 401 and app.auth_type == "oauth2":
                logger.info(f"Got 401 from {app.name}, attempting token refresh...")
                from routes_integrations import refresh_oauth_token
                integration = await _get_integration_record(str(workflow.user_id), node_type, db)
                if integration:
                    refreshed = await refresh_oauth_token(integration, app, db)
                    if refreshed:
                        new_creds = await _get_integration_credentials(str(workflow.user_id), node_type, db)
                        if new_creds:
                            headers["Authorization"] = f"Bearer {new_creds['access_token']}"
                            resp = await _make_request(client, headers)

        result_body = {}
        try:
            result_body = resp.json()
        except Exception:
            result_body = {"raw": resp.text[:2000]}

        return {
            "type": node_type,
            "app": app.name,
            "action": action_key,
            "status": "success" if resp.is_success else "error",
            "status_code": resp.status_code,
            "response": result_body,
        }
    except httpx.TimeoutException:
        return {"type": node_type, "app": app.name, "status": "error", "error": "Request timed out (30s)"}
    except Exception as e:
        logger.error(f"Generic integration error for {app.name}: {e}")
        return {"type": node_type, "app": app.name, "status": "error", "error": str(e)}


# ─────────────────────────────────────────────────────────────────────────────
# Node Execution
# ─────────────────────────────────────────────────────────────────────────────

async def _execute_node(
    node: dict,
    context: dict,
    run: WorkflowRun,
    workflow: Workflow,
    db: AsyncSession,
) -> dict:
    """Execute a single workflow node. Returns the result dict."""
    data = node.get("data", {})
    node_type = data.get("type", "ai_action")
    node_id = node.get("id", "")

    if node_type == "trigger":
        # Don't store context reference (circular ref) — just mark as triggered
        return {"triggered": True, "trigger_type": data.get("trigger_type", "manual")}

    elif node_type in ("ai_action", "ai_decision", "ai_transform",
                        "ai_summarize", "ai_classify", "ai_extract",
                        "ai_sentiment", "ai_generate_image"):
        return await _execute_ai_node(node_id, data, context, run, workflow, db)

    elif node_type == "condition":
        return _execute_condition(data, context)

    elif node_type == "output":
        return {"output": context, "message": data.get("message", "Workflow completed")}

    elif node_type in ("pdf", "pdf_generate", "generate_pdf"):
        return await _execute_pdf(data, context, workflow, db)

    elif node_type in ("webhook", "http_request"):
        return await _execute_webhook(data, context)

    elif node_type == "delay":
        return await _execute_delay(data)

    elif node_type == "email_send":
        return await _execute_email(data, context, workflow, db)

    elif node_type == "slack":
        return await _execute_slack(data, context, workflow, db)

    elif node_type == "discord":
        return await _execute_discord(data, context, workflow, db)

    elif node_type == "google_sheets":
        return await _execute_google_sheets(data, context, workflow, db)

    elif node_type == "code":
        return _execute_code(data, context)

    elif node_type == "loop":
        return _execute_loop(data, context)

    elif node_type == "filter":
        return _execute_filter(data, context)

    elif node_type == "switch":
        return _execute_switch(data, context)

    elif node_type == "merge":
        return _execute_merge(data, context)

    elif node_type == "split":
        return _execute_split(data, context)

    elif node_type == "set_variable":
        return _execute_set_variable(data, context)

    elif node_type == "json_parse":
        return _execute_json_parse(data, context)

    elif node_type == "text_template":
        return _execute_text_template(data, context)

    elif node_type == "math":
        return _execute_math(data, context)

    elif node_type == "formatter":
        return _execute_formatter(data, context)

    elif node_type == "lookup_table":
        return _execute_lookup_table(data, context)

    elif node_type == "sub_workflow":
        return await _execute_sub_workflow(data, context, workflow, db)

    elif node_type == "error_handler":
        return {"type": "error_handler", "status": "configured", "data": data}

    elif node_type == "logger":
        return _execute_logger(data, context)

    elif node_type == "database":
        return await _execute_database(data, context)

    elif node_type == "csv_parse":
        return _execute_csv_parse(data, context)

    else:
        # Try generic integration executor for any app in the catalog
        result = await _execute_generic_integration(node_type, data, context, workflow, db)
        if result is not None:
            return result
        logger.warning(f"Unknown node type '{node_type}' — passing through")
        return {"type": node_type, "status": "passthrough", "data": data}


def _substitute_variables(template: str, context: dict) -> str:
    """Replace {{variable}} and {{node_id.field}} references in a string with context values.

    Supports:
      {{node-1.text}}         -> context["node-1"]["text"]
      {{input.name}}          -> context["input"]["name"]
      {{$secrets.MY_SECRET}}  -> (placeholder — actual resolution requires DB lookup)
    """
    import re

    def replacer(match: re.Match) -> str:
        var_path = match.group(1).strip()
        if var_path.startswith("$secrets."):
            return match.group(0)  # Secrets resolved separately
        resolved = _resolve_field(context, var_path)
        return str(resolved) if resolved is not None else match.group(0)

    return re.sub(r'\{\{(.+?)\}\}', replacer, template)


async def _get_integration_record(user_id: str, provider: str, db: AsyncSession):
    """Look up the raw Integration ORM object for a user + provider."""
    from models import Integration
    result = await db.execute(
        select(Integration).where(
            Integration.user_id == user_id,
            Integration.provider == provider,
        )
    )
    return result.scalar_one_or_none()


async def _get_integration_credentials(user_id: str, provider: str, db: AsyncSession) -> dict | None:
    """Look up a user's connected integration credentials for a provider."""
    from encryption import decrypt_value

    integration = await _get_integration_record(user_id, provider, db)
    if not integration:
        return None

    # Allow "expired" status — the caller may attempt a refresh
    if integration.status not in ("connected", "expired"):
        return None

    creds: dict = {"provider": provider, "metadata": integration.provider_metadata or {}}
    if integration.access_token_encrypted:
        try:
            creds["access_token"] = decrypt_value(integration.access_token_encrypted)
        except Exception:
            logger.warning(f"Failed to decrypt {provider} access token for user {user_id}")
    if integration.refresh_token_encrypted:
        try:
            creds["refresh_token"] = decrypt_value(integration.refresh_token_encrypted)
        except Exception:
            logger.warning(f"Failed to decrypt {provider} refresh token for user {user_id}")
    return creds


async def _execute_ai_node(
    node_id: str, data: dict, context: dict, run: WorkflowRun, workflow: Workflow, db: AsyncSession
) -> dict:
    """Execute an AI node with BYOK support and variable substitution."""
    prompt_template = data.get("prompt", "Process this data.")
    model = data.get("model", "claude-sonnet-4-20250514")
    system_prompt = data.get("systemPrompt") or data.get("system_prompt") or "You are a helpful AI assistant processing a workflow step."

    # Variable substitution in prompts
    prompt_template = _substitute_variables(prompt_template, context)
    system_prompt = _substitute_variables(system_prompt, context)

    # ── MEMORY INJECTION — Stryda's key differentiator ──
    # Zapier has no memory. Every workflow run is stateless.
    # Stryda's AI nodes automatically retrieve the most relevant context
    # using Pinecone semantic search, making responses personalized and aware.
    try:
        memory_entries = []

        # Step 1: Semantic search via Pinecone (finds RELEVANT memories, not just recent)
        # "customer wants refund for order #4821" → finds that customer's full history
        try:
            from vector_service import search_memories
            # Search using both the prompt AND any previous step outputs as context
            search_query = prompt_template
            for nid, result in context.items():
                if isinstance(result, dict) and "text" in result:
                    search_query += f" {result['text'][:200]}"
                elif isinstance(result, str) and len(result) > 20:
                    search_query += f" {result[:200]}"

            semantic_results = await search_memories(
                user_id=workflow.user_id,
                query=search_query[:2000],  # Limit search query length
                top_k=8,
            )
            if semantic_results:
                memory_entries = [
                    f"[relevance: {r['score']:.0%}] {r['content']}"
                    for r in semantic_results if r.get("content")
                ]
        except Exception:
            logger.warning("Semantic memory search failed for AI node (non-fatal, falling back to DB)", exc_info=True)

        # Step 2: Fallback — fetch recent memories from DB if Pinecone unavailable
        if not memory_entries:
            from models import Memory
            mem_result = await db.execute(
                select(Memory).where(Memory.user_id == workflow.user_id)
                .order_by(Memory.created_at.desc()).limit(10)
            )
            memories = mem_result.scalars().all()
            memory_entries = [f"[{m.type}] {m.content}" for m in memories if m.content]

        # Step 3: Inject into system prompt
        if memory_entries:
            memory_context = "\n".join(memory_entries)
            system_prompt += (
                "\n\n--- CONTEXT FROM MEMORY ---\n"
                "The following is relevant context retrieved from past interactions, "
                "customer data, and learned patterns. Use this to provide personalized, "
                "context-aware responses. Reference specific details when relevant.\n\n"
                f"{memory_context}\n"
                "--- END CONTEXT ---"
            )
    except Exception as e:
        logger.debug(f"Memory injection skipped: {e}")

    # Build user message — only include meaningful context from previous AI nodes
    prev_outputs = []
    for nid, result in context.items():
        if isinstance(result, dict) and "text" in result:
            prev_outputs.append(f"Previous step output: {result['text']}")
        elif isinstance(result, str) and len(result) > 20:
            prev_outputs.append(f"Previous step: {result}")

    if prev_outputs:
        user_message = f"{prompt_template}\n\n---\n" + "\n".join(prev_outputs)
    else:
        user_message = prompt_template

    # Check AI access (free plan gate) and get user's own API key if available
    from ai_service import check_ai_access
    try:
        user_api_key = await check_ai_access(workflow.user_id, model, db)
    except ValueError as e:
        raise ValueError(str(e))
    except Exception:
        user_api_key = None  # Fallback to platform key on DB errors

    try:
        result = await call_ai(
            system_prompt=system_prompt,
            user_message=user_message,
            model=model,
            max_tokens=data.get("maxTokens", 2048),
            temperature=data.get("temperature"),
            top_p=data.get("topP"),
            user_api_key=user_api_key,
        )
    except Exception as e:
        err_category, err_message = categorize_error(e)
        raise RuntimeError(f"AI call failed ({err_category}): {err_message}")

    # Log cost
    cost_log = CostLog(
        run_id=run.id,
        node_id=node_id,
        provider=result["provider"],
        model=result["model"],
        input_tokens=result["input_tokens"],
        output_tokens=result["output_tokens"],
        cost=result["cost"],
    )
    db.add(cost_log)

    # Update run totals
    run.total_cost += result["cost"]
    run.total_input_tokens += result["input_tokens"]
    run.total_output_tokens += result["output_tokens"]

    return {
        "text": result["text"],
        "cost": result["cost"],
        "tokens": result["input_tokens"] + result["output_tokens"],
        "model": result["model"],
        "provider": result["provider"],
    }


def _execute_condition(data: dict, context: dict) -> dict:
    """Evaluate a condition against the accumulated context."""
    condition_field = data.get("conditionField", "")
    condition_op = data.get("conditionOp", "equals")
    condition_value = data.get("conditionValue", "")

    # Resolve field from context (supports dot notation: "ai-1.text")
    actual_value = _resolve_field(context, condition_field)
    actual_str = str(actual_value) if actual_value is not None else ""

    if condition_op == "equals":
        passed = actual_str == condition_value
    elif condition_op == "not_equals":
        passed = actual_str != condition_value
    elif condition_op == "contains":
        passed = condition_value.lower() in actual_str.lower()
    elif condition_op == "not_contains":
        passed = condition_value.lower() not in actual_str.lower()
    elif condition_op == "greater_than":
        try:
            passed = float(actual_str) > float(condition_value)
        except (ValueError, TypeError):
            passed = False
    elif condition_op == "less_than":
        try:
            passed = float(actual_str) < float(condition_value)
        except (ValueError, TypeError):
            passed = False
    elif condition_op == "is_empty":
        passed = not actual_str.strip()
    elif condition_op == "is_not_empty":
        passed = bool(actual_str.strip())
    elif condition_op == "regex":
        import re
        try:
            passed = bool(re.search(condition_value, actual_str))
        except re.error:
            passed = False
    elif condition_op == "in":
        passed = actual_str in [v.strip() for v in condition_value.split(",")]
    elif condition_op == "not_in":
        passed = actual_str not in [v.strip() for v in condition_value.split(",")]
    else:
        passed = True

    return {
        "condition_met": passed,
        "evaluated": f"{condition_field} {condition_op} {condition_value}",
        "actual_value": actual_str,
    }


async def _execute_pdf(data: dict, context: dict, workflow: "Workflow", db: "AsyncSession") -> dict:
    """Generate a PDF from the accumulated context / AI outputs."""
    import io
    import base64
    from reportlab.lib.pagesizes import letter
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.lib.units import inch
    from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer

    # Collect content: use explicit content field, or pull text from previous AI nodes
    content = data.get("content", "")
    title = data.get("title", data.get("label", "Document"))

    if not content:
        # Auto-collect text outputs from previous nodes
        parts = []
        for node_id, result in context.items():
            # Handle dict with text key
            if isinstance(result, dict) and "text" in result:
                parts.append(result["text"])
            # Handle stringified dict (from safe-serialization)
            elif isinstance(result, str) and "'text':" in result:
                try:
                    import ast
                    parsed = ast.literal_eval(result)
                    if isinstance(parsed, dict) and "text" in parsed:
                        parts.append(parsed["text"])
                except Exception:
                    if len(result) > 20:
                        parts.append(result)
            elif isinstance(result, str) and len(result) > 20:
                parts.append(result)
        content = "\n\n".join(parts) if parts else "No content available."

    # Template variables
    if "{{" in content:
        for key, val in context.items():
            if isinstance(val, dict) and "text" in val:
                content = content.replace(f"{{{{{key}}}}}", val["text"])
            elif isinstance(val, str):
                content = content.replace(f"{{{{{key}}}}}", val)

    # Build PDF in memory
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=letter,
                            topMargin=1*inch, bottomMargin=1*inch,
                            leftMargin=1*inch, rightMargin=1*inch)

    styles = getSampleStyleSheet()
    title_style = ParagraphStyle("DocTitle", parent=styles["Heading1"], fontSize=22, spaceAfter=20)
    body_style = ParagraphStyle("DocBody", parent=styles["Normal"], fontSize=11, leading=16, spaceAfter=10)
    meta_style = ParagraphStyle("DocMeta", parent=styles["Normal"], fontSize=8, textColor="gray", spaceAfter=20)

    story = []
    story.append(Paragraph(title, title_style))
    story.append(Paragraph(f"Generated by Stryda · {workflow.name}", meta_style))
    story.append(Spacer(1, 12))

    # Split content into paragraphs
    for para in content.split("\n"):
        para = para.strip()
        if para:
            # Escape XML special chars for reportlab
            safe = para.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
            story.append(Paragraph(safe, body_style))
        else:
            story.append(Spacer(1, 8))

    doc.build(story)

    # Encode as base64 for storage/download
    pdf_bytes = buf.getvalue()
    pdf_b64 = base64.b64encode(pdf_bytes).decode("utf-8")

    return {
        "type": "pdf",
        "title": title,
        "size_bytes": len(pdf_bytes),
        "pdf_base64": pdf_b64,
        "download_filename": f"{title.lower().replace(' ', '_')}.pdf",
        "message": f"PDF generated: {title} ({len(pdf_bytes):,} bytes)",
    }


async def _execute_webhook(data: dict, context: dict) -> dict:
    """Execute a webhook/HTTP call.

    Hardened against SSRF: any URL whose host resolves to a private,
    loopback, link-local, or CGN range (e.g. ``169.254.169.254`` for
    AWS instance metadata, ``localhost``, RFC1918) is rejected before
    any request is dispatched. Re-uses the validator that already
    guards the callback registration path.
    """
    import httpx

    url = data.get("url", "")
    method = data.get("method", "POST").upper()
    webhook_headers = data.get("headers", {})
    if isinstance(webhook_headers, str):
        try:
            webhook_headers = json.loads(webhook_headers)
        except (ValueError, json.JSONDecodeError):
            webhook_headers = {}
    webhook_body = data.get("body", context)
    timeout_seconds = data.get("timeout", 30)

    if not url:
        return {"error": "No webhook URL configured", "status": "failed"}

    # ── SSRF guard ──
    # The callback validator requires HTTPS — too strict for general webhooks
    # that frequently target staging hosts on plain HTTP — so we run a
    # lightweight private-IP check here that allows http(s) but blocks
    # internal targets.
    try:
        from urllib.parse import urlparse
        from callback_client import _is_private_ip, _resolve_host, _BLOCKED_HOST_LITERALS

        parsed = urlparse(url)
        if parsed.scheme.lower() not in ("http", "https"):
            return {"webhook_url": url, "status": "error",
                    "error": "Webhook URL must use http(s)://"}
        host = (parsed.hostname or "").lower()
        if not host:
            return {"webhook_url": url, "status": "error",
                    "error": "Webhook URL must include a hostname"}
        if host in _BLOCKED_HOST_LITERALS:
            return {"webhook_url": url, "status": "error",
                    "error": f"Webhook host '{host}' is not allowed"}
        if parsed.username or parsed.password:
            return {"webhook_url": url, "status": "error",
                    "error": "Webhook URL must not include credentials"}
        addrs = _resolve_host(host)
        if not addrs:
            return {"webhook_url": url, "status": "error",
                    "error": f"Webhook host '{host}' could not be resolved"}
        bad = [a for a in addrs if _is_private_ip(a)]
        if bad:
            return {"webhook_url": url, "status": "error",
                    "error": f"Webhook host '{host}' resolves to a private IP: {bad[0]}"}
    except Exception as e:
        # A failure of the SSRF check itself should fail closed — never
        # silently fall through to making the request.
        logger.warning("Webhook SSRF check failed for %s: %s", url, e)
        return {"webhook_url": url, "status": "error",
                "error": "Webhook URL validation failed"}

    try:
        async with httpx.AsyncClient(timeout=timeout_seconds) as client:
            kwargs: dict = {"headers": webhook_headers}
            if method in ("POST", "PUT", "PATCH"):
                kwargs["json"] = webhook_body

            resp = await client.request(method, url, **kwargs)

            response_body = None
            try:
                response_body = resp.json()
            except (ValueError, json.JSONDecodeError):
                response_body = resp.text[:2000] if resp.text else None

            return {
                "webhook_url": url,
                "method": method,
                "status_code": resp.status_code,
                "response": response_body,
                "status": "success" if resp.is_success else "error",
            }
    except httpx.TimeoutException:
        return {"webhook_url": url, "status": "timeout", "error": f"Request timed out after {timeout_seconds}s"}
    except httpx.RequestError as e:
        return {"webhook_url": url, "status": "error", "error": str(e)}


async def _execute_delay(data: dict) -> dict:
    """Execute a delay node. Capped at 5 minutes."""
    seconds = int(data.get("seconds", 0))
    max_delay = 300
    actual_delay = min(seconds, max_delay)

    if actual_delay > 0:
        await asyncio.sleep(actual_delay)

    return {
        "delay_seconds": actual_delay,
        "requested_seconds": seconds,
        "capped": seconds > max_delay,
        "status": "completed",
    }


# ─────────────────────────────────────────────────────────────────────────────
# Integration Node Handlers
# ─────────────────────────────────────────────────────────────────────────────

async def _execute_email(data: dict, context: dict, workflow: Workflow, db: AsyncSession) -> dict:
    """Send an email via the user's connected Gmail integration, else platform SMTP."""
    import base64
    import httpx
    import smtplib
    from email.mime.text import MIMEText
    from email.mime.multipart import MIMEMultipart
    from config import SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD, SMTP_FROM

    to_addr = _substitute_variables(data.get("emailTo", ""), context)
    subject = _substitute_variables(data.get("emailSubject", ""), context)
    body = _substitute_variables(data.get("emailBody", ""), context)

    if not to_addr:
        return {"status": "error", "error": "No recipient email address configured"}

    gmail_creds = await _get_integration_credentials(workflow.user_id, "gmail", db)

    # ── Prefer user's Gmail integration ──
    if gmail_creds and gmail_creds.get("access_token"):
        msg = MIMEMultipart()
        msg["To"] = to_addr
        msg["Subject"] = subject
        # Gmail sets From from the authenticated account; a custom From requires
        # delegated send-as. Leave it out so the user's own address is used.
        msg.attach(MIMEText(body, "html" if "<" in body else "plain"))
        raw = base64.urlsafe_b64encode(msg.as_bytes()).decode("ascii")

        try:
            async with httpx.AsyncClient(timeout=30) as client:
                resp = await client.post(
                    "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
                    headers={
                        "Authorization": f"Bearer {gmail_creds['access_token']}",
                        "Content-Type": "application/json",
                    },
                    json={"raw": raw},
                )
                # Auto-refresh + retry once on 401
                if resp.status_code == 401:
                    integration = await _get_integration_record(workflow.user_id, "gmail", db)
                    from integrations_catalog import get_app
                    from routes_integrations import refresh_oauth_token
                    if integration and await refresh_oauth_token(integration, get_app("gmail"), db):
                        refreshed = await _get_integration_credentials(workflow.user_id, "gmail", db)
                        if refreshed and refreshed.get("access_token"):
                            resp = await client.post(
                                "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
                                headers={
                                    "Authorization": f"Bearer {refreshed['access_token']}",
                                    "Content-Type": "application/json",
                                },
                                json={"raw": raw},
                            )
                if resp.is_success:
                    return {"status": "sent", "to": to_addr, "subject": subject, "via": "gmail", "id": resp.json().get("id")}
                return {"status": "error", "error": f"Gmail API error {resp.status_code}: {resp.text[:300]}"}
        except Exception as e:
            return {"status": "error", "error": f"Gmail API call failed: {str(e)}"}

    # ── Fall back to platform SMTP ──
    if not SMTP_HOST:
        return {"status": "error", "error": "No email service configured. Connect Gmail in Connections or configure SMTP."}

    try:
        msg = MIMEMultipart()
        msg["From"] = SMTP_FROM or SMTP_USER or "noreply@stryda.ai"
        msg["To"] = to_addr
        msg["Subject"] = subject
        msg.attach(MIMEText(body, "html" if "<" in body else "plain"))

        def _send():
            with smtplib.SMTP(SMTP_HOST, int(SMTP_PORT or 587), timeout=30) as server:
                server.starttls()
                if SMTP_USER and SMTP_PASSWORD:
                    server.login(SMTP_USER, SMTP_PASSWORD)
                server.send_message(msg)

        await asyncio.get_running_loop().run_in_executor(None, _send)

        return {"status": "sent", "to": to_addr, "subject": subject, "via": "smtp"}
    except Exception as e:
        return {"status": "error", "error": f"Email send failed: {str(e)}"}


async def _execute_slack(data: dict, context: dict, workflow: Workflow, db: AsyncSession) -> dict:
    """Send a Slack message using connected integration or webhook."""
    import httpx

    channel = _substitute_variables(data.get("slackChannel", "#general"), context)
    message = _substitute_variables(data.get("slackMessage", ""), context)

    if not message:
        return {"status": "error", "error": "No Slack message configured"}

    # Try connected Slack integration
    creds = await _get_integration_credentials(workflow.user_id, "slack", db)

    if creds and creds.get("access_token"):
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                resp = await client.post(
                    "https://slack.com/api/chat.postMessage",
                    headers={"Authorization": f"Bearer {creds['access_token']}"},
                    json={"channel": channel, "text": message},
                )
                result = resp.json()
                if result.get("ok"):
                    return {"status": "sent", "channel": channel, "ts": result.get("ts")}
                return {"status": "error", "error": result.get("error", "Slack API error")}
        except Exception as e:
            return {"status": "error", "error": f"Slack API call failed: {str(e)}"}

    # Fall back to platform Slack webhook
    from config import SLACK_WEBHOOK_URL
    if SLACK_WEBHOOK_URL:
        try:
            async with httpx.AsyncClient(timeout=15) as client:
                resp = await client.post(SLACK_WEBHOOK_URL, json={"text": f"*#{channel}*: {message}"})
                return {"status": "sent" if resp.is_success else "error", "channel": channel}
        except Exception as e:
            return {"status": "error", "error": str(e)}

    return {"status": "error", "error": "No Slack connection configured. Connect Slack in Connections page."}


async def _execute_discord(data: dict, context: dict, workflow: Workflow, db: AsyncSession) -> dict:
    """Send a Discord message via webhook."""
    import httpx

    webhook_url = _substitute_variables(data.get("discordWebhookUrl", ""), context)
    message = _substitute_variables(data.get("discordMessage", ""), context)

    if not webhook_url:
        creds = await _get_integration_credentials(workflow.user_id, "discord", db)
        if creds:
            webhook_url = creds.get("metadata", {}).get("webhook_url", "")

    if not webhook_url:
        return {"status": "error", "error": "No Discord webhook URL configured"}

    try:
        async with httpx.AsyncClient(timeout=15) as client:
            resp = await client.post(webhook_url, json={"content": message})
            return {"status": "sent" if resp.is_success else "error", "status_code": resp.status_code}
    except Exception as e:
        return {"status": "error", "error": str(e)}


def _coerce_sheet_values(raw) -> list[list]:
    """Normalize user-supplied row data into Google Sheets' 2D ``values`` shape.

    Accepts:
      - str  → split comma-separated into a single row, or parse JSON if it starts with [
      - dict → one row in the order of dict.values()
      - list[scalar] → one row
      - list[list] → used as-is
    """
    import json
    if raw is None or raw == "":
        return []
    if isinstance(raw, str):
        s = raw.strip()
        if s.startswith("["):
            try:
                parsed = json.loads(s)
                return _coerce_sheet_values(parsed)
            except json.JSONDecodeError:
                pass
        return [[cell.strip() for cell in s.split(",")]]
    if isinstance(raw, dict):
        return [list(raw.values())]
    if isinstance(raw, list):
        if not raw:
            return []
        if all(isinstance(row, list) for row in raw):
            return raw
        return [list(raw)]
    return [[str(raw)]]


async def _execute_google_sheets(data: dict, context: dict, workflow: Workflow, db: AsyncSession) -> dict:
    """Execute a Google Sheets operation using the connected Google Sheets
    integration. Supports read_rows / append_row / update_row / clear with
    auto token-refresh on 401."""
    import httpx

    sheet_id = _substitute_variables(data.get("sheetId", ""), context)
    action = data.get("sheetAction", "append_row")
    range_str = _substitute_variables(data.get("sheetRange", "Sheet1!A:Z"), context)
    # Values can come from the node config (sheetValues) or be piped in via
    # context["data"]. Node config wins if provided.
    raw_values = data.get("sheetValues", "")
    if isinstance(raw_values, str):
        raw_values = _substitute_variables(raw_values, context)
    if not raw_values:
        raw_values = context.get("data", context)
    values = _coerce_sheet_values(raw_values)

    # OAuth provider is registered as "google_sheets" in the catalog. Older
    # workflows may reference "sheets" — check both so both work.
    creds = await _get_integration_credentials(workflow.user_id, "google_sheets", db)
    provider_used = "google_sheets"
    if not creds or not creds.get("access_token"):
        creds = await _get_integration_credentials(workflow.user_id, "sheets", db)
        provider_used = "sheets"
    if not creds or not creds.get("access_token"):
        return {"status": "error", "error": "Google Sheets not connected. Connect it in the Connections page."}

    if not sheet_id:
        return {"status": "error", "error": "Spreadsheet ID is required. Paste the ID from the sheet's URL."}
    if not range_str:
        return {"status": "error", "error": "Range is required (e.g. Sheet1!A1:D10)."}

    needs_values = action in ("append_row", "append", "update_row", "update")
    # Treat [] or [[]] (e.g. from an empty context) as "no values supplied" so
    # we don't silently POST empty rows to the user's sheet.
    no_values = not values or all(not row for row in values)
    if needs_values and no_values:
        return {"status": "error", "error": f"Action '{action}' needs values. Fill the Values field or pipe data into the node."}

    base_url = f"https://sheets.googleapis.com/v4/spreadsheets/{sheet_id}"

    def _auth_headers(token: str) -> dict:
        return {"Authorization": f"Bearer {token}", "Content-Type": "application/json"}

    async def _do_request(client: "httpx.AsyncClient", token: str):
        headers = _auth_headers(token)
        if action in ("read", "read_rows"):
            return await client.get(f"{base_url}/values/{range_str}", headers=headers)
        if action in ("append_row", "append"):
            return await client.post(
                f"{base_url}/values/{range_str}:append",
                headers=headers,
                params={"valueInputOption": "USER_ENTERED"},
                json={"values": values},
            )
        if action in ("update_row", "update"):
            return await client.put(
                f"{base_url}/values/{range_str}",
                headers=headers,
                params={"valueInputOption": "USER_ENTERED"},
                json={"values": values},
            )
        if action == "clear":
            return await client.post(
                f"{base_url}/values/{range_str}:clear",
                headers=headers,
                json={},
            )
        return None

    try:
        async with httpx.AsyncClient(timeout=30) as client:
            resp = await _do_request(client, creds["access_token"])
            if resp is None:
                return {"status": "error", "error": f"Unknown sheets action: {action}"}

            if resp.status_code == 401:
                integration = await _get_integration_record(workflow.user_id, provider_used, db)
                from integrations_catalog import get_app
                from routes_integrations import refresh_oauth_token
                app_def = get_app(provider_used) or get_app("google_sheets")
                if integration and app_def and await refresh_oauth_token(integration, app_def, db):
                    refreshed = await _get_integration_credentials(workflow.user_id, provider_used, db)
                    if refreshed and refreshed.get("access_token"):
                        resp = await _do_request(client, refreshed["access_token"])

            if resp is None or not resp.is_success:
                body = resp.text if resp is not None else "no response"
                return {"status": "error", "error": f"Sheets API error {resp.status_code if resp else '??'}: {body[:300]}"}

            body = resp.json() if resp.text else {}
            if action in ("read", "read_rows"):
                return {"status": "success", "action": action, "data": body.get("values", [])}
            if action in ("append_row", "append"):
                return {"status": "success", "action": action, "updates": body.get("updates", {})}
            if action in ("update_row", "update"):
                return {"status": "success", "action": action, "updated_cells": body.get("updatedCells", 0)}
            if action == "clear":
                return {"status": "success", "action": "clear", "cleared_range": body.get("clearedRange", range_str)}
            return {"status": "success", "action": action}
    except Exception as e:
        return {"status": "error", "error": str(e)}


# ─────────────────────────────────────────────────────────────────────────────
# Logic Node Handlers
# ─────────────────────────────────────────────────────────────────────────────

def _execute_code(data: dict, context: dict) -> dict:
    """Execute a code node in a sandboxed environment.

    Only supports Python expressions/simple scripts for safety.
    JavaScript execution would require a subprocess with Node.js.
    """
    code_body = data.get("codeBody", "")
    language = data.get("codeLanguage", "python")

    if not code_body.strip():
        return {"status": "error", "error": "No code provided"}

    if language not in ("python", "javascript"):
        return {"status": "error", "error": f"Language '{language}' not supported. Use Python or JavaScript."}

    if language == "python":
        return _execute_python_code(code_body, context)
    else:
        return _execute_javascript_code(code_body, context)


def _execute_python_code(code_body: str, context: dict) -> dict:
    """Execute Python code in a sandboxed environment with limited builtins."""
    safe_builtins = {
        "len": len, "str": str, "int": int, "float": float, "bool": bool,
        "list": list, "dict": dict, "tuple": tuple, "set": set,
        "range": range, "enumerate": enumerate, "zip": zip,
        "min": min, "max": max, "sum": sum, "sorted": sorted,
        "abs": abs, "round": round, "isinstance": isinstance,
        "True": True, "False": False, "None": None,
        "print": lambda *args: None,  # no-op print
    }

    local_vars: dict = {"context": dict(context), "data": dict(context), "result": None}

    try:
        exec(code_body, {"__builtins__": safe_builtins}, local_vars)
        return {
            "status": "completed",
            "result": local_vars.get("result"),
            "output": {k: v for k, v in local_vars.items()
                       if k not in ("context", "data", "__builtins__") and not k.startswith("_")},
        }
    except Exception as e:
        return {"status": "error", "error": f"Code execution failed: {type(e).__name__}: {str(e)}"}


def _execute_javascript_code(code_body: str, context: dict) -> dict:
    """Execute JavaScript code via Node.js subprocess."""
    import subprocess
    import tempfile
    import os

    # Wrap the user code so it has access to context/data and outputs result as JSON
    wrapper = f"""
const context = {json.dumps(context)};
const data = context;
let result = null;

{code_body}

// Output the result as JSON so Python can parse it
const __output = {{}};
for (const [k, v] of Object.entries({{result}})) {{
    __output[k] = v;
}}
process.stdout.write(JSON.stringify(__output));
"""

    try:
        with tempfile.NamedTemporaryFile(mode="w", suffix=".js", delete=False) as f:
            f.write(wrapper)
            tmp_path = f.name

        proc = subprocess.run(
            ["node", tmp_path],
            capture_output=True,
            text=True,
            timeout=10,
        )

        os.unlink(tmp_path)

        if proc.returncode != 0:
            error_msg = proc.stderr.strip() or "Unknown JavaScript error"
            return {"status": "error", "error": f"JS execution failed: {error_msg}"}

        stdout = proc.stdout.strip()
        try:
            output = json.loads(stdout) if stdout else {}
        except json.JSONDecodeError:
            output = {"raw_output": stdout}

        return {
            "status": "completed",
            "result": output.get("result"),
            "output": output,
        }
    except FileNotFoundError:
        return {"status": "error", "error": "Node.js is not installed or not in PATH. Install Node.js to run JavaScript code."}
    except subprocess.TimeoutExpired:
        return {"status": "error", "error": "JavaScript execution timed out (10s limit)."}
    except Exception as e:
        return {"status": "error", "error": f"JS execution failed: {type(e).__name__}: {str(e)}"}


#: Maximum number of items a loop node will materialise into a result list.
#: A workflow that pipes an attacker-controlled array (e.g. webhook payload)
#: into a loop could otherwise allocate unbounded memory; capping forces the
#: workflow author to chunk legitimate large jobs through pagination instead.
LOOP_NODE_MAX_ITEMS = 1000


def _execute_loop(data: dict, context: dict) -> dict:
    """Iterate over an array from context and collect results.

    Capped at :data:`LOOP_NODE_MAX_ITEMS` items to prevent runaway memory
    allocation when an upstream node hands in an oversized array.
    """
    source = data.get("loopSource", "")
    variable_name = data.get("loopVariable", "item")

    items = _resolve_field(context, source) if source else None
    if items is None:
        return {"status": "completed", "items_processed": 0, "results": []}

    # Try to parse as JSON array if it's a string
    if isinstance(items, str):
        try:
            items = json.loads(items)
        except (ValueError, json.JSONDecodeError):
            items = items.split(",")

    if not isinstance(items, (list, tuple)):
        items = [items]

    truncated = False
    if len(items) > LOOP_NODE_MAX_ITEMS:
        items = list(items)[:LOOP_NODE_MAX_ITEMS]
        truncated = True

    results = []
    for i, item in enumerate(items):
        results.append({
            "index": i,
            variable_name: item,
            "item": item,
        })

    out = {
        "status": "completed",
        "items_processed": len(results),
        "results": results,
        "items": items,
    }
    if truncated:
        out["truncated"] = True
        out["max_items"] = LOOP_NODE_MAX_ITEMS
    return out


def _execute_filter(data: dict, context: dict) -> dict:
    """Filter items from context based on a condition."""
    field = data.get("filterField", "")
    op = data.get("filterOp", "equals")
    value = data.get("filterValue", "")

    items = _resolve_field(context, field)
    if items is None:
        return {"status": "completed", "filtered": [], "count": 0}

    if isinstance(items, str):
        try:
            items = json.loads(items)
        except (ValueError, json.JSONDecodeError):
            items = [items]

    if not isinstance(items, list):
        items = [items]

    filtered = []
    for item in items:
        item_str = str(item) if not isinstance(item, str) else item
        if _check_condition(item_str, op, value):
            filtered.append(item)

    return {"status": "completed", "filtered": filtered, "count": len(filtered), "original_count": len(items)}


def _execute_switch(data: dict, context: dict) -> dict:
    """Route execution based on a field value matching cases."""
    field = data.get("switchField", "")
    cases = data.get("switchCases", [])

    actual_value = _resolve_field(context, field)
    actual_str = str(actual_value) if actual_value is not None else ""

    matched_case = None
    for case in (cases if isinstance(cases, list) else []):
        case_val = case.get("value", "") if isinstance(case, dict) else str(case)
        if actual_str == case_val:
            matched_case = case
            break

    return {
        "status": "completed",
        "matched": matched_case is not None,
        "matched_case": matched_case,
        "actual_value": actual_str,
        "branch": matched_case.get("label", actual_str) if isinstance(matched_case, dict) else actual_str,
    }


def _execute_merge(data: dict, context: dict) -> dict:
    """Merge data from multiple upstream nodes."""
    strategy = data.get("mergeStrategy", "combine")

    if strategy == "combine":
        merged = {}
        for key, val in context.items():
            if isinstance(val, dict):
                merged.update(val)
            else:
                merged[key] = val
        return {"status": "completed", "merged": merged}

    elif strategy == "append":
        items = []
        for val in context.values():
            if isinstance(val, list):
                items.extend(val)
            elif isinstance(val, dict):
                items.append(val)
        return {"status": "completed", "merged": items}

    elif strategy == "zip":
        arrays = [v for v in context.values() if isinstance(v, list)]
        if len(arrays) >= 2:
            zipped = [dict(enumerate(row)) for row in zip(*arrays)]
            return {"status": "completed", "merged": zipped}
        return {"status": "completed", "merged": arrays[0] if arrays else []}

    return {"status": "completed", "merged": context}


def _execute_split(data: dict, context: dict) -> dict:
    """Split an array into individual items for parallel-like processing."""
    source = data.get("splitSource", "")
    items = _resolve_field(context, source) if source else None

    if items and isinstance(items, str):
        try:
            items = json.loads(items)
        except (ValueError, json.JSONDecodeError):
            items = items.split(",")

    if not isinstance(items, list):
        items = [items] if items else []

    return {"status": "completed", "items": items, "count": len(items)}


def _execute_set_variable(data: dict, context: dict) -> dict:
    """Set a named variable in the execution context."""
    name = data.get("variableName", "variable")
    value = _substitute_variables(data.get("variableValue", ""), context)

    # Try to parse JSON values
    try:
        parsed = json.loads(value)
        return {"status": "completed", name: parsed, "variable_name": name, "variable_value": parsed}
    except (ValueError, json.JSONDecodeError):
        return {"status": "completed", name: value, "variable_name": name, "variable_value": value}


def _execute_json_parse(data: dict, context: dict) -> dict:
    """Parse a JSON string from context."""
    source = data.get("jsonSource", "")
    raw = _resolve_field(context, source) if source else None

    if raw is None:
        return {"status": "error", "error": "No JSON source configured"}

    try:
        parsed = json.loads(raw) if isinstance(raw, str) else raw
        return {"status": "completed", "parsed": parsed}
    except (ValueError, json.JSONDecodeError) as e:
        return {"status": "error", "error": f"JSON parse failed: {str(e)}"}


def _execute_text_template(data: dict, context: dict) -> dict:
    """Render a text template with variable substitution."""
    template = data.get("template", "")
    rendered = _substitute_variables(template, context)
    return {"status": "completed", "text": rendered}


def _execute_math(data: dict, context: dict) -> dict:
    """Execute a math expression.

    Hardened against:
    * length blow-ups (cap 200 chars)
    * exponentiation (``**`` is a CPU bomb: ``9**9**9`` melts the worker
      while still matching the digits-and-operators regex)
    """
    expression = _substitute_variables(data.get("expression", "0"), context)

    # Safe math evaluation
    import re
    if len(expression) > 200:
        return {"status": "error", "error": "Math expression too long (>200 chars)"}
    if not re.match(r'^[\d\s\+\-\*/\.\(\)%]+$', expression):
        return {"status": "error", "error": "Invalid math expression — only numbers and operators allowed"}
    # Reject the Python power operator outright. Same goes for ``//`` floor-div
    # and ``%%`` which are unlikely to be intentional in user-supplied math but
    # would still match the regex.
    if "**" in expression or "//" in expression:
        return {"status": "error", "error": "Math expression cannot use '**' or '//'"}

    try:
        result = eval(expression, {"__builtins__": {}}, {})  # noqa: S307 — sandboxed
        return {"status": "completed", "result": result, "expression": expression}
    except Exception as e:
        return {"status": "error", "error": f"Math eval failed: {str(e)}"}


def _execute_logger(data: dict, context: dict) -> dict:
    """Log data — captures context for debugging."""
    message = _substitute_variables(data.get("logMessage", ""), context)
    level = data.get("logLevel", "info")

    log_entry = {
        "status": "logged",
        "level": level,
        "message": message,
        "context_snapshot": _serialize_context(context),
    }
    getattr(logger, level, logger.info)(f"[WorkflowLogger] {message}")
    return log_entry


async def _execute_database(data: dict, context: dict) -> dict:
    """Execute a database query (read-only for safety)."""
    operation = data.get("dbOperation", "select")
    query_str = _substitute_variables(data.get("dbQuery", ""), context)

    if not query_str:
        return {"status": "error", "error": "No database query configured"}

    # For safety, only allow SELECT queries in user-provided SQL
    if operation == "select" or query_str.strip().upper().startswith("SELECT"):
        return {
            "status": "error",
            "error": "Direct database queries require a database connection node. "
                     "Use an HTTP Request node to call your database API instead.",
        }

    return {"status": "error", "error": "Database operations require an external database API. Use HTTP Request node."}


def _execute_csv_parse(data: dict, context: dict) -> dict:
    """Parse CSV data from context."""
    import csv
    import io

    source = data.get("csvSource", "")
    raw = _resolve_field(context, source) if source else None

    if not raw or not isinstance(raw, str):
        return {"status": "error", "error": "No CSV data found"}

    try:
        reader = csv.DictReader(io.StringIO(raw))
        rows = list(reader)
        return {"status": "completed", "rows": rows, "count": len(rows), "columns": list(rows[0].keys()) if rows else []}
    except Exception as e:
        return {"status": "error", "error": f"CSV parse failed: {str(e)}"}


def _execute_formatter(data: dict, context: dict) -> dict:
    """Formatter node — text, number, and date transformations (like Zapier Formatter)."""
    operation = data.get("formatterOperation", "uppercase")
    input_value = data.get("formatterInput", "")
    input_value = _substitute_variables(input_value, context) if input_value else ""

    # Also try resolving from context if it references a field
    if not input_value:
        for nid, res in context.items():
            if isinstance(res, dict) and "text" in res:
                input_value = res["text"]
                break

    ops = {
        "uppercase": lambda v: v.upper(),
        "lowercase": lambda v: v.lower(),
        "capitalize": lambda v: v.title(),
        "trim": lambda v: v.strip(),
        "trim_whitespace": lambda v: " ".join(v.split()),
        "length": lambda v: str(len(v)),
        "word_count": lambda v: str(len(v.split())),
        "reverse": lambda v: v[::-1],
        "replace": lambda v: v.replace(data.get("findText", ""), data.get("replaceText", "")),
        "split": lambda v: v.split(data.get("splitDelimiter", ",")),
        "extract_email": lambda v: __import__("re").findall(r"[\w.+-]+@[\w-]+\.[\w.]+", v),
        "extract_url": lambda v: __import__("re").findall(r"https?://\S+", v),
        "extract_numbers": lambda v: __import__("re").findall(r"-?\d+\.?\d*", v),
        "truncate": lambda v: v[:int(data.get("truncateLength", 100))],
        "prepend": lambda v: data.get("prependText", "") + v,
        "append": lambda v: v + data.get("appendText", ""),
        "md5": lambda v: __import__("hashlib").md5(v.encode()).hexdigest(),
        "base64_encode": lambda v: __import__("base64").b64encode(v.encode()).decode(),
        "base64_decode": lambda v: __import__("base64").b64decode(v.encode()).decode(),
        "url_encode": lambda v: __import__("urllib.parse", fromlist=["quote"]).quote(v),
        "strip_html": lambda v: __import__("re").sub(r"<[^>]+>", "", v),
        "line_count": lambda v: str(v.count("\n") + 1),
        "default": lambda v: v if v.strip() else data.get("defaultValue", ""),
        "number_format": lambda v: f"{float(v):,.{int(data.get('decimalPlaces', 2))}f}",
        "currency": lambda v: f"${float(v):,.2f}",
        "to_int": lambda v: str(int(float(v))),
        "to_float": lambda v: str(float(v)),
        "date_format": lambda v: __import__("datetime").datetime.fromisoformat(v).strftime(data.get("dateFormat", "%Y-%m-%d")),
        "date_now": lambda v: __import__("datetime").datetime.now().isoformat(),
    }

    try:
        fn = ops.get(operation)
        if not fn:
            return {"status": "error", "error": f"Unknown formatter operation: {operation}"}
        result = fn(input_value)
        return {"text": str(result) if not isinstance(result, (list, dict)) else result, "operation": operation, "input": input_value[:200]}
    except Exception as e:
        return {"status": "error", "error": f"Formatter failed: {str(e)}", "operation": operation}


def _execute_lookup_table(data: dict, context: dict) -> dict:
    """Lookup table — map input values to output values."""
    input_value = data.get("lookupInput", "")
    input_value = _substitute_variables(input_value, context) if input_value else ""

    # Table is a list of {key, value} pairs
    table = data.get("lookupTable", [])
    default = data.get("lookupDefault", "")

    if isinstance(table, list):
        for entry in table:
            if isinstance(entry, dict) and str(entry.get("key", "")).strip().lower() == input_value.strip().lower():
                return {"text": entry.get("value", ""), "matched": True, "input": input_value}

    return {"text": default, "matched": False, "input": input_value}


# Hard cap on sub-workflow recursion. A workflow that ends up calling itself
# (directly or via A→B→A) would otherwise infinite-loop until the worker dies
# or the database fills with WorkflowRun rows. We track depth + the visited
# workflow IDs through the sub-run's ``input_data`` envelope so the chain is
# observable and the limit survives across the recursive ``execute_workflow``
# call below.
SUB_WORKFLOW_MAX_DEPTH = 5
_SUB_WF_META_KEY = "__stryda_sub_workflow_meta__"


def _sub_workflow_meta(context: dict) -> dict:
    """Pull the recursion-tracking envelope out of an execution context.

    Returns a fresh dict (depth=0, visited=[]) when the parent didn't carry
    one — i.e. this is the top-level invocation."""
    raw = context.get(_SUB_WF_META_KEY) if isinstance(context, dict) else None
    if not isinstance(raw, dict):
        return {"depth": 0, "visited": []}
    depth = int(raw.get("depth") or 0)
    visited = list(raw.get("visited") or [])
    return {"depth": depth, "visited": visited}


async def _execute_sub_workflow(data: dict, context: dict, workflow: "Workflow", db: "AsyncSession") -> dict:
    """Execute another workflow as a sub-workflow.

    Guarded against infinite recursion and self-reference. The depth counter
    and visited-set ride along on the sub-run's ``input_data`` so the limit
    is enforced across the recursive ``execute_workflow`` call.
    """
    from models import Workflow as WfModel, WorkflowRun
    from sqlalchemy import select

    target_id = data.get("subWorkflowId", "")
    if not target_id:
        return {"status": "error", "error": "No sub-workflow ID specified"}

    # ── Recursion / cycle guard ──
    meta = _sub_workflow_meta(context)
    if meta["depth"] >= SUB_WORKFLOW_MAX_DEPTH:
        return {
            "status": "error",
            "error": (
                f"Sub-workflow depth limit reached ({SUB_WORKFLOW_MAX_DEPTH}). "
                "Refusing to recurse further."
            ),
            "sub_workflow_id": target_id,
        }
    if target_id == workflow.id or target_id in meta["visited"]:
        return {
            "status": "error",
            "error": f"Sub-workflow cycle detected: '{target_id}' is already on the call stack.",
            "sub_workflow_id": target_id,
            "call_chain": meta["visited"] + [workflow.id],
        }

    # Find the target workflow (must belong to same user — tenant scoping).
    result = await db.execute(
        select(WfModel).where(WfModel.id == target_id, WfModel.user_id == workflow.user_id)
    )
    target_wf = result.scalar_one_or_none()
    if not target_wf:
        return {"status": "error", "error": f"Sub-workflow '{target_id}' not found"}

    # Build the input_data envelope so the child run inherits the recursion
    # state. Strip our internal marker out of ``context`` before forwarding so
    # user-visible variables are unchanged.
    child_context = {k: v for k, v in context.items() if k != _SUB_WF_META_KEY}
    child_input = dict(child_context)
    child_input[_SUB_WF_META_KEY] = {
        "depth": meta["depth"] + 1,
        "visited": meta["visited"] + [workflow.id],
    }

    sub_run = WorkflowRun(
        workflow_id=target_wf.id,
        status="running",
        input_data=child_input,
        node_results={},
        triggered_by="sub_workflow",
    )
    db.add(sub_run)
    await db.commit()
    await db.refresh(sub_run)

    # Execute the sub-workflow
    await execute_workflow(sub_run.id, db)
    await db.refresh(sub_run)

    return {
        "status": sub_run.status,
        "sub_workflow_name": target_wf.name,
        "sub_run_id": sub_run.id,
        "output": sub_run.output_data,
        "cost": sub_run.total_cost,
        "depth": meta["depth"] + 1,
    }


def _check_condition(actual: str, op: str, expected: str) -> bool:
    """Helper to check a single condition."""
    if op == "equals":
        return actual == expected
    elif op == "not_equals":
        return actual != expected
    elif op == "contains":
        return expected.lower() in actual.lower()
    elif op == "not_contains":
        return expected.lower() not in actual.lower()
    elif op == "greater_than":
        try:
            return float(actual) > float(expected)
        except (ValueError, TypeError):
            return False
    elif op == "less_than":
        try:
            return float(actual) < float(expected)
        except (ValueError, TypeError):
            return False
    elif op == "is_empty":
        return not actual.strip()
    elif op == "is_not_empty":
        return bool(actual.strip())
    elif op == "regex":
        import re
        try:
            return bool(re.search(expected, actual))
        except re.error:
            return False
    return True


# ─────────────────────────────────────────────────────────────────────────────
# BYOK (Bring Your Own Key)
# ─────────────────────────────────────────────────────────────────────────────

async def _get_user_provider_key(user_id: str, model: str, db: AsyncSession) -> str | None:
    """Look up the user's own API key for the given model's provider."""
    from models import UserProviderKey
    from encryption import decrypt_value

    if model.startswith("claude") or model.startswith("anthropic"):
        provider = "anthropic"
    elif model.startswith("gpt") or model.startswith("o3") or model.startswith("o4"):
        provider = "openai"
    elif model.startswith("gemini"):
        provider = "google"
    else:
        return None

    result = await db.execute(
        select(UserProviderKey).where(
            UserProviderKey.user_id == user_id,
            UserProviderKey.provider == provider,
            UserProviderKey.is_valid == True,
        )
    )
    key_record = result.scalar_one_or_none()
    if not key_record:
        return None

    try:
        return decrypt_value(key_record.encrypted_key)
    except Exception:
        logger.warning(f"Failed to decrypt {provider} key for user {user_id}")
        return None


# ─────────────────────────────────────────────────────────────────────────────
# Graph Utilities
# ─────────────────────────────────────────────────────────────────────────────

def _topological_sort(nodes: list[dict], edges: list[dict]) -> list[dict]:
    """Topological sort via Kahn's algorithm. Falls back to node list order."""
    if not edges:
        return nodes

    node_map = {n["id"]: n for n in nodes}
    in_degree = {n["id"]: 0 for n in nodes}
    adjacency: dict[str, list[str]] = {n["id"]: [] for n in nodes}

    for edge in edges:
        src = edge.get("source", "")
        tgt = edge.get("target", "")
        if src in adjacency and tgt in in_degree:
            adjacency[src].append(tgt)
            in_degree[tgt] += 1

    queue = [nid for nid, deg in in_degree.items() if deg == 0]
    result = []

    while queue:
        nid = queue.pop(0)
        if nid in node_map:
            result.append(node_map[nid])
        for neighbor in adjacency.get(nid, []):
            in_degree[neighbor] -= 1
            if in_degree[neighbor] == 0:
                queue.append(neighbor)

    # Add any remaining nodes (cycles or disconnected)
    seen = {n["id"] for n in result}
    for n in nodes:
        if n["id"] not in seen:
            result.append(n)

    return result


def _build_adjacency(edges: list[dict]) -> dict[str, list[str]]:
    """Build adjacency list from edges."""
    adj: dict[str, list[str]] = {}
    for edge in edges:
        src = edge.get("source", "")
        tgt = edge.get("target", "")
        adj.setdefault(src, []).append(tgt)
    return adj


def _resolve_field(context: dict, field_path: str) -> str | None:
    """Resolve a dot-notation field path from context.

    Examples:
        "ai-1.text" -> context["ai-1"]["text"]
        "trigger-1.input.amount" -> context["trigger-1"]["input"]["amount"]
    """
    if not field_path:
        return None

    parts = field_path.split(".")
    current: dict | str | None = context

    for part in parts:
        if isinstance(current, dict):
            current = current.get(part)
        else:
            return str(current) if current is not None else None

    return str(current) if current is not None else None


def _serialize_context(context: dict) -> dict:
    """Ensure context is JSON-serializable (handles datetime, etc.)."""
    return json.loads(json.dumps(context, default=str))


# ─────────────────────────────────────────────────────────────────────────────
# Notifications
# ─────────────────────────────────────────────────────────────────────────────

async def _notify_approval_needed(run: WorkflowRun, approval: Approval, db: AsyncSession):
    """Send notification when an approval is needed."""
    try:
        from models import Workflow
        wf_result = await db.execute(select(Workflow).where(Workflow.id == run.workflow_id))
        workflow = wf_result.scalar_one_or_none()
        if not workflow:
            return

        from notifications import create_notification
        reason = "Budget exceeded" if approval.reason == "budget_exceeded" else "Approval required"
        node_label = approval.context_data.get("node_label", "Unknown")

        await create_notification(
            db=db,
            user_id=workflow.user_id,
            type="approval_required",
            title=f"{reason}: {node_label}",
            body=f"Workflow '{workflow.name}' is paused at '{node_label}'. Review and approve or reject to continue.",
            link=f"/approvals",
            metadata={
                "approval_id": approval.id,
                "run_id": run.id,
                "workflow_id": workflow.id,
                "reason": approval.reason,
            },
        )
    except Exception as e:
        logger.warning(f"Failed to send approval notification: {e}")


async def _notify_run_event(workflow: Workflow, run: WorkflowRun, event: str, db: AsyncSession):
    """Send notification for run events (completed, failed)."""
    try:
        from notifications import create_notification
        titles = {
            "run_completed": f"Workflow '{workflow.name}' completed",
            "run_failed": f"Workflow '{workflow.name}' failed",
        }
        await create_notification(
            db=db,
            user_id=workflow.user_id,
            type=event,
            title=titles.get(event, f"Workflow event: {event}"),
            body=f"Run cost: ${run.total_cost:.4f}. Tokens: {run.total_input_tokens + run.total_output_tokens}",
            link=f"/workflows/{workflow.id}",
            metadata={"run_id": run.id, "workflow_id": workflow.id},
        )
    except Exception as e:
        logger.warning(f"Failed to send run notification: {e}")


async def _fail_run(run: WorkflowRun, db: AsyncSession, error: str):
    """Mark a run as failed."""
    run.status = "failed"
    run.output_data = {"error": error}
    run.completed_at = datetime.now(timezone.utc)
    await db.commit()


# ─────────────────────────────────────────────────────────────────────────────
# Approval Timeout / Expiry
# ─────────────────────────────────────────────────────────────────────────────

async def check_expired_approvals(db: AsyncSession):
    """Background job: apply timeout actions to expired approvals.

    Idempotent: each approval is claimed via a conditional UPDATE before any
    side effects (resume/cancel) fire. If two loop ticks race, only one wins
    the UPDATE and dispatches; the other sees ``rowcount == 0`` and skips.
    """
    from sqlalchemy import update

    now = datetime.now(timezone.utc)

    result = await db.execute(
        select(Approval).where(
            Approval.status == "pending",
            Approval.timeout_minutes > 0,
        )
    )
    pending = result.scalars().all()

    for approval in pending:
        created = (
            approval.created_at.replace(tzinfo=timezone.utc)
            if approval.created_at.tzinfo is None
            else approval.created_at
        )
        expiry = created + timedelta(minutes=approval.timeout_minutes)
        if now < expiry:
            continue

        action = approval.timeout_action or "reject"
        target_status = {
            "approve": "approved",
            "skip": "approved",
            "reject": "rejected",
        }.get(action, "rejected")
        decided_by = "system:timeout_skip" if action == "skip" else "system:timeout"

        # Atomic claim — only the first writer wins.
        claim = await db.execute(
            update(Approval)
            .where(Approval.id == approval.id, Approval.status == "pending")
            .values(status=target_status, decided_by=decided_by, decided_at=now)
        )
        if (claim.rowcount or 0) == 0:
            continue  # another tick (or a user) already handled this one
        await db.commit()

        logger.info(
            "Approval %s expired — action=%s new_status=%s",
            approval.id, action, target_status,
        )

        if action == "reject":
            run_result = await db.execute(
                select(WorkflowRun).where(WorkflowRun.id == approval.run_id)
            )
            run = run_result.scalar_one_or_none()
            if run and run.status in ("paused_hitl", "paused_budget"):
                run.status = "cancelled"
                run.output_data = {
                    "message": f"Approval timed out at node {approval.node_id}"
                }
                run.completed_at = now
                await db.commit()
        else:
            asyncio.create_task(_resume_after_timeout(approval.run_id))


async def _resume_after_timeout(run_id: str):
    """Resume a workflow run after a timeout auto-approval."""
    from database import async_session
    async with async_session() as db:
        await execute_workflow(run_id, db)
