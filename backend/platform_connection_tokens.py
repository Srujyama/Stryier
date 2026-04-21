"""Token crypto for PlatformConnection rows.

``PlatformConnection.access_token`` / ``refresh_token`` hold third-party
credentials (Zapier API key, n8n X-N8N-API-KEY, Make Token, ElevenLabs
xi-api-key, Gumloop bearer). The column names are historical — we keep
them to avoid a schema migration — but the values are stored Fernet-
encrypted via :mod:`encryption`.

Every writer MUST call :func:`set_token` before persisting; every reader
MUST call :func:`get_token` to decrypt. Direct attribute access bypasses
encryption and will eventually see a ciphertext blob, not a usable key.

Backward compatibility
----------------------
Rows written before encryption was enabled hold plaintext in the same
column. :func:`get_token` attempts decrypt first and falls back to
returning the value as-is if Fernet rejects it. Next write through
:func:`set_token` re-encrypts the row, so the plaintext rows drain
naturally as users reconnect or the system refreshes tokens.
"""

from __future__ import annotations

import logging
from typing import Optional

from cryptography.fernet import InvalidToken

from encryption import decrypt_value, encrypt_value
from models import PlatformConnection

logger = logging.getLogger(__name__)


def set_access_token(conn: PlatformConnection, plaintext: Optional[str]) -> None:
    conn.access_token = encrypt_value(plaintext) if plaintext else None


def set_refresh_token(conn: PlatformConnection, plaintext: Optional[str]) -> None:
    conn.refresh_token = encrypt_value(plaintext) if plaintext else None


def _decrypt_or_legacy(value: Optional[str], field: str, conn_id: str) -> str:
    if not value:
        return ""
    try:
        return decrypt_value(value)
    except InvalidToken:
        # Legacy plaintext row — log once per read so we can see these
        # drain in the logs, then return as-is so the caller keeps working.
        logger.info(
            "platform_connection_token_plaintext field=%s connection=%s "
            "(will be re-encrypted on next save)",
            field, conn_id,
        )
        return value
    except Exception as e:  # noqa: BLE001 — last-resort guard
        logger.warning(
            "Failed to decrypt %s for connection %s: %s — treating as plaintext",
            field, conn_id, e,
        )
        return value


def get_access_token(conn: PlatformConnection) -> str:
    return _decrypt_or_legacy(conn.access_token, "access_token", conn.id)


def get_refresh_token(conn: PlatformConnection) -> str:
    return _decrypt_or_legacy(conn.refresh_token, "refresh_token", conn.id)
