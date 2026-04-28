"""widen policy_violations.system_id from VARCHAR(36) to VARCHAR(64).

The MCP dispatcher synthesizes the agent_id as ``mcp:<uuid>`` (40
chars), which overflowed VARCHAR(36) on Postgres. Surfaced as
``StringDataRightTruncationError: value too long for type character
varying(36)`` whenever an MCP-driven action triggered a policy
violation (e.g. a refund above the cap).

Discovered 2026-04-27 during the post-deploy real-Claude agent
verification (F26): every escalate or deny against an MCP token
500'd because the violation INSERT failed mid-transaction, leaking
SQLAlchemy state to the caller as a tool-use error.

Same shape as 0007 (widen action_logs.agent_id) and 0008 (widen
budgets.id) — purely additive on Postgres, no-op on SQLite.

Revision ID: 0009_widen_pv_system_id
Revises: 0008_widen_budget_id
Create Date: 2026-04-27
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0009_widen_policy_violations_system_id"
down_revision: Union[str, None] = "0008_widen_budget_id"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column(
        "policy_violations", "system_id",
        existing_type=sa.String(36),
        type_=sa.String(64),
        existing_nullable=True,
    )


def downgrade() -> None:
    raise NotImplementedError(
        "Downgrading 0009 would risk truncating mcp:<uuid> system_ids. "
        "Restore from snapshot if you must roll back."
    )
