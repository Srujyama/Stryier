"""Agent execution engine — ReAct-style autonomous loop.

Implements a thought-action-observation loop where Claude reasons about
what to do, takes actions via connected integrations, observes the results,
and decides next steps until the goal is achieved or limits are reached.
"""

import json
import re
import time
import logging
from datetime import datetime, timezone
import httpx
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from models import Agent, AgentRun, AgentActionLog, AgentApproval, Memory
from ai_service import call_ai
from guardrails import validate_input, validate_output, check_permission_scope
from integrations_catalog import get_app, get_all_apps
from engine import _execute_generic_integration
from ai_service import check_ai_access
from governance_engine import evaluate_action

logger = logging.getLogger(__name__)


def _categorize_error(error_msg: str) -> str:
    """Categorize an error message into a standard bucket."""
    msg = error_msg.lower()
    if "auth" in msg or "unauthorized" in msg or "forbidden" in msg or "401" in msg or "403" in msg:
        return "auth_error"
    if "timeout" in msg or "timed out" in msg:
        return "timeout"
    if "rate limit" in msg or "429" in msg or "too many" in msg:
        return "rate_limit"
    if "validation" in msg or "invalid" in msg or "required" in msg:
        return "validation"
    if "api" in msg or "500" in msg or "502" in msg or "503" in msg:
        return "api_error"
    return "unknown"


def _truncate(text: str, max_len: int = 2000) -> str:
    """Truncate text to max_len chars."""
    if len(text) <= max_len:
        return text
    return text[:max_len] + "...[truncated]"


def _sanitize_input(data: dict) -> dict:
    """Remove potential secrets from tool input for logging."""
    sanitized = {}
    sensitive_keys = {"password", "secret", "token", "api_key", "apikey", "auth", "credential", "key"}
    for k, v in data.items():
        if any(s in k.lower() for s in sensitive_keys):
            sanitized[k] = "***REDACTED***"
        else:
            sanitized[k] = v
    return sanitized


async def _log_action(db: AsyncSession, **kwargs) -> AgentActionLog:
    """Create and persist an AgentActionLog entry."""
    log_entry = AgentActionLog(**kwargs)
    db.add(log_entry)
    return log_entry


