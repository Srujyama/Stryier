# Stryda × LangGraph

Official adapter — `packages/stryda-langgraph/`.

LangGraph's strength is parallel tool execution; the adapter exposes a `stryda_policy_node` that aggregates parallel tool decisions into a single allow/deny step.

## Install

> **Pre-launch:** install from the monorepo until we publish to PyPI — see [SDK quickstart §0](../sdk-quickstart.md#0-install-the-sdk).

```bash
pip install stryda-sdk stryda-langgraph langgraph
export STRYDA_API_KEY=stryda_live_...
```

## Wire it into a state graph

```python
from langgraph.graph import StateGraph, END
from stryda_sdk import StrydaClient
from stryda_langgraph import stryda_policy_node

stryda = StrydaClient()

builder = StateGraph(MyAgentState)
builder.add_node("agent", agent_node)
builder.add_node("policy", stryda_policy_node(stryda_client=stryda, agent_id="my-agent"))
builder.add_node("tools", tool_executor_node)

# Tool calls always go through the policy node first.
builder.add_edge("agent", "policy")
builder.add_conditional_edges(
    "policy",
    lambda s: s["stryda_decision"],
    {"allow": "tools", "deny": "agent", "escalate": END},
)
builder.add_edge("tools", "agent")
graph = builder.compile()
```

## Behaviour

The policy node reads pending `tool_calls` off the state, calls `check_action` for each, and writes:

- `state["stryda_decision"]`: `"allow"` | `"deny"` | `"escalate"` (any individual tool's `denied` makes the aggregate `deny` — fail-closed).
- `state["stryda_attestations"]`: list of attestation envelopes for callers that want offline verification.
- A `ToolMessage` with the deny / pending-approval reason so the LLM has context for its next reasoning step.

Transport failures on `check_action` propagate — governance is non-optional.

## See also

- [Quickstart](../sdk-quickstart.md)
- [Package README](https://github.com/Srujyama/Stryda/blob/main/packages/stryda-langgraph/README.md)
