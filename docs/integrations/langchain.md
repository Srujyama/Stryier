# Stryda × LangChain

Official adapter — `packages/stryda-langchain/`.

## Install

> **Pre-launch:** install from the monorepo until we publish to PyPI — see [SDK quickstart §0](../sdk-quickstart.md#0-install-the-sdk).

```bash
pip install stryda-sdk stryda-langchain langchain langchain-core
export STRYDA_API_KEY=stryda_live_...
```

## Two ways to wire it in

### 1. `StrydaToolWrapper` — wrap one tool

```python
from langchain_core.tools import BaseTool
from stryda_sdk import StrydaClient
from stryda_langchain import StrydaToolWrapper

stryda = StrydaClient()  # reads STRYDA_API_KEY

# Your existing LangChain BaseTool
refund_tool = MyRefundTool()

governed = StrydaToolWrapper(
    tool=refund_tool,
    action_type="payments.refund",
    stryda_client=stryda,
    agent_id="billing-bot",
    cost_estimator=lambda args: args["amount_cents"] / 100,
)

# Use `governed` anywhere `refund_tool` worked before — AgentExecutor,
# bind_tools, etc. The LLM sees an identical tool.
```

### 2. `StrydaCallback` — govern every tool in an AgentExecutor

```python
from langchain.agents import AgentExecutor
from stryda_langchain import StrydaCallback

callback = StrydaCallback(
    stryda_client=stryda,
    action_type_map={"refund_tool": "payments.refund"},
    agent_id="billing-bot",
)

executor = AgentExecutor(
    agent=agent,
    tools=tools,  # unchanged
    callbacks=[callback],
)
```

Use the wrapper when you want per-tool config (different `action_type` / `cost_estimator` per tool). Use the callback when you have many tools and want one place to gate them all.

## Behaviour

| Decision | Tool runs? | Agent sees |
|---|---|---|
| `authorized` | yes | tool's normal return value |
| `denied` | no | `[stryda:denied] <name> was not run. Reason: <reason>.` |
| `escalated` | no | `[stryda:pending_approval] ... escalation_id=<id>` |
| Stryda unreachable | no | `StrydaError` (fail closed) |

## See also

- [Quickstart](../sdk-quickstart.md)
- [Package README](https://github.com/Srujyama/Stryda/blob/main/packages/stryda-langchain/README.md)
