"""HTTP client + ``governed`` context manager.

Thin wrapper over ``httpx`` hitting Stryda's SDK enforcement surface
(``POST /api/v1/check-action`` → ``POST /api/v1/record-outcome``). Only
dependency beyond the Python stdlib is ``httpx``.

The recommended usage pattern is the context manager:

.. code-block:: python

    from stryda_sdk import StrydaClient, governed

    with StrydaClient(api_key="...") as stryda:
        with governed(stryda, tool="payments.refund",
                      args={"amount": 100, "customer_id": "cus_123"}) as decision:
            if decision.allowed:
                charge = stripe.Refund.create(
                    charge=args["charge_id"], amount=args["amount"]
                )
                decision.record_outcome(
                    status="succeeded",
                    cost_usd=100,
                    provider_ref=charge["id"],
                )

On ``deny`` the ``__enter__`` raises :class:`DeniedError`. On ``escalate``
it raises :class:`PendingApprovalError`. On an allow where the caller
never calls ``record_outcome``, the exit writes a ``skipped`` outcome so
the ledger row always lands.
"""

from __future__ import annotations

import os
import time
from contextlib import asynccontextmanager, contextmanager
from dataclasses import dataclass
from typing import Any, AsyncIterator, Iterator, Optional
from urllib.parse import urljoin

import httpx

from .exceptions import DeniedError, PendingApprovalError, StrydaError

# ── Env-var convention ─────────────────────────────────────────────────────
# The SDK reads STRYDA_API_KEY and STRYDA_BASE_URL when the constructor
# kwargs are omitted. This is the single canonical convention documented in
# every README and quickstart — keep them in sync if either is renamed.
_ENV_API_KEY = "STRYDA_API_KEY"
_ENV_BASE_URL = "STRYDA_BASE_URL"
_DEFAULT_BASE_URL = "https://mcp.stryda.ai"


# ── Response shape ──────────────────────────────────────────────────────────


@dataclass
class Decision:
    """The authorized-so-far handle yielded by :func:`governed`.

    ``allowed`` reflects the ``check_action`` decision; callers that want
    the raw decision string have it in ``decision``. The handle also
    exposes :meth:`record_outcome` bound to the underlying client + the
    right ``check_id`` so the caller doesn't have to thread it manually.
    """

    decision: str            # "authorized" | "escalated" | "denied"
    reason: str
    check_id: str
    escalation_id: Optional[str]
    # Implementation plumbing for record_outcome — never expose to users.
    _client: "StrydaClient"
    _tool: str
    _action_type: str
    _agent_id: str
    _recorded: bool = False

    @property
    def allowed(self) -> bool:
        return self.decision == "authorized"

    @property
    def ledger_entry_id(self) -> str:
        """L1 MCP returns this as ``ledger_entry_id``; L3 returns it as
        ``check_id``. Same value, two names. Exposed here as an alias so
        agents written against either contract see one canonical accessor.
        """
        return self.check_id

    def record_outcome(
        self,
        *,
        status: str = "succeeded",
        cost_usd: float = 0.0,
        latency_ms: int = 0,
        provider_ref: str = "",
        error_message: str = "",
    ) -> dict:
        """Write the terminal state back to Stryda.

        ``status`` mirrors the MCP contract: ``succeeded``, ``failed``,
        ``skipped``. The ``error`` / ``error_message`` naming lands on
        ``error`` in the wire payload to match ``/api/v1/record-outcome``.
        """
        # Wire-level ``outcome`` maps 1:1 to the user's ``status``.
        outcome = {
            "succeeded": "success",
            "failed": "error",
            "skipped": "cancelled",
        }.get(status, status)
        body = self._client._post(
            "/api/v1/record-outcome",
            {
                "tool": self._tool,
                "action_type": self._action_type,
                "check_id": self.check_id,
                "outcome": outcome,
                "provider_ref": provider_ref,
                "cost_usd": cost_usd,
                "latency_ms": latency_ms,
                "error": error_message,
                "agent_id": self._agent_id,
            },
        )
        self._recorded = True
        return body


# ── Client ──────────────────────────────────────────────────────────────────


