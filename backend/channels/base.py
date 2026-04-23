"""Common interface every escalation-channel adapter implements.

The interface is intentionally small — three operations:

* ``send_escalation`` — fire the outbound message. Returns the
  provider's external message id (Slack ``ts``, Telegram ``message_id``,
  Twilio SID, etc.) so the inbound side can resolve a reply back to the
  originating ``Escalation``.
* ``verify_signature`` — HMAC or header check on the inbound request.
  Returns ``True`` if the request is authentic.
* ``parse_interactive_reply`` — take the raw body and return a
  normalized ``InteractiveReply`` carrying ``escalation_id``, the
  ``action`` ("approve" | "deny"), and the approver identity.

Outbound-only channels (SMS, generic webhook) set
``supports_interactive=False``. Their ``parse_interactive_reply`` is
the happy-path plain-text "APPROVE <id>" / "DENY <id>" parse for SMS,
or a ``NotImplementedError`` for the generic webhook.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Awaitable, Callable, Protocol, runtime_checkable

from fastapi import Request

from models import EscalationChannel, Escalation


@dataclass(frozen=True)
class InteractiveReply:
    """Normalized representation of an inbound approve/deny reply.

    ``approver_identity`` is a kind-specific stable string — Slack
    ``U012...`` user id, Telegram numeric id, email address, etc. The
    adapter is responsible for extracting whatever stable identifier
    the provider exposes.
    """

    escalation_id: str
    action: str  # "approve" | "deny"
    approver_identity: str
    raw_redacted: dict


class UnauthorizedApproverError(Exception):
    """Raised when ``approver_identity`` is not in ``channel.approver_user_ids``."""


@runtime_checkable
class ChannelAdapter(Protocol):
    kind: str
    supports_interactive: bool

    async def send_escalation(
        self, channel: EscalationChannel, esc: Escalation
    ) -> str: ...

    def verify_signature(self, request: Request, body: bytes) -> bool: ...

    async def parse_interactive_reply(self, body: bytes, headers: dict[str, str]) -> InteractiveReply: ...

    async def send_test(self, channel: EscalationChannel) -> None: ...


# ── Adapter registry ─────────────────────────────────────────────────


_REGISTRY: dict[str, ChannelAdapter] = {}


def register_adapter(adapter: ChannelAdapter) -> None:
    """Register an adapter. Idempotent replace-on-duplicate."""
    _REGISTRY[adapter.kind] = adapter


def get_adapter(kind: str) -> ChannelAdapter:
    """Look up a registered adapter by kind. Raises KeyError if missing."""
    return _REGISTRY[kind]


def all_kinds() -> list[str]:
    return sorted(_REGISTRY.keys())
