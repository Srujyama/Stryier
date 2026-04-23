"""notification channels + stripe dedup + usage snapshots.

Adds three tables:

* ``escalation_channels`` — per-user, per-kind outbound escalation
  channels (slack/telegram/whatsapp/sms/discord/email/webhook).
* ``escalation_channel_messages`` — one row per outbound send; carries the
  provider's external message id so interactive replies resolve back
  to the originating escalation.
* ``stripe_webhook_events`` — Stripe event.id idempotency row so a
  retried webhook is processed exactly once.
* ``tool_call_usage_snapshots`` — monthly overage-billing snapshot;
  unique on (user_id, period_start) so the end-of-month cron is safe
  to re-run.

The four tables are shipped together because they all back the
$79/$399/$899 ladder plus the multi-platform notification rollout
(2026-04-23). No data migration — tables start empty.

Revision ID: 0004_escalation_channels_and_billing
Revises: 0003_user_defaults_seeded_at
Create Date: 2026-04-23
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0004_escalation_channels_and_billing"
down_revision: Union[str, None] = "0003_user_defaults_seeded_at"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "escalation_channels",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "user_id",
            sa.String(length=36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(length=20), nullable=False),
        sa.Column("name", sa.String(length=200), nullable=False, server_default=""),
        sa.Column("config", sa.JSON(), nullable=False, server_default=sa.text("'{}'")),
        sa.Column("verified_at", sa.DateTime(), nullable=True),
        sa.Column(
            "active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.true(),
        ),
        sa.Column(
            "approver_user_ids",
            sa.JSON(),
            nullable=False,
            server_default=sa.text("'[]'"),
        ),
        sa.Column(
            "severity_filters",
            sa.JSON(),
            nullable=False,
            server_default=sa.text("'[]'"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(),
            nullable=False,
            server_default=sa.func.current_timestamp(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(),
            nullable=False,
            server_default=sa.func.current_timestamp(),
        ),
    )
    op.create_index(
        "ix_esc_channels_user", "escalation_channels", ["user_id"]
    )
    op.create_index(
        "ix_esc_channels_kind",
        "escalation_channels",
        ["user_id", "kind"],
    )

    op.create_table(
        "escalation_channel_messages",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "channel_id",
            sa.String(length=36),
            sa.ForeignKey("escalation_channels.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("escalation_id", sa.String(length=36), nullable=False),
        sa.Column(
            "external_message_id", sa.String(length=200), nullable=False, server_default=""
        ),
        sa.Column("state", sa.String(length=20), nullable=False, server_default="sent"),
        sa.Column(
            "sent_at",
            sa.DateTime(),
            nullable=False,
            server_default=sa.func.current_timestamp(),
        ),
        sa.Column("replied_at", sa.DateTime(), nullable=True),
        sa.Column(
            "reply_payload_redacted",
            sa.JSON(),
            nullable=False,
            server_default=sa.text("'{}'"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(),
            nullable=False,
            server_default=sa.func.current_timestamp(),
        ),
    )
    op.create_index(
        "ix_esc_channel_messages_channel", "escalation_channel_messages", ["channel_id"]
    )
    op.create_index(
        "ix_esc_channel_messages_escalation", "escalation_channel_messages", ["escalation_id"]
    )
    op.create_index(
        "ix_esc_channel_messages_external_msg",
        "escalation_channel_messages",
        ["channel_id", "external_message_id"],
    )

    op.create_table(
        "stripe_webhook_events",
        sa.Column("id", sa.String(length=100), primary_key=True),
        sa.Column("event_type", sa.String(length=80), nullable=False),
        sa.Column(
            "processed_at",
            sa.DateTime(),
            nullable=False,
            server_default=sa.func.current_timestamp(),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(),
            nullable=False,
            server_default=sa.func.current_timestamp(),
        ),
    )
    op.create_index(
        "ix_stripe_webhook_events_created", "stripe_webhook_events", ["created_at"]
    )

    op.create_table(
        "tool_call_usage_snapshots",
        sa.Column("id", sa.String(length=36), primary_key=True),
        sa.Column(
            "user_id",
            sa.String(length=36),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("plan", sa.String(length=20), nullable=False),
        sa.Column("period_start", sa.DateTime(), nullable=False),
        sa.Column("period_end", sa.DateTime(), nullable=False),
        sa.Column(
            "total_tool_calls", sa.Integer(), nullable=False, server_default="0"
        ),
        sa.Column(
            "included_tool_calls",
            sa.Integer(),
            nullable=False,
            server_default="0",
        ),
        sa.Column(
            "overage_units_10k", sa.Integer(), nullable=False, server_default="0"
        ),
        sa.Column(
            "stripe_subscription_item_id",
            sa.String(length=100),
            nullable=False,
            server_default="",
        ),
        sa.Column(
            "stripe_idempotency_key",
            sa.String(length=120),
            nullable=False,
            server_default="",
        ),
        sa.Column("reported_at", sa.DateTime(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(),
            nullable=False,
            server_default=sa.func.current_timestamp(),
        ),
    )
    op.create_index(
        "ux_tool_call_usage_user_period",
        "tool_call_usage_snapshots",
        ["user_id", "period_start"],
        unique=True,
    )


def downgrade() -> None:
    op.drop_index(
        "ux_tool_call_usage_user_period", table_name="tool_call_usage_snapshots"
    )
    op.drop_table("tool_call_usage_snapshots")

    op.drop_index(
        "ix_stripe_webhook_events_created", table_name="stripe_webhook_events"
    )
    op.drop_table("stripe_webhook_events")

    op.drop_index(
        "ix_esc_channel_messages_external_msg", table_name="escalation_channel_messages"
    )
    op.drop_index(
        "ix_esc_channel_messages_escalation", table_name="escalation_channel_messages"
    )
    op.drop_index(
        "ix_esc_channel_messages_channel", table_name="escalation_channel_messages"
    )
    op.drop_table("escalation_channel_messages")

    op.drop_index("ix_esc_channels_kind", table_name="escalation_channels")
    op.drop_index("ix_esc_channels_user", table_name="escalation_channels")
    op.drop_table("escalation_channels")
