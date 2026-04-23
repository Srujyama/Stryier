"""One-shot remediation script — delete a single stale User row by email.

Why this exists
---------------
Context: until 2026-04-23 the SPA's "Delete Account" button ran
``firebaseDeleteUser()`` from the client. If that succeeded but the
backend delete failed (or the user deleted their Firebase record
directly from the Firebase console), the backend ``users`` table kept
a row keyed on the old Firebase UID. When the same person re-signed
up, Firebase minted a *new* UID for the same email — and
``auth.get_or_create_user`` refused the login with 409
"Email already linked to a different account" (account-takeover guard
that's working as designed).

The new ``DELETE /api/auth/me`` endpoint owns both sides via the
Firebase Admin SDK and closes this class of bug going forward.
This script is for rows that were stranded *before* that fix shipped.

Usage
-----
From the backend shell on the prod host::

    python -m scripts.wipe_user_by_email srujan@stryda.ai

Add ``--dry-run`` to see what would be deleted without committing::

    python -m scripts.wipe_user_by_email srujan@stryda.ai --dry-run

Safety
------
* Only deletes the ``User`` row. FK-dependent rows (policies, ledger,
  escalations, scopes, etc.) stay behind tied to the defunct UID;
  they are user-scoped by UID so the new signup never sees them. A
  later nightly job can orphan-purge if we want.
* Fails loudly if zero or more-than-one match (belt and braces).
* Never pops a Firebase record — the premise is that Firebase is
  already gone. If Firebase still has the record, use
  ``DELETE /api/auth/me`` instead.
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import sys
from typing import NoReturn

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("wipe_user_by_email")


async def _run(email: str, dry_run: bool) -> NoReturn:
    # Imports inside the coroutine so ``python -m scripts.wipe_user_by_email``
    # works from the backend/ dir without pre-touching the SQLAlchemy engine.
    from sqlalchemy import select
    from database import async_session
    from models import User

    async with async_session() as session:
        result = await session.execute(select(User).where(User.email == email))
        matches = result.scalars().all()

    if not matches:
        logger.error("No user found with email=%s", email)
        sys.exit(2)
    if len(matches) > 1:
        logger.error(
            "Found %d users with email=%s (should be unique). Aborting — "
            "investigate manually before deleting.",
            len(matches), email,
        )
        for u in matches:
            logger.error("  uid=%s created_at=%s", u.id, getattr(u, "created_at", "?"))
        sys.exit(3)

    (victim,) = matches
    uid = victim.id
    logger.info("Match: email=%s uid=%s name=%s", email, uid, victim.name)

    if dry_run:
        logger.info("[dry-run] would delete uid=%s and commit. No rows changed.", uid)
        sys.exit(0)

    async with async_session() as session:
        # Re-fetch in the write session to avoid detaching issues.
        result = await session.execute(select(User).where(User.id == uid))
        live = result.scalar_one_or_none()
        if live is None:
            logger.error("User %s disappeared between read and write. Race? Aborting.", uid)
            sys.exit(4)
        await session.delete(live)
        await session.commit()

    logger.warning(
        "Wiped stale User row: email=%s uid=%s. FK rows untouched. "
        "Re-signup under the same email will create a fresh User with a new UID.",
        email, uid,
    )
    sys.exit(0)


def main() -> NoReturn:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("email", help="email address of the row to delete (exact match)")
    parser.add_argument("--dry-run", action="store_true", help="print the match and exit; commit nothing")
    args = parser.parse_args()

    email = (args.email or "").strip().lower()
    if not email or "@" not in email:
        logger.error("Invalid email: %r", args.email)
        sys.exit(1)

    asyncio.run(_run(email, args.dry_run))


if __name__ == "__main__":
    main()
