"""Per-tenant rate limiting + concurrency cap tests.

The three invariants under test:

1. Per-client buckets don't starve each other — client A exhausting its own
   budget doesn't affect client B under the same user.
2. The global IP/user circuit breaker trips independently of tenant caps.
3. Concurrency (in-flight) slots cap parallelism per-client and per-user,
   and reliably release on both happy and error paths.

Tests exercise the in-process fallback. Redis-specific behaviour is covered
by a separate integration test suite that runs only when the env vars for
Upstash are set.
"""
from __future__ import annotations

import asyncio

import pytest
from fastapi import HTTPException


@pytest.fixture(autouse=True)
def _reset_rate_limit_state():
    import rate_limit
    rate_limit._reset_local_state()
    yield
    rate_limit._reset_local_state()


async def test_client_buckets_are_independent():
    """Client A burning its budget doesn't affect client B under the same user.

    Regression: a prior implementation keyed the bucket on user only, so a
    single noisy client took down every other client owned by the same user.
    """
    from rate_limit import check_tenant_rate

    for _ in range(5):
        d = check_tenant_rate(
            client_id="client-a",
            user_id="user-1",
            client_limit=5,
            user_limit=100,
            window_s=60,
        )
        assert d.allowed

    # 6th request from client-a should fail
    d = check_tenant_rate(
        client_id="client-a",
        user_id="user-1",
        client_limit=5,
        user_limit=100,
        window_s=60,
    )
    assert not d.allowed
    assert d.scope == "client"
    assert d.retry_after > 0

    # client-b under the same user should still have its own budget
    d = check_tenant_rate(
        client_id="client-b",
        user_id="user-1",
        client_limit=5,
        user_limit=100,
        window_s=60,
    )
    assert d.allowed


async def test_user_bucket_aggregates_across_clients():
    """A user's total is enforced across all their clients.

    Per-client isolation doesn't imply per-user freedom — a user with 10
    clients each at 90% of a 100-req/min client cap would otherwise be
    allowed 900 req/min, far past any reasonable aggregate.
    """
    from rate_limit import check_tenant_rate

    # Each client has a big budget; user budget is 10.
    for i in range(10):
        d = check_tenant_rate(
            client_id=f"client-{i}",
            user_id="user-1",
            client_limit=100,
            user_limit=10,
            window_s=60,
        )
        assert d.allowed

    d = check_tenant_rate(
        client_id="client-99",
        user_id="user-1",
        client_limit=100,
        user_limit=10,
        window_s=60,
    )
    assert not d.allowed
    assert d.scope == "user"


async def test_tenant_rate_decision_carries_tighter_remaining():
    """When both buckets pass, the returned ``remaining`` is the tighter one.

    Clients rely on ``X-RateLimit-Remaining`` to back off; surfacing the
    looser of the two budgets would give them a misleading headroom signal.
    """
    from rate_limit import check_tenant_rate

    d = check_tenant_rate(
        client_id="c", user_id="u",
        client_limit=10,   # tighter
        user_limit=1000,   # looser
        window_s=60,
    )
    assert d.allowed
    assert d.remaining == 9  # from the 10-req client bucket, not the 1000-req user one


async def test_inflight_cap_per_client():
    """max_in_flight_per_client prevents one client from draining the pool.

    Regression: an MCP client that held open 16 concurrent long-running
    tool calls was able to starve every other client under the same
    user (and every other user's adapter slots) before this cap existed.
    """
    from rate_limit import tenant_slot, inflight_snapshot

    release_signals = [asyncio.Event() for _ in range(4)]

    async def hold_slot(i: int):
        async with tenant_slot(
            client_id="client-heavy",
            user_id="user-1",
            client_cap=3,
            user_cap=16,
        ):
            await release_signals[i].wait()

    # Spawn 3 that will sit on their signals — filling the cap.
    tasks = [asyncio.create_task(hold_slot(i)) for i in range(3)]
    # Give them a chance to acquire.
    await asyncio.sleep(0.05)
    assert inflight_snapshot("client", "client-heavy") == 3

    # 4th should immediately 429.
    with pytest.raises(HTTPException) as exc:
        async with tenant_slot(
            client_id="client-heavy",
            user_id="user-1",
            client_cap=3,
            user_cap=16,
        ):
            pass
    assert exc.value.status_code == 429
    assert exc.value.headers.get("X-RateLimit-Scope") == "client-inflight"

    # Release the first and the slot frees up for a new acquirer.
    release_signals[0].set()
    await tasks[0]
    await asyncio.sleep(0.01)
    assert inflight_snapshot("client", "client-heavy") == 2

    async with tenant_slot(
        client_id="client-heavy",
        user_id="user-1",
        client_cap=3,
        user_cap=16,
    ):
        assert inflight_snapshot("client", "client-heavy") == 3

    # Clean up the rest.
    for sig in release_signals[1:]:
        sig.set()
    await asyncio.gather(*tasks[1:])


async def test_inflight_cap_per_user():
    """max_in_flight_per_user caps aggregate parallelism across clients.

    Same idea as the per-client cap but evaluated at the user scope so a
    user spreading the load across several clients still can't exceed the
    adapter pool allotment for their tenancy.
    """
    from rate_limit import tenant_slot, inflight_snapshot

    release = [asyncio.Event() for _ in range(3)]

    async def hold(i: int, client_id: str):
        async with tenant_slot(
            client_id=client_id,
            user_id="user-multi",
            client_cap=10,
            user_cap=2,
        ):
            await release[i].wait()

    t1 = asyncio.create_task(hold(0, "client-a"))
    t2 = asyncio.create_task(hold(1, "client-b"))
    await asyncio.sleep(0.05)
    assert inflight_snapshot("user", "user-multi") == 2

    with pytest.raises(HTTPException) as exc:
        async with tenant_slot(
            client_id="client-c",
            user_id="user-multi",
            client_cap=10,
            user_cap=2,
        ):
            pass
    assert exc.value.headers.get("X-RateLimit-Scope") == "user-inflight"

    for e in release:
        e.set()
    await asyncio.gather(t1, t2, return_exceptions=True)


