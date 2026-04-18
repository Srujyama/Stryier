"""Custom exception hierarchy for Stryda backend.

All application-specific errors inherit from :class:`StrydaError`. Each
instance carries a structured context (``action``, ``reason``, ``details``)
that the FastAPI handler in ``main.py`` surfaces as a consistent JSON
payload::

    {"error": {"code": "QUOTA_EXCEEDED", "message": "...", "details": {...}}}

Adoption strategy: raise these directly from services. Routes should let them
bubble. Legacy ``HTTPException`` paths continue to work until their next
touch, at which point they can swap over.
"""
from __future__ import annotations

from typing import Any


class StrydaError(Exception):
    """Base class for every application-level error raised from Stryda code.

    Parameters
    ----------
    message:
        Human-readable message. Shown to the API caller verbatim — avoid
        leaking internal identifiers.
    action:
        What the caller was trying to do. Free-form, but stable per call site
        so log filters can group on it (e.g. ``"create_workflow"``).
    reason:
        Machine-readable short slug for the failure (e.g. ``"quota_exceeded"``).
        Defaults to :attr:`code` when omitted.
    details:
        Arbitrary structured context. Must be JSON-serialisable. Logs and the
        error response both include this, so don't dump PII or secrets here.
    """

    #: Stable public error code. Subclasses override.
    code: str = "INTERNAL_ERROR"
    #: HTTP status that the FastAPI handler uses when converting to a response.
    status_code: int = 500

    def __init__(
        self,
        message: str,
        *,
        action: str = "",
        reason: str = "",
        details: dict[str, Any] | None = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.action = action
        self.reason = reason or self.code.lower()
        self.details = dict(details or {})

    def to_dict(self) -> dict[str, Any]:
        """Shape used by the JSON exception handler."""
        payload: dict[str, Any] = {
            "code": self.code,
            "message": self.message,
        }
        if self.action:
            payload["action"] = self.action
        if self.details:
            payload["details"] = self.details
        return payload


class AuthorizationError(StrydaError):
    """Caller is authenticated but not allowed to perform the action."""

    code = "AUTHORIZATION_ERROR"
    status_code = 403


class BudgetExceededError(StrydaError):
    """A user-configured budget or policy cap blocks the action."""

    code = "BUDGET_EXCEEDED"
    status_code = 402  # "Payment Required" fits the semantic better than 403


class QuotaExceededError(StrydaError):
    """Plan-level quota (workflows, runs, etc.) exhausted. Separate from budgets."""

    code = "QUOTA_EXCEEDED"
    status_code = 429


class ValidationError(StrydaError):
    """Input failed a semantic/business-rule check (not a pydantic type error)."""

    code = "VALIDATION_ERROR"
    status_code = 400


class ExternalServiceError(StrydaError):
    """Downstream dependency (Stripe, Firebase, Anthropic, Resend, …) failed."""

    code = "EXTERNAL_SERVICE_ERROR"
    status_code = 502


class NotFoundError(StrydaError):
    """The requested resource does not exist or the caller cannot see it."""

    code = "NOT_FOUND"
    status_code = 404


__all__ = [
    "StrydaError",
    "AuthorizationError",
    "BudgetExceededError",
    "QuotaExceededError",
    "ValidationError",
    "ExternalServiceError",
    "NotFoundError",
]
