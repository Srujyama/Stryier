"""Idempotency contract tests for ``backend/idempotency.py`` and the pipeline.

These tests stay below the governance engine — we monkeypatch ``mcp.policy.evaluate``
to return canned decisions so we're testing the idempotency layer in isolation,
not re-testing the engine. Adapters are also patched out so no network is touched.
"""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from sqlalchemy import select


pytestmark = pytest.mark.asyncio


# ── fixtures ────────────────────────────────────────────────────────────────


async def _make_user(db_session) -> Any:
    from models import User
    user = User(id="u-idem", email="idem@example.com", hashed_password="x", name="Idem")
    db_session.add(user)
    await db_session.commit()
    return user


def _stub_policy_authorize(monkeypatch):
    """Force policy.evaluate to return ``authorized`` regardless of inputs."""
    from mcp import policy as policy_mod

    async def _fake(**kwargs):
        return policy_mod.PolicyDecision(allow=True, result="authorized")

    monkeypatch.setattr(policy_mod, "evaluate", _fake)


def _stub_audit(monkeypatch):
    """Audit writes hit log_audit which depends on routes_audit; for unit
    tests we just count calls and skip the DB write."""
    from mcp import audit as audit_mod

    calls: list = []

    async def _fake_record(db, rec):
        calls.append(rec)

    monkeypatch.setattr(audit_mod, "record", _fake_record)
    return calls


def _register_fake_tool(monkeypatch, *, name="test.write_tool", side_effects="write"):
    """Register a single test tool with a stub adapter that records calls.

    Uses ``monkeypatch.setattr`` on the registry dict so pytest's per-test
    cleanup restores the original module-level catalog automatically.
    """
    from mcp import registry as registry_mod
    from mcp.adapters.base import AdapterError

    calls: list[dict] = []

    async def _handler(user, args, db, adapter):
        calls.append(dict(args))
        return {
            "echoed": args,
            "_provider_ref": f"prov-{len(calls)}",
            "_cost_usd": 0.0,
        }

    class _NullAdapter:
        name = "null"
        async def execute(self, user, op, args, db):  # pragma: no cover — handler is patched
            raise AdapterError("not used in tests", code="never")

    fresh = {
        name: registry_mod.ToolDef(
            name=name,
            description="test tool",
            input_schema={"type": "object", "properties": {"x": {"type": "string"}}, "required": ["x"]},
            handler=_handler,
            adapter=_NullAdapter(),
            category="native",
            risk="low",
            action_type="api_call",
            side_effects=side_effects,
        )
    }
    monkeypatch.setattr(registry_mod, "_REGISTRY", fresh)
    return name, calls


def _ctx(user, db, *, idempotency_key=None):
    from mcp.pipeline import CallContext
    return CallContext(user=user, client_id="client-1", db=db, source="mcp", idempotency_key=idempotency_key)


# ── tests ───────────────────────────────────────────────────────────────────


async def test_args_hash_is_canonical():
    from idempotency import args_hash
    a = {"a": 1, "b": [1, 2], "c": {"x": "y"}}
    b = {"c": {"x": "y"}, "b": [1, 2], "a": 1}
    assert args_hash(a) == args_hash(b)
    assert args_hash({"a": 1}) != args_hash({"a": 2})


async def test_missing_key_on_write_tool_raises_invalid_params(db_session, monkeypatch):
    user = await _make_user(db_session)
    _stub_policy_authorize(monkeypatch)
    _stub_audit(monkeypatch)
    name, _ = _register_fake_tool(monkeypatch)
    from mcp.pipeline import run, ToolCallError

    with pytest.raises(ToolCallError) as excinfo:
        await run(name, {"x": "1"}, _ctx(user, db_session, idempotency_key=None))
    assert excinfo.value.code == -32602
    assert "idempotency_key" in excinfo.value.message


async def test_readonly_tool_does_not_require_key(db_session, monkeypatch):
    user = await _make_user(db_session)
    _stub_policy_authorize(monkeypatch)
    _stub_audit(monkeypatch)
    name, calls = _register_fake_tool(monkeypatch, side_effects="readonly")
    from mcp.pipeline import run

    payload = await run(name, {"x": "1"}, _ctx(user, db_session, idempotency_key=None))
    assert payload["ok"] is True
    assert len(calls) == 1


