"""add authorization_scopes.agent_id (per-agent scope binding).

Today every AuthorizationScope is user-wide and the engine picks one
default per user. Real customers run more than one agent under the
same account, and want different rules per agent (e.g. billing-bot
auto-approves refunds, support-bot does not). This migration adds a
nullable ``agent_id`` column + an index. NULL = user-wide (today's
behaviour, used as the fallback when no agent-specific scope matches);
a populated value pins the scope to that agent.

No FK is enforced because agent_id is polymorphic across agents.id,
discovered_agents.id, and the MCP synthetic ``mcp:<client_id>`` form.
The column is the same width (64) as
``AccountabilityLedger.agent_id`` so the same identifiers fit.

Backwards-compatible: existing rows are left at NULL and continue to
behave exactly as before. The engine only prefers an agent-pinned
scope when one matches.

Revision ID: 0012_authorization_scope_agent_id
Revises: 0011_drop_user_provider_keys
Create Date: 2026-04-29
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0012_authorization_scope_agent_id"
down_revision: Union[str, None] = "0011_drop_user_provider_keys"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "authorization_scopes" not in set(inspector.get_table_names()):
        return  # fresh-DB path: create_all already produced the column

    cols = {c["name"] for c in inspector.get_columns("authorization_scopes")}
    if "agent_id" not in cols:
        op.add_column(
            "authorization_scopes",
            sa.Column("agent_id", sa.String(length=64), nullable=True),
        )

    existing_indexes = {idx["name"] for idx in inspector.get_indexes("authorization_scopes")}
    if "ix_scopes_agent_id" not in existing_indexes:
        op.create_index(
            "ix_scopes_agent_id",
            "authorization_scopes",
            ["agent_id"],
            unique=False,
        )


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "authorization_scopes" not in set(inspector.get_table_names()):
        return

    existing_indexes = {idx["name"] for idx in inspector.get_indexes("authorization_scopes")}
    if "ix_scopes_agent_id" in existing_indexes:
        op.drop_index("ix_scopes_agent_id", table_name="authorization_scopes")

    cols = {c["name"] for c in inspector.get_columns("authorization_scopes")}
    if "agent_id" in cols:
        op.drop_column("authorization_scopes", "agent_id")
