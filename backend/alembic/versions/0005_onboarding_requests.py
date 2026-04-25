"""create onboarding_requests — inbound /api/onboarding-request submissions.

The marketing /onboarding form posts here. The row is the permanent
record of the submission; Slack + email notifications go out at submit
time but the table is the source of truth.

No backfill — empty table on apply.

Revision ID: 0005_onboarding_requests
Revises: 0004_escalation_channels_and_billing
Create Date: 2026-04-25
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0005_onboarding_requests"
down_revision: Union[str, None] = "0004_escalation_channels_and_billing"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "onboarding_requests",
        sa.Column("id", sa.String(length=36), primary_key=True, nullable=False),
        sa.Column("email", sa.String(length=320), nullable=False),
        sa.Column("company", sa.String(length=200), nullable=False, server_default=""),
        sa.Column("message", sa.Text(), nullable=False, server_default=""),
        sa.Column("agent_count", sa.Integer(), nullable=False, server_default="-1"),
        sa.Column("source_ip", sa.String(length=64), nullable=False, server_default=""),
        sa.Column("user_agent", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("status", sa.String(length=20), nullable=False, server_default="new"),
        sa.Column("created_at", sa.DateTime(), nullable=False),
    )
    op.create_index(
        "ix_onboarding_requests_created",
        "onboarding_requests",
        ["created_at"],
    )
    op.create_index(
        "ix_onboarding_requests_email",
        "onboarding_requests",
        ["email"],
    )


def downgrade() -> None:
    op.drop_index("ix_onboarding_requests_email", table_name="onboarding_requests")
    op.drop_index("ix_onboarding_requests_created", table_name="onboarding_requests")
    op.drop_table("onboarding_requests")
