"""Encryption utilities for storing API keys and secrets at rest."""

import base64
import binascii
import hashlib
import logging
import os
from cryptography.fernet import Fernet, MultiFernet
from config import ENCRYPTION_KEY, ENCRYPTION_PREVIOUS_KEY

logger = logging.getLogger(__name__)

_is_production = bool(
    os.getenv("AWS_EXECUTION_ENV")
    or os.getenv("EC2_INSTANCE_ID")
    or os.getenv("PRODUCTION")
)

# Minimum entropy for a passphrase-style ENCRYPTION_KEY. Below this we refuse
# to start rather than silently derive a weak Fernet key.
_MIN_PASSPHRASE_LEN = 32

_cached_key: bytes | None = None


def _derive_key(material: str) -> bytes:
    """Turn an env value into a 32-byte Fernet key.

    Accepts three formats:
      * 32 raw bytes encoded as 64 hex characters (preferred)
      * 32 raw bytes encoded as urlsafe base64 (44 chars, Fernet native)
      * a sufficiently long passphrase — hashed with SHA-256
    """
    # Hex-encoded 32-byte key
    if len(material) == 64:
        try:
            raw = bytes.fromhex(material)
            if len(raw) == 32:
                return raw
        except ValueError:
            pass

    # urlsafe base64 (Fernet's native format)
    if len(material) == 44:
        try:
            raw = base64.urlsafe_b64decode(material)
            if len(raw) == 32:
                return raw
        except binascii.Error:
            pass

    if len(material) < _MIN_PASSPHRASE_LEN:
        raise RuntimeError(
            f"ENCRYPTION_KEY is too short ({len(material)} chars). Use 32-byte "
            "hex, 32-byte base64, or a passphrase of at least "
            f"{_MIN_PASSPHRASE_LEN} characters. Generate one with: "
            "python -c 'import os; print(os.urandom(32).hex())'"
        )

    return hashlib.sha256(material.encode()).digest()


def _get_key() -> bytes:
    global _cached_key
    if _cached_key is not None:
        return _cached_key

    if ENCRYPTION_KEY:
        _cached_key = _derive_key(ENCRYPTION_KEY)
        return _cached_key

    if _is_production:
        raise RuntimeError(
            "ENCRYPTION_KEY environment variable must be set in production. "
            "Generate one with: python -c \"import os; print(os.urandom(32).hex())\""
        )

    logger.warning(
        "ENCRYPTION_KEY not set — using insecure dev-only key. "
        "Do NOT use this in production."
    )
    _cached_key = hashlib.sha256(b"stryda-dev-key-change-me").digest()
    return _cached_key


def _fernet():
    """Return a Fernet (single-key) or MultiFernet (rotation overlap).

    MultiFernet.encrypt always uses the FIRST key in the ring; .decrypt walks
    the ring in order until one succeeds. So the active key encrypts new
    writes; any ENCRYPTION_PREVIOUS_KEY is only ever a decrypt fallback for
    legacy ciphertexts. Drop ENCRYPTION_PREVIOUS_KEY once the bulk re-encrypt
    migration completes.
    """
    primary = Fernet(base64.urlsafe_b64encode(_get_key()))
    if ENCRYPTION_PREVIOUS_KEY:
        previous = Fernet(base64.urlsafe_b64encode(_derive_key(ENCRYPTION_PREVIOUS_KEY)))
        return MultiFernet([primary, previous])
    return primary


def encrypt_value(plaintext: str) -> str:
    """Encrypt a string value. Returns base64-encoded ciphertext."""
    return _fernet().encrypt(plaintext.encode()).decode()


def decrypt_value(ciphertext: str) -> str:
    """Decrypt a base64-encoded ciphertext back to plaintext."""
    return _fernet().decrypt(ciphertext.encode()).decode()


def reencrypt_value(ciphertext: str) -> str:
    """Decrypt with whichever key wins, then re-encrypt with the active key.

    Use this in the bulk migration script so legacy ciphertexts get rewritten
    with the new key one-by-one. No-op (idempotent) for ciphertexts already
    using the active key — MultiFernet.rotate handles both cases.
    """
    f = _fernet()
    if isinstance(f, MultiFernet):
        return f.rotate(ciphertext.encode()).decode()
    # Single-key mode: nothing to rotate to. Decrypt+re-encrypt for sanity.
    return f.encrypt(f.decrypt(ciphertext.encode())).decode()
