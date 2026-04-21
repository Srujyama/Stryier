"""stryda-sdk — governance wrapper for Python agents.

One-file mirror of ``stryda-sdk-js``. Same three-verb surface:

    check_action → if authorized, execute locally → record_outcome

This is Stryda's **Layer 3** enforcement path — for agents that cannot
route through MCP. MCP-native agents (Claude Desktop, Cursor, custom MCP
clients) should call ``/api/mcp`` directly; that already goes through
the full validate → policy → approval → adapter → audit pipeline in
``backend/mcp/pipeline.py``.

The SDK is NOT a proxy: your code still calls OpenAI / Stripe / Twilio
directly. Stryda just sits in front of the decision and behind the
receipt.

Usage
-----
::

    from stryda_sdk import StrydaClient, governed

    stryda = StrydaClient(api_key=os.environ["STRYDA_API_KEY"])

    def issue_refund(charge_id: str, cents: int):
        def run():
            return stripe.Refund.create(charge=charge_id, amount=cents)

        return governed(
            stryda,
            tool="stripe.create_refund",
            action_type="payment_refund",
            args={"charge_id": charge_id, "amount_cents": cents},
            cost_estimate=cents / 100,
            execute=run,
        )

Attestations
------------
Every :func:`StrydaClient.record_outcome` response carries a ``attestation``
EdDSA JWT the caller can persist or hand to an auditor. Verify offline
against the JWKS at ``/api/.well-known/jwks.json`` using :func:`fetch_jwks`
and :func:`verify_attestation` below, or any off-the-shelf JWT library.
"""

from __future__ import annotations

import base64
import json
import time
from dataclasses import dataclass, field
from typing import Any, Callable, Optional, TypeVar
from urllib.parse import urljoin

import httpx

__version__ = "0.1.0"

T = TypeVar("T")


# ── Exceptions ──────────────────────────────────────────────────────────────


class StrydaError(Exception):
    """Transport or HTTP error from the control plane."""

    def __init__(self, message: str, *, detail: Any = None):
        super().__init__(message)
        self.detail = detail


class PolicyDenied(StrydaError):
    """Raised when ``check_action`` returns ``denied``. Do not run the tool."""

    def __init__(self, reason: str, check_id: str):
        super().__init__(f"Policy denied this action: {reason}")
        self.reason = reason
        self.check_id = check_id


class PendingApproval(StrydaError):
    """Raised when ``check_action`` returns ``escalated``.

    The caller should surface ``escalation_id`` to the user / agent loop so
    they can request approval, then retry ``check_action`` once approved.
    """

    def __init__(self, reason: str, escalation_id: Optional[str], check_id: str):
        super().__init__(f"Approval required ({escalation_id or 'unknown'}): {reason}")
        self.reason = reason
        self.escalation_id = escalation_id
        self.check_id = check_id


# ── Response shapes ─────────────────────────────────────────────────────────


@dataclass
class CheckAction:
    decision: str            # "authorized" | "escalated" | "denied"
    reason: str
    check_id: str
    escalation_id: Optional[str]
    duration_ms: int

    @classmethod
    def from_json(cls, body: dict) -> "CheckAction":
        return cls(
            decision=body.get("decision", "denied"),
            reason=body.get("reason", ""),
            check_id=body.get("check_id", ""),
            escalation_id=body.get("escalation_id"),
            duration_ms=int(body.get("duration_ms", 0)),
        )


@dataclass
class RecordOutcome:
    audit_id: str
    recorded_at: str
    attestation: str           # EdDSA JWT
    attestation_kid: str
    attestation_jti: str
    attestation_claims: dict = field(default_factory=dict)

    @classmethod
    def from_json(cls, body: dict) -> "RecordOutcome":
        return cls(
            audit_id=body.get("audit_id", ""),
            recorded_at=body.get("recorded_at", ""),
            attestation=body.get("attestation", ""),
            attestation_kid=body.get("attestation_kid", ""),
            attestation_jti=body.get("attestation_jti", ""),
            attestation_claims=body.get("attestation_claims", {}) or {},
        )


# ── Client ──────────────────────────────────────────────────────────────────


