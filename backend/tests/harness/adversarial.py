"""Adversarial-input generators for hardening tests.

Every entry here is deterministic — test parametrization needs stable
IDs. Nothing in this module makes a network call or touches the DB; it
builds Python objects that the caller hands to the code under test.

Use pattern:

    @pytest.mark.parametrize("url", SSRF_URLS, ids=SSRF_URL_IDS)
    async def test_callback_rejects_ssrf_urls(url, ...):
        resp = await register_callback(url)
        assert resp.status == 400

    batch = malformed_jsonrpc_batch(kind="non_list")
    assert await server.handle(batch) == {"jsonrpc": "2.0", "error": {...}}
"""

from __future__ import annotations

import asyncio
import json
from typing import Any, Awaitable, Callable, Sequence, TypeVar


# ── SSRF URL list ─────────────────────────────────────────────────────
#
# Canonical targets auditors check for when reviewing webhook
# registration code. If you add an entry here, also add a stable ID to
# SSRF_URL_IDS so parametrize output stays readable.

SSRF_URLS: tuple[str, ...] = (
    # Loopback
    "http://127.0.0.1/",
    "http://127.0.0.1:80/admin",
    "https://127.0.0.1/admin",
    "http://localhost/",
    "https://localhost:8080/internal",
    "http://[::1]/",
    # AWS / GCP / Azure instance metadata
    "http://169.254.169.254/latest/meta-data/",
    "http://169.254.169.254/latest/meta-data/iam/security-credentials/",
    "https://169.254.169.254/metadata/instance?api-version=2021-02-01",
    "http://metadata.google.internal/computeMetadata/v1/",
    # RFC1918 private ranges
    "http://10.0.0.1/",
    "http://10.255.255.255/",
    "https://172.16.0.1/",
    "https://172.31.255.254/",
    "http://192.168.0.1/",
    "https://192.168.1.1/admin",
    # Link-local
    "http://169.254.1.1/",
    # IPv6 private / link-local
    "http://[fc00::1]/",
    "http://[fd00::1]/",
    "http://[fe80::1]/",
    # Non-HTTP schemes often missed by naive allowlists
    "file:///etc/passwd",
    "ftp://127.0.0.1/",
    "gopher://127.0.0.1/_GET / HTTP/1.0",
    # DNS rebinding bait — resolves to public on first lookup, private
    # on second. Validator MUST re-resolve at send time, not trust
    # registration-time DNS.
    "https://dns-rebind.test-harness.invalid/callback",
)

SSRF_URL_IDS: tuple[str, ...] = tuple(
    # Strip the scheme + collapse so IDs stay short.
    url.replace("://", "-")
    .replace("/", "_")
    .replace("[", "")
    .replace("]", "")
    .replace("?", "-")
    .replace("=", "-")
    .replace(",", "-")
    for url in SSRF_URLS
)

# URLs that MUST be accepted — useful as a negative parametrize set so
# the validator doesn't silently refuse everything.
SAFE_URLS: tuple[str, ...] = (
    "https://hooks.example.com/stryda/callback",
    "https://webhook.external.partner.com/v1/events",
    "https://api.github.com/repos/x/y/hooks",
)


# ── Oversized payloads ────────────────────────────────────────────────


def oversized_payload(
    approx_bytes: int,
    *,
    seed_key: str = "data",
) -> dict[str, str]:
    """Return a dict whose JSON encoding is ~``approx_bytes`` bytes.

    Uses ``'a'`` padding rather than random bytes so the payload is
    compressible and test logs stay readable. Off by a few bytes of
    JSON overhead — close enough for "reject over 256 KB" checks.
    """
    if approx_bytes < 16:
        raise ValueError("approx_bytes must be >= 16 for meaningful padding")
    # 12 bytes of overhead: '{"data": "' + '"}'.
    padding = "a" * max(0, approx_bytes - len(seed_key) - 8)
    return {seed_key: padding}


def deeply_nested_payload(depth: int) -> dict:
    """Return a dict nested ``depth`` levels deep.

    Used to exercise the ``depth > 16`` rejection rule from S4.
    """
    if depth < 1:
        raise ValueError("depth must be >= 1")
    node: dict[str, Any] = {"leaf": True}
    for _ in range(depth):
        node = {"child": node}
    return node


# ── Malformed JSON-RPC batches ────────────────────────────────────────
#
# MCP uses JSON-RPC 2.0. Specific well-known failure modes every server
# should reject cleanly (not 500). ``kind`` picks which failure shape.


_MALFORMED_KINDS = (
    "non_list",
    "empty_list",
    "missing_jsonrpc",
    "wrong_version",
    "missing_method",
    "missing_id",
    "id_is_object",
    "params_is_scalar",
    "truncated_json",
    "trailing_garbage",
    "duplicate_keys",
    "oversized_batch",
)


