"""widen agent_id columns to VARCHAR(64) to fit synthetic mcp:<uuid> ids.

The MCP pipeline synthesises agent IDs of the form ``mcp:<client_id>``
where ``<client_id>`` is a 36-character UUID — total 40 chars, which
overflows VARCHAR(36).

``AccountabilityLedger.agent_id`` was already widened to 64 (see
backend/models.py:1549), but two other tables that ``_finalize`` writes
in the same transaction were missed:
  * ``escalations.agent_id`` (escalation rows on escalated decisions)
  * ``agent_data_lake.agent_id`` (telemetry mirror on every decision)

When _finalize commits a synthetic-MCP agent_id to either of those
tables, asyncpg raises ``StringDataRightTruncationError`` and the
ENTIRE transaction rolls back — including the AccountabilityLedger
row that is supposed to be the durable record of the decision. This
silently zeros every governance write on Postgres.

Discovered 2026-04-26 during the AWS audit's Phase C trace: 0 ledger
rows in production despite drives via /api/mcp returning ledger_entry_id
values in the (failed) response.

Idempotent: ``ALTER TABLE ... ALTER COLUMN ... TYPE VARCHAR(64)`` is a
no-op on Postgres if the column is already that width. SQLite is
unaffected because it doesn't enforce VARCHAR length.

Revision ID: 0007_widen_agent_id_mcp
Revises: 0006_audit_policy_evidence
Create Date: 2026-04-26
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0007_widen_agent_id_mcp"
down_revision: Union[str, None] = "0006_audit_policy_evidence"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # ── Widen alembic_version.version_num to 64 chars ──
    # Default Alembic version_table column is VARCHAR(32). This migration's
    # ORIGINAL name (``0007_widen_agent_id_for_mcp_synthetic``, 37 chars)
    # was rejected when alembic tried to ``UPDATE alembic_version SET
    # version_num='...'``. Naming was shortened to 23 chars so this
    # migration could land, but a future migration with a longer name
    # would hit the same wall — so widen the column too. Postgres-only
    # (SQLite ignores VARCHAR length).
    bind = op.get_bind()
    if bind.dialect.name == "postgresql":
        op.execute("ALTER TABLE alembic_version ALTER COLUMN version_num TYPE VARCHAR(64)")

    # Widen escalations.agent_id (currently VARCHAR(36))
    op.alter_column(
        "escalations", "agent_id",
        existing_type=sa.String(36),
        type_=sa.String(64),
        existing_nullable=False,
    )
    # Widen agent_data_lake.agent_id (currently VARCHAR(36))
    op.alter_column(
        "agent_data_lake", "agent_id",
        existing_type=sa.String(36),
        type_=sa.String(64),
        existing_nullable=False,
    )


def downgrade() -> None:
    # Truncate-on-downgrade would silently corrupt rows; refuse.
    raise NotImplementedError(
        "Downgrading 0007 would risk truncating active mcp:<uuid> agent_ids. "
        "Restore from snapshot if you must roll back."
    )