async def test_replay_returns_first_result_and_skips_adapter(db_session, monkeypatch):
    user = await _make_user(db_session)
    _stub_policy_authorize(monkeypatch)
    _stub_audit(monkeypatch)
    name, calls = _register_fake_tool(monkeypatch)
    from mcp.pipeline import run

    first = await run(name, {"x": "alpha"}, _ctx(user, db_session, idempotency_key="k1"))
    assert first["ok"] is True
    assert first["result"]["echoed"] == {"x": "alpha"}
    assert "replayed" not in first

    second = await run(name, {"x": "alpha"}, _ctx(user, db_session, idempotency_key="k1"))
    assert second["ok"] is True
    assert second["replayed"] is True
    assert second["result"]["echoed"] == {"x": "alpha"}
    # Adapter handler invoked exactly once
    assert len(calls) == 1


async def test_args_mismatch_returns_409(db_session, monkeypatch):
    user = await _make_user(db_session)
    _stub_policy_authorize(monkeypatch)
    _stub_audit(monkeypatch)
    name, _ = _register_fake_tool(monkeypatch)
    from mcp.pipeline import run, ToolCallError

    await run(name, {"x": "alpha"}, _ctx(user, db_session, idempotency_key="k2"))

    with pytest.raises(ToolCallError) as excinfo:
        await run(name, {"x": "beta"}, _ctx(user, db_session, idempotency_key="k2"))
    assert excinfo.value.data == {"reason": "idempotency_key_conflict"}


async def test_failed_outcomes_replay_too(db_session, monkeypatch):
    """A denied call still consumes the key — retries replay the denial,
    they don't re-evaluate policy and accidentally succeed if policy was
    updated in between."""
    user = await _make_user(db_session)
    from mcp import policy as policy_mod

    async def _deny(**kwargs):
        return policy_mod.PolicyDecision(allow=False, result="denied", reason="nope")

    monkeypatch.setattr(policy_mod, "evaluate", _deny)
    _stub_audit(monkeypatch)
    name, calls = _register_fake_tool(monkeypatch)
    from mcp.pipeline import run

    first = await run(name, {"x": "z"}, _ctx(user, db_session, idempotency_key="k3"))
    assert first["ok"] is False
    assert first["status"] == "denied"

    second = await run(name, {"x": "z"}, _ctx(user, db_session, idempotency_key="k3"))
    assert second["ok"] is False
    assert second["replayed"] is True

    # Adapter never invoked because policy denied.
    assert calls == []


async def test_idempotent_row_persisted_with_correct_status(db_session, monkeypatch):
    user = await _make_user(db_session)
    _stub_policy_authorize(monkeypatch)
    _stub_audit(monkeypatch)
    name, _ = _register_fake_tool(monkeypatch)
    from mcp.pipeline import run
    from models import IdempotentExecution

    await run(name, {"x": "alpha"}, _ctx(user, db_session, idempotency_key="k4"))

    row = (await db_session.execute(
        select(IdempotentExecution).where(
            IdempotentExecution.user_id == user.id,
            IdempotentExecution.idempotency_key == "k4",
        )
    )).scalar_one()
    assert row.status == "succeeded"
    assert row.tool_name == name
    assert row.completed_at is not None
    # The internal _provider_ref / _cost_usd markers should be stripped
    # before storage so a replay matches what the MCP client originally saw.
    assert "_provider_ref" not in (row.result_json or {}).get("result", {})


async def test_resuming_marker_only_trusted_when_set_server_side():
    """The marker is read off the CallContext via attribute access. A caller
    cannot set it through CallContext's constructor — it is not a field —
    and the JSON-RPC dispatcher strips ``resuming_from_escalation`` from
    ``_meta`` before constructing the context. Verify the helper rejects
    obviously-wrong shapes."""
    from idempotency import is_resuming_trusted, mark_resuming, clear_resuming

    class Fake:
        pass

    f = Fake()
    assert is_resuming_trusted(f) is None

    mark_resuming(f, "esc-123")
    assert is_resuming_trusted(f) == "esc-123"

    clear_resuming(f)
    assert is_resuming_trusted(f) is None

    # Oversized markers refused (defense in depth even though the marker is
    # set server-side).
    object.__setattr__(f, "resuming_from_escalation", "x" * 200)
    assert is_resuming_trusted(f) is None
