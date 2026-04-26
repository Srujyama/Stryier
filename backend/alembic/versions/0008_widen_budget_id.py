"""widen budgets.id from VARCHAR(36) to VARCHAR(64).

Account-scope rows are inserted with the synthetic id
``account-<uuid>`` (44 chars), which overflowed VARCHAR(36) on
Postgres and 500'd ``GET /api/governance/dashboard`` for any user
that hadn't yet had a Budget seeded.

Discovered 2026-04-26 by the autonomous validation pass —
asyncpg raised ``StringDataRightTruncationError: value too long for
type character varying(36)`` from inside ``get_or_create_account_budget``
during the dashboard's spend aggregation.

Same shape as migration 0007 (widen-VARCHAR-to-fit-synthetic-id):
purely additive on Postgres, no-op on SQLite (which doesn't enforce
VARCHAR length).

Revision ID: 0008_widen_budget_id
Revises: 0007_widen_agent_id_mcp
Create Date: 2026-04-26
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0008_widen_budget_id"
down_revision: Union[str, None] = "0007_widen_agent_id_mcp"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Widen budgets.id (currently VARCHAR(36)). Idempotent on Postgres:
    # ``ALTER ... TYPE VARCHAR(64)`` is a no-op if the column already
    # has that width. SQLite ignores VARCHAR length entirely.
    op.alter_column(
        "budgets", "id",
        existing_type=sa.String(36),
        type_=sa.String(64),
        existing_nullable=False,
    )


def downgrade() -> None:
    # Truncate-on-downgrade would silently corrupt account-<uuid> ids.
    raise NotImplementedError(
        "Downgrading 0008 would risk truncating account-<uuid> Budget ids. "
        "Restore from snapshot if you must roll back."
    )
