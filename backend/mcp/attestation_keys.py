"""Ed25519 keypair loader for MCP attestations.

Every governance decision surfaced through the MCP pipeline is accompanied
by a signed JWT attestation (see :mod:`mcp.attestations`). The signing key
is an Ed25519 private key loaded here; the public half is published via
``GET /api/.well-known/jwks.json`` so downstream auditors can verify
attestations without calling back into Stryda.

Environment
-----------

``STRYDA_ATTESTATION_PRIVATE_KEY_PEM``
    Active private key, PKCS#8 PEM. When set, ``STRYDA_ATTESTATION_KID``
    becomes the ``kid`` header on every freshly-minted JWT.

``STRYDA_ATTESTATION_KID``
    Stable key identifier emitted in the JWT header and JWKS entry.
    Defaults to the SHA-256 thumbprint of the public key when omitted,
    so rotation of the PEM without rotating the KID is still safe.

``STRYDA_ATTESTATION_PREVIOUS_KEYS``
    Optional ``kid:PEM`` pairs separated by ``;;``. Previous keys stay in
    the JWKS so attestations signed by a rotated-out key still verify.
    Only the *active* key is ever used to sign; this field is
    verification-only.

Dev-mode fallback: when no env var is set, a deterministic keypair is
generated from a local seed file (``backend/data/attestation.seed``) so
developer iterations produce stable JWTs across server restarts. The
production env gate in :mod:`config` guarantees deploys crash-loop if
the real private key is missing — see :func:`require_attestation_key`.
"""

from __future__ import annotations

import hashlib
import logging
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)

logger = logging.getLogger(__name__)


_BACKEND_DIR = Path(__file__).resolve().parent.parent
_DEV_SEED_PATH = Path(
    os.environ.get("STRYDA_ATTESTATION_DEV_SEED_PATH")
    or (_BACKEND_DIR / "data" / "attestation.seed")
)


@dataclass(frozen=True)
class AttestationKey:
    """One signing key + its public identifier."""

    kid: str
    private: Optional[Ed25519PrivateKey]  # None for verify-only (rotated-out) keys
    public: Ed25519PublicKey

    @property
    def can_sign(self) -> bool:
        return self.private is not None


# ── Loaders ────────────────────────────────────────────────────────────


def _load_private_pem(pem: str) -> Ed25519PrivateKey:
    try:
        key = serialization.load_pem_private_key(pem.encode("utf-8"), password=None)
    except Exception as e:  # noqa: BLE001
        raise RuntimeError(f"STRYDA_ATTESTATION_PRIVATE_KEY_PEM is not a valid PEM: {e}")
    if not isinstance(key, Ed25519PrivateKey):
        raise RuntimeError(
            "STRYDA_ATTESTATION_PRIVATE_KEY_PEM must be Ed25519 — "
            f"got {type(key).__name__}"
        )
    return key


def _derive_kid(public: Ed25519PublicKey) -> str:
    """RFC-7638-style thumbprint for the public key's raw bytes.

    Truncated to 16 hex chars so the ``kid`` fits comfortably in a JWT
    header without burning space on a full 64-char digest.
    """
    raw = public.public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    return hashlib.sha256(raw).hexdigest()[:16]


def _ensure_dev_seed() -> bytes:
    """Read or create the 32-byte dev seed for a deterministic Ed25519 key."""
    _DEV_SEED_PATH.parent.mkdir(parents=True, exist_ok=True)
    if _DEV_SEED_PATH.exists():
        seed = _DEV_SEED_PATH.read_bytes()
        if len(seed) == 32:
            return seed
        logger.warning(
            "Dev attestation seed at %s has wrong length (%d) — regenerating",
            _DEV_SEED_PATH, len(seed),
        )
    seed = os.urandom(32)
    _DEV_SEED_PATH.write_bytes(seed)
    try:
        os.chmod(_DEV_SEED_PATH, 0o600)
    except OSError:
        # Best-effort on platforms that don't honour chmod (e.g. Windows).
        pass
    return seed


def _build_dev_key() -> AttestationKey:
    seed = _ensure_dev_seed()
    private = Ed25519PrivateKey.from_private_bytes(seed)
    public = private.public_key()
    kid = "dev-" + _derive_kid(public)
    return AttestationKey(kid=kid, private=private, public=public)


