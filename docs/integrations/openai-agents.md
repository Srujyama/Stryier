# Stryda × OpenAI Agents SDK

Official adapter — `packages/stryda-openai-agents/`.

## Install

> **Pre-launch:** install from the monorepo until we publish to PyPI — see [SDK quickstart §0](../sdk-quickstart.md#0-install-the-sdk).

```bash
pip install stryda-sdk stryda-openai-agents openai-agents
export STRYDA_API_KEY=stryda_live_...
```

## Govern any FunctionTool

```python
from agents import Agent, Runner, function_tool
from stryda_sdk import StrydaClient
from stryda_openai_agents import govern


@function_tool
def issue_refund(charge_id: str, amount_cents: int) -> dict:
    """Refund a Stripe charge."""
    # Your real Stripe call.
    return {"id": f"re_{charge_id[-3:]}"}


stryda = StrydaClient()

governed_refund = govern(
    issue_refund,
    action_type="payments.refund",
    stryda_client=stryda,
    agent_id="billing-bot",
    cost_estimator=lambda args: args["amount_cents"] / 100,
)

billing_agent = Agent(
    name="Billing specialist",
    instructions="Resolve refund requests within policy.",
    tools=[governed_refund],
)
result = Runner.run_sync(billing_agent, "Refund ch_xxx for $42.00")
```

`govern()` returns a new `FunctionTool` with the same `name`, `description`, and `params_json_schema`. The LLM sees an identical tool — only the `on_invoke_tool` is wrapped.

## Note on exception handling

The OpenAI Agents SDK's default `@function_tool` decorator **catches exceptions** in your function and returns a canned error string ("An error occurred while running the tool…"). Stryda can't see those exceptions, so the ledger records `success` even when your underlying call raised.

To get true error governance:

```python
@function_tool(failure_error_function=None)
def issue_refund(charge_id: str, amount_cents: int) -> dict:
    ...
```

With `failure_error_function=None`, exceptions propagate, the wrapper records `error` with the message, then re-raises.

## See also

- [Quickstart](../sdk-quickstart.md)
- [Package README](https://github.com/Srujyama/Stryda/blob/main/packages/stryda-openai-agents/README.md)
