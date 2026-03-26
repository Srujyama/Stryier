"""Workflow execution engine.

Processes workflow nodes in order, pausing for HITL gates and budget limits.
"""

import json
from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from models import Workflow, WorkflowRun, Approval, CostLog, BudgetConfig
from ai_service import call_ai, calculate_cost, estimate_node_cost


async def execute_workflow(run_id: str, db: AsyncSession):
    """Execute a workflow run, processing nodes in topological order."""
    result = await db.execute(select(WorkflowRun).where(WorkflowRun.id == run_id))
    run = result.scalar_one_or_none()
    if not run:
        return

    result = await db.execute(select(Workflow).where(Workflow.id == run.workflow_id))
    workflow = result.scalar_one_or_none()
    if not workflow:
        run.status = "failed"
        run.output_data = {"error": "Workflow not found"}
        await db.commit()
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

    # Build execution order from edges (simple topological sort)
    execution_order = _topological_sort(nodes, edges)

    # Get budget config for user
    result = await db.execute(
        select(BudgetConfig).join(Workflow, Workflow.user_id == BudgetConfig.user_id).where(Workflow.id == workflow.id)
    )
    budget_config = result.scalar_one_or_none()

    node_results = dict(run.node_results) if run.node_results else {}
    accumulated_context = dict(run.input_data) if run.input_data else {}

    for node in execution_order:
        node_id = node.get("id", "")
        node_data = node.get("data", {})
        node_type = node_data.get("type", "ai_action")

        run.current_node_id = node_id
        run.status = "running"
        await db.commit()

        # Skip already completed nodes (for resumed runs)
        if node_id in node_results and node_results[node_id].get("status") == "completed":
            continue

        # ── Check HITL gate ──
        if node_data.get("requiresApproval", False):
            # Check if there's already a pending or approved approval
            existing = await db.execute(
                select(Approval).where(
                    Approval.run_id == run_id,
                    Approval.node_id == node_id,
                )
            )
            existing_approval = existing.scalar_one_or_none()

            if existing_approval and existing_approval.status == "approved":
                pass  # Continue execution
            elif existing_approval and existing_approval.status == "rejected":
                run.status = "cancelled"
                run.output_data = {"message": f"Rejected at node {node_id}", **accumulated_context}
                run.completed_at = datetime.now(timezone.utc)
                await db.commit()
                return
            elif existing_approval and existing_approval.status == "pending":
                run.status = "paused_hitl"
                await db.commit()
                return  # Wait for approval
            else:
                # Create approval request
                approval = Approval(
                    run_id=run_id,
                    node_id=node_id,
                    reason="hitl_gate",
                    context_data={
                        "node_label": node_data.get("label", "Unknown"),
                        "node_type": node_type,
                        "accumulated_context": accumulated_context,
                        "workflow_name": workflow.name,
                    },
                )
                db.add(approval)
                run.status = "paused_hitl"
                await db.commit()
                return  # Wait for approval

        # ── Check budget before AI nodes ──
        if node_type in ("ai_action", "ai_decision", "ai_transform"):
            prompt_text = node_data.get("prompt", "")
            model = node_data.get("model", "claude-sonnet-4-20250514")
            est_cost = estimate_node_cost(model, len(prompt_text) + len(json.dumps(accumulated_context)))
            projected_total = run.total_cost + est_cost

            # Per-run budget check
            if projected_total > workflow.budget_limit_per_run:
                existing = await db.execute(
                    select(Approval).where(
                        Approval.run_id == run_id,
                        Approval.node_id == node_id,
                        Approval.reason == "budget_exceeded",
                    )
                )
                existing_approval = existing.scalar_one_or_none()

                if existing_approval and existing_approval.status == "approved":
                    pass  # User approved the overspend
                elif existing_approval and existing_approval.status == "rejected":
                    run.status = "cancelled"
                    run.output_data = {"message": f"Budget exceeded and rejected at node {node_id}"}
                    run.completed_at = datetime.now(timezone.utc)
                    await db.commit()
                    return
                elif existing_approval and existing_approval.status == "pending":
                    run.status = "paused_budget"
                    await db.commit()
                    return
                else:
                    approval = Approval(
                        run_id=run_id,
                        node_id=node_id,
                        reason="budget_exceeded",
                        context_data={
                            "current_cost": run.total_cost,
                            "estimated_additional": est_cost,
                            "projected_total": projected_total,
                            "budget_limit": workflow.budget_limit_per_run,
                            "node_label": node_data.get("label", "Unknown"),
                        },
                    )
                    db.add(approval)
                    run.status = "paused_budget"
                    await db.commit()
                    return

        # ── Execute the node ──
        try:
            node_result = await _execute_node(node, accumulated_context, run, db)
            node_results[node_id] = {"status": "completed", "result": node_result}
            accumulated_context[node_id] = node_result

            run.node_results = node_results
            await db.commit()

        except Exception as e:
            node_results[node_id] = {"status": "failed", "error": str(e)}
            run.node_results = node_results
            run.status = "failed"
            run.output_data = {"error": str(e), "failed_at": node_id}
            run.completed_at = datetime.now(timezone.utc)
            await db.commit()
            return

    # All nodes completed
    run.status = "completed"
    run.output_data = accumulated_context
    run.completed_at = datetime.now(timezone.utc)
    await db.commit()


async def _execute_node(node: dict, context: dict, run: WorkflowRun, db: AsyncSession) -> dict:
    """Execute a single workflow node."""
    data = node.get("data", {})
    node_type = data.get("type", "ai_action")
    node_id = node.get("id", "")

    if node_type == "trigger":
        return {"triggered": True, "input": context}

    elif node_type in ("ai_action", "ai_decision", "ai_transform"):
        prompt_template = data.get("prompt", "Process this data.")
        model = data.get("model", "claude-sonnet-4-20250514")
        system_prompt = data.get("systemPrompt", "You are a helpful AI assistant processing a workflow step.")

        # Inject context into prompt
        user_message = f"{prompt_template}\n\nContext:\n{json.dumps(context, indent=2, default=str)}"

        result = await call_ai(
            system_prompt=system_prompt,
            user_message=user_message,
            model=model,
            max_tokens=data.get("maxTokens", 2048),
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
        }

    elif node_type == "condition":
        # Simple condition evaluation
        condition_field = data.get("conditionField", "")
        condition_op = data.get("conditionOp", "equals")
        condition_value = data.get("conditionValue", "")

        actual_value = str(context.get(condition_field, ""))
        if condition_op == "equals":
            passed = actual_value == condition_value
        elif condition_op == "contains":
            passed = condition_value in actual_value
        elif condition_op == "not_equals":
            passed = actual_value != condition_value
        else:
            passed = True

        return {"condition_met": passed, "evaluated": f"{condition_field} {condition_op} {condition_value}"}

    elif node_type == "output":
        return {"output": context, "message": data.get("message", "Workflow completed")}

    elif node_type == "webhook":
        # Placeholder — in production this would send an HTTP request
        return {"webhook_url": data.get("url", ""), "status": "simulated"}

    elif node_type == "delay":
        # Placeholder — real implementation would use a task queue
        return {"delay_seconds": data.get("seconds", 0), "status": "simulated"}

    else:
        return {"type": node_type, "status": "passthrough", "data": data}


def _topological_sort(nodes: list[dict], edges: list[dict]) -> list[dict]:
    """Simple topological sort based on edges. Falls back to node list order."""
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