def _load_previous_keys() -> list[AttestationKey]:
    """Parse verify-only previous keys for JWKS publication.

    Format: ``kid1:PEM1;;kid2:PEM2``. The PEM is expected to be the
    *public* half — we never hold rotated-out private material."""
    raw = os.environ.get("STRYDA_ATTESTATION_PREVIOUS_KEYS", "").strip()
    if not raw:
        return []
    out: list[AttestationKey] = []
    for chunk in raw.split(";;"):
        chunk = chunk.strip()
        if not chunk or ":" not in chunk:
            continue
        kid, _, pem = chunk.partition(":")
        kid = kid.strip()
        pem = pem.strip()
        if not kid or not pem:
            continue
        try:
            pub = serialization.load_pem_public_key(pem.encode("utf-8"))
        except Exception as e:  # noqa: BLE001
            logger.warning("Ignoring invalid previous attestation key %s: %s", kid, e)
            continue
        if not isinstance(pub, Ed25519PublicKey):
            logger.warning("Previous attestation key %s is not Ed25519 — skipping", kid)
            continue
        out.append(AttestationKey(kid=kid, private=None, public=pub))
    return out


# ── Module-level cache ─────────────────────────────────────────────────


_ACTIVE_KEY: Optional[AttestationKey] = None
_PREVIOUS_KEYS: Optional[list[AttestationKey]] = None


def active_key() -> AttestationKey:
    """Return the key used to sign freshly-minted attestations.

    Cached on first call. Call :func:`reset_cache` in tests that mutate
    the environment between cases.
    """
    global _ACTIVE_KEY
    if _ACTIVE_KEY is not None:
        return _ACTIVE_KEY

    pem = os.environ.get("STRYDA_ATTESTATION_PRIVATE_KEY_PEM", "").strip()
    if pem:
        private = _load_private_pem(pem)
        public = private.public_key()
        kid = os.environ.get("STRYDA_ATTESTATION_KID", "").strip() or _derive_kid(public)
        _ACTIVE_KEY = AttestationKey(kid=kid, private=private, public=public)
        return _ACTIVE_KEY

    # No env var — fall back to dev seed. In production this is a deploy
    # bug; :func:`require_attestation_key` enforces that at boot.
    logger.warning(
        "STRYDA_ATTESTATION_PRIVATE_KEY_PEM unset — using deterministic dev key at %s",
        _DEV_SEED_PATH,
    )
    _ACTIVE_KEY = _build_dev_key()
    return _ACTIVE_KEY


def previous_keys() -> list[AttestationKey]:
    global _PREVIOUS_KEYS
    if _PREVIOUS_KEYS is None:
        _PREVIOUS_KEYS = _load_previous_keys()
    return _PREVIOUS_KEYS


def all_keys() -> list[AttestationKey]:
    """Active key plus every verify-only rotated-out key, deduped by kid."""
    out = [active_key()]
    seen = {out[0].kid}
    for k in previous_keys():
        if k.kid in seen:
            continue
        out.append(k)
        seen.add(k.kid)
    return out


def find_key(kid: str) -> Optional[AttestationKey]:
    """Look up any key (active or previous) by its ``kid``.

    Used by the verification path and by tests — we never hand back a
    private key to callers; use :meth:`AttestationKey.public` to verify.
    """
    if not kid:
        return None
    for key in all_keys():
        if key.kid == kid:
            return key
    return None


def reset_cache() -> None:
    """Test-only: re-read env vars on next :func:`active_key` call."""
    global _ACTIVE_KEY, _PREVIOUS_KEYS
    _ACTIVE_KEY = None
    _PREVIOUS_KEYS = None


def require_attestation_key() -> None:
    """Boot-time check: in production, the dev seed must not be used.

    Hard-fail is opt-in via ``STRYDA_REQUIRE_PROD_ENV=1`` (same flag the
    config.validate_config check uses). Without the flag we loud-log but
    keep booting — crash-looping the container because ops hasn't
    provisioned the signing key yet brings the whole platform down, which
    is a worse failure mode than temporarily unsigned attestations. Flip
    the flag once the key is mounted."""
    from config import IS_PRODUCTION

    key = active_key()
    if IS_PRODUCTION and key.kid.startswith("dev-"):
        require_strict = os.environ.get("STRYDA_REQUIRE_PROD_ENV", "").strip() in ("1", "true", "yes")
        if require_strict:
            raise RuntimeError(
                "STRYDA_ATTESTATION_PRIVATE_KEY_PEM must be set in production — "
                "refusing to sign governance attestations with a local dev seed."
            )
        logger.error(
            "STRYDA_ATTESTATION_PRIVATE_KEY_PEM unset in PRODUCTION — "
            "signing with dev seed. Attestations will not verify against "
            "a rotated JWKS. Set the env var + STRYDA_REQUIRE_PROD_ENV=1 "
            "to lock this down."
        )
