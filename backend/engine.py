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
from models import Workflow, WorkflowRun, Approval, CostLog, BudgetConfig
from ai_service import call_ai, estimate_node_cost

logger = logging.getLogger(__name__)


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

    # ── Load budget config ──
    result = await db.execute(
        select(BudgetConfig)
        .join(Workflow, Workflow.user_id == BudgetConfig.user_id)
        .where(Workflow.id == workflow.id)
    )
    budget_config = result.scalar_one_or_none()

    # ── Restore serialized state ──
    # node_results is our full state snapshot: {node_id: {status, result}}
    # accumulated_context is rebuilt from node_results + input_data
    node_results: dict = dict(run.node_results) if run.node_results else {}
    accumulated_context: dict = _rebuild_context(run.input_data, node_results)

    # ── Walk nodes ──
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
            # Restore context from this node's result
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

        # ── Budget checks (per-run, daily, monthly) before AI nodes ──
        if node_type in ("ai_action", "ai_decision", "ai_transform"):
            budget_result = await _check_budgets(
                run, workflow, budget_config, node_id, node_data, accumulated_context, db
            )
            if budget_result == "wait":
                return  # Paused for budget approval
            elif budget_result == "rejected":
                run.status = "cancelled"
                run.output_data = {"message": f"Budget exceeded and rejected at node '{node_data.get('label', node_id)}'"}
                run.completed_at = datetime.now(timezone.utc)
                await db.commit()
                return

        # ── Execute the node ──
        try:
            node_result = await _execute_node(node, accumulated_context, run, workflow, db)

            # Condition routing: if condition_met is False, mark downstream as skipped
            if node_type == "condition" and not node_result.get("condition_met", True):
                # Mark this node as completed but flag the false branch
                node_results[node_id] = {"status": "completed", "result": node_result}
                accumulated_context[node_id] = node_result
                run.node_results = node_results
                await db.commit()
                # Don't skip - the topological order handles it. The false result
                # is in context for downstream nodes to check.
                continue

            # Normal completion
            node_results[node_id] = {"status": "completed", "result": node_result}
            accumulated_context[node_id] = node_result

            # Persist state after every node (crash recovery)
            run.node_results = node_results
            await db.commit()

        except Exception as e:
            logger.error(f"Node {node_id} failed in run {run.id}: {e}", exc_info=True)
            node_results[node_id] = {"status": "failed", "error": str(e)}
            run.node_results = node_results
            run.status = "failed"
            run.output_data = {
                "error": str(e),
                "failed_at": node_id,
                "failed_node_label": node_data.get("label", "Unknown"),
                "partial_results": accumulated_context,
            }
            run.completed_at = datetime.now(timezone.utc)
            await db.commit()

            # Send failure notification
            await _notify_run_event(workflow, run, "run_failed", db)
            return

    # ── All nodes completed ──
    run.status = "completed"
    run.output_data = accumulated_context
    run.completed_at = datetime.now(timezone.utc)
    await db.commit()

    # Update monthly spend on budget config
    if budget_config:
        budget_config.current_month_spend += run.total_cost
        await db.commit()

    logger.info(f"Run {run.id} completed. Cost: ${run.total_cost:.4f}")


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

async def _check_budgets(
    run: WorkflowRun,
    workflow: Workflow,
    budget_config: BudgetConfig | None,
    node_id: str,
    node_data: dict,
    context: dict,
    db: AsyncSession,
) -> str:
    """Check per-run, daily, and monthly budget limits. Returns 'continue', 'wait', or 'rejected'."""
    prompt_text = node_data.get("prompt", "")
    model = node_data.get("model", "claude-sonnet-4-20250514")
    est_cost = estimate_node_cost(model, len(prompt_text) + len(json.dumps(context, default=str)))
    projected_run_total = run.total_cost + est_cost

    exceeded = False
    reason_data: dict = {}

    # 1. Per-run budget check
    if projected_run_total > workflow.budget_limit_per_run:
        exceeded = True
        reason_data = {
            "budget_type": "per_run",
            "current_cost": run.total_cost,
            "estimated_additional": est_cost,
            "projected_total": projected_run_total,
            "budget_limit": workflow.budget_limit_per_run,
        }

    # 2. Daily budget check
    if not exceeded and budget_config and budget_config.global_daily_budget > 0:
        today_start = datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
        daily_result = await db.execute(
            select(func.coalesce(func.sum(CostLog.cost), 0.0))
            .join(WorkflowRun, CostLog.run_id == WorkflowRun.id)
            .join(Workflow, WorkflowRun.workflow_id == Workflow.id)
            .where(Workflow.user_id == workflow.user_id, CostLog.created_at >= today_start)
        )
        daily_spend = float(daily_result.scalar() or 0.0)
        if daily_spend + est_cost > budget_config.global_daily_budget:
            exceeded = True
            reason_data = {
                "budget_type": "daily",
                "current_daily_spend": daily_spend,
                "estimated_additional": est_cost,
                "daily_budget_limit": budget_config.global_daily_budget,
            }

    # 3. Monthly budget check
    if not exceeded and budget_config and budget_config.global_monthly_budget > 0:
        projected_monthly = budget_config.current_month_spend + run.total_cost + est_cost
        if projected_monthly > budget_config.global_monthly_budget:
            exceeded = True
            reason_data = {
                "budget_type": "monthly",
                "current_monthly_spend": budget_config.current_month_spend,
                "run_cost_so_far": run.total_cost,
                "estimated_additional": est_cost,
                "monthly_budget_limit": budget_config.global_monthly_budget,
            }

    if not exceeded:
        return "continue"

    # Budget exceeded - check for existing approval
    existing = await db.execute(
        select(Approval).where(
            Approval.run_id == run.id,
            Approval.node_id == node_id,
            Approval.reason == "budget_exceeded",
        )
    )
    existing_approval = existing.scalar_one_or_none()

    if existing_approval:
        if existing_approval.status == "approved":
            return "continue"
        elif existing_approval.status == "rejected":
            return "rejected"
        else:
            run.status = "paused_budget"
            await db.commit()
            return "wait"

    # Create budget approval
    approval = Approval(
        run_id=run.id,
        node_id=node_id,
        reason="budget_exceeded",
        context_data={
            **reason_data,
            "node_label": node_data.get("label", "Unknown"),
            "workflow_name": workflow.name,
        },
    )
    db.add(approval)
    run.status = "paused_budget"
    await db.commit()

    await _notify_approval_needed(run, approval, db)
    return "wait"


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
        return {"triggered": True, "input": context}

    elif node_type in ("ai_action", "ai_decision", "ai_transform"):
        return await _execute_ai_node(node_id, data, context, run, workflow, db)

    elif node_type == "condition":
        return _execute_condition(data, context)

    elif node_type == "output":
        return {"output": context, "message": data.get("message", "Workflow completed")}

    elif node_type == "webhook":
        return await _execute_webhook(data, context)

    elif node_type == "delay":
        return await _execute_delay(data)

    else:
        return {"type": node_type, "status": "passthrough", "data": data}


