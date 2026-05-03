# stryda-openai-agents

Drop Stryda governance in front of every tool call your OpenAI Agents SDK agents make.

This adapter takes a `FunctionTool` and returns a new `FunctionTool` whose `on_invoke_tool` runs through Stryda's `check_action` → execute → `record_outcome` pipeline. The governed tool keeps the same `name`, `description`, and `params_json_schema` — the LLM sees an identical tool, but every call is now governed.

## Install

```bash
pip install stryda-sdk stryda-openai-agents
```

## Quick start

```python
import os, stripe
from agents import Agent, Runner, function_tool
from stryda_sdk import StrydaClient
from stryda_openai_agents import govern


@function_tool
def issue_refund(charge_id: str, amount_cents: int) -> dict:
    """Refund a Stripe charge."""
    r = stripe.Refund.create(charge=charge_id, amount=amount_cents)
    return {"id": r["id"], "amount_cents": amount_cents}


# Reads STRYDA_API_KEY from the environment.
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
    tools=[governed_refund],  # ← drop the governed tool in
)

result = Runner.run_sync(billing_agent, "Refund ch_xxx for $42")
```

## Behaviour

- **Authorized** — the wrapped tool runs. `record_outcome(outcome="success")` writes a ledger row with the real latency + any provider_ref the tool returned (extracted from `id` / `provider_ref` / `refund_id` / `charge_id` / `message_id` keys).
- **Denied** — the wrapped tool does **not** run. The wrapper returns `[stryda:denied] <name> was not run. Reason: <reason>` to the LLM. A `cancelled` ledger row still lands.
- **Escalated** — the wrapper waits for a human to resolve the escalation in the Stryda dashboard, polling for up to `approval_poll_seconds` (default `300` = 5 min) on a capped exponential backoff. On approval the wrapped tool runs and `success` is recorded; on rejection the wrapper returns `[stryda:denied]` and records `cancelled`. If the budget expires while still pending, the wrapper returns `[stryda:pending_approval] ... escalation_id=<id>` and records `cancelled`. Set `approval_poll_seconds=0` to disable polling and return pending immediately (use this in non-interactive contexts where blocking is unacceptable). The wrapper sends a deterministic `idempotency_key` derived from `(agent_id, tool, action_type, args)` so repeated runs collide on the same decision rather than re-escalating.
- **Wrapped tool raises** — records `error` with the exception string, then re-raises. **Important:** the OpenAI Agents SDK's default `@function_tool` decorator swallows exceptions and returns a canned error string ("An error occurred while running the tool..."), so the wrapper records `success` (it can't see the exception). Pass `failure_error_function=None` to `@function_tool` if you want tool failures to land as `error` rows on the ledger.
- **Stryda unreachable** — raises `StrydaError`. **Governance is non-optional.**

## Cost estimates

Pass a `cost_estimator` callable to thread the policy engine's budget caps:

```python
governed = govern(
    refund_tool,
    action_type="payments.refund",
    stryda_client=stryda,
    cost_estimator=lambda args: args["amount_cents"] / 100,
)
```

The estimator runs before `check_action`. Policies with `max_cost_per_call` see this value.

## Async

The OpenAI Agents SDK's tool entry point is async. Stryda's sync HTTP client runs on a worker thread (`asyncio.to_thread`) so we don't block the runner's event loop. If you need fully native async, the SDK ships an `AsyncStrydaClient` — open an issue if you'd like the adapter to support it.

## Where this fits

This is a **Layer 3 SDK adapter** — your process still calls Stripe / Twilio / OpenAI directly with your own credentials. Stryda only sits in front of the decision and behind the receipt. For agents that already speak MCP, use `/api/mcp` directly instead.

See [Stryda's system architecture](https://github.com/Srujyama/Stryda/blob/main/docs/system-architecture.md) for the full picture.
