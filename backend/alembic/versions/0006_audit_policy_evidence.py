"""add policy_evidence + payload_version to accountability_ledger.

PLAN.md Phase 1 item #1: capture the matched policy rule on every ledger
row so an auditor (or the Phase 2 #7 replay tool) can reconstruct *why*
a decision was made without re-running the engine against a possibly-
mutated current policy.

Two columns:
  * ``policy_evidence`` — JSON, nullable. Pre-existing rows stay NULL
    and are verified at payload_version=1 (the legacy 9-field canonical
    form). Rows written after this migration carry the full evidence
    dict produced by ``governance_engine._serialize_policy_evidence``.
  * ``payload_version`` — INT, default 1. Verifier branches on this per
    row, so the historical chain never has to be re-hashed.

No backfill of historical rows. Backfilling would either silently
re-hash old rows (defeats tamper detection) or invent evidence that
was never recorded (violates seed-honesty rule #1 in CLAUDE.md). The
correct behaviour for a row that pre-dates the column is "no evidence
captured at write time" — exactly what NULL conveys.

Revision ID: 0006_audit_policy_evidence
Revises: 0005_onboarding_requests
Create Date: 2026-04-25
"""

from __future__ import annotations

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "0006_audit_policy_evidence"
down_revision: Union[str, None] = "0005_onboarding_requests"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "accountability_ledger",
        sa.Column("policy_evidence", sa.JSON(), nullable=True, server_default=None),
    )
    op.add_column(
        "accountability_ledger",
        sa.Column(
            "payload_version",
            sa.Integer(),
            nullable=False,
            server_default="1",
        ),
    )


def downgrade() -> None:
    op.drop_column("accountability_ledger", "payload_version")
    op.drop_column("accountability_ledger", "policy_evidence")
