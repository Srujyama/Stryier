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


def test_multifernet_decrypts_legacy_ciphertext_with_previous_key(monkeypatch):
    """Rotation overlap: a ciphertext written with the OLD key must still
    decrypt after the new key takes over, as long as ENCRYPTION_PREVIOUS_KEY
    holds the old material."""
    import encryption

    old_key = os.urandom(32).hex()
    new_key = os.urandom(32).hex()

    # Encrypt under the OLD key (simulating a row written before rotation).
    monkeypatch.setattr(encryption, "ENCRYPTION_KEY", old_key)
    monkeypatch.setattr(encryption, "ENCRYPTION_PREVIOUS_KEY", "")
    encryption._cached_key = None
    legacy_ct = encryption.encrypt_value("legacy-secret")

    # Rotate: new key is active, old key moves to PREVIOUS slot.
    monkeypatch.setattr(encryption, "ENCRYPTION_KEY", new_key)
    monkeypatch.setattr(encryption, "ENCRYPTION_PREVIOUS_KEY", old_key)
    encryption._cached_key = None

    # Legacy ciphertext must still decrypt.
    assert encryption.decrypt_value(legacy_ct) == "legacy-secret"


def test_multifernet_writes_use_new_key_only(monkeypatch):
    """After rotation, NEW writes must be re-readable even if the old key
    is dropped from the ring (i.e. they're really sealed under the new key)."""
    import encryption

    old_key = os.urandom(32).hex()
    new_key = os.urandom(32).hex()

    # Rotation overlap: write a fresh ciphertext.
    monkeypatch.setattr(encryption, "ENCRYPTION_KEY", new_key)
    monkeypatch.setattr(encryption, "ENCRYPTION_PREVIOUS_KEY", old_key)
    encryption._cached_key = None
    fresh_ct = encryption.encrypt_value("post-rotation-secret")

    # Drop the old key. Fresh ciphertext must still decrypt — proves it was
    # encrypted under the active key, not the previous one.
    monkeypatch.setattr(encryption, "ENCRYPTION_PREVIOUS_KEY", "")
    encryption._cached_key = None
    assert encryption.decrypt_value(fresh_ct) == "post-rotation-secret"


def test_reencrypt_value_migrates_to_active_key(monkeypatch):
    """The bulk-migration helper rewrites legacy ciphertext under the active
    key. After running it, the row decrypts even with the previous key gone."""
    import encryption

    old_key = os.urandom(32).hex()
    new_key = os.urandom(32).hex()

    # Encrypt under old.
    monkeypatch.setattr(encryption, "ENCRYPTION_KEY", old_key)
    monkeypatch.setattr(encryption, "ENCRYPTION_PREVIOUS_KEY", "")
    encryption._cached_key = None
    legacy_ct = encryption.encrypt_value("migrate-me")

    # Rotate + migrate the row.
    monkeypatch.setattr(encryption, "ENCRYPTION_KEY", new_key)
    monkeypatch.setattr(encryption, "ENCRYPTION_PREVIOUS_KEY", old_key)
    encryption._cached_key = None
    migrated_ct = encryption.reencrypt_value(legacy_ct)
    assert migrated_ct != legacy_ct  # it actually changed

    # Drop the old key — migrated ciphertext must still decrypt.
    monkeypatch.setattr(encryption, "ENCRYPTION_PREVIOUS_KEY", "")
    encryption._cached_key = None
    assert encryption.decrypt_value(migrated_ct) == "migrate-me"


def test_reencrypt_value_idempotent_under_single_key(monkeypatch):
    """When no PREVIOUS key is set, reencrypt_value still round-trips
    correctly — it must not corrupt rows even if accidentally invoked."""
    import encryption

    test_key = os.urandom(32).hex()
    monkeypatch.setattr(encryption, "ENCRYPTION_KEY", test_key)
    monkeypatch.setattr(encryption, "ENCRYPTION_PREVIOUS_KEY", "")
    encryption._cached_key = None

    ct = encryption.encrypt_value("some-secret")
    rewritten = encryption.reencrypt_value(ct)
    # Whether or not the bytes change, the decryption must still produce the original.
    assert encryption.decrypt_value(rewritten) == "some-secret"
