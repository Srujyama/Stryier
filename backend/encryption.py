"""Encryption utilities for storing API keys and secrets at rest."""

import base64
import logging
import os
from cryptography.fernet import Fernet
from config import ENCRYPTION_KEY

logger = logging.getLogger(__name__)

_is_production = bool(os.getenv("FLY_APP_NAME") or os.getenv("PRODUCTION"))


def _get_key() -> bytes:
    """Get encryption key from environment.

    Raises in production if ENCRYPTION_KEY is not configured.
    Falls back to a dev-only key in local development with a warning.
    """
    if ENCRYPTION_KEY:
        key = ENCRYPTION_KEY.encode()
        return key.ljust(32, b'\0')[:32]

    if _is_production:
        raise RuntimeError(
            "ENCRYPTION_KEY environment variable must be set in production. "
            "Generate one with: python -c \"import os; print(os.urandom(32).hex())\""
        )

    logger.warning(
        "ENCRYPTION_KEY not set — using insecure dev-only key. "
        "Do NOT use this in production."
    )
    return b"stryda-dev-key-change-me!!!!!!!!!"[:32]


def encrypt_value(plaintext: str) -> str:
    """Encrypt a string value. Returns base64-encoded ciphertext."""
    key_material = _get_key()
    fernet_key = base64.urlsafe_b64encode(key_material)
    f = Fernet(fernet_key)
    return f.encrypt(plaintext.encode()).decode()


def decrypt_value(ciphertext: str) -> str:
    """Decrypt a base64-encoded ciphertext back to plaintext."""
    key_material = _get_key()
    fernet_key = base64.urlsafe_b64encode(key_material)
    f = Fernet(fernet_key)
    return f.decrypt(ciphertext.encode()).decode()
