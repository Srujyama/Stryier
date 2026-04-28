"""Self-tests for the harness package.

The acceptance criterion in STRYDA_HARDENING.md §3 S6 is that
``pytest backend/tests/harness -x`` is green on an empty DB. These
tests exercise the harness pieces that are fully self-contained — no
booted server, no live adapter, no Redis — so they remain valid even
before S1–S5 merge.

They also act as a smoke check: if anyone imports a missing module or
breaks a factory signature, this file fails first and cheaply.
"""

from __future__ import annotations

import json

import pytest

from tests.harness import adversarial as adv
from tests.harness import failure_injection as fi
from tests.harness import fixtures as fx
from tests.harness import load as load_mod


# ── adversarial.py ────────────────────────────────────────────────────


def test_ssrf_url_list_nonempty_and_covers_canonical_targets():
    assert len(adv.SSRF_URLS) > 10
    joined = " ".join(adv.SSRF_URLS)
    # Spot-check the entries auditors always look for.
    assert "169.254.169.254" in joined  # AWS IMDS
    assert "127.0.0.1" in joined        # loopback
    assert "localhost" in joined        # hostname variant
    assert "file://" in joined          # scheme abuse
    assert "10.0.0.1" in joined         # RFC1918


def test_ssrf_url_ids_match_url_count_and_are_unique():
    assert len(adv.SSRF_URLS) == len(adv.SSRF_URL_IDS)
    assert len(set(adv.SSRF_URL_IDS)) == len(adv.SSRF_URL_IDS)


def test_safe_urls_do_not_overlap_with_ssrf_set():
    overlap = set(adv.SAFE_URLS) & set(adv.SSRF_URLS)
    assert overlap == set()


def test_oversized_payload_approximately_hits_target_size():
    payload = adv.oversized_payload(1024)
    encoded = json.dumps(payload).encode("utf-8")
    # Generator is approximate on purpose (see docstring); within a
    # handful of bytes is fine.
    assert 1000 <= len(encoded) <= 1100


def test_oversized_payload_rejects_tiny_request():
    with pytest.raises(ValueError):
        adv.oversized_payload(4)


def test_deeply_nested_payload_builds_requested_depth():
    nested = adv.deeply_nested_payload(5)
    depth = 0
    node = nested
    while isinstance(node, dict) and "child" in node:
        node = node["child"]
        depth += 1
    assert depth == 5
    assert node == {"leaf": True}


@pytest.mark.parametrize("kind", adv.MALFORMED_JSONRPC_KINDS)
def test_malformed_jsonrpc_batch_produces_something_for_every_kind(kind):
    out = adv.malformed_jsonrpc_batch(kind)
    # Every kind returns either raw bytes or a Python structure — but
    # never None, and never the empty string.
    assert out is not None
    if isinstance(out, (bytes, bytearray)):
        assert len(out) > 0
    elif isinstance(out, list):
        # empty_list is intentional.
        assert kind == "empty_list" or len(out) > 0
    elif isinstance(out, dict):
        assert len(out) > 0
    else:
        pytest.fail(f"Unexpected return type for {kind!r}: {type(out).__name__}")


def test_malformed_kind_unknown_raises():
    with pytest.raises(ValueError):
        adv.malformed_jsonrpc_batch("not-a-real-kind")


@pytest.mark.asyncio
async def test_race_runs_factory_concurrency_times():
    counter = {"n": 0}

    async def one():
        counter["n"] += 1
        return counter["n"]

    results = await adv.race(lambda: one(), concurrency=5)
    assert len(results) == 5
    assert counter["n"] == 5


@pytest.mark.asyncio
async def test_reuse_token_concurrently_returns_every_outcome():
    async def call(token: str):
        return f"ok-{token}"

    results = await adv.reuse_token_concurrently(call, token="abc", concurrency=4)
    assert results == ["ok-abc"] * 4


@pytest.mark.asyncio
async def test_race_collects_exceptions_without_aborting_siblings():
    async def flaky():
        raise RuntimeError("boom")

    results = await adv.race(lambda: flaky(), concurrency=3)
    assert len(results) == 3
    assert all(isinstance(r, RuntimeError) for r in results)


# ── fixtures.py ───────────────────────────────────────────────────────


@pytest.mark.asyncio
async def test_fake_adapter_echoes_args_and_records_call():
    adapter = fx.fake_adapter()
    result = await adapter.execute(None, "noop", {"x": 1}, None)
    assert result.ok is True
    assert result.data == {"echo": {"x": 1}}
    assert adapter.calls == [("noop", {"x": 1})]


@pytest.mark.asyncio
async def test_failing_adapter_succeeds_N_then_raises():
    adapter = fx.failing_adapter(succeed_first=2)
    res1 = await adapter.execute(None, "a", {}, None)
    res2 = await adapter.execute(None, "b", {}, None)
    assert res1.ok and res2.ok
    from mcp.adapters.base import AdapterError

    with pytest.raises(AdapterError):
        await adapter.execute(None, "c", {}, None)


@pytest.mark.asyncio
async def test_slow_adapter_sleeps_then_returns():
    adapter = fx.slow_adapter(delay_seconds=0.01)
    result = await adapter.execute(None, "noop", {"x": 1}, None)
    assert result.ok is True
    assert result.data["slept_s"] >= 0.0