class StrydaClient:
    """HTTP client for Stryda's SDK enforcement surface.

    Owns its own ``httpx.Client`` by default; pass ``client=`` to reuse
    an existing connection pool (e.g. inside a FastAPI/Starlette app).
    """

    def __init__(
        self,
        *,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        timeout: float = 10.0,
        client: Optional[httpx.Client] = None,
        profile: Optional[str] = None,
    ):
        # Resolution order:
        #   1. explicit kwarg
        #   2. STRYDA_API_KEY / STRYDA_BASE_URL env vars
        #   3. ~/.config/stryda/credentials (CLI-managed; profile = 'default'
        #      unless STRYDA_PROFILE / kwarg overrides)
        #   4. raise
        # The credentials-file step is what makes ``stryda login`` →
        # ``StrydaClient()`` work with no boilerplate. JS SDK only does
        # steps 1–2 (no CLI, no file).
        resolved_key = api_key if api_key is not None else os.environ.get(_ENV_API_KEY, "")
        resolved_base: Optional[str] = (
            base_url if base_url is not None else os.environ.get(_ENV_BASE_URL)
        )
        if not resolved_key:
            # Lazy import to avoid pulling argparse machinery into a
            # bare ``from stryda_sdk import StrydaClient``.
            try:
                from .cli import credentials_for_profile
            except ImportError:  # pragma: no cover
                credentials_for_profile = None  # type: ignore[assignment]
            if credentials_for_profile is not None:
                creds = credentials_for_profile(
                    profile or os.environ.get("STRYDA_PROFILE", "default")
                )
                if creds is not None:
                    resolved_key, file_base_url = creds
                    if resolved_base is None:
                        resolved_base = file_base_url
        if not resolved_key:
            raise StrydaError(
                "StrydaClient: api_key is required. Pass api_key=, set "
                f"the {_ENV_API_KEY} environment variable, or run "
                "`stryda login`."
            )
        if resolved_base is None:
            resolved_base = _DEFAULT_BASE_URL
        self._api_key = resolved_key
        self._base_url = resolved_base.rstrip("/") + "/"
        self._timeout = timeout
        self._owns_client = client is None
        self._client = client or httpx.Client(
            timeout=timeout, headers={"x-api-key": resolved_key}
        )
        if not self._owns_client:
            self._client.headers.setdefault("x-api-key", resolved_key)

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def __enter__(self) -> "StrydaClient":
        return self

    def __exit__(self, *exc: Any) -> None:
        self.close()

    # ── Raw endpoints — power users + tests drop here. ─────────────────

    def check_action(
        self,
        *,
        tool: str,
        action_type: str = "tool_call",
        args: Optional[dict] = None,
        cost_estimate: float = 0.0,
        model: str = "",
        tokens: int = 0,
        agent_id: str = "default",
        idempotency_key: Optional[str] = None,
    ) -> dict:
        """Pre-flight policy check. Does NOT execute the tool."""
        return self._post(
            "/api/v1/check-action",
            {
                "tool": tool,
                "action_type": action_type,
                "args": args or {},
                "cost_estimate": cost_estimate,
                "model": model,
                "tokens": tokens,
                "agent_id": agent_id,
                "idempotency_key": idempotency_key,
            },
        )

    def record_outcome(
        self,
        *,
        tool: str,
        action_type: str = "tool_call",
        check_id: str = "",
        outcome: str,
        provider_ref: str = "",
        cost_usd: float = 0.0,
        latency_ms: int = 0,
        error: str = "",
        agent_id: str = "default",
    ) -> dict:
        """Record a terminal outcome. Returns the signed attestation envelope."""
        if outcome not in ("success", "error", "cancelled"):
            raise StrydaError(f"record_outcome: invalid outcome {outcome!r}")
        return self._post(
            "/api/v1/record-outcome",
            {
                "tool": tool,
                "action_type": action_type,
                "check_id": check_id,
                "outcome": outcome,
                "provider_ref": provider_ref,
                "cost_usd": cost_usd,
                "latency_ms": latency_ms,
                "error": error,
                "agent_id": agent_id,
            },
        )

    # ── Internal ──

    def _post(self, path: str, payload: dict) -> dict:
        try:
            res = self._client.post(urljoin(self._base_url, path.lstrip("/")), json=payload)
        except httpx.HTTPError as e:
            raise StrydaError(f"Stryda request failed: {e}") from e
        if res.status_code >= 400:
            try:
                body = res.json()
                detail = body.get("detail", res.text[:200])
            except Exception:
                body = None
                detail = res.text[:200]
            raise StrydaError(f"Stryda {res.status_code} on {path}: {detail}", detail=body)
        try:
            return res.json()
        except Exception as e:
            raise StrydaError(f"Stryda {path}: response was not JSON") from e


