"""drop legacy zero-reference tables from the pre-pivot workflow surface.

Only tables with ZERO references from surviving code are dropped here.
Workflow / WorkflowRun / Agent / Chatbot / Table / Form and similar
legacy tables that still have dashboard / budget / compliance queries
against them survive for now — dropping them would break governance
read paths that treat the tables as ghosts (empty rows, counts of
zero). Phase 5 or later can finish the prune once those queries are
reworked to exclude legacy scope.

Idempotent on BOTH dialects via DROP TABLE IF EXISTS — the prior
implementation used op.drop_table() in a try/except, which works on
SQLite (each DDL is its own implicit txn) but breaks on Postgres
because a failed DDL poisons the surrounding transaction; the next
DROP would then fail with ``InFailedSQLTransactionError``. The
SQL-level IF EXISTS clause sidesteps that — no exception is raised,
the transaction stays clean, and re-runs against a Postgres DB that
never held the legacy schema are harmless.

Revision ID: 0002_drop_legacy_workflow_tables
Revises: 0001_baseline
Create Date: 2026-04-21
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op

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
    # DROP TABLE IF EXISTS is supported by both SQLite and Postgres and
    # is the dialect-portable way to express "drop if it's there." Using
    # op.drop_table() with a try/except worked on SQLite but on Postgres
    # the failed DDL poisoned the surrounding transaction (every
    # subsequent DROP raised InFailedSQLTransactionError). IF EXISTS
    # produces no exception when the table is missing, so the
    # transaction stays clean.
    for table in _LEGACY_TABLES:
        op.execute(f'DROP TABLE IF EXISTS "{table}" CASCADE')


def downgrade() -> None:
    # Downgrade is intentionally a no-op — we do not restore legacy tables.
    # If a rollback is required, restore from the pre-Phase-4 backup.
    pass
