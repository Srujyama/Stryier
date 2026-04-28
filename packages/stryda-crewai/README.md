# stryda-crewai

Drop Stryda governance in front of every tool call your CrewAI agents make.

This adapter wraps any CrewAI `BaseTool` so the call goes through Stryda's `check_action` → execute → `record_outcome` pipeline. The wrapped tool keeps its name, description, and `args_schema` — the LLM sees the same tool, but the call is now governed.

## Install

```bash
pip install stryda-sdk stryda-crewai
```

> **Note on pydantic:** CrewAI 1.14.3 pins `pydantic~=2.11.9`. If pip warns about a version conflict during install (`crewai 1.14.3 requires pydantic~=2.11.9, but you have pydantic 2.13.x which is incompatible`), this is upstream — the install still succeeds and the wrapper works on either version. Pin `pydantic>=2.11,<2.12` in your own project to silence the warning.

## Quick start

```python
import os, stripe
from pydantic import BaseModel, Field
from crewai import Agent, Task, Crew
from crewai.tools import BaseTool
from stryda_sdk import StrydaClient, DeniedError
from stryda_crewai import StrydaCrewToolWrapper


class RefundArgs(BaseModel):
    charge_id: str = Field(..., description="Stripe charge to refund")
    amount_cents: int = Field(..., description="Refund amount in cents")


class RefundTool(BaseTool):
    name: str = "issue_refund"
    description: str = "Refund a Stripe charge."
    args_schema: type[BaseModel] = RefundArgs

    def _run(self, charge_id: str, amount_cents: int) -> dict:
        r = stripe.Refund.create(charge=charge_id, amount=amount_cents)
        return {"id": r["id"], "amount_cents": amount_cents}


# Reads STRYDA_API_KEY from the environment.
stryda = StrydaClient()

governed = StrydaCrewToolWrapper(
    tool=RefundTool(),
    action_type="payments.refund",
    stryda_client=stryda,
    agent_id="billing-bot",
)

billing_agent = Agent(
    role="Billing specialist",
    goal="Resolve refund requests within policy",
    backstory="...",
    tools=[governed],  # ← drop the wrapper in where the original tool lived
)
task = Task(description="Refund ch_xxx for $42.00", agent=billing_agent)
Crew(agents=[billing_agent], tasks=[task]).kickoff()
```

## Behaviour

- **Authorized** — the wrapped tool runs. `record_outcome(outcome="success")` writes a ledger row with the real latency + any provider_ref the tool returned.
- **Denied** — the wrapped tool does **not** run. The wrapper returns `[stryda:denied] <name> was not run. Reason: <reason>` so the LLM reads it and can adjust its plan. A `cancelled` ledger row still lands.
- **Escalated** — same shape as denied; the wrapper returns `[stryda:pending_approval] ... escalation_id=<id>` and records a `cancelled` outcome. Resolve the escalation in the Stryda dashboard, then re-run with the same `idempotency_key`.
- **Wrapped tool raises** — the wrapper records `error` with the exception string, then re-raises.
- **Stryda unreachable** — the wrapper raises `StrydaError`. **Governance is non-optional.** A transport failure does not silently allow the call.

## Cost estimates

Pass a `cost_estimator` callable to thread the policy engine's budget caps:

```python
governed = StrydaCrewToolWrapper(
    tool=RefundTool(),
    action_type="payments.refund",
    stryda_client=stryda,
    cost_estimator=lambda args: args["amount_cents"] / 100,
)
```

The estimator runs before `check_action`. Policies with `max_cost_per_call` see this value.

## Async

CrewAI's `BaseTool` is sync-only as of v0.30. If async support lands upstream, this adapter will mirror it; for now `_run` is the only path.

## Where this fits

This is a **Layer 3 SDK adapter** — your process still calls Stripe / Twilio / OpenAI directly with your own credentials. Stryda only sits in front of the decision and behind the receipt. For agents that already speak MCP, use `/api/mcp` directly instead.

See [Stryda's system architecture](https://github.com/Srujyama/Stryda/blob/main/docs/system-architecture.md) for the full picture.