async def execute_agent(run_id: str, db: AsyncSession):
    """Execute a ReAct-style agent run.

    1. Load the run and agent
    2. Build tool definitions from allowed integrations
    3. Loop: think -> act -> observe until done or limits hit
    4. Update run with final results
    """

    # ── Load run ──
    result = await db.execute(select(AgentRun).where(AgentRun.id == run_id))
    run = result.scalar_one_or_none()
    if not run:
        logger.error(f"AgentRun {run_id} not found")
        return

    # ── Load agent ──
    result = await db.execute(select(Agent).where(Agent.id == run.agent_id))
    agent = result.scalar_one_or_none()
    if not agent:
        await _fail_run(run, db, "Agent not found")
        return

    # ── Kill switch check ──
    if agent.kill_switch:
        run.status = "killed"
        run.completed_at = datetime.now(timezone.utc)
        run.steps = [{"step": 0, "thought": "Agent kill switch is active", "error": "Kill switch enabled", "timestamp": datetime.now(timezone.utc).isoformat()}]
        await db.commit()
        logger.warning(f"Agent {agent.id} run {run_id} killed by kill switch")
        return

    # ── Check AI access (free plan gate) and get user key ──
    # ValueError is an explicit policy denial (free plan without a BYOK key);
    # we fail the run. Any other exception (DB unreachable, Firestore etc.) is
    # a real infrastructure failure — failing closed here prevents a quiet
    # fall-back to the platform key that would bypass billing.
    try:
        user_api_key = await check_ai_access(agent.user_id, agent.model, db)
    except ValueError as e:
        await _fail_run(run, db, str(e))
        return
    except Exception as e:
        logger.exception(
            "Agent %s run %s: AI access check failed unexpectedly", agent.id, run_id
        )
        await _fail_run(run, db, f"AI access check failed: {type(e).__name__}")
        return

    # ── Build tool definitions ──
    tool_descriptions = _build_tool_descriptions(agent)

    # ── Build system prompt ──
    system_prompt = _build_system_prompt(agent, tool_descriptions)

    # ── ReAct loop ──
    steps: list[dict] = []
    conversation_history: list[str] = []
    total_cost = 0.0
    total_tokens = 0
    max_iterations = agent.max_actions_per_run or 10
    anomaly_tracker = _RunAnomalyTracker()

    # Include initial input if provided
    if run.input_data:
        conversation_history.append(f"Input data: {json.dumps(run.input_data)}")

    try:
        for step_num in range(1, max_iterations + 1):
            # Build the user message with conversation context
            user_message = _build_user_message(conversation_history, step_num)

            # ── Pre-spend cost guardrail ──
            # Refuse to make the next LLM call if the projected total would
            # exceed the per-run budget. Projection uses the rolling average of
            # previous steps; before any step has run we use a conservative
            # floor so the very first call can't silently blow past the cap.
            if agent.max_cost_per_run:
                projected_step = (total_cost / max(step_num - 1, 1)) if step_num > 1 else 0.01
                if total_cost + projected_step > agent.max_cost_per_run:
                    steps.append({
                        "step": step_num,
                        "thought": "Cost limit would be exceeded on next step — halting before spend",
                        "final_answer": (
                            f"Stopped before step {step_num}: projected ${total_cost + projected_step:.4f} "
                            f"would exceed limit ${agent.max_cost_per_run:.4f}"
                        ),
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                    })
                    run.status = "completed"
                    run.steps = steps
                    run.total_steps = step_num - 1
                    run.total_tokens = total_tokens
                    run.total_cost = total_cost
                    run.completed_at = datetime.now(timezone.utc)
                    await db.commit()
                    await _save_run_memory(run, agent, db)
                    return

            # Call AI and measure duration
            ai_start = time.time()
            try:
                ai_result = await call_ai(
                    system_prompt=system_prompt,
                    user_message=user_message,
                    model=agent.model,
                    max_tokens=2048,
                    user_api_key=user_api_key,
                )
            except Exception as ai_err:
                err_cat = _categorize_error(str(ai_err))
                err_msg = f"AI call failed: {err_cat}. {str(ai_err)[:200]}"
                logger.error(f"Agent {agent.id} AI call failed: {err_cat}")
                # Log the failure with full context before failing the run
                await _log_action(
                    db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                    step_number=step_num, action_type="error", status="error",
                    error_message=err_msg, error_category=err_cat,
                    duration_ms=int((time.time() - ai_start) * 1000),
                    cost=0.0, input_tokens=0, output_tokens=0, model=agent.model,
                    tool_output_summary=f"AI call failed at step {step_num}. System prompt length: {len(system_prompt)} chars. User message length: {len(user_message)} chars.",
                )
                await _fail_run(run, db, err_msg)
                return
            ai_duration_ms = int((time.time() - ai_start) * 1000)

            step_cost = ai_result.get("cost", 0.0)
            ai_input_tokens = ai_result.get("input_tokens", 0)
            ai_output_tokens = ai_result.get("output_tokens", 0)
            step_tokens = ai_input_tokens + ai_output_tokens
            total_cost += step_cost
            total_tokens += step_tokens

            # Parse the JSON response
            raw_text = ai_result.get("text", "").strip()
            parsed = _parse_agent_response(raw_text)

            if parsed is None:
                # Could not parse — treat as final answer
                steps.append({
                    "step": step_num,
                    "thought": "Failed to parse structured response",
                    "raw_output": raw_text,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
                # Log parse error
                await _log_action(
                    db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                    step_number=step_num, action_type="error", status="error",
                    error_message="Failed to parse structured JSON response",
                    error_category="validation", duration_ms=ai_duration_ms,
                    cost=step_cost, input_tokens=ai_input_tokens,
                    output_tokens=ai_output_tokens, model=agent.model,
                    tool_output_summary=_truncate(raw_text),
                )
                conversation_history.append(
                    f"[System] Your response was not valid JSON. Wrapping up."
                )
                run.status = "completed"
                run.steps = steps
                run.total_steps = step_num
                run.total_tokens = total_tokens
                run.total_cost = total_cost
                run.completed_at = datetime.now(timezone.utc)
                await db.commit()
                return

            thought = parsed.get("thought", "")

            # Log the thought step (including full AI response for debugging)
            await _log_action(
                db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                step_number=step_num, action_type="thought", status="success",
                tool_output_summary=_truncate(thought), duration_ms=ai_duration_ms,
                cost=step_cost, input_tokens=ai_input_tokens,
                output_tokens=ai_output_tokens, model=agent.model,
                raw_ai_response=_truncate(raw_text, 10000),
            )

            # ── Final answer path ──
            if "final_answer" in parsed:
                steps.append({
                    "step": step_num,
                    "thought": thought,
                    "final_answer": parsed["final_answer"],
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
                run.status = "completed"
                run.steps = steps
                run.output = {"final_answer": parsed["final_answer"]}
                run.total_steps = step_num
                run.total_tokens = total_tokens
                run.total_cost = total_cost
                run.completed_at = datetime.now(timezone.utc)
                await db.commit()
                await _save_run_memory(run, agent, db)
                return

            # ── Action path ──
            action = parsed.get("action", "")
            action_input = parsed.get("action_input", {})

            step_entry = {
                "step": step_num,
                "thought": thought,
                "tool": action,
                "tool_input": action_input,
                "timestamp": datetime.now(timezone.utc).isoformat(),
            }

            # ── Payload size check ──
            input_size = len(json.dumps(action_input, default=str)) if isinstance(action_input, dict) else len(str(action_input))
            if input_size > MAX_TOOL_INPUT_SIZE:
                tool_output = {"status": "error", "error": f"Tool input too large ({input_size:,} bytes, max {MAX_TOOL_INPUT_SIZE:,})"}
                step_entry["tool_output"] = tool_output
                step_entry["tool_status"] = "blocked"
                await _log_action(
                    db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                    step_number=step_num, action_type="tool_result", tool_name=action,
                    status="blocked", error_message=f"Payload size {input_size} exceeds limit {MAX_TOOL_INPUT_SIZE}",
                    error_category="validation", duration_ms=0,
                )
                steps.append(step_entry)
                conversation_history.append(
                    f"Step {step_num}:\nThought: {thought}\nAction: {action}\n"
                    f"Observation: Tool input too large, action blocked."
                )
                run.steps = steps
                run.total_steps = step_num
                await db.commit()
                continue

            # Log tool_call
            await _log_action(
                db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                step_number=step_num, action_type="tool_call", tool_name=action,
                tool_input=_sanitize_input(action_input if isinstance(action_input, dict) else {}),
                status="success", model=agent.model,
            )

            # ── Sandbox mode: skip real execution ──
            if agent.sandbox_mode:
                tool_output = {"sandbox": True, "tool": action, "message": "Sandbox mode — tool not executed", "simulated_output": "OK"}
                step_entry["tool_output"] = tool_output
                step_entry["tool_status"] = "sandbox"
                await _log_action(
                    db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                    step_number=step_num, action_type="tool_result", tool_name=action,
                    tool_output_summary="Sandbox mode - tool not executed", status="success",
                    duration_ms=0,
                )
                steps.append(step_entry)
                conversation_history.append(
                    f"Step {step_num}:\nThought: {thought}\nAction: {action}\n"
                    f"Action Input: {json.dumps(action_input)}\nObservation: {json.dumps(tool_output)}"
                )
                run.steps = steps
                run.total_steps = step_num
                run.total_tokens = total_tokens
                run.total_cost = total_cost
                await db.commit()
                continue

            # ── Governance engine authorization ──
            # Every tool call is evaluated against authorization scopes,
            # cost caps, hard rules, and governance policies before execution.
            scope_tool = action.split(".", 1)[0] if "." in action else action
            try:
                gov_decision = await evaluate_action(
                    agent_id=agent.id,
                    action_type=action,
                    action_detail=_sanitize_input(action_input if isinstance(action_input, dict) else {}),
                    cost_estimate=step_cost,
                    user_id=agent.user_id,
                    db=db,
                    model=agent.model,
                    tokens=step_tokens,
                    source_platform="agent_engine",
                    run_id=run.id,
                )
            except Exception as gov_err:
                logger.error(f"Governance engine error for agent {agent.id}: {gov_err}")
                # Fail closed — deny on governance error
                gov_decision = {"result": "denied", "reason": f"Governance engine error: {str(gov_err)[:200]}"}

            gov_result = gov_decision.get("result", "denied")

            gov_ledger_id = gov_decision.get("ledger_entry_id")

            if gov_result == "denied":
                tool_output = {"status": "error", "error": f"Governance denied: {gov_decision.get('reason', 'No authorization')}"}
                step_entry["tool_output"] = tool_output
                step_entry["tool_status"] = "blocked"
                step_entry["governance_result"] = gov_result
                step_entry["governance_reason"] = gov_decision.get("reason", "")
                step_entry["governance_ledger_id"] = gov_ledger_id
                await _log_action(
                    db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                    step_number=step_num, action_type="tool_result", tool_name=action,
                    status="blocked", error_message=f"Governance denied: {gov_decision.get('reason', '')}",
                    error_category="validation", duration_ms=0,
                    governance_ledger_id=gov_ledger_id,
                )
                steps.append(step_entry)
                conversation_history.append(
                    f"Step {step_num}:\nThought: {thought}\nAction: {action}\n"
                    f"Action Input: {json.dumps(action_input)}\nObservation: {json.dumps(tool_output)}"
                )
                run.steps = steps
                run.total_steps = step_num
                await db.commit()
                continue

            if gov_result == "escalated":
                # Governance requires human approval — pause the run
                approval = AgentApproval(
                    run_id=run.id,
                    agent_id=agent.id,
                    user_id=agent.user_id,
                    action_type="tool_execution",
                    tool_name=action,
                    tool_input=_sanitize_input(action_input if isinstance(action_input, dict) else {}),
                    status="pending",
                )
                db.add(approval)
                run.status = "awaiting_approval"
                await db.commit()
                await _log_action(
                    db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                    step_number=step_num, action_type="approval_request", tool_name=action,
                    status="blocked",
                    error_message=f"Governance escalated: {gov_decision.get('reason', '')}",
                    duration_ms=0,
                    governance_ledger_id=gov_ledger_id,
                )
                logger.info(f"Agent run {run_id} paused: governance escalation for {action} — {gov_decision.get('reason', '')}")
                return

            # gov_result == "authorized" — proceed with execution
            step_entry["governance_result"] = "authorized"
            step_entry["governance_ledger_id"] = gov_ledger_id

            # ── Input guardrails ──
            guardrails_cfg = agent.guardrails_config or {}
            if guardrails_cfg:
                input_result = validate_input(
                    action_input if isinstance(action_input, dict) else {},
                    guardrails_cfg,
                )
                if not input_result.passed:
                    tool_output = {"status": "error", "error": f"Input guardrail violation: {input_result.violations}"}
                    step_entry["tool_output"] = tool_output
                    step_entry["tool_status"] = "blocked"
                    await _log_action(
                        db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                        step_number=step_num, action_type="tool_result", tool_name=action,
                        status="blocked", error_message=f"Input guardrail: {input_result.violations}",
                        error_category="validation", duration_ms=0,
                    )
                    steps.append(step_entry)
                    conversation_history.append(
                        f"Step {step_num}:\nThought: {thought}\nAction: {action}\n"
                        f"Action Input: {json.dumps(action_input)}\nObservation: {json.dumps(tool_output)}"
                    )
                    run.steps = steps
                    run.total_steps = step_num
                    await db.commit()
                    continue

            # Execute the action and measure duration
            tool_start = time.time()
            try:
                tool_output = await _execute_agent_action(
                    action, action_input, agent, db
                )
                tool_duration_ms = int((time.time() - tool_start) * 1000)

                # ── Output guardrails ──
                if guardrails_cfg:
                    output_str_for_check = json.dumps(tool_output) if isinstance(tool_output, dict) else str(tool_output)
                    output_result = validate_output(output_str_for_check, guardrails_cfg)
                    if not output_result.passed:
                        logger.warning(f"Output guardrail violations for {action}: {output_result.violations}")
                        await _log_action(
                            db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                            step_number=step_num, action_type="guardrail_violation", tool_name=action,
                            status="blocked", error_message=f"Output guardrail: {output_result.violations}",
                            error_category="validation", duration_ms=0,
                        )
                    if output_result.redacted_text:
                        # Use redacted version if PII was redacted
                        try:
                            tool_output = json.loads(output_result.redacted_text)
                        except (json.JSONDecodeError, TypeError):
                            tool_output = {"status": "success", "content": output_result.redacted_text}

                step_entry["tool_output"] = tool_output
                step_entry["tool_status"] = "success"

                # Log tool_result (success)
                output_str = json.dumps(tool_output) if isinstance(tool_output, dict) else str(tool_output)
                await _log_action(
                    db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                    step_number=step_num, action_type="tool_result", tool_name=action,
                    tool_output_summary=_truncate(output_str), status="success",
                    duration_ms=tool_duration_ms,
                    governance_ledger_id=gov_ledger_id,
                )
            except Exception as e:
                tool_duration_ms = int((time.time() - tool_start) * 1000)
                error_msg = f"Action failed: {str(e)}"
                step_entry["tool_output"] = error_msg
                step_entry["tool_status"] = "error"
                tool_output = error_msg

                # Log tool_result (error)
                await _log_action(
                    db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                    step_number=step_num, action_type="tool_result", tool_name=action,
                    status="error", error_message=str(e),
                    error_category=_categorize_error(str(e)),
                    duration_ms=tool_duration_ms,
                )

            steps.append(step_entry)

            # ── Anomaly detection ──
            tool_succeeded = step_entry.get("tool_status") == "success"
            anomaly_tracker.record_result(tool_succeeded, step_cost)

            # Check for repeated identical actions
            repeat_anomaly = anomaly_tracker.check_repeated_action(
                action, action_input if isinstance(action_input, dict) else {}
            )
            if repeat_anomaly and repeat_anomaly["count"] >= 4:
                # Halt on 4+ repetitions — agent is stuck in a loop
                await _log_action(
                    db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                    step_number=step_num, action_type="anomaly",
                    tool_name=action, status="error",
                    error_message=repeat_anomaly["message"],
                    error_category="anomaly_repeated_action",
                )
                steps.append({
                    "step": step_num,
                    "thought": "Anomaly detected — agent halted",
                    "final_answer": f"Stopped: {repeat_anomaly['message']}",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
                run.status = "completed"
                run.output = {"anomaly": repeat_anomaly}
                run.steps = steps
                run.total_steps = step_num
                run.total_tokens = total_tokens
                run.total_cost = total_cost
                run.completed_at = datetime.now(timezone.utc)
                await db.commit()
                return

            # Check error rate spike
            error_anomaly = anomaly_tracker.check_error_rate()
            if error_anomaly:
                await _log_action(
                    db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                    step_number=step_num, action_type="anomaly",
                    status="error", error_message=error_anomaly["message"],
                    error_category="anomaly_error_rate",
                )
                steps.append({
                    "step": step_num,
                    "thought": "Anomaly detected — too many errors",
                    "final_answer": f"Stopped: {error_anomaly['message']}",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
                run.status = "completed"
                run.output = {"anomaly": error_anomaly}
                run.steps = steps
                run.total_steps = step_num
                run.total_tokens = total_tokens
                run.total_cost = total_cost
                run.completed_at = datetime.now(timezone.utc)
                await db.commit()
                return

            # Check cost velocity (log but don't halt — just warn)
            cost_anomaly = anomaly_tracker.check_cost_velocity()
            if cost_anomaly:
                await _log_action(
                    db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                    step_number=step_num, action_type="anomaly",
                    status="success",  # warning, not halt
                    error_message=cost_anomaly["message"],
                    error_category="anomaly_cost_velocity",
                )
                logger.warning(f"Agent {agent.id} run {run.id}: {cost_anomaly['message']}")

            # Add to conversation context for next iteration
            conversation_history.append(
                f"Step {step_num}:\n"
                f"Thought: {thought}\n"
                f"Action: {action}\n"
                f"Action Input: {json.dumps(action_input)}\n"
                f"Observation: {json.dumps(tool_output) if isinstance(tool_output, dict) else str(tool_output)}"
            )

            # ── Cost guardrail ──
            if agent.max_cost_per_run and total_cost > agent.max_cost_per_run:
                steps.append({
                    "step": step_num + 1,
                    "thought": "Cost limit reached",
                    "final_answer": f"Stopped: cost ${total_cost:.4f} exceeded limit ${agent.max_cost_per_run:.4f}",
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
                run.status = "completed"
                run.steps = steps
                run.total_steps = step_num + 1
                run.total_tokens = total_tokens
                run.total_cost = total_cost
                run.completed_at = datetime.now(timezone.utc)
                await db.commit()
                await _save_run_memory(run, agent, db)
                return

            # Persist progress after each step
            run.steps = steps
            run.total_steps = step_num
            run.total_tokens = total_tokens
            run.total_cost = total_cost
            await db.commit()

        # Max iterations reached without final answer
        run.status = "completed"
        run.output = {"warning": f"Agent reached the maximum of {max_iterations} iterations without producing a final answer. Consider increasing the limit or simplifying the task."}
        run.steps = steps
        run.total_steps = max_iterations
        run.total_tokens = total_tokens
        run.total_cost = total_cost
        run.completed_at = datetime.now(timezone.utc)
        await db.commit()
        try:
            await _save_run_memory(run, agent, db)
        except Exception:
            logger.warning(f"Agent {agent.id} memory save failed after max iterations (non-fatal)")

    except Exception as e:
        logger.exception(f"Agent run {run_id} failed: {e}")
        # Log the fatal error
        try:
            await _log_action(
                db, run_id=run.id, agent_id=agent.id, user_id=agent.user_id,
                step_number=(run.total_steps or 0) + 1, action_type="error",
                status="error", error_message=str(e),
                error_category=_categorize_error(str(e)),
            )
        except Exception:
            pass  # Don't let logging failure mask the original error
        await _fail_run(run, db, str(e))


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _build_tool_descriptions(agent: Agent) -> str:
    """Build a text description of available tools from allowed integrations.

    Includes field definitions so the AI agent knows what parameters to pass.
    """
    lines = []
    allowed = agent.allowed_integrations or []

    for app_id in allowed:
        app = get_app(app_id)
        if not app:
            continue
        action_list = []
        for act in app.actions:
            if act.type == "trigger":
                continue  # Agents don't invoke triggers
            if agent.allowed_actions and act.key not in agent.allowed_actions:
                continue
            desc = f"  - {app_id}.{act.key}: {act.description}"
            if act.fields:
                field_parts = []
                for f in act.fields:
                    req = " (required)" if f.required else " (optional)"
                    default = f", default: {f.default}" if f.default else ""
                    field_parts.append(f"      {f.key}{req}: {f.description}{default}")
                desc += "\n    Parameters:\n" + "\n".join(field_parts)
            action_list.append(desc)
        if action_list:
            lines.append(f"{app.name} ({app_id}):")
            lines.extend(action_list)

    # Always include the built-in web_browse tool
    lines.append("Built-in Tools:")
    lines.append("  - web_browse.fetch: Fetch a URL and return its text content. Input: {\"url\": \"https://...\"}")

    return "\n".join(lines)


def _build_system_prompt(agent: Agent, tool_descriptions: str) -> str:
    """Build the system prompt for the ReAct agent."""
    return f"""You are an autonomous AI agent. Your goal is:

{agent.goal}

{f"Additional instructions: {agent.instructions}" if agent.instructions else ""}

You have access to the following tools:

{tool_descriptions}

You must respond in JSON format. Choose ONE of these two response formats:

1. To take an action:
{{"thought": "your reasoning about what to do next", "action": "app_id.action_key", "action_input": {{"param1": "value1"}}}}

2. To finish with a final answer:
{{"thought": "your reasoning about why you are done", "final_answer": "your final response summarizing what was accomplished"}}

Rules:
- Always start with a "thought" explaining your reasoning.
- Use the exact tool names from the list above (format: app_id.action_key).
- Only use tools that are listed above. Do not invent tools.
- After each action, you will receive the result as an observation.
- When the goal is achieved or no more actions are needed, use "final_answer".
- If an action fails, reason about what went wrong and try an alternative approach.
- Respond with ONLY the JSON object, no markdown formatting or extra text."""


def _build_user_message(conversation_history: list[str], step_num: int) -> str:
    """Build the user message including conversation history."""
    if not conversation_history:
        return "Begin working on the goal. What is your first step?"

    history_text = "\n\n".join(conversation_history)
    return f"""Here is the progress so far:

{history_text}

Continue working on the goal. What is your next step? (Step {step_num})"""


def _parse_agent_response(text: str) -> dict | None:
    """Parse the agent's JSON response, handling markdown code blocks."""
    text = text.strip()

    # Strip markdown code fences if present
    if text.startswith("```json"):
        text = text[7:]
    elif text.startswith("```"):
        text = text[3:]
    if text.endswith("```"):
        text = text[:-3]
    text = text.strip()

    try:
        return json.loads(text)
    except json.JSONDecodeError:
        # Try to find JSON object in the text
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end != -1 and end > start:
            try:
                return json.loads(text[start:end + 1])
            except json.JSONDecodeError:
                pass
    return None


async def _execute_agent_action(
    action: str,
    action_input: dict,
    agent: Agent,
    db: AsyncSession,
) -> dict:
    """Execute a tool action. The action format is 'app_id.action_key'."""

    if "." not in action:
        return {"status": "error", "error": f"Invalid action format: {action}. Expected 'app_id.action_key'."}

    app_id, action_key = action.split(".", 1)

    # Handle built-in web_browse tool
    if app_id == "web_browse" and action_key == "fetch":
        return await _execute_web_browse(action_input)

    # Verify the app is in allowed integrations
    allowed = agent.allowed_integrations or []
    if app_id not in allowed:
        return {"status": "error", "error": f"App '{app_id}' is not in this agent's allowed integrations."}

    # Build data dict matching _execute_generic_integration expectations
    data = {
        "action": action_key,
        "action_data": action_input,
    }

    # We need a minimal workflow-like object for _execute_generic_integration
    # which expects workflow.user_id for credentials lookup.
    # Create a simple namespace object to satisfy the interface.
    class _AgentAsWorkflow:
        def __init__(self, user_id):
            self.user_id = user_id

    fake_workflow = _AgentAsWorkflow(agent.user_id)
    context = {}

    result = await _execute_generic_integration(
        app_id, data, context, fake_workflow, db
    )

    if result is None:
        return {"status": "error", "error": f"Unknown integration: {app_id}"}

    return result


def _is_url_safe(url: str) -> tuple[bool, str]:
    """Check if a URL is safe to fetch (SSRF protection).

    Blocks:
      - Private/internal IP ranges (127.x, 10.x, 172.16-31.x, 192.168.x, 169.254.x)
      - localhost and common internal hostnames
      - Non-HTTP schemes (file://, ftp://, gopher://, etc.)
      - Cloud metadata endpoints
    """
    from urllib.parse import urlparse
    import ipaddress

    try:
        parsed = urlparse(url)
    except Exception:
        return False, "Invalid URL format"

    # Scheme check — only HTTP/HTTPS allowed
    if parsed.scheme not in ("http", "https"):
        return False, f"Blocked scheme: {parsed.scheme}. Only http/https allowed."

    hostname = (parsed.hostname or "").lower().strip()
    if not hostname:
        return False, "No hostname in URL"

    # Block common internal hostnames
    blocked_hosts = {"localhost", "host.docker.internal", "kubernetes.default", "metadata.google.internal"}
    if hostname in blocked_hosts:
        return False, f"Blocked internal hostname: {hostname}"

    # Block cloud metadata endpoints
    metadata_paths = ["/latest/meta-data", "/metadata/v1", "/computeMetadata"]
    if any(p in (parsed.path or "") for p in metadata_paths):
        return False, "Blocked: cloud metadata endpoint"

    # Resolve hostname and check for private IPs
    try:
        ip = ipaddress.ip_address(hostname)
        if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
            return False, f"Blocked private/reserved IP: {hostname}"
    except ValueError:
        # Not an IP literal — that's fine, it's a domain name
        # We can't DNS-resolve here without going async, but the scheme + host checks
        # cover the most critical SSRF vectors
        pass

    return True, ""


# Maximum size for tool input payloads (500KB)
MAX_TOOL_INPUT_SIZE = 512_000


class _RunAnomalyTracker:
    """Tracks anomalies within a single agent run.

    Detects:
      - Repeated identical actions (same tool + same input hash)
      - Error rate spikes (>60% failure rate after 5+ actions)
      - Cost velocity anomalies (step costs 10x higher than running average)
    """

    def __init__(self):
        self.action_hashes: dict[str, int] = {}  # hash -> count
        self.error_count = 0
        self.action_count = 0
        self.step_costs: list[float] = []
        self.anomalies: list[dict] = []

    def _hash_action(self, tool: str, tool_input: dict) -> str:
        import hashlib
        canonical = json.dumps({"tool": tool, "input": tool_input}, sort_keys=True, default=str)
        return hashlib.sha256(canonical.encode()).hexdigest()[:16]

    def check_repeated_action(self, tool: str, tool_input: dict) -> dict | None:
        """Returns anomaly dict if the same action has been repeated too many times."""
        h = self._hash_action(tool, tool_input)
        self.action_hashes[h] = self.action_hashes.get(h, 0) + 1
        if self.action_hashes[h] >= 3:
            anomaly = {
                "type": "repeated_action",
                "tool": tool,
                "count": self.action_hashes[h],
                "message": f"Agent repeated identical action '{tool}' {self.action_hashes[h]} times",
            }
            self.anomalies.append(anomaly)
            return anomaly
        return None

    def record_result(self, success: bool, cost: float):
        """Track error rate and cost velocity."""
        self.action_count += 1
        if not success:
            self.error_count += 1
        self.step_costs.append(cost)

    def check_error_rate(self) -> dict | None:
        """Returns anomaly if error rate exceeds threshold."""
        if self.action_count >= 5:
            rate = self.error_count / self.action_count
            if rate > 0.6:
                anomaly = {
                    "type": "error_rate_spike",
                    "error_rate": round(rate, 2),
                    "errors": self.error_count,
                    "total": self.action_count,
                    "message": f"Error rate {rate:.0%} ({self.error_count}/{self.action_count} actions failed)",
                }
                self.anomalies.append(anomaly)
                return anomaly
        return None

    def check_cost_velocity(self) -> dict | None:
        """Returns anomaly if latest step cost is 10x the running average."""
        if len(self.step_costs) < 3:
            return None
        avg = sum(self.step_costs[:-1]) / len(self.step_costs[:-1])
        latest = self.step_costs[-1]
        if avg > 0 and latest > avg * 10:
            anomaly = {
                "type": "cost_velocity",
                "latest_cost": latest,
                "avg_cost": round(avg, 6),
                "multiplier": round(latest / avg, 1),
                "message": f"Step cost ${latest:.4f} is {latest/avg:.0f}x the running average ${avg:.4f}",
            }
            self.anomalies.append(anomaly)
            return anomaly
        return None


async def _execute_web_browse(action_input: dict) -> dict:
    """Fetch a URL and return its text content with HTML tags stripped."""
    url = action_input.get("url", "").strip()
    if not url:
        return {"status": "error", "error": "No URL provided. Include a 'url' field."}

    # SSRF protection
    safe, reason = _is_url_safe(url)
    if not safe:
        return {"status": "error", "error": f"URL blocked: {reason}"}

    try:
        async with httpx.AsyncClient(
            timeout=30,
            follow_redirects=True,
            max_redirects=5,
        ) as client:
            resp = await client.get(url)
            resp.raise_for_status()
            # Check response size before reading full body
            content_length = resp.headers.get("content-length")
            try:
                content_length_int = int(content_length) if content_length else 0
            except (ValueError, TypeError):
                content_length_int = 0
            if content_length_int > 5_000_000:
                return {"status": "error", "error": "Response too large (>5MB). Skipping."}
            html = resp.text
    except httpx.HTTPError as e:
        return {"status": "error", "error": f"Failed to fetch URL: {str(e)}"}

    # Strip HTML tags and collapse whitespace
    text = re.sub(r'<[^>]+>', '', html)
    text = re.sub(r'\s+', ' ', text).strip()
    # Limit to 50k chars to stay within context limits
    text = text[:50000]

    return {"status": "success", "url": url, "content": text, "length": len(text)}


async def _save_run_memory(run: AgentRun, agent: Agent, db: AsyncSession):
    """Save a Memory entry summarizing what the agent did during this run."""
    steps = run.steps or []
    step_summaries = []
    final_answer = None
    for step in steps:
        if "final_answer" in step:
            final_answer = step["final_answer"]
        elif "tool" in step:
            status = step.get("tool_status", "unknown")
            step_summaries.append(f"- Used {step['tool']} ({status})")

    summary_parts = [f"Agent '{agent.name}' completed run {run.id}."]
    if step_summaries:
        summary_parts.append("Actions taken:")
        summary_parts.extend(step_summaries)
    if final_answer:
        summary_parts.append(f"Result: {final_answer[:500]}")
    summary_parts.append(f"Total steps: {run.total_steps}, Cost: ${run.total_cost:.4f}")

    memory = Memory(
        user_id=agent.user_id,
        type="agent",
        content="\n".join(summary_parts),
        tags=["agent_run", agent.name],
        workflow_id=None,
        workflow_name=agent.name or "",
        relevance=1.0,
    )
    db.add(memory)
    await db.commit()


async def _fail_run(run: AgentRun, db: AsyncSession, error: str):
    """Mark a run as failed."""
    run.status = "failed"
    run.steps = (run.steps or []) + [{
        "step": (run.total_steps or 0) + 1,
        "thought": "Run failed",
        "error": error,
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }]
    run.completed_at = datetime.now(timezone.utc)
    await db.commit()
