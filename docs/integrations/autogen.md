# Stryda × AutoGen

Reference example — `packages/stryda-sdk-python/examples/autogen_governed_tool.py`.

Status: **community-grade.** Tested manually against modern pyautogen; not yet covered by Stryda CI. Open an issue if your AutoGen version exposes a different shape.

## Install

> **Pre-launch:** install `stryda-sdk` from the monorepo — see [SDK quickstart §0](../sdk-quickstart.md#0-install-the-sdk).

```bash
pip install stryda-sdk pyautogen
export STRYDA_API_KEY=stryda_live_...
export OPENAI_API_KEY=sk-...
```

## Govern functions before registering them

The `stryda_govern` helper is small enough to copy directly from [the full example](https://github.com/Srujyama/Stryda/blob/main/packages/stryda-sdk-python/examples/autogen_governed_tool.py) into your codebase. Once you have it:

```python
from typing import Annotated
from autogen import ConversableAgent
from stryda_sdk import StrydaClient
from your_module import stryda_govern   # the helper you copied in

stryda = StrydaClient()


def issue_refund(
    charge_id: Annotated[str, "Stripe charge to refund"],
    amount_cents: Annotated[int, "Refund amount in cents"],
) -> dict:
    """Refund a Stripe charge."""
    return {"id": f"re_{charge_id[-3:]}", "amount_cents": amount_cents}


governed_refund = stryda_govern(
    issue_refund,
    stryda_client=stryda,
    tool="stripe.create_refund",
    action_type="payments.refund",
    cost_estimator=lambda kwargs: kwargs.get("amount_cents", 0) / 100,
)

assistant = ConversableAgent(name="billing_assistant", llm_config={"model": "gpt-4o"})
user = ConversableAgent(name="user", human_input_mode="NEVER", llm_config=False)

# Both sides register the tool: assistant for the LLM-facing schema,
# user for the execution side (where Stryda gates).
assistant.register_for_llm(name="issue_refund", description="Refund a Stripe charge.")(governed_refund)
user.register_for_execution(name="issue_refund")(governed_refund)
```

The `stryda_govern` helper wraps any Python callable with the same `check_action → execute → record_outcome` handshake the SDK uses. On `denied`, it returns a string the LLM reads as the tool result; on `escalated`, it returns the `escalation_id` for the agent to surface.

## See also

- [Quickstart](../sdk-quickstart.md)
- [Full example file](https://github.com/Srujyama/Stryda/blob/main/packages/stryda-sdk-python/examples/autogen_governed_tool.py)