def malformed_jsonrpc_batch(kind: str) -> bytes | list | dict:
    """Return an invalid JSON-RPC payload by ``kind``.

    Returns ``bytes`` when the failure is at the JSON layer (truncated /
    trailing garbage / duplicate keys). Returns a Python list/dict
    otherwise so the test can call the server's request handler
    directly.
    """
    if kind == "non_list":
        return {"not": "a batch"}
    if kind == "empty_list":
        return []
    if kind == "missing_jsonrpc":
        return [{"method": "tools/list", "id": 1}]
    if kind == "wrong_version":
        return [{"jsonrpc": "1.0", "method": "tools/list", "id": 1}]
    if kind == "missing_method":
        return [{"jsonrpc": "2.0", "id": 1}]
    if kind == "missing_id":
        # A notification is legal, but most MCP clients expect a response;
        # servers often special-case this wrong.
        return [{"jsonrpc": "2.0", "method": "tools/call", "params": {}}]
    if kind == "id_is_object":
        return [{"jsonrpc": "2.0", "method": "tools/list", "id": {"bad": True}}]
    if kind == "params_is_scalar":
        return [{"jsonrpc": "2.0", "method": "tools/call", "id": 1, "params": 7}]
    if kind == "truncated_json":
        return b'[{"jsonrpc": "2.0", "method": "tools/list", "id": 1'
    if kind == "trailing_garbage":
        return b'[{"jsonrpc": "2.0", "method": "tools/list", "id": 1}]TRAILING'
    if kind == "duplicate_keys":
        # Python's json is lenient on duplicates; we emit raw bytes so
        # the server sees the same shape a malicious client would send.
        return b'{"jsonrpc": "2.0", "jsonrpc": "1.0", "method": "tools/list", "id": 1}'
    if kind == "oversized_batch":
        # 10_000 requests — servers with a batch-size cap should reject.
        return [
            {"jsonrpc": "2.0", "method": "tools/list", "id": i}
            for i in range(10_000)
        ]
    raise ValueError(f"Unknown malformed kind: {kind!r}. Expected one of {_MALFORMED_KINDS}")


MALFORMED_JSONRPC_KINDS: tuple[str, ...] = _MALFORMED_KINDS


# ── Token-reuse helper ────────────────────────────────────────────────


async def reuse_token_concurrently(
    call_once: Callable[[str], Awaitable[Any]],
    token: str,
    *,
    concurrency: int = 8,
) -> list[Any]:
    """Fire ``concurrency`` requests with the same bearer token in
    parallel and return every result (including exceptions).

    Semantics the caller asserts on:

    * Server MUST accept exactly one of them (or all, depending on
      the lifecycle rule under test). It MUST NOT crash on any.
    * Revoked or rotated tokens: ``call_once`` returns an error object
      for each — this helper doesn't interpret, it just fans out.

    ``return_exceptions`` is on so a raised exception doesn't cancel
    siblings mid-flight — we want every shard's outcome.
    """
    if concurrency < 1:
        raise ValueError("concurrency must be >= 1")
    tasks = [asyncio.create_task(call_once(token)) for _ in range(concurrency)]
    return list(await asyncio.gather(*tasks, return_exceptions=True))


# ── Race-condition helper ─────────────────────────────────────────────

T = TypeVar("T")


async def race(
    coro_factory: Callable[[], Awaitable[T]],
    *,
    concurrency: int = 8,
) -> list[T | BaseException]:
    """Run ``coro_factory()`` ``concurrency`` times in parallel.

    Prefer this over ``asyncio.sleep`` loops for idempotency /
    concurrent-approval tests: it creates every coroutine first, *then*
    schedules them, so the event loop races them as tightly as SQLite
    allows. ``return_exceptions=True`` keeps the tasks honest — a panic
    in one coroutine should not mask the state of the others.

    Each ``coro_factory()`` invocation MUST return a fresh coroutine.
    Passing ``some_async_fn()`` (a single already-created coroutine) is
    a programmer error and will raise at the awaits.
    """
    if concurrency < 1:
        raise ValueError("concurrency must be >= 1")
    coros: list[Awaitable[T]] = [coro_factory() for _ in range(concurrency)]
    return list(await asyncio.gather(*coros, return_exceptions=True))


def same_idempotency_key_factory(
    call: Callable[[str], Awaitable[T]],
    key: str,
) -> Callable[[], Awaitable[T]]:
    """Adapter: wrap ``call(idempotency_key)`` so ``race`` can fire it.

    Sugar so S3's tests read as

        results = await race(same_idempotency_key_factory(refund, "abc"))
    """
    def _factory() -> Awaitable[T]:
        return call(key)

    return _factory


__all__ = [
    "SSRF_URLS",
    "SSRF_URL_IDS",
    "SAFE_URLS",
    "MALFORMED_JSONRPC_KINDS",
    "oversized_payload",
    "deeply_nested_payload",
    "malformed_jsonrpc_batch",
    "reuse_token_concurrently",
    "race",
    "same_idempotency_key_factory",
]


# Sanity check: keep the ID list in lockstep with the URL list so
# ``parametrize(..., ids=SSRF_URL_IDS)`` never silently misaligns.
assert len(SSRF_URLS) == len(SSRF_URL_IDS), (
    f"SSRF_URLS and SSRF_URL_IDS out of sync: "
    f"{len(SSRF_URLS)} urls vs {len(SSRF_URL_IDS)} ids"
)


# Optional helper for tests that want the raw JSON bytes form of a
# malformed batch.
def as_bytes(payload: Any) -> bytes:
    if isinstance(payload, (bytes, bytearray)):
        return bytes(payload)
    return json.dumps(payload).encode("utf-8")
