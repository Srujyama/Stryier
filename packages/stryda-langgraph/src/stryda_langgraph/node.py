"""The ``stryda_policy_node`` factory.

Pre-built LangGraph node that sits between the agent LLM and the tool
executor. For every tool call in the last ``AIMessage`` the node fires
``stryda.check_action`` in parallel and aggregates the result.

State expectations:

* Input — the graph's state must expose ``messages`` as a sequence whose
  last element is the LLM's ``AIMessage`` (with ``tool_calls``
  populated). This matches LangGraph's standard ``MessagesState``
  pattern and the ``create_react_agent`` scaffolding.

* Output (state delta) — three keys:

  * ``stryda_decision``: ``"allow" | "deny" | "escalate"`` — the
    aggregate verdict across all tool calls in this step.
  * ``stryda_attestations``: ``list[dict]`` — one entry per tool call
    with ``tool_call_id``, ``tool``, ``decision``, ``reason``,
    ``check_id``, ``escalation_id``.
  * ``messages`` (only on deny/escalate) — a ``ToolMessage`` per blocked
    call so the agent LLM sees the policy reason on its next turn
    instead of looping on the same call.

Transport failures on ``check_action`` propagate as
:class:`stryda_sdk.StrydaError` — the graph halts rather than silently
bypass governance.
"""

from __future__ import annotations

import asyncio
from typing import Any, Callable, Optional

from langchain_core.messages import AIMessage, ToolMessage

from stryda_sdk import StrydaClient


def _action_type_for(tool_name: str, action_type_map: dict) -> str:
    if tool_name in action_type_map:
        return action_type_map[tool_name]
    safe = tool_name.lower().replace(" ", "_").replace("-", "_")
    safe = "".join(ch for ch in safe if ch.isalnum() or ch in "._")
    return safe or "langgraph.tool"


def _aggregate(per_call: list[dict]) -> str:
    """Aggregate per-call decisions. Strictest wins so a single deny or
    escalate halts the whole step — we never let a batch get partially
    executed."""
    if any(c["decision"] == "deny" for c in per_call):
        return "deny"
    if any(c["decision"] == "escalate" for c in per_call):
        return "escalate"
    return "allow"


def _extract_tool_calls(state: dict) -> tuple[list[dict], Optional[str]]:
    """Pull tool calls off the last ``AIMessage``.

    Returns ``(tool_calls, error_reason)``. If no ``AIMessage`` is
    present or it has no tool calls, returns ``([], reason)`` so the
    caller can short-circuit cleanly.
    """
    messages = state.get("messages") or []
    if not messages:
        return [], "no messages in state"
    last = messages[-1]
    if not isinstance(last, AIMessage):
        return [], f"last message is {type(last).__name__}, not AIMessage"
    tool_calls = getattr(last, "tool_calls", None) or []
    if not tool_calls:
        return [], "no tool calls on last AIMessage"
    return list(tool_calls), None


def _check_one(
    client: StrydaClient,
    *,
    tool_call: dict,
    action_type: str,
    agent_id: str,
) -> dict:
    """One ``check_action`` call, normalized into the per-call record
    we write onto state."""
    tool_name = str(tool_call.get("name") or "")
    call_args = dict(tool_call.get("args") or {})
    tool_call_id = str(tool_call.get("id") or "")

    body = client.check_action(
        tool=tool_name,
        action_type=action_type,
        args=call_args,
        agent_id=agent_id,
    )
    raw_decision = body.get("decision") or "denied"
    # Wire uses "authorized/denied/escalated"; normalize to
    # "allow/deny/escalate" for the conditional edge lambda.
    decision = {
        "authorized": "allow",
        "denied": "deny",
        "escalated": "escalate",
    }.get(raw_decision, "deny")

    return {
        "tool_call_id": tool_call_id,
        "tool": tool_name,
        "decision": decision,
        "reason": body.get("reason") or "",
        "check_id": body.get("check_id") or "",
        "escalation_id": body.get("escalation_id"),
        "approval_poll_url": body.get("approval_poll_url"),
    }


def _blocked_tool_message(attestation: dict) -> ToolMessage:
    """Synthesize a ``ToolMessage`` the agent will read on its next turn.

    Without this, a denied/escalated call leaves the agent with an
    open-loop tool call and no reply — most prompt templates then loop.
    Feeding the policy reason back as a tool result lets the model
    course-correct.
    """
    decision = attestation["decision"]
    reason = attestation["reason"] or "blocked by policy"
    tool = attestation["tool"]
    if decision == "deny":
        content = f"[stryda:denied] {tool} was not run. Reason: {reason}."
    else:
        esc = attestation.get("escalation_id")
        esc_note = f" (escalation_id={esc})" if esc else ""
        content = (
            f"[stryda:pending_approval] {tool} is awaiting approval{esc_note}. "
            f"Reason: {reason}."
        )
    return ToolMessage(
        content=content,
        tool_call_id=attestation["tool_call_id"] or "unknown",
        name=tool,
    )


def stryda_policy_node(
    *,
    stryda_client: StrydaClient,
    action_type_map: Optional[dict] = None,
    agent_id: str = "langgraph-agent",
) -> Callable[[dict], dict]:
    """Return a LangGraph node callable bound to ``stryda_client``.

    The returned callable is ``async`` so LangGraph can interleave
    ``check_action`` calls with other async work in the graph.
    Synchronous graphs still work — LangGraph awaits async nodes
    internally when present.

    Parameters
    ----------
    stryda_client
        A ready ``StrydaClient``. Reuse one per process for pooling.
    action_type_map
        Optional ``{tool_name: action_type}``. Unmapped tools fall
        back to a sanitized lowercase version of the tool name.
    agent_id
        Logical agent name on ledger rows. Default ``"langgraph-agent"``.
    """
    mapping = dict(action_type_map or {})

    async def _node(state: dict) -> dict:
        tool_calls, err = _extract_tool_calls(state)
        if err:
            # No tool calls to govern — emit an allow so the graph can
            # route past the policy node on normal "assistant reply"
            # turns. Without this the graph hangs on every non-tool
            # step.
            return {"stryda_decision": "allow", "stryda_attestations": []}

        # Fire check_action for every tool call in parallel. The SDK
        # client is sync; offload each call to a thread so Stryda's
        # per-call latency doesn't serialize.
        coros = [
            asyncio.to_thread(
                _check_one,
                stryda_client,
                tool_call=tc,
                action_type=_action_type_for(
                    str(tc.get("name") or ""), mapping
                ),
                agent_id=agent_id,
            )
            for tc in tool_calls
        ]
        attestations: list[dict] = await asyncio.gather(*coros)

        decision = _aggregate(attestations)

        delta: dict[str, Any] = {
            "stryda_decision": decision,
            "stryda_attestations": attestations,
        }

        # On deny/escalate, emit ToolMessages so the LLM sees the
        # rejection on its next turn. LangGraph's default state reducer
        # for ``messages`` is ``add_messages``, which appends; returning
        # raw ToolMessages here is the idiomatic way to push them in.
        if decision != "allow":
            blocked = [
                _blocked_tool_message(a)
                for a in attestations
                if a["decision"] != "allow"
            ]
            if blocked:
                delta["messages"] = blocked

        return delta

    return _node


__all__ = ["stryda_policy_node"]
