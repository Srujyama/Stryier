"""Stryda × LlamaIndex — community-grade example.

Status: **community-grade** — works against the public LlamaIndex
``FunctionTool`` API at the time of writing, but is not yet covered by
Stryda CI. Open an issue if your LlamaIndex version exposes a different
shape.

The pattern: LlamaIndex agents register tools as ``FunctionTool``
instances. We govern at the function body by wrapping the underlying
call in ``stryda_sdk.governed`` so every invocation hits Stryda's
check_action → record_outcome handshake.

Install:

    pip install stryda-sdk llama-index llama-index-llms-openai

Run:

    STRYDA_API_KEY=stryda_live_... \\
    OPENAI_API_KEY=sk-... \\
    python packages/stryda-sdk-python/examples/llamaindex_governed_tool.py
"""

from __future__ import annotations

try:
    from llama_index.core.tools import FunctionTool
    from llama_index.core.agent import ReActAgent
    from llama_index.llms.openai import OpenAI
except ImportError as e:  # pragma: no cover
    raise ImportError(
        "This example requires llama-index — install with "
        "`pip install llama-index llama-index-llms-openai`."
    ) from e

from stryda_sdk import (
    DeniedError,
    PendingApprovalError,
    StrydaClient,
    governed,
)


stryda = StrydaClient()


def issue_refund(charge_id: str, amount_cents: int) -> str:
    """Refund a Stripe charge.

    Returns the refund ID on success, the deny reason on policy block,
    or the escalation_id when human approval is required. LlamaIndex
    feeds this string back to the agent's reasoning loop.
    """
    try:
        with governed(
            stryda,
            tool="stripe.create_refund",
            action_type="payments.refund",
            args={"charge_id": charge_id, "amount_cents": amount_cents},
            cost_estimate=amount_cents / 100,
            agent_id="llamaindex-billing",
            idempotency_key=f"refund:{charge_id}:{amount_cents}",
        ) as decision:
            # Pretend Stripe call.
            refund_id = f"re_{charge_id[-3:]}"
            decision.record_outcome(
                status="succeeded",
                cost_usd=amount_cents / 100,
                provider_ref=refund_id,
            )
            return f"Refunded {amount_cents} cents on {charge_id} (refund_id={refund_id})."
    except DeniedError as e:
        return f"[stryda:denied] Stryda blocked the refund: {e.reason}"
    except PendingApprovalError as e:
        return (
            f"[stryda:pending_approval] Refund needs approval — "
            f"escalation_id={e.escalation_id}: {e.reason}"
        )


refund_tool = FunctionTool.from_defaults(
    fn=issue_refund,
    name="issue_refund",
    description="Refund a Stripe charge. Args: charge_id (str), amount_cents (int).",
)


def main() -> None:
    agent = ReActAgent.from_tools(
        tools=[refund_tool],
        llm=OpenAI(model="gpt-4o"),
        verbose=False,
    )
    response = agent.chat("Refund charge ch_abc123 for $42.00.")
    print(str(response))


if __name__ == "__main__":
    main()
