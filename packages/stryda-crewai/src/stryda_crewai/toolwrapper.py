"""StrydaCrewToolWrapper — gate any CrewAI ``BaseTool`` on a Stryda decision.

Mirror of ``stryda_langchain.StrydaToolWrapper`` for CrewAI's own
``BaseTool`` shape. CrewAI tools live in ``crewai.tools`` (modern) or
``crewai_tools`` (older); we accept whichever import resolves.

The wrapper forwards the wrapped tool's ``name``, ``description``, and
``args_schema`` so CrewAI's LLM tool-description generator sees the same
tool as before. On each invocation the wrapper:

1. Calls ``check_action`` against Stryda.
2. On ``authorized`` — delegates to the wrapped tool's ``_run`` and
   records the real latency + provider_ref.
3. On ``denied`` / ``escalated`` — returns the policy reason as the tool
   output string (so the LLM reads it and can adjust its plan) and
   records a ``cancelled`` outcome.
4. On transport failure — raises :class:`stryda_sdk.StrydaError` rather
   than silently allowing. Governance is non-optional by design.
"""

from __future__ import annotations

import time
from typing import Any, Optional, Type

try:
    from crewai.tools import BaseTool  # CrewAI ≥ 0.30
except ImportError:  # pragma: no cover
    try:
        from crewai_tools import BaseTool  # type: ignore[no-redef]
    except ImportError as e:
        raise ImportError(
            "stryda-crewai requires crewai (>=0.30) or crewai-tools. "
            "Install with `pip install crewai`."
        ) from e

from pydantic import BaseModel, ConfigDict
from stryda_sdk import DeniedError, PendingApprovalError, StrydaClient, StrydaError


def _deny_message(tool_name: str, reason: str) -> str:
    """The string the wrapped tool returns to the agent on a denied action.

    The agent is an LLM and will read this; keep it short and
    action-describing so the model can reason about the next step rather
    than looping on the same call.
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


class StrydaCrewToolWrapper(BaseTool):
    """Drop-in governance wrapper around any CrewAI ``BaseTool``.

    Usage::

        from stryda_sdk import StrydaClient
        from stryda_crewai import StrydaCrewToolWrapper

        governed = StrydaCrewToolWrapper(
            tool=refund_tool,
            action_type="payments.refund",
            stryda_client=StrydaClient(),  # reads STRYDA_API_KEY
        )
        crew = Crew(agents=[Agent(tools=[governed], ...)], tasks=[...])

    The wrapper IS a ``BaseTool``, so anywhere the wrapped tool worked
    before (``Agent(tools=[...])``, ``Crew``, ``kickoff()``), the wrapper
    drops in unchanged.
    """

    # Pydantic v2 config — let us store arbitrary objects on the model.
    model_config = ConfigDict(arbitrary_types_allowed=True)

    # Public BaseTool fields — populated from the wrapped tool on construction.
    name: str = ""
    description: str = ""
    args_schema: Optional[Type[BaseModel]] = None

    # Private plumbing.
    tool: BaseTool
    action_type: str
    stryda_client: StrydaClient
    agent_id: str = "crewai-agent"
    cost_estimator: Optional[Any] = None  # callable(dict) -> float

    def __init__(
        self,
        *,
        tool: BaseTool,
        action_type: str,
        stryda_client: StrydaClient,
        agent_id: str = "crewai-agent",
        cost_estimator: Optional[Any] = None,
    ) -> None:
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

    # ── Helpers ──

    def _build_args(self, args: tuple, kwargs: dict) -> dict:
        """Normalize CrewAI ``_run`` args into a JSON-serializable dict."""
        if kwargs:
            return dict(kwargs)
        if len(args) == 1 and isinstance(args[0], dict):
            return dict(args[0])
        return {"input": args[0]} if args else {}

    def _estimate_cost(self, call_args: dict) -> float:
        if self.cost_estimator is None:
            return 0.0
        try:
            return float(self.cost_estimator(call_args))
        except Exception:  # noqa: BLE001 — user code; don't fail the call over it
            return 0.0

    # ── Sync path (CrewAI's BaseTool is sync-only as of 0.30) ──

    def _run(self, *args: Any, **kwargs: Any) -> Any:
        call_args = self._build_args(args, kwargs)
        cost_estimate = self._estimate_cost(call_args)

        # check_action — StrydaError (transport, 5xx) is intentionally NOT
        # caught. Fail closed: better to surface "Stryda unreachable" to
        # the agent than to silently bypass governance.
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

        # Authorized — execute the wrapped tool.
        started = time.monotonic()
        try:
            # CrewAI's ``run`` calls ``_run`` under the hood; using the
            # wrapped tool's public surface keeps its own callbacks +
            # validation flowing.
            result = self.tool.run(**call_args) if call_args else self.tool.run()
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

    # ── record_outcome (best-effort) ──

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
        contract-level error the caller should see."""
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
            return

    def _extract_provider_ref(self, tool_result: Any) -> str:
        """Pull a provider-side id out of the wrapped tool's return value."""
        if isinstance(tool_result, dict):
            for key in ("id", "provider_ref", "refund_id", "charge_id", "message_id"):
                v = tool_result.get(key)
                if isinstance(v, str) and v:
                    return v[:512]
        return ""


__all__ = [
    "StrydaCrewToolWrapper",
    "DeniedError",
    "PendingApprovalError",
]
