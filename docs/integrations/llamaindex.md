# Stryda × LlamaIndex

Reference example — `packages/stryda-sdk-python/examples/llamaindex_governed_tool.py`.

Status: **community-grade.** Tested manually against modern llama-index; not yet covered by Stryda CI.

## Install

> **Pre-launch:** install `stryda-sdk` from the monorepo — see [SDK quickstart §0](../sdk-quickstart.md#0-install-the-sdk).

```bash
pip install stryda-sdk llama-index llama-index-llms-openai
export STRYDA_API_KEY=stryda_live_...
export OPENAI_API_KEY=sk-...
```

## Wrap the body of a function before passing to `FunctionTool.from_defaults`

```python
from llama_index.core.tools import FunctionTool
from llama_index.core.agent import ReActAgent
from llama_index.llms.openai import OpenAI
from stryda_sdk import StrydaClient, governed, DeniedError, PendingApprovalError

stryda = StrydaClient()


def issue_refund(charge_id: str, amount_cents: int) -> str:
    """Refund a Stripe charge."""
    try:
        with governed(
            stryda,
            tool="stripe.create_refund",
            action_type="payments.refund",
            args={"charge_id": charge_id, "amount_cents": amount_cents},
            cost_estimate=amount_cents / 100,
            agent_id="llamaindex-billing",
        ) as decision:
            # Your real Stripe call.
            refund_id = f"re_{charge_id[-3:]}"
            decision.record_outcome(
                status="succeeded",
                cost_usd=amount_cents / 100,
                provider_ref=refund_id,
            )
            return f"Refunded {amount_cents} cents on {charge_id}."
    except DeniedError as e:
        return f"[stryda:denied] {e.reason}"
    except PendingApprovalError as e:
        return f"[stryda:pending_approval] escalation_id={e.escalation_id}"


refund_tool = FunctionTool.from_defaults(
    fn=issue_refund,
    name="issue_refund",
    description="Refund a Stripe charge. Args: charge_id (str), amount_cents (int).",
)

agent = ReActAgent.from_tools(
    tools=[refund_tool],
    llm=OpenAI(model="gpt-4o"),
)
print(agent.chat("Refund charge ch_abc123 for $42.00."))
```

## See also

- [Quickstart](../sdk-quickstart.md)
- [Full example file](https://github.com/Srujyama/Stryda/blob/main/packages/stryda-sdk-python/examples/llamaindex_governed_tool.py)
