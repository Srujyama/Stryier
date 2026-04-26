"""Bulk-migrate Fernet ciphertexts to the active ENCRYPTION_KEY.

Run after rotating ENCRYPTION_KEY (with the prior key still in
ENCRYPTION_PREVIOUS_KEY). Walks every encrypted-at-rest column and
rewrites each row using the active key. After completion, the
previous-key env var can be dropped.

Idempotent: re-running on already-active-key ciphertext is safe — the
ciphertext bytes change (Fernet's IV randomizes), but the underlying
plaintext is preserved. The script logs counts but does not skip rows.

Usage:
    cd backend
    python -m scripts.reencrypt_with_active_key            # dry-run by default
    python -m scripts.reencrypt_with_active_key --commit   # actually write

Required env: DATABASE_URL, ENCRYPTION_KEY (active), and during a
rotation, ENCRYPTION_PREVIOUS_KEY.
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import os
import sys

# Make the backend package importable when run as a script from anywhere.
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from database import async_session
from encryption import reencrypt_value
from models import Integration, Secret, UserProviderKey


logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("reencrypt")


async def _migrate_column(
    session: AsyncSession,
    model,
    column_name: str,
    commit: bool,
) -> tuple[int, int, int]:
    """Re-encrypt every non-empty value in (model, column_name).

    Returns (touched, skipped_empty, errored).
    """
    column = getattr(model, column_name)
    rows = (await session.execute(select(model))).scalars().all()
    touched = skipped = errored = 0
    for row in rows:
        ct = getattr(row, column_name)
        if not ct:
            skipped += 1
            continue
        try:
            new_ct = reencrypt_value(ct)
        except Exception as e:  # noqa: BLE001
            logger.error(
                "%s.%s id=%s: re-encrypt failed (%s) — leaving row unchanged",
                model.__tablename__, column_name, row.id, e,
            )
            errored += 1
            continue
        setattr(row, column_name, new_ct)
        touched += 1
    if commit:
        await session.commit()
    else:
        await session.rollback()
    return touched, skipped, errored


async def main(commit: bool) -> int:
    targets = [
        (Integration, "access_token_encrypted"),
        (Integration, "refresh_token_encrypted"),
        (UserProviderKey, "encrypted_key"),
        (Secret, "encrypted_value"),
    ]
    total_touched = total_skipped = total_errored = 0
    async with async_session() as session:
        for model, col in targets:
            touched, skipped, errored = await _migrate_column(
                session, model, col, commit=commit,
            )
            logger.info(
                "%s.%s — touched=%d skipped_empty=%d errored=%d",
                model.__tablename__, col, touched, skipped, errored,
            )
            total_touched += touched
            total_skipped += skipped
            total_errored += errored

    mode = "COMMITTED" if commit else "DRY-RUN (no writes)"
    logger.info(
        "%s: total touched=%d skipped_empty=%d errored=%d",
        mode, total_touched, total_skipped, total_errored,
    )
    return 0 if total_errored == 0 else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--commit",
        action="store_true",
        help="Actually write the rotated ciphertexts. Default is dry-run.",
    )
    args = parser.parse_args()
    sys.exit(asyncio.run(main(commit=args.commit)))
