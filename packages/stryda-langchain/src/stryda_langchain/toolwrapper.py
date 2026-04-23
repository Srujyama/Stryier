"""StrydaToolWrapper — gate any LangChain ``BaseTool`` on a Stryda decision.

The wrapper forwards the wrapped tool's ``name``, ``description``, and
``args_schema`` so LangChain's tool-calling LLMs see a tool that is
indistinguishable from the original. On each invocation the wrapper:

1. Calls ``check_action`` against Stryda.
2. On ``authorized`` — delegates to the wrapped tool's ``_run`` / ``_arun``
   and then calls ``record_outcome`` with the real latency + provider_ref.
3. On ``denied`` / ``escalated`` — returns the policy reason as the tool
   output string (so the LLM sees it and can adjust its plan) and
   records a ``skipped`` outcome.
4. On transport failure — raises :class:`stryda_sdk.StrydaError` rather
   than silently allowing. Governance is non-optional by design.
"""

from __future__ import annotations

import time
from typing import Any, Optional, Type

from langchain_core.callbacks import (
    AsyncCallbackManagerForToolRun,
    CallbackManagerForToolRun,
)
from langchain_core.tools import BaseTool
from pydantic import BaseModel, ConfigDict

from stryda_sdk import DeniedError, PendingApprovalError, StrydaClient, StrydaError


def _deny_message(tool_name: str, reason: str) -> str:
    """The string the wrapped tool returns to the agent on a denied action.

    The agent is an LLM and will read this; keep it short and
    action-describing ("why this is blocked") so the model can reason
    about the next step rather than looping on the same call.
    """
    return (
        f"[stryda:denied] {tool_name} was not run. "
        f"Reason: {reason or 'action blocked by policy'}."
    )


def _escalate_message(tool_name: str, reason: str, escalation_id: Optional[str]) -> str:
    esc = f" (escalation_id={escalation_id})" if escalation_id else ""
    return (
        f"[stryda:pending_approval] {tool_name} is awaiting human approval{esc}. "
        f"Reason: {reason or 'policy requires approval'}."
    )


