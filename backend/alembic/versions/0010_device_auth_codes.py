"""create device_auth_codes — RFC 8628 Device Authorization Grant table.

Backs the ``stryda login`` CLI device-flow. The row is short-lived (TTL
~10 minutes) and one-shot — once the CLI consumes the minted key, the
plaintext is wiped.

No backfill — empty table on apply.

Revision ID: 0010_device_auth_codes
Revises: 0009_widen_policy_violations_system_id
Create Date: 2026-04-27
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0010_device_auth_codes"
down_revision: Union[str, None] = "0009_widen_pv_system_id"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Idempotent: ``init_db`` calls ``Base.metadata.create_all`` BEFORE
    # alembic upgrade, which already creates this table on any DB whose
    # bootstrap ran with the DeviceAuthCode model in models.py. Without
    # this guard, prod boot crashes with ``DuplicateTableError`` after
    # the first deploy that added the model. The inspector check is the
    # canonical alembic-recommended pattern for tables that may have
    # been created out-of-band.
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing_tables = set(inspector.get_table_names())
    if "device_auth_codes" not in existing_tables:
        op.create_table(
            "device_auth_codes",
            sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
            sa.Column("device_code_hash", sa.String(length=64), nullable=False),
            sa.Column("user_code", sa.String(length=16), nullable=False),
            sa.Column("status", sa.String(length=16), nullable=False, server_default="pending"),
            sa.Column(
                "user_id",
                sa.String(length=36),
                sa.ForeignKey("users.id", ondelete="CASCADE"),
                nullable=True,
            ),
            sa.Column("minted_key_hash", sa.String(length=64), nullable=True),
            sa.Column("minted_key_plaintext", sa.String(length=80), nullable=True),
            sa.Column("client_name", sa.String(length=200), nullable=False, server_default="Stryda CLI"),
            sa.Column("initiated_ip", sa.String(length=64), nullable=False, server_default=""),
            sa.Column("expires_at", sa.DateTime(), nullable=False),
            sa.Column("approved_at", sa.DateTime(), nullable=True),
            sa.Column("consumed_at", sa.DateTime(), nullable=True),
            sa.Column("created_at", sa.DateTime(), nullable=False),
        )
    existing_indexes = {ix["name"] for ix in inspector.get_indexes("device_auth_codes")}
    if "ux_device_auth_codes_user_code" not in existing_indexes:
        op.create_index(
            "ux_device_auth_codes_user_code",
            "device_auth_codes",
            ["user_code"],
            unique=True,
        )
    if "ix_device_auth_codes_expires_at" not in existing_indexes:
        op.create_index(
            "ix_device_auth_codes_expires_at",
            "device_auth_codes",
            ["expires_at"],
        )


def downgrade() -> None:
    op.drop_index("ix_device_auth_codes_expires_at", table_name="device_auth_codes")
    op.drop_index("ux_device_auth_codes_user_code", table_name="device_auth_codes")
    op.drop_table("device_auth_codes")
