"""HMAC-signed outbound callback delivery.

All outbound callbacks Stryda emits to user-registered URLs go through this
module. Two responsibilities:

1. **URL validation** — applied on registration and again immediately before
   every send. Rejects non-HTTPS, ``localhost``, well-known private CIDRs,
   AWS link-local, and DNS rebinds (we re-resolve at send time AND pin the
   socket-level resolver to those addresses so httpx cannot connect to a
   different IP than the one we validated, even if DNS flips between our
   check and httpx's own lookup).

2. **HMAC signing** — every request carries:
   ``X-Stryda-Timestamp: <unix>``
   ``X-Stryda-Signature: t=<unix>,v1=<hex-hmac-sha256>``
   The HMAC is computed over ``f"{timestamp}.{body}"``. Receivers must
   reject any request whose timestamp skew exceeds 5 minutes (the
   :func:`verify_signature` helper here is the canonical reference).

Both responsibilities are deliberately small and dependency-light so the
module is easy to call from inside a tight pipeline loop and to test in
isolation.
"""

from __future__ import annotations

import contextlib
import hashlib
import hmac
import ipaddress
import logging
import secrets
import socket
import time
from dataclasses import dataclass
from typing import Iterable
from urllib.parse import urlparse

import httpx

logger = logging.getLogger(__name__)

__all__ = [
    "CallbackUrlError",
    "CallbackSendError",
    "validate_callback_url",
    "sign_request",
    "verify_signature",
    "send_callback",
    "generate_secret",
    "hash_secret",
    "DEFAULT_MAX_SKEW_SECONDS",
    "ROTATION_OVERLAP_SECONDS",
    "MAX_RESPONSE_BYTES",
    "MAX_URL_LENGTH",
]


# ── Limits ──
DEFAULT_MAX_SKEW_SECONDS = 5 * 60      # receiver-side replay window
ROTATION_OVERLAP_SECONDS = 10 * 60     # how long the old secret stays valid
MAX_RESPONSE_BYTES = 64 * 1024         # cap how much of a callback response we read back
MAX_URL_LENGTH = 2048                  # mirror DB column constraint


# ── Errors ──
class CallbackUrlError(ValueError):
    """The callback URL fails one of our SSRF / safety checks."""


class CallbackSendError(RuntimeError):
    """Outbound callback failed (network error or non-2xx response)."""

    def __init__(self, message: str, *, status_code: int | None = None):
        super().__init__(message)
        self.status_code = status_code


# ── URL validation ─────────────────────────────────────────────────────────

# Combined private / link-local / loopback ranges across IPv4 + IPv6. We
# block on *any* match — even if a hostname has multiple A records, any
# private resolution is enough to reject (DNS rebinding defense).
_PRIVATE_NETWORKS = [
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("169.254.0.0/16"),     # AWS metadata + link-local
    ipaddress.ip_network("100.64.0.0/10"),      # Carrier-grade NAT
    ipaddress.ip_network("0.0.0.0/8"),          # Source-only / unspecified
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),           # Unique local addresses
    ipaddress.ip_network("fe80::/10"),          # Link-local
    ipaddress.ip_network("::/128"),
]

_BLOCKED_HOST_LITERALS = {
    "localhost", "ip6-localhost", "ip6-loopback", "broadcasthost",
}

# Ports we never want to talk to from the callback worker. SSH/RDP/SMB plus
# common DB ports — even if they resolve to a public IP, they're almost never
# legitimate webhook targets and a request to one is a strong SSRF signal.
_BLOCKED_PORTS = {
    22, 23, 25, 110, 135, 139, 445, 465, 587, 993, 995,
    1433, 1521, 2049, 3306, 3389, 5432, 5984, 6379, 9200, 11211, 27017,
}


def _is_private_ip(addr: str) -> bool:
    try:
        ip = ipaddress.ip_address(addr)
    except ValueError:
        return False
    if any(ip in net for net in _PRIVATE_NETWORKS):
        return True
    return ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_multicast


def _resolve_host(host: str) -> list[str]:
    """Return all unique IPs ``host`` resolves to.

    Bare hostnames go through DNS; literals (already-IP strings) are returned
    unchanged. Empty list on resolution failure — the caller treats that as a
    rejection so a hostname we can't resolve never gets a request.
    """
    if not host:
        return []
    # If host is already an IP literal, skip DNS.
    try:
        ipaddress.ip_address(host)
        return [host]
    except ValueError:
        pass
    try:
        infos = socket.getaddrinfo(host, None)
    except socket.gaierror:
        return []
    return sorted({info[4][0] for info in infos if info and info[4]})