class StrydaToolWrapper(BaseTool):
    """Drop-in governance wrapper around any ``BaseTool``.

    Usage::

        governed = StrydaToolWrapper(
            tool=refund_tool,
            action_type="payments.refund",
            stryda_client=StrydaClient(api_key=...),
        )
        governed.invoke({"charge_id": "ch_1", "amount_cents": 4200})

    The wrapper is itself a ``BaseTool``, so anywhere the wrapped tool
    worked before (AgentExecutor, bind_tools, etc.), the wrapper drops
    in without extra wiring.
    """

    # Pydantic v2 config — let us store arbitrary objects on the model.
    model_config = ConfigDict(arbitrary_types_allowed=True)

    # Public BaseTool fields — filled from the wrapped tool on construction.
    name: str = ""
    description: str = ""
    args_schema: Optional[Type[BaseModel]] = None

    # Private plumbing (stashed as attributes on the pydantic model — the
    # ``model_config`` above makes that safe).
    tool: BaseTool
    action_type: str
    stryda_client: StrydaClient
    agent_id: str = "langchain-agent"
    cost_estimator: Optional[Any] = None  # callable(dict) -> float

    def __init__(
        self,
        *,
        tool: BaseTool,
        action_type: str,
        stryda_client: StrydaClient,
        agent_id: str = "langchain-agent",
        cost_estimator: Optional[Any] = None,
    ) -> None:
        # Forward the wrapped tool's surface so LangChain's arg coercion
        # + LLM tool descriptions are identical to the original.
        super().__init__(
            name=tool.name,
            description=tool.description,
            args_schema=getattr(tool, "args_schema", None),
            tool=tool,
            action_type=action_type,
            stryda_client=stryda_client,
            agent_id=agent_id,
            cost_estimator=cost_estimator,
        )

    # ── Helpers ────────────────────────────────────────────────────────

    def _build_args(self, args: tuple, kwargs: dict) -> dict:
        """Normalize _run/_arun args into a JSON-serializable dict.

        LangChain passes structured args as kwargs when ``args_schema`` is
        defined, and as a single positional ``str`` for plain tools.
        Either shape is fine — we only need a dict Stryda can hash.
        """
        if kwargs:
            return dict(kwargs)
        if len(args) == 1 and isinstance(args[0], dict):
            return dict(args[0])
        # Plain string tool (LangChain's legacy shape).
        return {"input": args[0]} if args else {}

    def _estimate_cost(self, call_args: dict) -> float:
        if self.cost_estimator is None:
            return 0.0
        try:
            return float(self.cost_estimator(call_args))
        except Exception:  # noqa: BLE001 — estimator is user code; don't fail the call over it
            return 0.0

    # ── Sync path ──────────────────────────────────────────────────────

    def _run(
        self,
        *args: Any,
        run_manager: Optional[CallbackManagerForToolRun] = None,
        **kwargs: Any,
    ) -> Any:
        call_args = self._build_args(args, kwargs)
        cost_estimate = self._estimate_cost(call_args)

        # ── check_action ──
        # StrydaError (transport, 5xx) is intentionally NOT caught — fail
        # closed so the agent does not silently bypass governance when
        # Stryda is unreachable.
        check = self.stryda_client.check_action(
            tool=self.name,
            action_type=self.action_type,
            args=call_args,
            cost_estimate=cost_estimate,
            agent_id=self.agent_id,
        )
        decision = check.get("decision") or "denied"
        check_id = check.get("check_id") or ""
        reason = check.get("reason") or ""

        if decision == "denied":
            self._safe_record(check_id, status="skipped", latency_ms=0)
            return _deny_message(self.name, reason)
        if decision == "escalated":
            self._safe_record(check_id, status="skipped", latency_ms=0)
            return _escalate_message(self.name, reason, check.get("escalation_id"))

        # ── execute wrapped tool ──
        started = time.monotonic()
        try:
            # Delegate through .invoke so the wrapped tool's own lifecycle
            # (its callbacks, its arg validation) still fires.
            result = self.tool.invoke(call_args)
        except BaseException as e:
            latency_ms = int((time.monotonic() - started) * 1000)
            self._safe_record(
                check_id,
                status="failed",
                latency_ms=latency_ms,
                error_message=str(e)[:2_000],
            )
            raise
        latency_ms = int((time.monotonic() - started) * 1000)
        provider_ref = self._extract_provider_ref(result)
        self._safe_record(
            check_id,
            status="succeeded",
            latency_ms=latency_ms,
            provider_ref=provider_ref,
        )
        return result

    # ── Async path ─────────────────────────────────────────────────────

    async def _arun(
        self,
        *args: Any,
        run_manager: Optional[AsyncCallbackManagerForToolRun] = None,
        **kwargs: Any,
    ) -> Any:
        import asyncio

        call_args = self._build_args(args, kwargs)
        cost_estimate = self._estimate_cost(call_args)

        # ``stryda-sdk``'s client is sync; wrap to a thread so we don't
        # block the asyncio loop. Revisit when the SDK grows a native
        # AsyncStrydaClient.
        check = await asyncio.to_thread(
            self.stryda_client.check_action,
            tool=self.name,
            action_type=self.action_type,
            args=call_args,
            cost_estimate=cost_estimate,
            agent_id=self.agent_id,
        )
        decision = check.get("decision") or "denied"
        check_id = check.get("check_id") or ""
        reason = check.get("reason") or ""

        if decision == "denied":
            await asyncio.to_thread(self._safe_record, check_id, status="skipped", latency_ms=0)
            return _deny_message(self.name, reason)
        if decision == "escalated":
            await asyncio.to_thread(self._safe_record, check_id, status="skipped", latency_ms=0)
            return _escalate_message(self.name, reason, check.get("escalation_id"))

        started = time.monotonic()
        try:
            result = await self.tool.ainvoke(call_args)
        except BaseException as e:
            latency_ms = int((time.monotonic() - started) * 1000)
            await asyncio.to_thread(
                self._safe_record,
                check_id,
                status="failed",
                latency_ms=latency_ms,
                error_message=str(e)[:2_000],
            )
            raise
        latency_ms = int((time.monotonic() - started) * 1000)
        provider_ref = self._extract_provider_ref(result)
        await asyncio.to_thread(
            self._safe_record,
            check_id,
            status="succeeded",
            latency_ms=latency_ms,
            provider_ref=provider_ref,
        )
        return result

    # ── record_outcome (best-effort) ───────────────────────────────────

    def _safe_record(
        self,
        check_id: str,
        *,
        status: str,
        latency_ms: int,
        provider_ref: str = "",
        error_message: str = "",
    ) -> None:
        """Write the outcome row. Never raise — the tool result already
        happened (or didn't); failing to record is a ledger gap, not a
        contract-level error the caller should see. Transport failures on
        ``check_action`` DO raise (see ``_run``) because that's the gate."""
        if not check_id:
            return
        try:
            self.stryda_client.record_outcome(
                tool=self.name,
                action_type=self.action_type,
                check_id=check_id,
                outcome={
                    "succeeded": "success",
                    "failed": "error",
                    "skipped": "cancelled",
                }.get(status, "error"),
                latency_ms=latency_ms,
                provider_ref=provider_ref,
                error=error_message,
                agent_id=self.agent_id,
            )
        except StrydaError:
            # Best-effort: the action already happened on the host side.
            # An unreachable Stryda at record time is a ledger alert, not
            # an agent-visible error.
            return

    def _extract_provider_ref(self, tool_result: Any) -> str:
        """Pull a provider-side id out of the wrapped tool's return value.

        Works for the common Stripe/HTTP shapes (``{"id": "..."}``,
        ``{"refund_id": "..."}``) without prescribing a schema. Non-dict
        results produce an empty ref — the audit row still lands, just
        without a provider pointer.
        """
        if isinstance(tool_result, dict):
            for key in ("id", "provider_ref", "refund_id", "charge_id", "message_id"):
                v = tool_result.get(key)
                if isinstance(v, str) and v:
                    return v[:512]
        return ""


# Convenience re-exports so callers that pattern-match on the SDK
# exception hierarchy don't have to import two packages.
__all__ = [
    "StrydaToolWrapper",
    "DeniedError",
    "PendingApprovalError",
]
