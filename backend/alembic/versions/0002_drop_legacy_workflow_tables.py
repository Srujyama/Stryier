"""drop legacy zero-reference tables from the Zapier-clone era.

Only tables with ZERO references from surviving code are dropped here.
Workflow / WorkflowRun / Agent / Chatbot / Table / Form and similar
legacy tables that still have dashboard / budget / compliance queries
against them survive for now — dropping them would break governance
read paths that treat the tables as ghosts (empty rows, counts of
zero). Phase 5 or later can finish the prune once those queries are
reworked to exclude legacy scope.

Idempotent: each DROP is wrapped in a try/except so re-running against
a Postgres database that never had these tables is harmless.

Revision ID: 0002_drop_legacy_workflow_tables
Revises: 0001_baseline
Create Date: 2026-04-21
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
from sqlalchemy.exc import OperationalError, ProgrammingError

revision: str = "0002_drop_legacy_workflow_tables"
down_revision: Union[str, None] = "0001_baseline"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# Tables with zero external references as of Phase 2.
_LEGACY_TABLES: tuple[str, ...] = (
    # Workflow subtree
    "workflow_versions",
    "workflow_approval_chains",
    # Webhook ingest
    "webhook_endpoints",
    # Chatbot subtree
    "chatbot_conversations",
    "chatbot_feedback",
    "chatbot_moderation_logs",
    # Tables / forms (user-space spreadsheet/form builder)
    "table_records",
    "form_submissions",
    # Deployments
    "deployment_logs",
    # Email builder
    "email_messages",
    "email_templates",
    "email_campaigns",
    # Dashboards
    "dashboard_widgets",
    # CRM
    "crm_companies",
    "crm_contacts",
    "crm_deals",
    "crm_activities",
    "crm_pipelines",
    # Knowledge base
    "knowledge_pages",
    "knowledge_files",
    # API gateway / custom domains / scheduling / marketplace
    "custom_domains",
    "api_endpoints",
    "api_gateway_logs",
    "scheduling_pages",
    "bookings",
    "marketplace_listings",
    "marketplace_reviews",
    "marketplace_installs",
    # Notification channel/rule builder (legacy chat UI for configuring
    # Slack/email rules — unused in the governance product which ships
    # a single channel model embedded in SlackConfig + email_service).
    "notification_channels",
    "notification_rules",
)


def upgrade() -> None:
    for table in _LEGACY_TABLES:
        try:
            op.drop_table(table)
        except (OperationalError, ProgrammingError):
            # Table didn't exist on this DB (fresh Postgres, or a SQLite that
            # never held the legacy schema). Harmless.
            pass


def downgrade() -> None:
    # Downgrade is intentionally a no-op — we do not restore legacy tables.
    # If a rollback is required, restore from the pre-Phase-4 backup.
    pass