# ── governed() context manager ───────────────────────────────────────────


@contextmanager
def governed(
    client: StrydaClient,
    *,
    tool: str,
    action_type: str = "tool_call",
    args: Optional[dict] = None,
    cost_estimate: float = 0.0,
    agent_id: str = "default",
    idempotency_key: Optional[str] = None,
) -> Iterator[Decision]:
    """Run a ``check_action`` → (caller executes) → ``record_outcome`` handshake.

    On entry the function calls ``check_action``. If the decision is not
    ``authorized`` the context manager raises — callers never see an
    un-authorized ``Decision`` object, so ``if decision.allowed`` is a
    defensive check, not the primary gate.

    On exit:

    * If the caller explicitly called ``decision.record_outcome(...)``
      inside the block, nothing extra is written.
    * If the block raises an exception, a ``failed`` outcome is recorded
      (with the exception's ``str`` as ``error_message``) before the
      exception propagates.
    * If the block returns cleanly without calling ``record_outcome``,
      a ``skipped`` outcome is recorded so the ledger row always lands.
      This makes "forgot to call record_outcome" observable rather than
      silently lossy.
    """
    check_body = client.check_action(
        tool=tool,
        action_type=action_type,
        args=args,
        cost_estimate=cost_estimate,
        agent_id=agent_id,
        idempotency_key=idempotency_key,
    )
    decision_str = check_body.get("decision") or "denied"
    check_id = check_body.get("check_id") or ""
    reason = check_body.get("reason") or ""
    escalation_id = check_body.get("escalation_id")
    approval_poll_url = check_body.get("approval_poll_url")

    if decision_str == "denied":
        raise DeniedError(reason, check_id=check_id)
    if decision_str == "escalated":
        raise PendingApprovalError(
            reason,
            escalation_id=escalation_id,
            check_id=check_id,
            approval_poll_url=approval_poll_url,
        )

    decision = Decision(
        decision=decision_str,
        reason=reason,
        check_id=check_id,
        escalation_id=escalation_id,
        _client=client,
        _tool=tool,
        _action_type=action_type,
        _agent_id=agent_id,
    )
    started = time.monotonic()
    error: Optional[BaseException] = None
    try:
        yield decision
    except BaseException as e:  # noqa: BLE001 — re-raised after record_outcome
        error = e
        if not decision._recorded:
            try:
                decision.record_outcome(
                    status="failed",
                    latency_ms=int((time.monotonic() - started) * 1000),
                    error_message=str(e)[:2000],
                )
            except StrydaError:
                # Never shadow the real exception with a record-outcome bug.
                pass
        raise
    finally:
        if error is None and not decision._recorded:
            # Default terminal when the caller forgot — emit a "skipped"
            # so the ledger row still exists. Better than a missing audit.
            try:
                decision.record_outcome(
                    status="skipped",
                    latency_ms=int((time.monotonic() - started) * 1000),
                )
            except StrydaError:
                pass


__all__ = [
    "StrydaClient",
    "AsyncStrydaClient",
    "Decision",
    "AsyncDecision",
    "governed",
    "agoverned",
]


# ═════════════════════════════════════════════════════════════════════════════
#  Async variant — same surface, httpx.AsyncClient under the hood.
#
#  Sync and async paths intentionally don't share much code: the operation
#  shapes (body building, response parsing) are tiny, and an "AsyncIO base
#  with sync wrappers" pattern adds more line count than it saves.
#  Keep both surfaces in this one file so future drift is one diff away.
# ═════════════════════════════════════════════════════════════════════════════


