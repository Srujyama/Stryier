# Stryda × Pydantic AI

Reference example — `packages/stryda-sdk-python/examples/pydantic_ai_governed_tool.py`.

Status: **community-grade.** Tested manually against modern pydantic-ai; not yet covered by Stryda CI.

## Install

> **Pre-launch:** install `stryda-sdk` from the monorepo — see [SDK quickstart §0](../sdk-quickstart.md#0-install-the-sdk).

```bash
pip install stryda-sdk pydantic-ai
export STRYDA_API_KEY=stryda_live_...
export OPENAI_API_KEY=sk-...
```

## Wrap the body of a `@agent.tool_plain`

```python
from pydantic_ai import Agent
from stryda_sdk import StrydaClient, governed, DeniedError, PendingApprovalError

stryda = StrydaClient()
agent = Agent("openai:gpt-4o", system_prompt="Resolve refund requests within policy.")


@agent.tool_plain
def issue_refund(charge_id: str, amount_cents: int) -> str:
    """Refund a Stripe charge."""
    try:
        with governed(
            stryda,
            tool="stripe.create_refund",
            action_type="payments.refund",
            args={"charge_id": charge_id, "amount_cents": amount_cents},
            cost_estimate=amount_cents / 100,
            agent_id="pydantic-ai-billing",
        ) as decision:
            # Your real Stripe call here.
            refund_id = f"re_{charge_id[-3:]}"
            decision.record_outcome(
                status="succeeded",
                cost_usd=amount_cents / 100,
                provider_ref=refund_id,
            )
            return f"Refunded {amount_cents} cents on {charge_id} (refund_id={refund_id})."
    except DeniedError as e:
        return f"[stryda:denied] {e.reason}"
    except PendingApprovalError as e:
        return f"[stryda:pending_approval] escalation_id={e.escalation_id}: {e.reason}"


result = agent.run_sync("Refund charge ch_abc123 for $42.00.")
print(result.data)
```

Pydantic AI feeds the return value back to the model as the tool result, so the LLM reads the deny / pending-approval string and can adjust its plan.

## See also

- [Quickstart](../sdk-quickstart.md)
- [Full example file](https://github.com/Srujyama/Stryda/blob/main/packages/stryda-sdk-python/examples/pydantic_ai_governed_tool.py)
