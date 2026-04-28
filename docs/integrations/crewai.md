# Stryda × CrewAI

Official adapter — `packages/stryda-crewai/`.

## Install

> **Pre-launch:** install from the monorepo until we publish to PyPI — see [SDK quickstart §0](../sdk-quickstart.md#0-install-the-sdk).

```bash
pip install stryda-sdk stryda-crewai crewai
export STRYDA_API_KEY=stryda_live_...
```

## Wrap a CrewAI BaseTool

```python
from pydantic import BaseModel, Field
from crewai import Agent, Task, Crew
from crewai.tools import BaseTool
from stryda_sdk import StrydaClient
from stryda_crewai import StrydaCrewToolWrapper


class RefundArgs(BaseModel):
    charge_id: str = Field(...)
    amount_cents: int = Field(...)


class RefundTool(BaseTool):
    name: str = "issue_refund"
    description: str = "Refund a Stripe charge."
    args_schema: type[BaseModel] = RefundArgs

    def _run(self, charge_id: str, amount_cents: int) -> dict:
        # Your real Stripe call.
        return {"id": f"re_{charge_id[-3:]}"}


stryda = StrydaClient()

governed = StrydaCrewToolWrapper(
    tool=RefundTool(),
    action_type="payments.refund",
    stryda_client=stryda,
    agent_id="crewai-billing",
    cost_estimator=lambda args: args["amount_cents"] / 100,
)

billing_agent = Agent(
    role="Billing specialist",
    goal="Resolve refund requests within policy",
    backstory="...",
    tools=[governed],  # ← drop the wrapper in
)
task = Task(description="Refund ch_xxx for $42.00", agent=billing_agent)
Crew(agents=[billing_agent], tasks=[task]).kickoff()
```

## Behaviour

Same shape as the LangChain wrapper:

| Decision | Tool runs? | Agent sees |
|---|---|---|
| `authorized` | yes | tool's normal return value |
| `denied` | no | `[stryda:denied] <name> was not run. Reason: <reason>.` |
| `escalated` | no | `[stryda:pending_approval] ... escalation_id=<id>` |
| Stryda unreachable | no | `StrydaError` |

## See also

- [Quickstart](../sdk-quickstart.md)
- [Package README](https://github.com/Srujyama/Stryda/blob/main/packages/stryda-crewai/README.md)
