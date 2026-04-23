"""LangGraph + Stryda — minimal support-bot graph with the policy node inline.

This wires the Stryda policy node between an LLM node (scripted, so the
example runs without an OpenAI key) and LangGraph's standard ToolNode
tool executor. It demonstrates:

  * `allow`    — the LLM wants a safe `lookup_order` call → runs
  * `escalate` — the LLM wants a tier-2 refund → halts at END with an
                 escalation id
  * `deny`     — the LLM wants a tier-3 refund → graph routes back to
                 the LLM with the policy reason in the message history

Run against a local Stryda dev server with the starter refund policies
seeded:

    export STRYDA_API_KEY=...
    export STRYDA_BASE_URL=http://localhost:8000
    python examples/langgraph_support_bot.py
"""

from __future__ import annotations

import os
from typing import TypedDict

from langchain_core.messages import AIMessage, BaseMessage, HumanMessage, ToolMessage
from langchain_core.tools import tool
from langgraph.graph import END, StateGraph
from langgraph.graph.message import add_messages
from langgraph.prebuilt import ToolNode
from stryda_sdk import StrydaClient
from typing_extensions import Annotated

from stryda_langgraph import stryda_policy_node


# ── Tools ──────────────────────────────────────────────────────────────


@tool
def lookup_order(order_id: str) -> dict:
    """Look up an order."""
    return {"order_id": order_id, "status": "delivered", "total_cents": 12_400}


@tool
def refund_charge(charge_id: str, amount_cents: int) -> dict:
    """Refund a charge."""
    return {
        "id": f"re_{charge_id[-6:]}",
        "charge_id": charge_id,
        "amount_cents": amount_cents,
    }


TOOLS = [lookup_order, refund_charge]


# ── Graph state ────────────────────────────────────────────────────────


class SupportState(TypedDict):
    messages: Annotated[list[BaseMessage], add_messages]
    stryda_decision: str
    stryda_attestations: list[dict]


# ── Scripted LLM node ──────────────────────────────────────────────────
#
# Swap this for a real ChatOpenAI-backed node once OPENAI_API_KEY is
# available. The scripted version cycles through three scenarios so the
# graph demonstrates allow / escalate / deny without an LLM key.


def make_scripted_llm_node() -> callable:
    scenarios = iter([
        ("lookup_order",  {"order_id": "ord_101"}),
        ("refund_charge", {"charge_id": "ch_tier2_def", "amount_cents": 84_700}),
        ("refund_charge", {"charge_id": "ch_tier3_ghi", "amount_cents": 1_240_000}),
    ])

    def _llm(state: SupportState) -> dict:
        try:
            name, args = next(scenarios)
        except StopIteration:
            # Agent has nothing left to do — emit a non-tool reply so the
            # router can END the graph.
            return {"messages": [AIMessage(content="done")]}
        ai = AIMessage(
            content="",
            tool_calls=[{
                "name": name,
                "args": args,
                "id": f"call_{name}",
                "type": "tool_call",
            }],
        )
        return {"messages": [ai]}

    return _llm


# ── Graph ──────────────────────────────────────────────────────────────


def build_graph() -> StateGraph:
    stryda = StrydaClient(
        api_key=os.environ.get("STRYDA_API_KEY", "dev-key"),
        base_url=os.environ.get("STRYDA_BASE_URL", "http://localhost:8000"),
    )

    graph = StateGraph(SupportState)
    graph.add_node("agent", make_scripted_llm_node())
    graph.add_node("policy_check", stryda_policy_node(
        stryda_client=stryda,
        action_type_map={
            "refund_charge": "payments.refund",
            "lookup_order":  "crm.order_lookup",
        },
    ))
    graph.add_node("tool_executor", ToolNode(TOOLS))

    graph.set_entry_point("agent")

    # Route: last message is a tool-call → policy_check; else END.
    def _after_agent(state: SupportState) -> str:
        last = state["messages"][-1]
        return "policy_check" if isinstance(last, AIMessage) and getattr(last, "tool_calls", None) else END

    graph.add_conditional_edges("agent", _after_agent, {
        "policy_check": "policy_check",
        END: END,
    })

    graph.add_conditional_edges(
        "policy_check",
        lambda s: s["stryda_decision"],
        {
            "allow":    "tool_executor",
            "deny":     "agent",     # LLM sees the reason and re-plans
            "escalate": END,         # stop here; human unlocks
        },
    )
    graph.add_edge("tool_executor", "agent")

    return graph.compile()


def main() -> None:
    app = build_graph()
    state = app.invoke({
        "messages": [HumanMessage(content="help me with my order")],
        "stryda_decision": "allow",
        "stryda_attestations": [],
    })
    print("\n── final state ──")
    for m in state["messages"]:
        kind = type(m).__name__
        name = getattr(m, "name", None)
        if isinstance(m, ToolMessage):
            print(f"  {kind} ({name}): {m.content[:120]}")
        else:
            tcs = getattr(m, "tool_calls", None) or []
            print(f"  {kind}: {m.content[:80] if m.content else ''}  tool_calls={[tc['name'] for tc in tcs]}")
    print("\nfinal stryda_decision:", state["stryda_decision"])
    print("attestations:")
    for a in state["stryda_attestations"]:
        print(f"  {a['tool']}: {a['decision']} ({a['reason']})")


if __name__ == "__main__":
    main()
