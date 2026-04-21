"""Adapter interface.

An ``Adapter`` would translate a validated, policy-approved tool call into a
real side effect and return a structured result. Adapters MUST NOT implement
their own policy/audit logic — the pipeline is responsible for both so the
control plane stays centralized.

After the 2026-04-20 governance-plane pivot (see
``docs/session1-contract.md``) Stryda no longer ships any concrete SaaS
adapters. The ``stryda.check_action`` and ``stryda.record_outcome`` tools
fully resolve inside their own handlers; the adapter argument they hold is a
no-op stub. This module stays around as the contract any future internal
adapter (e.g. governance-side jobs) would implement.

Adapters are async. They raise ``AdapterError`` for predictable failures
(missing integration, provider 4xx) and let unexpected exceptions bubble so
the pipeline can log them with full tracebacks.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Protocol

from sqlalchemy.ext.asyncio import AsyncSession

from models import User


class AdapterError(Exception):
    """Raised by adapters for predictable, user-facing failures."""

    def __init__(self, message: str, *, code: str = "adapter_error", data: Any = None):
        super().__init__(message)
        self.code = code
        self.data = data


@dataclass
class AdapterResult:
    ok: bool
    data: dict = field(default_factory=dict)
    # Best-effort cost estimate in USD for governance cost caps. 0 = unknown.
    cost_usd: float = 0.0
    # Free-form provider metadata (Slack ts, Stripe refund id, …).
    provider_ref: str = ""


class Adapter(Protocol):
    """Minimal adapter contract.

    Implementations live in ``native.py`` and ``workflow.py``; tools hold a
    reference to the right instance and call ``execute()``.
    """

    name: str

    async def execute(
        self,
        user: User,
        action: str,
        args: dict,
        db: AsyncSession,
    ) -> AdapterResult:
        ...  # pragma: no cover — protocol stub
