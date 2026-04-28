"""drop user_provider_keys — BYOK removed.

Stryda no longer holds provider credentials (Anthropic/OpenAI/Google
API keys). The host executes the LLM call; we govern the action. This
migration drops the per-user encrypted key store along with its
relationships.

Destructive: any existing encrypted keys are dropped. The feature is
gone — there is nothing to migrate them to.

Revision ID: 0011_drop_user_provider_keys
Revises: 0010_device_auth_codes
Create Date: 2026-04-27
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0011_drop_user_provider_keys"
down_revision: Union[str, None] = "0010_device_auth_codes"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "user_provider_keys" in set(inspector.get_table_names()):
        op.drop_table("user_provider_keys")


def downgrade() -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "user_provider_keys" in set(inspector.get_table_names()):
        return
    op.create_table(
        "user_provider_keys",
        sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            sa.String(length=36),
            sa.ForeignKey("users.id"),
            nullable=False,
        ),
        sa.Column("provider", sa.String(length=50), nullable=False),
        sa.Column("encrypted_key", sa.Text(), nullable=False),
        sa.Column("key_prefix", sa.String(length=20), nullable=False, server_default=""),
        sa.Column("is_valid", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("last_tested_at", sa.DateTime(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