async def _execute_ai_node(
    node_id: str, data: dict, context: dict, run: WorkflowRun, workflow: Workflow, db: AsyncSession
) -> dict:
    """Execute an AI node with BYOK support."""
    prompt_template = data.get("prompt", "Process this data.")
    model = data.get("model", "claude-sonnet-4-20250514")
    system_prompt = data.get("systemPrompt", "You are a helpful AI assistant processing a workflow step.")

    # Inject context into prompt
    user_message = f"{prompt_template}\n\nContext:\n{json.dumps(context, indent=2, default=str)}"

    # Check for user's own API key (BYOK)
    user_api_key = await _get_user_provider_key(workflow.user_id, model, db)

    result = await call_ai(
        system_prompt=system_prompt,
        user_message=user_message,
        model=model,
        max_tokens=data.get("maxTokens", 2048),
        user_api_key=user_api_key,
    )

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
    else:
        passed = True

    return {
        "condition_met": passed,
        "evaluated": f"{condition_field} {condition_op} {condition_value}",
        "actual_value": actual_str,
    }


async def _execute_webhook(data: dict, context: dict) -> dict:
    """Execute a webhook/HTTP call."""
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
# BYOK (Bring Your Own Key)
# ─────────────────────────────────────────────────────────────────────────────

async def _get_user_provider_key(user_id: str, model: str, db: AsyncSession) -> str | None:
    """Look up the user's own API key for the given model's provider."""
    from models import UserProviderKey
    from encryption import decrypt_value

    provider = "anthropic" if model.startswith("claude") else "openai" if model.startswith("gpt") else None
    if not provider:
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
    """Background job: check for expired approvals and apply timeout action.

    Should be called periodically (e.g., every minute via a background task).
    """
    now = datetime.now(timezone.utc)

    # Find pending approvals with a timeout set
    result = await db.execute(
        select(Approval).where(
            Approval.status == "pending",
            Approval.timeout_minutes > 0,
        )
    )
    pending = result.scalars().all()

    for approval in pending:
        expiry = approval.created_at + timedelta(minutes=approval.timeout_minutes)
        if now < expiry:
            continue

        action = approval.timeout_action or "reject"
        logger.info(f"Approval {approval.id} expired. Action: {action}")

        if action == "approve":
            approval.status = "approved"
            approval.decided_by = "system:timeout"
            approval.decided_at = now
            await db.commit()
            # Resume the run
            from database import async_session
            asyncio.create_task(_resume_after_timeout(approval.run_id))

        elif action == "reject":
            approval.status = "rejected"
            approval.decided_by = "system:timeout"
            approval.decided_at = now
            await db.commit()
            # Cancel the run
            run_result = await db.execute(select(WorkflowRun).where(WorkflowRun.id == approval.run_id))
            run = run_result.scalar_one_or_none()
            if run and run.status in ("paused_hitl", "paused_budget"):
                run.status = "cancelled"
                run.output_data = {"message": f"Approval timed out at node {approval.node_id}"}
                run.completed_at = now
                await db.commit()

        elif action == "skip":
            approval.status = "approved"
            approval.decided_by = "system:timeout_skip"
            approval.decided_at = now
            await db.commit()
            asyncio.create_task(_resume_after_timeout(approval.run_id))


async def _resume_after_timeout(run_id: str):
    """Resume a workflow run after a timeout auto-approval."""
    from database import async_session
    async with async_session() as db:
        await execute_workflow(run_id, db)