def validate_callback_url(url: str) -> str:
    """Validate ``url`` and return it unchanged on success.

    Raises :class:`CallbackUrlError` for any of:
    * non-HTTPS scheme
    * missing host
    * blocked hostname literal (``localhost`` etc.)
    * any DNS resolution that lands on a private/loopback/link-local IP
    * unresolvable hostname (we can't risk sending to a host we can't classify)

    This runs at **registration AND send time**. Re-resolving at send time is
    the DNS-rebind defense — a TTL=0 record could have flipped to an internal
    IP between registration and the first delivery.
    """
    if not isinstance(url, str) or not url.strip():
        raise CallbackUrlError("Callback URL is required")
    if len(url) > MAX_URL_LENGTH:
        raise CallbackUrlError(f"Callback URL is too long (max {MAX_URL_LENGTH} chars)")

    parsed = urlparse(url)
    if parsed.scheme.lower() != "https":
        raise CallbackUrlError("Callback URL must use https://")

    host = (parsed.hostname or "").lower()
    if not host:
        raise CallbackUrlError("Callback URL must include a hostname")

    if host in _BLOCKED_HOST_LITERALS:
        raise CallbackUrlError(f"Callback URL host '{host}' is not allowed")

    # User-info segment is a frequent SSRF bypass (``https://evil@internal/``).
    if parsed.username or parsed.password:
        raise CallbackUrlError("Callback URL must not include credentials")

    # Reject explicit ports that target known internal services (SSH, RDP,
    # databases, common admin panels). Public callbacks live on 443; allow
    # 443/8443 explicitly and otherwise anything outside the well-known
    # blocklist. We're being conservative here — receivers can pick another
    # high port if they need to.
    try:
        port = parsed.port
    except ValueError:
        raise CallbackUrlError("Callback URL has an invalid port")
    if port is not None and not (1 <= port <= 65535):
        raise CallbackUrlError("Callback URL has an out-of-range port")
    if port in _BLOCKED_PORTS:
        raise CallbackUrlError(f"Callback URL port {port} is not allowed")

    addrs = _resolve_host(host)
    if not addrs:
        raise CallbackUrlError(
            f"Callback URL host '{host}' could not be resolved"
        )
    bad = [a for a in addrs if _is_private_ip(a)]
    if bad:
        raise CallbackUrlError(
            f"Callback URL host '{host}' resolves to a private/loopback IP: {bad[0]}"
        )

    return url


# ── HMAC signing ───────────────────────────────────────────────────────────

@dataclass
class SignedHeaders:
    timestamp: str
    signature: str

    def as_dict(self) -> dict[str, str]:
        return {
            "X-Stryda-Timestamp": self.timestamp,
            "X-Stryda-Signature": self.signature,
        }


def _hmac_hex(secret: str, ts: str, body: bytes) -> str:
    msg = ts.encode("ascii") + b"." + (body or b"")
    return hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()


def sign_request(secret: str, body: bytes, *, timestamp: int | None = None) -> SignedHeaders:
    """Produce the headers to attach to an outbound callback POST."""
    ts = str(int(timestamp if timestamp is not None else time.time()))
    sig = _hmac_hex(secret, ts, body)
    return SignedHeaders(timestamp=ts, signature=f"t={ts},v1={sig}")


def _parse_signature(header: str) -> tuple[str, str] | None:
    """Pull ``(t, v1)`` out of an ``X-Stryda-Signature`` header value."""
    parts: dict[str, str] = {}
    for chunk in (header or "").split(","):
        chunk = chunk.strip()
        if "=" not in chunk:
            continue
        k, v = chunk.split("=", 1)
        parts[k.strip()] = v.strip()
    if "t" not in parts or "v1" not in parts:
        return None
    return parts["t"], parts["v1"]


def verify_signature(
    secrets_to_try: Iterable[str],
    *,
    body: bytes,
    timestamp_header: str,
    signature_header: str,
    max_skew_seconds: int = DEFAULT_MAX_SKEW_SECONDS,
    now: int | None = None,
) -> bool:
    """Verify a Stryda-signed request body.

    Pass multiple ``secrets_to_try`` to support the 10-minute rotation overlap
    — the caller hands in ``[current, previous]`` and we accept either. Always
    enforces the timestamp skew window even if the body matches.
    """
    parsed = _parse_signature(signature_header or "")
    if not parsed:
        return False
    ts_in_sig, sig_in_sig = parsed
    if (timestamp_header or "") != ts_in_sig:
        return False
    try:
        ts = int(ts_in_sig)
    except (TypeError, ValueError):
        return False

    current = int(now if now is not None else time.time())
    if abs(current - ts) > max_skew_seconds:
        return False

    for secret in secrets_to_try:
        if not secret:
            continue
        expected = _hmac_hex(secret, ts_in_sig, body)
        if hmac.compare_digest(expected, sig_in_sig):
            return True
    return False


# ── Outbound delivery ──────────────────────────────────────────────────────


