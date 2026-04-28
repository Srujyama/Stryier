"""Stryda × AutoGen — community-grade example.

Status: **community-grade** — works against the public AutoGen API at
the time of writing, but is not yet covered by Stryda CI. Open an issue
if your AutoGen version exposes a different shape.

The pattern: AutoGen's ``ConversableAgent`` registers tools via
``register_for_llm`` + ``register_for_execution``. We govern at the
execution side by wrapping the registered Python function in
``stryda_sdk.governed`` so every invocation hits Stryda's
check_action → record_outcome handshake.

Install:

    pip install stryda-sdk pyautogen

Run:

    STRYDA_API_KEY=stryda_live_... \\
    OPENAI_API_KEY=sk-... \\
    python packages/stryda-sdk-python/examples/autogen_governed_tool.py
"""

from __future__ import annotations

from typing import Annotated, Any, Callable

# AutoGen import path (pyautogen ≥0.2). The newer ag2 fork uses the same
# top-level name. Adjust if your distribution differs.
try:
    from autogen import ConversableAgent
except ImportError as e:  # pragma: no cover
    raise ImportError(
        "This example requires pyautogen — install with `pip install pyautogen`."
    ) from e

from stryda_sdk import (
    DeniedError,
    PendingApprovalError,
    StrydaClient,
    StrydaError,
    governed,
)


def stryda_govern(
    fn: Callable[..., Any],
    *,
    stryda_client: StrydaClient,
    tool: str,
    action_type: str,
    agent_id: str = "autogen-agent",
    cost_estimator: Callable[[dict], float] | None = None,
) -> Callable[..., Any]:
    """Wrap a Python tool function in Stryda's check/record handshake.

    The returned callable has the same signature as ``fn`` — register it
    with AutoGen the way you would the original.
    """

    def _wrapped(*args: Any, **kwargs: Any) -> Any:
        call_args = kwargs if kwargs else ({"args": list(args)} if args else {})
        cost_estimate = 0.0
        if cost_estimator is not None:
            try:
                cost_estimate = float(cost_estimator(call_args))
            except Exception:
                cost_estimate = 0.0
        try:
            with governed(
                stryda_client,
                tool=tool,
                action_type=action_type,
                args=call_args,
                cost_estimate=cost_estimate,
                agent_id=agent_id,
            ) as decision:
                result = fn(*args, **kwargs)
                provider_ref = ""
                if isinstance(result, dict):
                    for key in ("id", "provider_ref", "refund_id", "charge_id"):
                        v = result.get(key)
                        if isinstance(v, str) and v:
                            provider_ref = v
                            break
                decision.record_outcome(
                    status="succeeded",
                    cost_usd=cost_estimate,
                    provider_ref=provider_ref,
                )
                return result
        except DeniedError as e:
            return f"[stryda:denied] {e.reason}"
        except PendingApprovalError as e:
            return f"[stryda:pending_approval] escalation_id={e.escalation_id}: {e.reason}"
        except StrydaError as e:
            # Fail-closed: surface the transport error to AutoGen as a
            # tool failure rather than silently allowing the call.
            raise

    _wrapped.__name__ = fn.__name__
    _wrapped.__doc__ = fn.__doc__
    return _wrapped


def main() -> None:
    stryda = StrydaClient()

    def issue_refund(
        charge_id: Annotated[str, "Stripe charge to refund"],
        amount_cents: Annotated[int, "Refund amount in cents"],
    ) -> dict:
        """Refund a Stripe charge."""
        # Pretend Stripe call.
        return {"id": f"re_{charge_id[-3:]}", "amount_cents": amount_cents}

    governed_refund = stryda_govern(
        issue_refund,
        stryda_client=stryda,
        tool="stripe.create_refund",
        action_type="payments.refund",
        agent_id="autogen-billing-bot",
        cost_estimator=lambda kwargs: kwargs.get("amount_cents", 0) / 100,
    )

    assistant = ConversableAgent(
        name="billing_assistant",
        llm_config={"model": "gpt-4o"},
    )
    user = ConversableAgent(name="user", human_input_mode="NEVER", llm_config=False)

    # Both sides must register the tool: assistant for the LLM-facing
    # schema, user for the execution side (where Stryda gates).
    assistant.register_for_llm(name="issue_refund", description="Refund a Stripe charge.")(
        governed_refund
    )
    user.register_for_execution(name="issue_refund")(governed_refund)

    user.initiate_chat(
        assistant,
        message="Refund charge ch_abc123 for $42.00.",
        max_turns=3,
    )


if __name__ == "__main__":
    main()
