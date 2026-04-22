"""baseline — capture the pre-Alembic schema state.

Fresh databases get their schema from :func:`Base.metadata.create_all` at
boot (``database.init_db``). This baseline migration is an anchor so
subsequent migrations can target it; it intentionally does nothing on
upgrade. A future PR can regenerate a real DDL baseline via
``alembic revision --autogenerate`` once Postgres is the primary dev DB.

Revision ID: 0001_baseline
Revises:
Create Date: 2026-04-21
"""

from __future__ import annotations

from typing import Sequence, Union

revision: str = "0001_baseline"
down_revision: Union[str, None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # Intentional no-op. create_all built the schema on pre-Alembic systems;
    # post-Alembic migrations are additive from here.
    pass


def downgrade() -> None:
    pass