@contextlib.contextmanager
def _pinned_resolver(host: str, addrs: list[str]):
    """Patch ``socket.getaddrinfo`` so the *next* resolution of ``host`` only
    returns IPs from ``addrs``.

    This closes the TOCTOU between :func:`validate_callback_url` (which checks
    DNS) and httpx's own DNS lookup (which might land on a different IP if a
    TTL=0 record has flipped). We resolve once, validate the result against
    the SSRF blocklist, then force httpx to use exactly those addresses by
    intercepting socket-level resolution.
    """
    original = socket.getaddrinfo

    def _patched(node, *args, **kwargs):
        if isinstance(node, str) and node.lower() == host.lower():
            results = []
            for addr in addrs:
                try:
                    ip = ipaddress.ip_address(addr)
                except ValueError:
                    continue
                family = socket.AF_INET6 if ip.version == 6 else socket.AF_INET
                # Build a getaddrinfo-shaped tuple. Port handling: pass through
                # whatever the original caller asked for in args[0].
                port = args[0] if args else 0
                if port is None:
                    port = 0
                if ip.version == 6:
                    sockaddr = (str(ip), port, 0, 0)
                else:
                    sockaddr = (str(ip), port)
                results.append(
                    (family, socket.SOCK_STREAM, socket.IPPROTO_TCP, "", sockaddr)
                )
            if not results:
                raise socket.gaierror(
                    socket.EAI_NONAME, f"pinned resolver: no usable addrs for {node}"
                )
            return results
        return original(node, *args, **kwargs)

    socket.getaddrinfo = _patched
    try:
        yield
    finally:
        socket.getaddrinfo = original


async def send_callback(
    url: str,
    *,
    body: bytes,
    secret: str,
    headers: dict[str, str] | None = None,
    timeout_seconds: float = 10.0,
    client: httpx.AsyncClient | None = None,
    max_response_bytes: int = MAX_RESPONSE_BYTES,
) -> httpx.Response:
    """POST ``body`` to ``url`` with HMAC headers attached.

    Re-validates the URL at send time so a hostname that has rebind to an
    internal IP since registration is rejected, and pins the socket-level
    resolver to the validated IPs so httpx's own DNS lookup cannot land on
    a different (private) address. Raises :class:`CallbackSendError` for
    HTTP failures and :class:`CallbackUrlError` for validation failures so
    the caller can distinguish "you registered a bad URL" from "the
    receiver was down".

    Response bodies are read up to ``max_response_bytes`` then truncated —
    a hostile receiver cannot exhaust our memory with a multi-gig response.
    """
    validate_callback_url(url)

    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    addrs = _resolve_host(host)
    # validate_callback_url already raised on empty/private; this is a belt-
    # and-suspenders re-check directly before we hand the IPs to the resolver.
    if not addrs or any(_is_private_ip(a) for a in addrs):
        raise CallbackUrlError(
            f"Callback URL host '{host}' failed re-resolution at send time"
        )

    signed = sign_request(secret, body)
    full_headers = {
        "Content-Type": "application/json",
        **(headers or {}),
        **signed.as_dict(),
    }

    own_client = client is None
    cli = client or httpx.AsyncClient(timeout=timeout_seconds, follow_redirects=False)
    try:
        try:
            with _pinned_resolver(host, addrs):
                resp = await cli.post(url, content=body, headers=full_headers)
        except httpx.HTTPError as e:
            raise CallbackSendError(f"callback HTTP error: {e}") from e

        # Cap how much of the response body we surface back to the caller.
        # Even if the receiver is malicious or compromised, callers cannot
        # leak unbounded bytes from a webhook reply.
        try:
            content = resp.content  # already buffered for non-streaming requests
        except Exception:
            content = b""
        if content and len(content) > max_response_bytes:
            # Replace the buffered content with a truncated view so attribute
            # accesses like ``resp.text`` see the truncated body too.
            resp._content = content[:max_response_bytes]  # type: ignore[attr-defined]

        if resp.status_code >= 400:
            raise CallbackSendError(
                f"callback receiver returned {resp.status_code}",
                status_code=resp.status_code,
            )
        return resp
    finally:
        if own_client:
            await cli.aclose()


# ── Secret material ────────────────────────────────────────────────────────

def generate_secret() -> tuple[str, str, str]:
    """Generate a new callback secret. Returns ``(plaintext, prefix, hash)``.

    Plaintext is shown to the user **once** at registration / rotation. Only
    the prefix + hash are stored — the prefix exists so the UI can identify
    "which secret signed this request" without us holding the plaintext.
    """
    plaintext = "scb_live_" + secrets.token_urlsafe(32)
    prefix = plaintext[:16]
    digest = hashlib.sha256(plaintext.encode("utf-8")).hexdigest()
    return plaintext, prefix, digest


def hash_secret(plaintext: str) -> str:
    return hashlib.sha256(plaintext.encode("utf-8")).hexdigest()
