"""Encryption key-derivation and roundtrip tests."""

import os
import pytest


def test_hex_key_preferred(monkeypatch):
    """A valid 64-char hex key is used verbatim (not hashed again)."""
    from encryption import _derive_key
    raw = os.urandom(32).hex()
    derived = _derive_key(raw)
    assert len(derived) == 32
    assert derived == bytes.fromhex(raw)


def test_base64_key_accepted():
    """Fernet-native 44-char urlsafe base64 is decoded, not rehashed."""
    import base64
    from encryption import _derive_key

    raw_bytes = os.urandom(32)
    b64 = base64.urlsafe_b64encode(raw_bytes).decode()
    assert len(b64) == 44
    assert _derive_key(b64) == raw_bytes


def test_short_passphrase_rejected():
    """Weak passphrases must raise rather than silently derive a weak key."""
    from encryption import _derive_key

    with pytest.raises(RuntimeError) as exc:
        _derive_key("too_short")
    assert "too short" in str(exc.value).lower()


def test_long_passphrase_hashed():
    """Long passphrases are hashed down to 32 bytes deterministically."""
    from encryption import _derive_key

    pw = "x" * 50
    k1 = _derive_key(pw)
    k2 = _derive_key(pw)
    assert len(k1) == 32 and k1 == k2


def test_encrypt_decrypt_roundtrip(monkeypatch):
    """With a properly configured key, encrypt/decrypt is reversible."""
    from encryption import _derive_key
    import encryption

    # Use a deterministic test key
    test_key = os.urandom(32).hex()
    monkeypatch.setattr(encryption, "ENCRYPTION_KEY", test_key)
    # Invalidate the cached key so the monkeypatch takes effect
    encryption._cached_key = None

    secret = "sk-test-ultra-secret-value-1234567890"
    ct = encryption.encrypt_value(secret)
    assert ct != secret
    assert encryption.decrypt_value(ct) == secret
