"""Exception types raised by ``stryda-sdk``.

Kept in a dedicated module so callers can narrow their excepts without
pulling the full client. Each exception carries a short, stable name
(``deny`` → :class:`DeniedError`, ``escalate`` → :class:`PendingApprovalError`)
so tooling can pattern-match without string matching.
"""

from __future__ import annotations

from typing import Any, Optional


class StrydaError(Exception):
    """Base class. Transport / HTTP / serialization problems land here."""

    def __init__(self, message: str, *, detail: Any = None):
        super().__init__(message)
        self.detail = detail


class DeniedError(StrydaError):
    """Raised when Stryda denies the requested action.

    Agents should surface ``reason`` to the end user and stop — retrying
    a denied decision is a contract violation, not a transient failure.
    """

    def __init__(self, reason: str, *, check_id: str = "", attestation_jti: str = ""):
        super().__init__(f"Stryda denied this action: {reason}")
        self.reason = reason
        self.check_id = check_id
        self.attestation_jti = attestation_jti


class PendingApprovalError(StrydaError):
    """Raised when Stryda escalates the action for human approval.

    Callers typically surface ``escalation_id`` through their approval
    flow (Slack button, dashboard row) and resume only after the policy
    engine confirms the approval. Retrying ``check_action`` with the same
    idempotency key after approval replays the authorized decision.
    """

    def __init__(
        self,
        reason: str,
        *,
        escalation_id: Optional[str] = None,
        check_id: str = "",
        attestation_jti: str = "",
        approval_poll_url: Optional[str] = None,
    ):
        super().__init__(
            f"Stryda requires approval ({escalation_id or 'unknown'}): {reason}"
        )
        self.reason = reason
        self.escalation_id = escalation_id
        self.check_id = check_id
        self.attestation_jti = attestation_jti
        self.approval_poll_url = approval_poll_url


__all__ = [
    "StrydaError",
    "DeniedError",
    "PendingApprovalError",
]