@dataclass
class AsyncDecision:
    """Async counterpart to :class:`Decision`."""

    decision: str
    reason: str
    check_id: str
    escalation_id: Optional[str]
    _client: "AsyncStrydaClient"
    _tool: str
    _action_type: str
    _agent_id: str
    _recorded: bool = False

    @property
    def allowed(self) -> bool:
        return self.decision == "authorized"

    @property
    def ledger_entry_id(self) -> str:
        """Alias of ``check_id`` — see :class:`Decision.ledger_entry_id`."""
        return self.check_id

    async def record_outcome(
        self,
        *,
        status: str,
        cost_usd: float = 0.0,
        provider_ref: str = "",
        latency_ms: int = 0,
        error_message: str = "",
    ) -> dict:
        """Settle the prior check_action with a terminal outcome."""
        # Map governed-style status → record-outcome's outcome contract.
        status_to_outcome = {
            "succeeded": "success",
            "failed": "error",
            "skipped": "cancelled",
        }
        outcome = status_to_outcome.get(status, status)
        body = await self._client._post(
            "/api/v1/record-outcome",
            {
                "tool": self._tool,
                "action_type": self._action_type,
                "check_id": self.check_id,
                "outcome": outcome,
                "provider_ref": provider_ref,
                "cost_usd": cost_usd,
                "latency_ms": latency_ms,
                "error": error_message,
                "agent_id": self._agent_id,
            },
        )
        self._recorded = True
        return body


class AsyncStrydaClient:
    """Async HTTP client for Stryda's SDK enforcement surface.

    Surface-compatible with :class:`StrydaClient` — every method has the
    same signature, just awaitable. Use this in async stacks (FastAPI,
    LangGraph, anyio) so a check_action call doesn't block the event loop
    while waiting for a Stryda decision.

    Usage::

        async with AsyncStrydaClient(api_key="...") as stryda:
            decision = await stryda.check_action(tool="email.send", ...)
            ...

    Or with the context manager::

        async with AsyncStrydaClient(api_key="...") as stryda:
            async with agoverned(stryda, tool="payments.refund", ...) as d:
                if d.allowed:
                    charge = await stripe_async.Refund.create(...)
                    await d.record_outcome(status="succeeded", cost_usd=100)
    """

    def __init__(
        self,
        *,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        timeout: float = 10.0,
        client: Optional[httpx.AsyncClient] = None,
        profile: Optional[str] = None,
    ):
        # Same three-step resolution as the sync client.
        resolved_key = api_key if api_key is not None else os.environ.get(_ENV_API_KEY, "")
        resolved_base: Optional[str] = (
            base_url if base_url is not None else os.environ.get(_ENV_BASE_URL)
        )
        if not resolved_key:
            try:
                from .cli import credentials_for_profile
            except ImportError:  # pragma: no cover
                credentials_for_profile = None  # type: ignore[assignment]
            if credentials_for_profile is not None:
                creds = credentials_for_profile(
                    profile or os.environ.get("STRYDA_PROFILE", "default")
                )
                if creds is not None:
                    resolved_key, file_base_url = creds
                    if resolved_base is None:
                        resolved_base = file_base_url
        if not resolved_key:
            raise StrydaError(
                "AsyncStrydaClient: api_key is required. Pass api_key=, "
                f"set the {_ENV_API_KEY} environment variable, or run "
                "`stryda login`."
            )
        if resolved_base is None:
            resolved_base = _DEFAULT_BASE_URL
        self._api_key = resolved_key
        self._base_url = resolved_base.rstrip("/") + "/"
        self._timeout = timeout
        self._owns_client = client is None
        self._client = client or httpx.AsyncClient(
            timeout=timeout, headers={"x-api-key": resolved_key}
        )
        if not self._owns_client:
            self._client.headers.setdefault("x-api-key", resolved_key)

    async def aclose(self) -> None:
        if self._owns_client:
            await self._client.aclose()

    async def __aenter__(self) -> "AsyncStrydaClient":
        return self

    async def __aexit__(self, *exc: Any) -> None:
        await self.aclose()

    async def check_action(
        self,
        *,
        tool: str,
        action_type: str = "tool_call",
        args: Optional[dict] = None,
        cost_estimate: float = 0.0,
        model: str = "",
        tokens: int = 0,
        agent_id: str = "default",
        idempotency_key: Optional[str] = None,
    ) -> dict:
        """Pre-flight policy check. Does NOT execute the tool."""
        return await self._post(
            "/api/v1/check-action",
            {
                "tool": tool,
                "action_type": action_type,
                "args": args or {},
                "cost_estimate": cost_estimate,
                "model": model,
                "tokens": tokens,
                "agent_id": agent_id,
                "idempotency_key": idempotency_key,
            },
        )

    async def record_outcome(
        self,
        *,
        tool: str,
        action_type: str = "tool_call",
        check_id: str = "",
        outcome: str,
        provider_ref: str = "",
        cost_usd: float = 0.0,
        latency_ms: int = 0,
        error: str = "",
        agent_id: str = "default",
    ) -> dict:
        """Record a terminal outcome. Returns the signed attestation envelope."""
        if outcome not in ("success", "error", "cancelled"):
            raise StrydaError(f"record_outcome: invalid outcome {outcome!r}")
        return await self._post(
            "/api/v1/record-outcome",
            {
                "tool": tool,
                "action_type": action_type,
                "check_id": check_id,
                "outcome": outcome,
                "provider_ref": provider_ref,
                "cost_usd": cost_usd,
                "latency_ms": latency_ms,
                "error": error,
                "agent_id": agent_id,
            },
        )

    async def _post(self, path: str, payload: dict) -> dict:
        try:
            res = await self._client.post(
                urljoin(self._base_url, path.lstrip("/")), json=payload
            )
        except httpx.HTTPError as e:
            raise StrydaError(f"Stryda request failed: {e}") from e
        if res.status_code >= 400:
            try:
                body = res.json()
                detail = body.get("detail", res.text[:200])
            except Exception:
                body = None
                detail = res.text[:200]
            raise StrydaError(
                f"Stryda {res.status_code} on {path}: {detail}", detail=body
            )
        try:
            return res.json()
        except Exception as e:
            raise StrydaError(f"Stryda {path}: response was not JSON") from e


