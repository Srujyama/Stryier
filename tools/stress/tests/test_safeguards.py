"""Safeguard tests — prod confirmation, health check, bearer check."""

from __future__ import annotations

from pathlib import Path

import httpx
import pytest

from stryda_stress.config import Config, load_config
from stryda_stress.safeguards import (
    SafeguardError,
    check_bearer,
    check_health,
    require_prod_confirmation,
    run_all_preflight,
)


def _config(**overrides) -> Config:
    base = dict(
        target="http://localhost:8000",
        bearer="stryda_mcp_fake_bearer_1234567890",
        anthropic_api_key="sk-ant-fake-testkey-0123456789abcdef",
        goals=["concurrency"],
        scenarios_per_goal=1,
        max_calls=10,
        max_concurrency=2,
        out_dir=Path("/tmp/stress-test"),
        prod_confirmed=False,
    )
    base.update(overrides)
    return Config(**base)


def test_prod_confirmation_blocks_without_flag():
    c = _config(target="https://stryda.ai")
    with pytest.raises(SafeguardError, match="production"):
        require_prod_confirmation(c)


def test_prod_confirmation_passes_with_flag():
    c = _config(target="https://stryda.ai", prod_confirmed=True)
    # Should not raise.
    require_prod_confirmation(c)


def test_prod_confirmation_ignores_localhost():
    c = _config(target="http://localhost:8000")
    require_prod_confirmation(c)  # no-op


def test_health_check_rejects_non_200():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(503, text="down")
    with httpx.Client(transport=httpx.MockTransport(handler)) as c:
        with pytest.raises(SafeguardError, match="degraded"):
            check_health("http://example.test", client=c)


def test_health_check_passes_on_200():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"ok": True})
    with httpx.Client(transport=httpx.MockTransport(handler)) as c:
        check_health("http://example.test", client=c)


def test_bearer_check_rejects_401():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(401, text="nope")
    with httpx.Client(transport=httpx.MockTransport(handler)) as c:
        with pytest.raises(SafeguardError, match="bearer"):
            check_bearer("http://example.test", "bad-bearer", client=c)


def test_bearer_check_rejects_missing_governance_tools():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={
            "jsonrpc": "2.0",
            "result": {"tools": [{"name": "some.unrelated.tool"}]},
        })
    with httpx.Client(transport=httpx.MockTransport(handler)) as c:
        with pytest.raises(SafeguardError, match="governance tools missing"):
            check_bearer("http://example.test", "bearer", client=c)


def test_bearer_check_passes_when_governance_tools_present():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={
            "jsonrpc": "2.0",
            "result": {"tools": [
                {"name": "stryda.check_action"},
                {"name": "stryda.record_outcome"},
                {"name": "some.other.tool"},
            ]},
        })
    with httpx.Client(transport=httpx.MockTransport(handler)) as c:
        body = check_bearer("http://example.test", "bearer", client=c)
    assert "result" in body


def test_run_all_preflight_dispatches_through_both_checks():
    # Health first, then /api/mcp for tools/list.
    call_order: list[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/health":
            call_order.append("health")
            return httpx.Response(200, json={"ok": True})
        if request.url.path == "/api/mcp":
            call_order.append("mcp")
            return httpx.Response(200, json={
                "jsonrpc": "2.0",
                "result": {"tools": [
                    {"name": "stryda.check_action"},
                    {"name": "stryda.record_outcome"},
                ]},
            })
        return httpx.Response(404)

    c = _config(target="http://example.test")
    with httpx.Client(transport=httpx.MockTransport(handler)) as client:
        body = run_all_preflight(c, client=client)
    assert call_order == ["health", "mcp"]
    assert "result" in body


def test_load_config_requires_bearer(tmp_path: Path, monkeypatch):
    monkeypatch.delenv("STRYDA_TEST_BEARER", raising=False)
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    with pytest.raises(ValueError, match="bearer"):
        load_config(env_file=tmp_path / "nope.env", out_dir=tmp_path)


def test_load_config_enforces_concurrency_cap(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STRYDA_TEST_BEARER", "abc")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-abc")
    with pytest.raises(ValueError, match="exceeds hard cap"):
        load_config(
            env_file=tmp_path / "nope.env",
            out_dir=tmp_path,
            max_concurrency=500,
        )


def test_load_config_positive_max_calls(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("STRYDA_TEST_BEARER", "abc")
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-abc")
    with pytest.raises(ValueError, match="positive"):
        load_config(
            env_file=tmp_path / "nope.env",
            out_dir=tmp_path,
            max_calls=0,
        )
