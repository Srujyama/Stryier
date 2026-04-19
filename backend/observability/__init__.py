"""Observability scaffolding for the MCP pipeline.

This package is **scaffolding only** for Phase 3 of the hardening plan
(see .claude/STRYDA_HARDENING.md §3 S6). Nothing here is wired into the
pipeline yet — the ``capture.*`` helpers are intentional no-ops so S1–S5
can merge without behavior drift. A follow-up session wires the capture
points into ``backend/mcp/pipeline.py`` once Phase 2 is green.

Public surface:

* ``AgentTrace`` / ``ReasoningSpan`` — durable records of an agent call
  and the ordered reasoning stages inside it. Exposed so tests can build
  rows directly while capture points are still stubbed.
* ``REDACTION_STATUSES`` / ``SPAN_STAGES`` — enum value lists used both
  by the models and the eventual capture code.
* ``capture_pre_validate`` / ``capture_post_policy`` / ``capture_pre_adapter``
  / ``capture_post_execute`` / ``capture_post_audit`` — async no-ops with
  the signatures the pipeline will call in Phase 3.

Keep this module free of side effects at import time — the pipeline
imports it on every boot.
"""

from __future__ import annotations

from .models import (
    REDACTION_STATUSES,
    SPAN_STAGES,
    AgentTrace,
    ReasoningSpan,
)
from .capture import (
    capture_post_audit,
    capture_post_execute,
    capture_post_policy,
    capture_pre_adapter,
    capture_pre_validate,
)

__all__ = [
    "AgentTrace",
    "ReasoningSpan",
    "REDACTION_STATUSES",
    "SPAN_STAGES",
    "capture_pre_validate",
    "capture_post_policy",
    "capture_pre_adapter",
    "capture_post_execute",
    "capture_post_audit",
]
