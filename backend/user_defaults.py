"""User-defaults seeding — DISABLED. Fresh accounts render fresh.

Per the 2026-04-27 product change: a brand-new user account MUST NOT
have any auto-generated policies, scopes, or grants. The account is
empty until the user explicitly applies a starter template (UI) or
generates one from their API key (programmatic).

Why
---
The previous behaviour seeded a "Default access" scope + two refund
policies + two MCP tool grants on first login. That violated CLAUDE.md's
"fresh account renders fresh" rule for any buyer who didn't want those
specific opinionated defaults — and for the marketing site, the
seeded policies showed up in dashboards as "your policies" even though
the user had created none of them.

What runs now
-------------
``ensure_user_defaults`` is now a NO-OP that just stamps
``user.defaults_seeded_at`` so the existing schema is preserved and
no future code path can accidentally re-seed. Starter templates are
applied through ``backend/routes_templates.py`` when the user picks
one explicitly.

What about the load-bearing scope?
----------------------------------
``governance_engine.evaluate_action`` historically denied every tool
call when ``user.scopes`` was empty. We deliberately keep that "deny
by default" behaviour — a fresh account that hasn't applied any
template can't run governed tool calls, which is the correct fail-
closed posture. The user picks a starter template (or writes their
own scope) before exercising the runtime.

Migrations
----------
Existing users keep whatever they were seeded. We do NOT delete prior
seeds automatically — the user can delete them themselves via the new
``/api/account/delete-seeded`` endpoint (see backend/routes_account.py).
"""

from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy.ext.asyncio import AsyncSession

from models import User

logger = logging.getLogger(__name__)


async def ensure_user_defaults(db: AsyncSession, user: User) -> None:
    """No-op stub. Stamps ``defaults_seeded_at`` so the path is closed.

    Kept for back-compat with existing callers in
    ``backend/auth.py::get_or_create_user`` and the demo flow.
    """
    if user.defaults_seeded_at is not None:
        return

    user.defaults_seeded_at = datetime.now(timezone.utc)
    try:
        await db.commit()
    except Exception:
        await db.rollback()
        logger.warning("Failed to stamp defaults_seeded_at for %s", user.id, exc_info=True)
