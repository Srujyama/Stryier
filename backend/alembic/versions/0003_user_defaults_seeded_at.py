"""add User.defaults_seeded_at — prevents seeded rows from resurrecting on delete.

Pre-2026-04-23 the seed function used "user has zero policies" as a
proxy for "user has never been seeded." That was broken: deletion also
produces zero rows, so any user who deleted all seeded policies hit a
re-seed on their next /policies GET and the rows came back. The
architectural fix is a separate, explicit timestamp on the User row —
once seeded, never re-seed.

For existing users:
* Any user with AT LEAST one policy/scope row → they've been seeded;
  stamp defaults_seeded_at = created_at (or now() as fallback).
* Users with zero rows → leave the timestamp NULL so the next signup-
  path call to ensure_user_defaults seeds them the first and only time.

This backfill is conservative: it never UNSETS a timestamp, never
deletes rows, never overwrites a user's own policy list.

Revision ID: 0003_user_defaults_seeded_at
Revises: 0002_drop_legacy_workflow_tables
Create Date: 2026-04-23
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.sql import text


revision: str = "0003_user_defaults_seeded_at"
down_revision: Union[str, None] = "0002_drop_legacy_workflow_tables"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # SQLite + Postgres both support DateTime nullable columns without
    # default. The column stays NULL until ensure_user_defaults writes it.
    op.add_column(
        "users",
        sa.Column("defaults_seeded_at", sa.DateTime(), nullable=True),
    )

    # Backfill: any user who already has a scope or policy is already
    # seeded. Stamp their timestamp so the next request doesn't try to
    # seed them again (or, worse, bail because the rows aren't the exact
    # shape we'd seed today).
    conn = op.get_bind()
    conn.execute(text(
        """
        UPDATE users
        SET defaults_seeded_at = COALESCE(created_at, CURRENT_TIMESTAMP)
        WHERE defaults_seeded_at IS NULL
          AND (
            id IN (SELECT DISTINCT user_id FROM authorization_scopes)
            OR id IN (SELECT DISTINCT user_id FROM governance_policies)
          )
        """
    ))


def downgrade() -> None:
    op.drop_column("users", "defaults_seeded_at")
