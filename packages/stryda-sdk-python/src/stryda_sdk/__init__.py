"""stryda-sdk — governance wrapper for Python agents.

Idiomatic usage is the context manager::

    from stryda_sdk import StrydaClient, governed

    with StrydaClient(api_key=os.environ["STRYDA_API_KEY"]) as stryda:
        with governed(
            stryda,
            tool="payments.refund",
            action_type="payments.refund",
            args={"amount": 100, "customer_id": "cus_123"},
            cost_estimate=100,
        ) as decision:
            if decision.allowed:
                refund = stripe.Refund.create(charge="ch_...", amount=10000)
                decision.record_outcome(
                    status="succeeded",
                    cost_usd=100,
                    provider_ref=refund["id"],
                )

The context manager raises :class:`DeniedError` on ``decision=denied`` and
:class:`PendingApprovalError` on ``decision=escalate``, so ``if
decision.allowed`` inside the block is belt-and-braces rather than the
primary gate. See :mod:`stryda_sdk.client` for the full contract.

The SDK is a Layer 3 client for hosts that can't route through MCP. MCP-
native agents (Claude Desktop, Cursor, custom MCP clients) should call
``/api/mcp`` directly — that path already runs the full
validate → policy → approval → adapter → audit pipeline.

Attestations
------------
Each ``record_outcome`` response carries an EdDSA JWT the caller can
persist or hand to an auditor. Verify offline with
:func:`fetch_jwks` + :func:`verify_attestation`, or use any off-the-shelf
JWT library against Stryda's JWKS at
``{base_url}/api/.well-known/jwks.json``.
"""

from __future__ import annotations

import base64
import json
import time
from typing import Optional

import httpx

from .client import (
    AsyncDecision,
    AsyncStrydaClient,
    Decision,
    StrydaClient,
    agoverned,
    governed,
)
from .exceptions import DeniedError, PendingApprovalError, StrydaError

__version__ = "0.1.0"


# ── JWKS + offline attestation verification ─────────────────────────────────
#
# EdDSA (Ed25519) JWTs. We use the ``cryptography`` package — there is no
# Ed25519 in the pure stdlib. Callers who only need HTTP can skip it;
# ``verify_attestation`` raises a clear error on import-failure.


def _b64u_decode(s: str) -> bytes:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


def fetch_jwks(base_url: str, *, client: Optional[httpx.Client] = None) -> dict:
    """Fetch ``{base_url}/api/.well-known/jwks.json`` and return the document.

    Callers that verify many attestations should fetch this once and pass
    it to :func:`verify_attestation` repeatedly instead of doing one HTTP
    call per verification.
    """
    url = base_url.rstrip("/") + "/api/.well-known/jwks.json"
    c = client or httpx.Client(timeout=10.0)
    try:
        res = c.get(url)
        if res.status_code != 200:
            raise StrydaError(f"fetch_jwks: HTTP {res.status_code}")
        return res.json()
    finally:
        if client is None:
            c.close()


def verify_attestation(
    token: str,
    jwks: dict,
    *,
    audience: Optional[str] = "mcp-governance",
    leeway_seconds: int = 30,
    now: Optional[int] = None,
) -> dict:
    """Verify a Stryda attestation JWT against ``jwks``.

    Returns the decoded claims on success. Raises :class:`StrydaError`
    with a specific reason on any failure. Does not hit the network.

    Install with ``pip install stryda-sdk[verify]`` to pick up the
    ``cryptography`` dep.
    """
    try:
        from cryptography.exceptions import InvalidSignature
        from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
    except ImportError as e:  # pragma: no cover — caught by user tooling
        raise StrydaError(
            "verify_attestation requires the 'cryptography' package — "
            "reinstall with `pip install stryda-sdk[verify]`"
        ) from e

    parts = token.split(".")
    if len(parts) != 3:
        raise StrydaError("verify_attestation: malformed JWT (expected 3 segments)")
    header_b64, payload_b64, sig_b64 = parts

    try:
        header = json.loads(_b64u_decode(header_b64))
        claims = json.loads(_b64u_decode(payload_b64))
    except Exception as e:
        raise StrydaError(f"verify_attestation: invalid base64url/JSON: {e}") from e

    if header.get("alg") != "EdDSA" or header.get("typ") != "JWT":
        raise StrydaError(
            f"verify_attestation: unsupported header alg={header.get('alg')} typ={header.get('typ')}"
        )

    kid = header.get("kid", "")
    keys = [k for k in (jwks.get("keys") or []) if k.get("kid") == kid and k.get("crv") == "Ed25519"]
    if not keys:
        raise StrydaError(f"verify_attestation: unknown kid '{kid}'")
    jwk = keys[0]
    try:
        public = Ed25519PublicKey.from_public_bytes(_b64u_decode(jwk["x"]))
    except Exception as e:
        raise StrydaError(f"verify_attestation: JWK load failed: {e}") from e

    signing_input = f"{header_b64}.{payload_b64}".encode("ascii")
    try:
        public.verify(_b64u_decode(sig_b64), signing_input)
    except InvalidSignature as e:
        raise StrydaError(
            f"verify_attestation: signature does not verify against kid {kid}"
        ) from e

    ts = int(now if now is not None else time.time())
    nbf = int(claims.get("nbf") or 0)
    exp = int(claims.get("exp") or 0)
    if nbf and ts + leeway_seconds < nbf:
        raise StrydaError("verify_attestation: not yet valid (nbf)")
    if exp and ts - leeway_seconds > exp:
        raise StrydaError("verify_attestation: expired (exp)")
    if audience and claims.get("aud") != audience:
        raise StrydaError(f"verify_attestation: wrong audience ({claims.get('aud')!r})")
    return claims


# ── Back-compat names ───────────────────────────────────────────────────────
# A previous rev exposed these dataclasses directly; re-export aliases so
# existing imports keep working.
CheckAction = Decision
RecordOutcome = dict  # legacy — record_outcome() now returns the raw body dict


# ── Back-compat: PolicyDenied / PendingApproval (older spelling) ────────────
PolicyDenied = DeniedError
PendingApproval = PendingApprovalError


__all__ = [
    "StrydaClient",
    "AsyncStrydaClient",
    "StrydaError",
    "DeniedError",
    "PendingApprovalError",
    # Back-compat spellings kept for downstream code that imported the old names.
    "PolicyDenied",
    "PendingApproval",
    "Decision",
    "AsyncDecision",
    "CheckAction",
    "RecordOutcome",
    "governed",
    "agoverned",
    "fetch_jwks",
    "verify_attestation",
    "__version__",
]
