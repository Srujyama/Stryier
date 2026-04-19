"""Observability capture stubs.

These coroutines are the future call sites the pipeline will hit at each
stage of a tool call. Landing them as no-ops now means:

* S1–S5 merge without touching these signatures, so a later wiring PR is
  purely additive.
* Any accidental early import from the pipeline is harmless — the
  functions simply return ``None`` without opening a DB session.

Signatures mirror the stages of ``backend/mcp/pipeline.py::run`` so the
Phase 3 PR can wire them in one edit per stage with no refactoring.

Argument shape is intentionally ``Any``-ish: the pipeline's ``CallContext``
class is not imported here to avoid a circular dependency (pipeline
imports observability, observability would import pipeline). The wiring
session can tighten the types at that point.
"""

from __future__ import annotations

from typing import Any

# TODO(phase-3): replace these pass-throughs with real writes that build
# AgentTrace / ReasoningSpan rows. Until then, the functions are
# deliberately fire-and-forget: they must NOT raise, block, or mutate
# the pipeline's state.


async def capture_pre_validate(ctx: Any, tool_name: str, args: dict) -> None:
    """Called before JSON-Schema validation runs."""
    return None


async def capture_post_policy(ctx: Any, decision: Any) -> None:
    """Called after the governance policy engine returns a decision."""
    return None


async def capture_pre_adapter(ctx: Any, redacted_args: dict) -> None:
    """Called just before the adapter executes, with redacted args."""
    return None


async def capture_post_execute(ctx: Any, result: Any, latency_ms: int) -> None:
    """Called after the adapter returns (success or handled failure)."""
    return None


async def capture_post_audit(
    ctx: Any,
    ledger_entry_id: str | None,
    audit_log_id: str | None,
) -> None:
    """Called after the audit/ledger boundary has written."""
    return None


__all__ = [
    "capture_pre_validate",
    "capture_post_policy",
    "capture_pre_adapter",
    "capture_post_execute",
    "capture_post_audit",
]