@asynccontextmanager
async def agoverned(
    client: AsyncStrydaClient,
    *,
    tool: str,
    action_type: str = "tool_call",
    args: Optional[dict] = None,
    cost_estimate: float = 0.0,
    agent_id: str = "default",
    idempotency_key: Optional[str] = None,
) -> AsyncIterator[AsyncDecision]:
    """Async ``check_action`` → caller executes → ``record_outcome`` handshake.

    Mirror of :func:`governed` for async stacks. On entry the function
    awaits ``check_action``. If the decision is not ``authorized`` the
    context manager raises (:class:`DeniedError` or
    :class:`PendingApprovalError`). On exit, exceptions emit a ``failed``
    outcome and a clean exit without an explicit ``record_outcome`` emits
    a ``skipped`` outcome — same semantics as the sync version.
    """
    check_body = await client.check_action(
        tool=tool,
        action_type=action_type,
        args=args,
        cost_estimate=cost_estimate,
        agent_id=agent_id,
        idempotency_key=idempotency_key,
    )
    decision_str = check_body.get("decision") or "denied"
    check_id = check_body.get("check_id") or ""
    reason = check_body.get("reason") or ""
    escalation_id = check_body.get("escalation_id")
    approval_poll_url = check_body.get("approval_poll_url")

    if decision_str == "denied":
        raise DeniedError(reason, check_id=check_id)
    if decision_str == "escalated":
        raise PendingApprovalError(
            reason,
            escalation_id=escalation_id,
            check_id=check_id,
            approval_poll_url=approval_poll_url,
        )

    decision = AsyncDecision(
        decision=decision_str,
        reason=reason,
        check_id=check_id,
        escalation_id=escalation_id,
        _client=client,
        _tool=tool,
        _action_type=action_type,
        _agent_id=agent_id,
    )
    started = time.monotonic()
    error: Optional[BaseException] = None
    try:
        yield decision
    except BaseException as e:  # noqa: BLE001 — re-raised after record_outcome
        error = e
        if not decision._recorded:
            try:
                await decision.record_outcome(
                    status="failed",
                    latency_ms=int((time.monotonic() - started) * 1000),
                    error_message=str(e)[:2000],
                )
            except StrydaError:
                pass
        raise
    finally:
        if error is None and not decision._recorded:
            try:
                await decision.record_outcome(
                    status="skipped",
                    latency_ms=int((time.monotonic() - started) * 1000),
                )
            except StrydaError:
                pass
