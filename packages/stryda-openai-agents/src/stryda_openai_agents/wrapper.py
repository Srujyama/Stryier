"""``govern()`` — wrap an OpenAI Agents ``FunctionTool`` in a Stryda decision.

Construct a new ``FunctionTool`` whose ``on_invoke_tool`` runs Stryda's
``check_action`` → original ``on_invoke_tool`` → ``record_outcome``
handshake. Same name/description/schema; the LLM sees an identical tool.

The OpenAI Agents tool entry point is async (``Awaitable``), so we use
``stryda_sdk``'s sync client via ``asyncio.to_thread`` to avoid blocking
the agent loop. Switch to ``AsyncStrydaClient`` when caller demand and
SDK convergence justify the second code path.
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import time
from typing import Any, Callable, Optional

try:
    from agents import FunctionTool  # OpenAI Agents SDK
except ImportError as e:  # pragma: no cover
    raise ImportError(
        "stryda-openai-agents requires openai-agents (>=0.1). "
        "Install with `pip install openai-agents`."
    ) from e

from stryda_sdk import StrydaClient, StrydaError


def _deny_message(tool_name: str, reason: str) -> str:
    return (
        f"[stryda:denied] {tool_name} was not run. "
        f"Reason: {reason or 'action blocked by policy'}."
    )


def _escalate_message(tool_name: str, reason: str, escalation_id: Optional[str]) -> str:
    esc = f" (escalation_id={escalation_id})" if escalation_id else ""
    return (
        f"[stryda:pending_approval] {tool_name} is awaiting human approval{esc}. "
        f"Reason: {reason or 'policy requires approval'}."
    )


def _parse_args(raw: str) -> dict:
    """OpenAI Agents passes ``on_invoke_tool`` a JSON string from the LLM.

    Treat malformed JSON as ``{}`` so a Stryda check still happens — the
    underlying tool is the one that handles arg validation, and we don't
    want to bypass governance just because the LLM produced bad JSON.
    """
    try:
        parsed = json.loads(raw or "{}")
        return parsed if isinstance(parsed, dict) else {"input": parsed}
    except (TypeError, ValueError):
        return {"input": raw}


def _extract_provider_ref(result: Any) -> str:
    if isinstance(result, dict):
        for key in ("id", "provider_ref", "refund_id", "charge_id", "message_id"):
            v = result.get(key)
            if isinstance(v, str) and v:
                return v[:512]
    return ""


def _derive_idempotency_key(agent_id: str, tool_name: str, action_type: str, args: dict) -> str:
    """Deterministic idempotency_key bound to (agent, tool, action, args).

    Without an idempotency_key the backend treats every check_action as
    fresh and creates a new escalation row. That breaks the obvious user
    flow: approve once on Stryda, then re-run the agent and have the
    same call go through. With this key, the second check_action replays
    the prior decision (now ``allow``) per
    ``backend/mcp/tools/governance.py:_replay_prior_decision``.

    Canonicalise args via sorted-key JSON so semantically-identical
    arg dicts produce the same key. ``default=str`` keeps non-JSON
    objects (datetimes, Decimals) from killing the hash; the worst
    case is a slight key drift on those types, which produces a fresh
    decision — i.e. fail-safe.
    """
    try:
        canonical_args = json.dumps(args or {}, sort_keys=True, separators=(",", ":"), default=str)
    except Exception:  # noqa: BLE001 — never fail a check over digesting
        canonical_args = repr(args)
    digest = hashlib.sha256(
        f"{agent_id}|{tool_name}|{action_type}|{canonical_args}".encode("utf-8")
    ).hexdigest()
    # 32 hex chars = 128 bits of entropy. Backend caps idempotency_key
    # at 128 chars (see governance.py _CHECK_ACTION_SCHEMA), so we have
    # huge headroom; 32 keeps logs readable.
    return f"oa-{digest[:32]}"


def govern(
    tool: FunctionTool,
    *,
    action_type: str,
    stryda_client: StrydaClient,
    agent_id: str = "openai-agents",
    cost_estimator: Optional[Callable[[dict], float]] = None,
    approval_poll_seconds: float = 300.0,
    approval_poll_interval_seconds: float = 2.0,
) -> FunctionTool:
    """Return a new ``FunctionTool`` that runs ``tool`` through Stryda.

    Parameters
    ----------
    tool
        The OpenAI Agents ``FunctionTool`` to govern. Typically produced
        by ``@function_tool`` on a function in your agent module.
    action_type
        The Stryda action_type used for policy lookup (e.g.
        ``"payments.refund"``). Stryda regex: ``^[a-z][a-z0-9_.]{0,63}$``.
    stryda_client
        A ready ``StrydaClient`` (use ``StrydaClient()`` to read
        ``STRYDA_API_KEY`` from the environment).
    agent_id
        Logical agent name for ledger correlation. Defaults to
        ``"openai-agents"``.
    cost_estimator
        Optional ``callable(args_dict) -> float`` returning the dollar
        cost estimate the policy engine evaluates against
        ``max_cost_per_call``. Defaults to ``0.0``.
    approval_poll_seconds
        When Stryda escalates the call for human approval, the wrapper
        re-checks the same call (same idempotency_key) on a backoff
        until the escalation resolves or this many seconds elapse.
        Default 300s (5 min). Set to ``0`` to disable polling — the
        wrapper then returns ``[stryda:pending_approval]`` immediately
        on escalate, and the user must re-invoke the agent after
        approving on the dashboard. Disable when running in a non-
        interactive context where blocking is unacceptable.
    approval_poll_interval_seconds
        Initial poll interval. Doubles up to a 30-second cap on each
        poll (capped exponential backoff) so a long approval wait
        doesn't hammer the backend. Default 2s.
    """
    inner_invoke = tool.on_invoke_tool
    tool_name = tool.name

    async def _governed_invoke(ctx: Any, raw_args: str) -> Any:
        call_args = _parse_args(raw_args)

        cost_estimate = 0.0
        if cost_estimator is not None:
            try:
                cost_estimate = float(cost_estimator(call_args))
            except Exception:  # noqa: BLE001 — user code; don't fail over it
                cost_estimate = 0.0

        # Deterministic idempotency_key — same (agent, tool, action,
        # args) → same key. Without it, an escalation approved on the
        # Stryda dashboard would never bind to the next agent run; each
        # run would create a new escalation forever. With it, the
        # backend's _replay_prior_decision promotes escalate→allow once
        # the approver clicks through.
        idempotency_key = _derive_idempotency_key(agent_id, tool_name, action_type, call_args)

        # check_action — sync; run on a worker thread so we don't block the
        # asyncio loop the OpenAI Agents runner uses. Transport failures
        # propagate (fail closed — never silently allow on Stryda outage).
        check = await asyncio.to_thread(
            stryda_client.check_action,
            tool=tool_name,
            action_type=action_type,
            args=call_args,
            cost_estimate=cost_estimate,
            agent_id=agent_id,
            idempotency_key=idempotency_key,
        )
        decision = check.get("decision") or "denied"
        check_id = check.get("check_id") or ""
        reason = check.get("reason") or ""

        # Escalation polling: re-call check_action with the same
        # idempotency_key until either a terminal decision arrives or
        # we hit the user-configured time budget. Polling is opt-out
        # via approval_poll_seconds=0 because the alternative — return
        # pending immediately — is what produced the "approve, re-run,
        # approve, re-run" loop users hit before this was added.
        if decision == "escalated" and approval_poll_seconds > 0:
            check, decision, check_id, reason = await _poll_until_resolved(
                stryda_client=stryda_client,
                tool_name=tool_name,
                action_type=action_type,
                args=call_args,
                cost_estimate=cost_estimate,
                agent_id=agent_id,
                idempotency_key=idempotency_key,
                initial_check=check,
                deadline_at=time.monotonic() + approval_poll_seconds,
                interval_seconds=max(0.1, approval_poll_interval_seconds),
            )

        if decision == "denied":
            await asyncio.to_thread(
                _safe_record,
                stryda_client, tool_name, action_type, agent_id,
                check_id, "cancelled", 0, "", "",
            )
            return _deny_message(tool_name, reason)
        if decision == "escalated":
            await asyncio.to_thread(
                _safe_record,
                stryda_client, tool_name, action_type, agent_id,
                check_id, "cancelled", 0, "", "",
            )
            return _escalate_message(tool_name, reason, check.get("escalation_id"))

        # Authorized — delegate to the wrapped tool's invoke.
        started = time.monotonic()
        try:
            result = await inner_invoke(ctx, raw_args)
        except BaseException as e:
            latency_ms = int((time.monotonic() - started) * 1000)
            await asyncio.to_thread(
                _safe_record,
                stryda_client, tool_name, action_type, agent_id,
                check_id, "error", latency_ms, "", str(e)[:2_000],
            )
            raise

        latency_ms = int((time.monotonic() - started) * 1000)
        provider_ref = _extract_provider_ref(result)
        await asyncio.to_thread(
            _safe_record,
            stryda_client, tool_name, action_type, agent_id,
            check_id, "success", latency_ms, provider_ref, "",
        )
        return result

    # Build a new FunctionTool with the governed invoke. We forward
    # everything that affects LLM behavior; the private/SDK-internal
    # fields keep their defaults from the dataclass.
    return FunctionTool(
        name=tool.name,
        description=tool.description,
        params_json_schema=tool.params_json_schema,
        on_invoke_tool=_governed_invoke,
        strict_json_schema=tool.strict_json_schema,
        is_enabled=tool.is_enabled,
        tool_input_guardrails=tool.tool_input_guardrails,
        tool_output_guardrails=tool.tool_output_guardrails,
        needs_approval=tool.needs_approval,
        timeout_seconds=tool.timeout_seconds,
        timeout_behavior=tool.timeout_behavior,
        timeout_error_function=tool.timeout_error_function,
    )


async def _poll_until_resolved(
    *,
    stryda_client: StrydaClient,
    tool_name: str,
    action_type: str,
    args: dict,
    cost_estimate: float,
    agent_id: str,
    idempotency_key: str,
    initial_check: dict,
    deadline_at: float,
    interval_seconds: float,
) -> tuple[dict, str, str, str]:
    """Re-call check_action on a backoff until escalate flips or we time out.

    The backend's idempotency replay (governance.py:_replay_prior_decision)
    is the engine here: same idempotency_key + same args returns the prior
    decision OR — if the linked escalation has been approved/rejected —
    promotes that decision to allow/deny. So polling check_action *is*
    polling the escalation; no separate /escalations endpoint needed (and
    the SDK's x-api-key wouldn't authenticate against the user-session
    governance routes anyway).

    Returns (check_payload, decision, check_id, reason). On timeout the
    last escalate response is returned untouched, so the caller falls
    through to the existing pending-approval message path.
    """
    check = initial_check
    decision = check.get("decision") or "escalated"
    check_id = check.get("check_id") or ""
    reason = check.get("reason") or ""
    delay = interval_seconds

    while decision == "escalated":
        remaining = deadline_at - time.monotonic()
        if remaining <= 0:
            break
        await asyncio.sleep(min(delay, remaining))

        try:
            check = await asyncio.to_thread(
                stryda_client.check_action,
                tool=tool_name,
                action_type=action_type,
                args=args,
                cost_estimate=cost_estimate,
                agent_id=agent_id,
                idempotency_key=idempotency_key,
            )
        except StrydaError:
            # Transport blip mid-poll: hold the prior escalated decision
            # and let the next loop tick retry. We do NOT silently allow
            # — if the deadline expires while transport is broken, the
            # caller still sees pending_approval.
            delay = min(delay * 2, 30.0)
            continue

        decision = check.get("decision") or decision
        check_id = check.get("check_id") or check_id
        reason = check.get("reason") or reason
        # Capped exponential backoff: avoids hammering the backend on a
        # 5-minute approval wait while still flipping to allow within a
        # few seconds of a quick approval.
        delay = min(delay * 2, 30.0)

    return check, decision, check_id, reason


def _safe_record(
    client: StrydaClient,
    tool_name: str,
    action_type: str,
    agent_id: str,
    check_id: str,
    outcome: str,
    latency_ms: int,
    provider_ref: str,
    error: str,
) -> None:
    """Best-effort record_outcome — never raise.

    The action either happened or didn't; failing to record is a ledger
    gap, not a contract-level error the caller should see. Transport
    failures on ``check_action`` DO raise (in ``govern``) because that's
    the gate.
    """
    if not check_id:
        return
    try:
        client.record_outcome(
            tool=tool_name,
            action_type=action_type,
            check_id=check_id,
            outcome=outcome,
            latency_ms=latency_ms,
            provider_ref=provider_ref,
            error=error,
            agent_id=agent_id,
        )
    except StrydaError:
        return


__all__ = ["govern"]
