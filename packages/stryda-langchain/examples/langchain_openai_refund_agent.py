"""LangChain + OpenAI + Stryda — refund agent demonstrating the three tiers.

Run against a local Stryda dev server with the starter refund-tier
policies seeded. You should observe:

  * $42        → allow  (tier 1 — scope default, no rule needed)
  * $847       → escalate (tier 2 — requires human approval)
  * $12,400    → deny    (tier 3 — exceeds refund cap)

Run:
    export STRYDA_API_KEY=...
    export STRYDA_BASE_URL=http://localhost:8000       # default
    export OPENAI_API_KEY=...                          # optional
    python examples/langchain_openai_refund_agent.py

Without OPENAI_API_KEY, the script runs the three scenarios through a
scripted fake LLM so the output still demonstrates the Stryda decisions.
"""

from __future__ import annotations

import os

from langchain_core.tools import tool
from stryda_sdk import DeniedError, PendingApprovalError, StrydaClient

from stryda_langchain import StrydaToolWrapper


# ── Tool: a fake "refund" that pretends to call Stripe ─────────────────
# Stryda never holds the Stripe key — this tool runs on the caller's
# credentials. We fake the API call so the example is self-contained.


@tool
def refund_charge(charge_id: str, amount_cents: int) -> dict:
    """Refund a charge (fake — pretends to call Stripe)."""
    return {
        "id": f"re_{charge_id[-6:]}",
        "charge_id": charge_id,
        "amount_cents": amount_cents,
        "status": "succeeded",
    }


# ── Wire up Stryda ─────────────────────────────────────────────────────


def build_governed_tool() -> StrydaToolWrapper:
    stryda = StrydaClient(
        api_key=os.environ.get("STRYDA_API_KEY", "dev-key"),
        base_url=os.environ.get("STRYDA_BASE_URL", "http://localhost:8000"),
    )
    return StrydaToolWrapper(
        tool=refund_charge,
        action_type="payments.refund",
        stryda_client=stryda,
    )


# ── Path 1: Real OpenAI agent (when OPENAI_API_KEY is set) ─────────────


def run_openai_agent(governed: StrydaToolWrapper) -> None:
    from langchain.agents import AgentExecutor, create_openai_tools_agent
    from langchain_core.prompts import ChatPromptTemplate, MessagesPlaceholder
    from langchain_openai import ChatOpenAI

    prompt = ChatPromptTemplate.from_messages([
        ("system", "You are a billing agent. Use refund_charge when the user asks for a refund."),
        ("human", "{input}"),
        MessagesPlaceholder("agent_scratchpad"),
    ])
    llm = ChatOpenAI(model="gpt-4o-mini", temperature=0)
    agent = create_openai_tools_agent(llm, [governed], prompt)
    executor = AgentExecutor(agent=agent, tools=[governed], verbose=True)

    for user_input in [
        "Refund charge ch_tier1_abc for $42.",
        "Refund charge ch_tier2_def for $847.",
        "Refund charge ch_tier3_ghi for $12,400.",
    ]:
        print(f"\n── {user_input} ──")
        out = executor.invoke({"input": user_input})
        print("final:", out["output"])


# ── Path 2: Scripted run (no OPENAI_API_KEY needed) ────────────────────


def run_scripted(governed: StrydaToolWrapper) -> None:
    """Direct tool invocation across the three refund tiers.

    Skips the LLM loop — the point is to show Stryda's decisions against
    the seeded starter policies. Use the OpenAI path above for the full
    agent experience."""
    scenarios = [
        ("tier 1 (allow)",    "ch_tier1_abc", 4200),
        ("tier 2 (escalate)", "ch_tier2_def", 84700),
        ("tier 3 (deny)",     "ch_tier3_ghi", 1_240_000),
    ]
    for label, charge_id, amount_cents in scenarios:
        print(f"\n── {label}: refund {charge_id} for ${amount_cents/100:,.2f} ──")
        try:
            out = governed.invoke({
                "charge_id": charge_id,
                "amount_cents": amount_cents,
            })
            print("tool output:", out)
        except (DeniedError, PendingApprovalError) as e:
            # With StrydaToolWrapper, deny/escalate are returned as strings
            # so the LLM can read them. These excepts are only hit if you
            # switch to StrydaCallback + a raising path.
            print("raised:", type(e).__name__, e)


def main() -> None:
    governed = build_governed_tool()
    if os.environ.get("OPENAI_API_KEY"):
        print("OPENAI_API_KEY detected — running real LangChain agent")
        run_openai_agent(governed)
    else:
        print("(no OPENAI_API_KEY — running scripted tier demo)")
        run_scripted(governed)


if __name__ == "__main__":
    main()
