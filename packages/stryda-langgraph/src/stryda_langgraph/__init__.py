"""stryda-langgraph — governance node for LangGraph state machines.

Usage::

    from langgraph.graph import StateGraph, END
    from stryda_langgraph import stryda_policy_node

    graph = StateGraph(AgentState)
    graph.add_node("agent", agent_llm_node)
    graph.add_node(
        "policy_check",
        stryda_policy_node(stryda_client=stryda),
    )
    graph.add_node("tool_executor", ToolNode(tools))

    graph.add_edge("agent", "policy_check")
    graph.add_conditional_edges(
        "policy_check",
        lambda s: s["stryda_decision"],
        {"allow": "tool_executor", "deny": "agent", "escalate": END},
    )

The node reads the last ``AIMessage`` in ``state["messages"]``, fires
``stryda.check_action`` for every tool call in parallel, and writes
``stryda_decision`` + ``stryda_attestations`` back into state.

The aggregate decision is the strictest per-call verdict: any ``deny``
makes the whole step ``deny``; any ``escalate`` makes it ``escalate``;
otherwise ``allow``. Fail-closed by design.
"""

from __future__ import annotations

from .node import stryda_policy_node

__version__ = "0.1.0"

__all__ = [
    "stryda_policy_node",
    "__version__",
]