class StrydaClient:
    """Thin HTTP wrapper around the SDK routes.

    Uses :mod:`httpx` directly so we don't pick up a transitive requests
    dep. ``httpx`` is the only runtime requirement beyond the standard
    library.
    """

    def __init__(
        self,
        *,
        api_key: str,
        base_url: str = "https://api.stryda.ai",
        timeout: float = 10.0,
        client: Optional[httpx.Client] = None,
    ):
        if not api_key:
            raise StrydaError("StrydaClient: api_key is required")
        self._api_key = api_key
        self._base_url = base_url.rstrip("/") + "/"
        self._timeout = timeout
        self._owns_client = client is None
        self._client = client or httpx.Client(
            timeout=timeout, headers={"x-api-key": api_key}
        )
        # If the caller handed us a pre-built client, inject our header
        # without stomping anything they already set.
        if not self._owns_client:
            self._client.headers.setdefault("x-api-key", api_key)

    # ── Lifecycle ──────────────────────────────────────────────────────────

    def close(self) -> None:
        if self._owns_client:
            self._client.close()

    def __enter__(self) -> "StrydaClient":
        return self

    def __exit__(self, *exc: Any) -> None:
        self.close()

    # ── Endpoints ──────────────────────────────────────────────────────────

    def check_action(
        self,
        *,
        tool: str,
        action_type: str = "tool_call",
        args: Optional[dict] = None,
        cost_estimate: float = 0.0,
        model: str = "",
        tokens: int = 0,
        agent_id: str = "default",
        idempotency_key: Optional[str] = None,
    ) -> CheckAction:
        """Pre-flight policy check. Does NOT execute the tool."""
        body = self._post(
            "/api/v1/check-action",
            {
                "tool": tool,
                "action_type": action_type,
                "args": args or {},
                "cost_estimate": cost_estimate,
                "model": model,
                "tokens": tokens,
                "agent_id": agent_id,
                "idempotency_key": idempotency_key,
            },
        )
        return CheckAction.from_json(body)

    def record_outcome(
        self,
        *,
        tool: str,
        action_type: str = "tool_call",
        check_id: str = "",
        outcome: str,
        provider_ref: str = "",
        cost_usd: float = 0.0,
        latency_ms: int = 0,
        error: str = "",
        agent_id: str = "default",
    ) -> RecordOutcome:
        """Record a terminal outcome. Returns a signed attestation."""
        if outcome not in ("success", "error", "cancelled"):
            raise StrydaError(f"record_outcome: invalid outcome {outcome!r}")
        body = self._post(
            "/api/v1/record-outcome",
            {
                "tool": tool,
                "action_type": action_type,
                "check_id": check_id,
                "outcome": outcome,
                "provider_ref": provider_ref,
                "cost_usd": cost_usd,
                "latency_ms": latency_ms,
                "error": error,
                "agent_id": agent_id,
            },
        )
        return RecordOutcome.from_json(body)

    def _post(self, path: str, payload: dict) -> dict:
        try:
            res = self._client.post(urljoin(self._base_url, path.lstrip("/")), json=payload)
        except httpx.HTTPError as e:
            raise StrydaError(f"Stryda request failed: {e}") from e
        if res.status_code >= 400:
            try:
                body = res.json()
                detail = body.get("detail", res.text[:200])
            except Exception:
                body = None
                detail = res.text[:200]
            raise StrydaError(f"Stryda {res.status_code} on {path}: {detail}", detail=body)
        try:
            return res.json()
        except Exception as e:
            raise StrydaError(f"Stryda {path}: response was not JSON") from e


# ── Convenience wrapper ─────────────────────────────────────────────────────


def governed(
    client: StrydaClient,
    *,
    tool: str,
    execute: Callable[[], T],
    action_type: str = "tool_call",
    args: Optional[dict] = None,
    cost_estimate: float = 0.0,
    agent_id: str = "default",
    idempotency_key: Optional[str] = None,
    model: str = "",
    tokens: int = 0,
) -> T:
    """check_action → execute → record_outcome.

    Raises :class:`PolicyDenied` / :class:`PendingApproval` on non-authorized
    decisions so the caller's control flow matches the governance decision.
    If ``execute`` raises, ``record_outcome`` is called with ``outcome="error"``
    *before* the exception propagates.
    """
    check = client.check_action(
        tool=tool,
        action_type=action_type,
        args=args,
        cost_estimate=cost_estimate,
        agent_id=agent_id,
        idempotency_key=idempotency_key,
        model=model,
        tokens=tokens,
    )
    if check.decision == "denied":
        raise PolicyDenied(check.reason, check.check_id)
    if check.decision == "escalated":
        raise PendingApproval(check.reason, check.escalation_id, check.check_id)

    started = time.monotonic()
    error_message = ""
    outcome = "success"
    exc: Optional[BaseException] = None
    result: Optional[T] = None
    try:
        result = execute()
    except BaseException as e:  # noqa: BLE001 — re-raised after record_outcome
        outcome = "error"
        exc = e
        error_message = str(e)

    latency_ms = int((time.monotonic() - started) * 1000)
    try:
        client.record_outcome(
            tool=tool,
            action_type=action_type,
            check_id=check.check_id,
            outcome=outcome,
            latency_ms=latency_ms,
            error=error_message,
            agent_id=agent_id,
        )
    except StrydaError:
        # A record_outcome failure must not shadow a real execute() error.
        # Swallow it if we are already in the error path; re-raise otherwise
        # so the caller knows their audit row did not land.
        if exc is not None:
            pass
        else:
            raise

    if exc is not None:
        raise exc
    return result  # type: ignore[return-value]


# ── JWKS + attestation verification ─────────────────────────────────────────
#
# EdDSA (Ed25519) JWTs. We use the stdlib-adjacent ``cryptography`` package
# because there is no Ed25519 in the pure stdlib. If the caller doesn't need
# offline verification they can skip installing it — the SDK's HTTP surface
# doesn't require it.


def _b64u_decode(s: str) -> bytes:
    pad = "=" * (-len(s) % 4)
    return base64.urlsafe_b64decode(s + pad)


def fetch_jwks(base_url: str, *, client: Optional[httpx.Client] = None) -> dict:
    """Fetch the JWKS document at ``{base_url}/api/.well-known/jwks.json``.

    Returns the parsed JSON. Callers that verify many attestations should
    fetch this once and pass it to :func:`verify_attestation` repeatedly.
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

    Requires the ``cryptography`` package — install the SDK with the
    ``[verify]`` extra.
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
        raise StrydaError(f"verify_attestation: signature does not verify against kid {kid}") from e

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


__all__ = [
    "StrydaClient",
    "StrydaError",
    "PolicyDenied",
    "PendingApproval",
    "CheckAction",
    "RecordOutcome",
    "governed",
    "fetch_jwks",
    "verify_attestation",
    "__version__",
]
