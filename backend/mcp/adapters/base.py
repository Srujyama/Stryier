"""Adapter interface.

An ``Adapter`` translates a validated, policy-approved tool call into a real
side effect (HTTP call, DB write, workflow trigger) and returns a structured
result. Adapters MUST NOT implement their own policy/audit logic — the
pipeline is responsible for both so the control plane stays centralized.

Two concrete families:

* ``NativeAdapter`` — wraps an entry in ``APP_CATALOG`` + the user's
  ``Integration`` OAuth token. One instance per provider.
* ``WorkflowAdapter`` — wraps a ``PlatformConnection`` (Zapier/n8n/Make) and
  invokes a specific discovered workflow by ID.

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
