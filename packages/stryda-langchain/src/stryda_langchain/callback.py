"""StrydaCallback — govern every tool call in an AgentExecutor via a callback.

Unlike :class:`StrydaToolWrapper`, this path does not require re-wiring
the agent's tool objects. You attach one ``StrydaCallback`` to the
``AgentExecutor`` (or pass it via ``config={"callbacks": [...]}``) and
every ``on_tool_start`` fires a synchronous ``check_action``. On a
``denied`` / ``escalated`` decision the callback raises — because the
handler is constructed with ``raise_error = True``, LangChain's
callback manager propagates the exception as a tool error, which the
agent can reason about on its next step.

Enforcement semantics:

* ``allowed``    → the tool runs; ``on_tool_end`` records a ``succeeded``
  outcome with latency + any provider_ref we can extract.
* ``denied``     → raises :class:`stryda_sdk.DeniedError` from
  ``on_tool_start``. LangChain surfaces the error to the agent, and the
  tool does **not** execute.
* ``escalated``  → raises :class:`stryda_sdk.PendingApprovalError`.
* ``error``      → if the wrapped tool itself raises, ``on_tool_error``
  records a ``failed`` outcome.

Transport failures on ``check_action`` propagate as
:class:`stryda_sdk.StrydaError` — governance is non-optional. The
``record_outcome`` path fails silently (the action already happened;
retrying the audit is a ledger-level concern).
"""

from __future__ import annotations

import asyncio
import time
from typing import Any, Optional
from uuid import UUID

from langchain_core.callbacks import BaseCallbackHandler

from stryda_sdk import DeniedError, PendingApprovalError, StrydaClient, StrydaError


def _tool_name(serialized: dict, kwargs: dict) -> str:
    """LangChain shifts where the tool name lives between versions.

    Old versions put it under ``serialized["name"]``, newer ones expose
    it via ``kwargs["name"]`` or a ``name``-ish key inside a nested
    ``metadata``. Prefer the first source that produces a non-empty
    string; fall back to ``"langchain.tool"`` so audit rows still land."""
    for candidate in (
        (serialized or {}).get("name"),
        (serialized or {}).get("id") if isinstance((serialized or {}).get("id"), str) else None,
        kwargs.get("name"),
    ):
        if isinstance(candidate, str) and candidate:
            return candidate
    # ``serialized["id"]`` is sometimes a list like ["langchain", "tools", "…"] —
    # the trailing element is the most specific name.
    sid = (serialized or {}).get("id")
    if isinstance(sid, list) and sid:
        return str(sid[-1])
    return "langchain.tool"


def _coerce_input(input_str: str, inputs: Optional[dict]) -> dict:
    """LangChain sometimes passes structured inputs via ``inputs=``, and
    sometimes flattens them into ``input_str``. Prefer structured when
    present, otherwise keep the raw string under ``input`` so Stryda
    still has something to hash."""
    if isinstance(inputs, dict) and inputs:
        return dict(inputs)
    return {"input": input_str or ""}


def _extract_provider_ref(output: Any) -> str:
    """Best-effort provider_ref extraction from a tool's return value."""
    if isinstance(output, dict):
        for key in ("id", "provider_ref", "refund_id", "charge_id", "message_id"):
            v = output.get(key)
            if isinstance(v, str) and v:
                return v[:512]
    return ""


class _RunState:
    """Per-run bookkeeping threaded by ``run_id`` across start/end/error."""

    __slots__ = ("check_id", "started", "tool_name", "action_type")

    def __init__(self, check_id: str, started: float, tool_name: str, action_type: str):
        self.check_id = check_id
        self.started = started
        self.tool_name = tool_name
        self.action_type = action_type