async def test_inflight_releases_on_exception():
    """The slot releases even when the wrapped block raises.

    If the finally didn't release on error paths, a flaky adapter would
    permanently consume slots and eventually lock the client out.
    """
    from rate_limit import tenant_slot, inflight_snapshot

    with pytest.raises(RuntimeError):
        async with tenant_slot(
            client_id="client-x",
            user_id="user-x",
            client_cap=1,
            user_cap=1,
        ):
            raise RuntimeError("boom")

    # Slot must have been released despite the exception.
    assert inflight_snapshot("client", "client-x") == 0
    assert inflight_snapshot("user", "user-x") == 0


async def test_global_circuit_breaker_independent_of_tenant_caps():
    """The edge IP/user middleware uses its own state; tenant caps don't mutate it.

    Regression: collapsing the two layers caused a busy IP to quietly
    consume tenant budgets even though tenants were idle, and a bursty
    tenant to trip the IP circuit breaker.
    """
    from rate_limit import check_tenant_rate, _hit, GLOBAL_IP_BUCKET

    # Exhaust a tenant bucket.
    for _ in range(3):
        check_tenant_rate(client_id="c", user_id="u", client_limit=3, user_limit=100, window_s=60)
    d = check_tenant_rate(client_id="c", user_id="u", client_limit=3, user_limit=100, window_s=60)
    assert not d.allowed

    # The global IP bucket should still have headroom — it wasn't touched.
    ok, remaining, _ = _hit(GLOBAL_IP_BUCKET, "203.0.113.1", 100, 60)
    assert ok
    assert remaining == 99


async def test_rate_limit_decision_raise_if_blocked_emits_retry_after():
    """Blocked decisions must surface a Retry-After header on the 429.

    Clients (and CI flake-stability heuristics) key off this. Missing it
    is equivalent to telling them to retry "at some point" — empirically,
    that means "immediately in a hot loop".
    """
    from rate_limit import RateLimitDecision

    d = RateLimitDecision(
        allowed=False, limit=5, remaining=0, retry_after=42, scope="client",
    )
    with pytest.raises(HTTPException) as exc:
        d.raise_if_blocked()
    assert exc.value.status_code == 429
    assert exc.value.headers["Retry-After"] == "42"
    assert exc.value.headers["X-RateLimit-Scope"] == "client"


def test_xff_spoofing_does_not_bypass_global_ip_cap():
    """Untrusted clients can't bypass the per-IP cap by rotating X-Forwarded-For.

    Regression: ``_client_ip`` previously honoured XFF unconditionally. A
    direct attacker on the public internet (peer IP outside the trusted
    proxy CIDRs) could rotate XFF on every request and never hit the cap.
    Now we only honour XFF when the immediate peer is a trusted proxy.
    """
    from rate_limit import _client_ip

    class _Hdrs(dict):
        def get(self, k, default=""):
            return super().get(k.lower(), default)

    class _Req:
        def __init__(self, peer: str, xff: str | None = None):
            self.headers = _Hdrs()
            if xff is not None:
                self.headers[ "x-forwarded-for"] = xff

            class _C:
                host = peer

            self.client = _C()

    # Untrusted public peer with a spoofed XFF — must use the peer.
    r1 = _Req("203.0.113.42", xff="1.2.3.4")
    assert _client_ip(r1) == "203.0.113.42"

    # Same untrusted peer rotating XFF — still keys on the peer.
    r2 = _Req("203.0.113.42", xff="9.9.9.9, 8.8.8.8")
    assert _client_ip(r2) == "203.0.113.42"

    # Trusted proxy (loopback) — XFF first hop is honoured.
    r3 = _Req("127.0.0.1", xff="198.51.100.7, 10.0.0.1")
    assert _client_ip(r3) == "198.51.100.7"

    # Trusted proxy with no XFF — falls back to the peer.
    r4 = _Req("10.0.0.5")
    assert _client_ip(r4) == "10.0.0.5"


async def test_concurrency_cap_concurrent_acquires():
    """N concurrent acquirers against a cap of K → exactly K succeed.

    This is the in-flight analog of the budget reservation race test.
    asyncio.gather launches everything at once; the cap must deny the
    N-K extras deterministically rather than racing.
    """
    from rate_limit import tenant_slot

    cap = 3
    n = 10
    successes = 0
    failures = 0
    acquired_gate = asyncio.Event()

    async def try_acquire():
        nonlocal successes, failures
        try:
            async with tenant_slot(
                client_id="client-race",
                user_id="user-race",
                client_cap=cap,
                user_cap=100,
            ):
                successes += 1
                # Hold the slot until everyone has tried.
                await acquired_gate.wait()
        except HTTPException:
            failures += 1

    tasks = [asyncio.create_task(try_acquire()) for _ in range(n)]
    # Give the scheduler a chance to resolve acquisitions.
    await asyncio.sleep(0.05)
    # Release everyone at once.
    acquired_gate.set()
    await asyncio.gather(*tasks, return_exceptions=True)

    assert successes == cap
    assert failures == n - cap
