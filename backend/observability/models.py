"""SQLAlchemy models for the AgentTrace / ReasoningSpan observability plane.

These tables back Phase 3 of the hardening plan. They are not wired into
the pipeline yet — rows are only written once capture points are added
in a follow-up session. Keeping the schema landed ahead of time means
``init_db`` creates the tables on a fresh DB and downstream sessions can
rely on the shape without a second migration.

Design notes worth keeping close to the code:

* ``trace_id`` is a ``uuid4`` string, not the primary key, so multiple
  ``ReasoningSpan`` rows can share it without a join on autoincrement ids.
  A trace is "one agent call"; spans are the ordered stages inside it.
* ``parent_trace_id`` lets sub-agent calls (one agent invoking another)
  thread into the same logical run. NULL means "root trace".
* ``retention_until`` is an absolute timestamp rather than a relative TTL
  so compliance teams can prove "row will be purged by <date>" without
  recomputing deltas.
* ``redaction_status`` tracks whether the linked payloads have been
  processed by the redaction pass (S4). Three states let us distinguish
  "already scrubbed", "raw — retention policy allows it", and "pending —
  do not display until S4 runs".
"""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from database import Base


# Mirrors of ``models.new_id`` / ``models.utcnow``. Redefined here so
# ``observability.models`` has no import dependency on ``models`` —
# ``models`` imports *us* at the bottom to register the tables with
# ``Base.metadata``, which would deadlock if we imported the other way.
def new_id() -> str:
    return str(uuid.uuid4())


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


# Enum-ish value lists. Stored as plain strings in SQLite to keep the
# schema portable to Postgres without an enum migration step.
REDACTION_STATUSES: tuple[str, ...] = ("pending", "redacted", "raw")

SPAN_STAGES: tuple[str, ...] = (
    "pre_validate",
    "post_policy",
    "pre_adapter",
    "post_execute",
    "post_audit",
)


class AgentTrace(Base):
    """One logical agent call. Spans are the ordered stages inside it."""

    __tablename__ = "agent_traces"
    __table_args__ = (
        Index("ix_agent_traces_user", "user_id"),
        Index("ix_agent_traces_trace_id", "trace_id"),
        Index("ix_agent_traces_client", "client_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    client_id: Mapped[str] = mapped_column(String(36), default="")
    trace_id: Mapped[str] = mapped_column(String(36), nullable=False, default=new_id)
    parent_trace_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    intent_summary: Mapped[str] = mapped_column(String(500), default="")
    workflow_step: Mapped[str] = mapped_column(String(100), default="")
    retention_until: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    redaction_status: Mapped[str] = mapped_column(String(16), default="pending")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    spans: Mapped[list["ReasoningSpan"]] = relationship(
        back_populates="trace",
        cascade="all, delete-orphan",
        order_by="ReasoningSpan.created_at",
    )


class ReasoningSpan(Base):
    """One stage inside an AgentTrace — pipeline capture point output."""

    __tablename__ = "reasoning_spans"
    __table_args__ = (
        Index("ix_reasoning_spans_trace", "trace_id"),
        Index("ix_reasoning_spans_stage", "stage"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    # FK to AgentTrace.id (the primary key), not .trace_id — spans belong
    # to one row. The ``trace_id`` uuid on AgentTrace is for cross-run
    # correlation (parent/child), not for storage joins.
    trace_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("agent_traces.id", ondelete="CASCADE"), nullable=False
    )
    stage: Mapped[str] = mapped_column(String(32), nullable=False)
    tool_name: Mapped[str] = mapped_column(String(100), default="")
    ledger_entry_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    audit_log_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    reasoning_json: Mapped[str] = mapped_column(Text, default="{}")
    latency_ms: Mapped[int] = mapped_column(Integer, default=0)
    snapshot_ref: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)

    trace: Mapped[AgentTrace] = relationship(back_populates="spans")


__all__ = [
    "REDACTION_STATUSES",
    "SPAN_STAGES",
    "AgentTrace",
    "ReasoningSpan",
]