class StrydaCallback(BaseCallbackHandler):
    """LangChain callback that governs every tool call in the agent loop.

    Works in both sync and async LangChain invocations. We implement
    only the sync ``on_tool_*`` methods (not ``async def``) because:

    * ``BaseCallbackHandler`` is used in both paths — when a sync
      ``handle_event`` sees a sync method it calls it directly and
      ``raise_error`` propagates (see ``callbacks/manager.py:312``).
    * If we shipped ``async def on_tool_start``, LangChain's sync
      ``handle_event`` collects it as a coroutine and runs it via
      ``_run_coros`` which *swallows exceptions unconditionally* —
      silently turning "denied" into "tool runs anyway." That would
      defeat the whole point. See the commit history / upstream issue
      thread for context.

    The sync ``StrydaClient`` calls are short-lived HTTP POSTs; running
    them on a thread-pool worker (LangChain's default for sync methods
    during ``ainvoke``) is fine.

    Parameters
    ----------
    stryda_client
        A ready ``StrydaClient``. Attach the same client to every
        callback/tool in the process so connection pooling kicks in.
    action_type_map
        Optional ``{tool_name: action_type}``. When the callback can't
        map a tool name to a canonical ``action_type``, it falls back to
        the tool name lowercased + ``.`` → ``_`` (Stryda's action_type
        regex is ``^[a-z][a-z0-9_.]{0,63}$``).
    agent_id
        Logical agent name that shows up on the ledger row. Default is
        ``"langchain-agent"``.
    """

    # ``raise_error = True`` tells LangChain's callback manager to let
    # exceptions from this handler propagate. That's what turns a
    # ``denied`` check into a hard stop — without it LangChain would log
    # the exception and run the tool anyway.
    raise_error = True
    ignore_agent = False
    # Force sync dispatch even when the manager has an async path —
    # eliminates the _run_coros exception-swallowing window.
    run_inline = True

    def __init__(
        self,
        *,
        stryda_client: StrydaClient,
        action_type_map: Optional[dict] = None,
        agent_id: str = "langchain-agent",
    ) -> None:
        super().__init__()
        self._client = stryda_client
        self._action_types = dict(action_type_map or {})
        self._agent_id = agent_id
        # run_id → _RunState. Populated in on_tool_start, read in end/error.
        self._runs: dict[UUID, _RunState] = {}

    # ── Public helper so callers can sanity-check mapping ──────────────

    def action_type_for(self, tool_name: str) -> str:
        if tool_name in self._action_types:
            return self._action_types[tool_name]
        # Fall back: coerce into Stryda's action_type regex.
        safe = tool_name.lower().replace(" ", "_").replace("-", "_")
        safe = "".join(ch for ch in safe if ch.isalnum() or ch in "._")
        return safe or "langchain.tool"

    # ── on_tool_start ──────────────────────────────────────────────────

    def on_tool_start(
        self,
        serialized: dict,
        input_str: str,
        *,
        run_id: UUID,
        parent_run_id: Optional[UUID] = None,
        inputs: Optional[dict] = None,
        tags: Optional[list] = None,
        metadata: Optional[dict] = None,
        **kwargs: Any,
    ) -> Any:
        tool_name = _tool_name(serialized, kwargs)
        action_type = self.action_type_for(tool_name)
        call_args = _coerce_input(input_str, inputs)

        check = self._client.check_action(
            tool=tool_name,
            action_type=action_type,
            args=call_args,
            agent_id=self._agent_id,
        )
        decision = check.get("decision") or "denied"
        check_id = check.get("check_id") or ""
        reason = check.get("reason") or ""

        if decision == "denied":
            raise DeniedError(reason, check_id=check_id)
        if decision == "escalated":
            raise PendingApprovalError(
                reason,
                escalation_id=check.get("escalation_id"),
                check_id=check_id,
                approval_poll_url=check.get("approval_poll_url"),
            )

        # Store run state so end/error handlers can correlate.
        self._runs[run_id] = _RunState(
            check_id=check_id,
            started=time.monotonic(),
            tool_name=tool_name,
            action_type=action_type,
        )

    # ── on_tool_end ────────────────────────────────────────────────────

    def on_tool_end(
        self,
        output: Any,
        *,
        run_id: UUID,
        parent_run_id: Optional[UUID] = None,
        **kwargs: Any,
    ) -> Any:
        state = self._runs.pop(run_id, None)
        if state is None:
            return  # never authorized → nothing to record
        latency_ms = int((time.monotonic() - state.started) * 1000)
        self._safe_record(
            state,
            outcome="success",
            latency_ms=latency_ms,
            provider_ref=_extract_provider_ref(output),
        )

    # ── on_tool_error ──────────────────────────────────────────────────

    def on_tool_error(
        self,
        error: BaseException,
        *,
        run_id: UUID,
        parent_run_id: Optional[UUID] = None,
        **kwargs: Any,
    ) -> Any:
        state = self._runs.pop(run_id, None)
        if state is None:
            return
        latency_ms = int((time.monotonic() - state.started) * 1000)
        self._safe_record(
            state,
            outcome="error",
            latency_ms=latency_ms,
            error=str(error)[:2_000],
        )

    # ── record_outcome helper ──────────────────────────────────────────

    def _safe_record(
        self,
        state: _RunState,
        *,
        outcome: str,
        latency_ms: int,
        provider_ref: str = "",
        error: str = "",
    ) -> None:
        try:
            self._client.record_outcome(
                tool=state.tool_name,
                action_type=state.action_type,
                check_id=state.check_id,
                outcome=outcome,
                latency_ms=latency_ms,
                provider_ref=provider_ref,
                error=error,
                agent_id=self._agent_id,
            )
        except StrydaError:
            # Best-effort: see StrydaToolWrapper for the rationale.
            return


# ── Back-compat alias ─────────────────────────────────────────────────
#
# An earlier revision shipped a separate ``AsyncStrydaCallback`` class.
# That design had a correctness problem: mixing a BaseCallbackHandler +
# AsyncCallbackHandler subclass got dispatched through the sync manager's
# ``_run_coros`` path when the agent used ``ainvoke`` on a sync tool,
# which silently swallows DeniedError. One unified sync-methods-only
# StrydaCallback works in both paths (sync and async agent loops) and
# preserves the enforcement guarantee. We keep the import alive so
# existing wiring doesn't break.
AsyncStrydaCallback = StrydaCallback


__all__ = ["StrydaCallback", "AsyncStrydaCallback"]