@pytest.mark.asyncio
async def test_slow_adapter_injected_timeout_raises_adapter_error():
    from mcp.adapters.base import AdapterError

    adapter = fx.slow_adapter(delay_seconds=0.01, inject_timeout=True)
    with pytest.raises(AdapterError) as excinfo:
        await adapter.execute(None, "noop", {}, None)
    assert excinfo.value.code == "timeout"


@pytest.mark.asyncio
async def test_make_user_creates_a_committed_row(db_session):
    user = await fx.make_user(db_session, email="factory@example.com")
    assert user.id
    assert user.email == "factory@example.com"
    # Factory defaults to enterprise so plan-gating doesn't fight tests.
    assert user.plan == "enterprise"


@pytest.mark.asyncio
async def test_make_mcp_client_with_token_returns_plaintext_once(db_session):
    user = await fx.make_user(db_session)
    stub, plaintext = await fx.make_mcp_client_with_token(db_session, user)
    assert plaintext.startswith("mcp_")
    assert stub.plaintext_token == plaintext
    assert stub.connection.user_id == user.id
    # Prefix is the indexed column S1 will use for lookup.
    assert stub.token_prefix and len(stub.token_prefix) == 12
    # Webhook secret is what today's legacy auth path matches on.
    assert stub.connection.webhook_secret == plaintext


@pytest.mark.asyncio
async def test_make_tool_grant_returns_stub_or_real_row(db_session):
    user = await fx.make_user(db_session)
    grant = await fx.make_tool_grant(db_session, user, "payments.refund", mode="require_approval")
    assert grant.mode == "require_approval"
    assert grant.tool_name == "payments.refund"
    assert grant.user_id == user.id


@pytest.mark.asyncio
async def test_make_tool_grant_rejects_bad_mode(db_session):
    user = await fx.make_user(db_session)
    with pytest.raises(ValueError):
        await fx.make_tool_grant(db_session, user, "payments.refund", mode="nope")


# ── failure_injection.py ──────────────────────────────────────────────


@pytest.mark.asyncio
async def test_db_down_patches_sessionmaker(monkeypatch):
    import database as db_mod

    original = db_mod.async_session
    with fi.db_down(monkeypatch):
        # Inside the with, the sessionmaker is replaced.
        assert db_mod.async_session is not original

        # New sessions crash on use.
        sess = db_mod.async_session()
        async with sess as s:
            from sqlalchemy.exc import OperationalError

            with pytest.raises(OperationalError):
                await s.execute("SELECT 1")


def test_redis_down_forces_get_redis_to_none(monkeypatch):
    import redis_service as rs

    with fi.redis_down(monkeypatch):
        assert rs.get_redis() is None


@pytest.mark.asyncio
async def test_adapter_timeout_patches_registered_adapters(monkeypatch):
    """Register a throwaway tool with a fake adapter, then verify
    ``adapter_timeout`` replaces its ``execute`` with the timeout
    coroutine. No need to boot the pipeline — patching is the contract
    this unit test exercises."""
    from mcp.adapters.base import AdapterError
    from mcp import registry as registry_mod
    from mcp.registry import ToolDef

    adapter = fx.fake_adapter()

    async def _handler(user, args, db, a):  # pragma: no cover — not invoked
        return {}

    tool = ToolDef(
        name="harness_timeout_probe",
        description="Temporary tool for timeout patching test.",
        input_schema={"type": "object", "additionalProperties": True},
        handler=_handler,
        adapter=adapter,
    )
    registry_mod.register(tool)
    try:
        with fi.adapter_timeout(0.01, monkeypatch):
            err: AdapterError | None = None
            try:
                await adapter.execute(None, "noop", {}, None)  # type: ignore[arg-type]
            except AdapterError as e:
                err = e
        assert err is not None
        assert err.code == "timeout"

        # After the with-block exits, the original execute is restored.
        restored = await adapter.execute(None, "noop", {}, None)  # type: ignore[arg-type]
        assert restored.ok is True
    finally:
        registry_mod._REGISTRY.pop("harness_timeout_probe", None)


# ── load.py ───────────────────────────────────────────────────────────


def test_percentile_empty_list_returns_zero():
    assert load_mod._percentile([], 50) == 0.0


def test_percentile_known_values():
    xs = [10.0, 20.0, 30.0, 40.0, 50.0]
    assert load_mod._percentile(xs, 50) == 30.0
    assert load_mod._percentile(xs, 0) == 10.0
    assert load_mod._percentile(xs, 100) == 50.0
    # p95 on 5 values lands between 40 and 50 via linear interp.
    assert 40.0 <= load_mod._percentile(xs, 95) <= 50.0


def test_write_report_round_trips(tmp_path):
    report = load_mod.LoadReport(
        target="http://example.test",
        method="GET",
        rps=1.0,
        duration_s=1.0,
        total=0,
        ok=0,
        errors=0,
        error_rate=0.0,
        p50_ms=0.0,
        p95_ms=0.0,
        p99_ms=0.0,
        min_ms=0.0,
        max_ms=0.0,
        mean_ms=0.0,
        started_at="2026-04-19T00:00:00Z",
        finished_at="2026-04-19T00:00:01Z",
    )
    path = load_mod.write_report(report, tmp_path / "rpt.json")
    raw = json.loads(path.read_text())
    assert raw["target"] == "http://example.test"
    assert raw["status_codes"] == {}
