"""Tests for backend/encryption.py.

The encryption layer wraps user-supplied provider API keys at rest. A bug in
key derivation or round-tripping would either make keys unreadable (broken
product) or make them trivially recoverable (security incident). Worth real
coverage.
"""
import base64
import hashlib

import pytest


def _reload_encryption(monkeypatch, key: str | None = None):
    import importlib
    # Prevent config.load_dotenv from pulling .env
    import dotenv
    monkeypatch.setattr(dotenv, "load_dotenv", lambda *a, **k: False)

    for k in ("ENCRYPTION_KEY", "PRODUCTION", "AWS_EXECUTION_ENV", "EC2_INSTANCE_ID"):
        monkeypatch.delenv(k, raising=False)
    if key is not None:
        monkeypatch.setenv("ENCRYPTION_KEY", key)
    monkeypatch.setenv("JWT_SECRET", "test-jwt")

    import config
    importlib.reload(config)
    import encryption
    # clear cached key so the reloaded config takes effect
    encryption._cached_key = None
    # also patch the module-level import
    encryption.ENCRYPTION_KEY = config.ENCRYPTION_KEY
    encryption._is_production = False
    return encryption


# ── Round-trip ────────────────────────────────────────────────────────

def test_encrypt_decrypt_round_trip(monkeypatch):
    enc = _reload_encryption(monkeypatch, key="a" * 32)
    token = enc.encrypt_value("sk-test-anthropic-key-abc123")
    assert enc.decrypt_value(token) == "sk-test-anthropic-key-abc123"


def test_encrypt_produces_different_ciphertext_each_call(monkeypatch):
    """Fernet uses a random IV, so same plaintext should produce distinct output."""
    enc = _reload_encryption(monkeypatch, key="a" * 32)
    a = enc.encrypt_value("secret")
    b = enc.encrypt_value("secret")
    assert a != b
    # Both decrypt back to the same plaintext
    assert enc.decrypt_value(a) == enc.decrypt_value(b) == "secret"


def test_encrypt_roundtrip_empty_string(monkeypatch):
    enc = _reload_encryption(monkeypatch, key="a" * 32)
    assert enc.decrypt_value(enc.encrypt_value("")) == ""


def test_encrypt_roundtrip_unicode(monkeypatch):
    enc = _reload_encryption(monkeypatch, key="a" * 32)
    payload = "日本語 + emoji 🔐 + ascii"
    assert enc.decrypt_value(enc.encrypt_value(payload)) == payload


def test_decrypt_rejects_tampered_ciphertext(monkeypatch):
    """Fernet is authenticated — modifying the token must fail verification."""
    from cryptography.fernet import InvalidToken
    enc = _reload_encryption(monkeypatch, key="a" * 32)
    token = enc.encrypt_value("secret")
    tampered = token[:-4] + ("AAAA" if not token.endswith("AAAA") else "BBBB")
    with pytest.raises(InvalidToken):
        enc.decrypt_value(tampered)


# ── Key derivation ────────────────────────────────────────────────────

def test_short_passphrase_is_rejected(monkeypatch):
    enc = _reload_encryption(monkeypatch, key="too-short")
    with pytest.raises(RuntimeError, match="too short"):
        enc.encrypt_value("anything")


def test_hex_key_accepted(monkeypatch):
    """64-char hex = 32 raw bytes, the preferred format."""
    key_hex = "a1b2" * 16  # 64 chars
    enc = _reload_encryption(monkeypatch, key=key_hex)
    assert enc.decrypt_value(enc.encrypt_value("hello")) == "hello"


def test_base64_key_accepted(monkeypatch):
    """44-char urlsafe base64 = 32 raw bytes, Fernet's native format."""
    import os as _os
    raw = _os.urandom(32)
    key_b64 = base64.urlsafe_b64encode(raw).decode()
    assert len(key_b64) == 44
    enc = _reload_encryption(monkeypatch, key=key_b64)
    assert enc.decrypt_value(enc.encrypt_value("hello")) == "hello"


def test_passphrase_hashed_with_sha256(monkeypatch):
    """Passphrase ≥32 chars gets SHA-256'd to derive the key."""
    pw = "correct-horse-battery-staple-minimum"  # 36 chars
    enc = _reload_encryption(monkeypatch, key=pw)
    expected = hashlib.sha256(pw.encode()).digest()
    assert enc._derive_key(pw) == expected


def test_encrypted_value_survives_key_cache_clear(monkeypatch):
    """Re-deriving the same key produces the same Fernet, so old tokens decrypt."""
    enc = _reload_encryption(monkeypatch, key="a" * 32)
    token = enc.encrypt_value("stable")
    enc._cached_key = None  # force re-derivation
    assert enc.decrypt_value(token) == "stable"
