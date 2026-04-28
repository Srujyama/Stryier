"""Stryda × Pydantic AI — community-grade example.

Status: **community-grade** — works against the public Pydantic AI API
at the time of writing, but is not yet covered by Stryda CI. Open an
issue if your version exposes a different shape.

The pattern: Pydantic AI registers tools on an ``Agent`` via the
``@agent.tool`` (or ``@agent.tool_plain``) decorator. We govern at the
function body by wrapping the underlying call in ``stryda_sdk.governed``
so every invocation hits Stryda's check_action → record_outcome
handshake.

Install:

    pip install stryda-sdk pydantic-ai

Run:

    STRYDA_API_KEY=stryda_live_... \\
    OPENAI_API_KEY=sk-... \\
    python packages/stryda-sdk-python/examples/pydantic_ai_governed_tool.py
"""

from __future__ import annotations

from typing import Any

try:
    from pydantic_ai import Agent, RunContext
except ImportError as e:  # pragma: no cover
    raise ImportError(
        "This example requires pydantic-ai — install with `pip install pydantic-ai`."
    ) from e

from stryda_sdk import (
    DeniedError,
    PendingApprovalError,
    StrydaClient,
    governed,
)


# Build one Stryda client per agent process (it's HTTP-pooled).
stryda = StrydaClient()


# Pydantic AI passes a ``RunContext`` as the first arg to ``@tool``-
# decorated functions; ``@tool_plain`` skips it. Use whichever fits.
agent = Agent(
    "openai:gpt-4o",
    system_prompt="Resolve refund requests within policy.",
)


@agent.tool_plain
def issue_refund(charge_id: str, amount_cents: int) -> str:
    """Refund a Stripe charge.

    Returns the refund ID on success, the deny reason on policy block,
    or the escalation_id when human approval is required. Pydantic AI
    feeds this string back to the model as the tool result, so the
    LLM can reason about the next step.
    """
    try:
        with governed(
            stryda,
            tool="stripe.create_refund",
            action_type="payments.refund",
            args={"charge_id": charge_id, "amount_cents": amount_cents},
            cost_estimate=amount_cents / 100,
            agent_id="pydantic-ai-billing",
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


def main() -> None:
    result = agent.run_sync("Refund charge ch_abc123 for $42.00.")
    print(result.data)


if __name__ == "__main__":
    main()
