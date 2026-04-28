"""S1 — per-user tool grant tests.

Covers:

* No grant row → default ``allow`` mode.
* ``deny`` hides the tool from ``tools/list`` and causes ``tools/call`` to
  reject without touching the pipeline.
* ``require_approval`` flags the tool in ``tools/list`` and forces
  ``tools/call`` down the ``action_required`` path, again without calling
  the adapter.

The tests drive ``_dispatch`` directly with a stubbed registry tool so no
real adapter runs and no HTTP traffic leaves the process.
"""

from __future__ import annotations

import pytest
from sqlalchemy import select

import tool_grants
from mcp import registry as mcp_registry
from mcp.adapters.base import Adapter, AdapterResult
from mcp.registry import ToolDef
from mcp_server import _dispatch, _tool_definitions_for_user
from models import AuditLog, PlatformConnection, User, new_id


class _StubAdapter:
    name = "stub"

    def __init__(self):
        self.call_count = 0

    async def execute(self, user, action, args, db):
        self.call_count += 1
        return AdapterResult(ok=True, data={"echo": args.get("text")}, provider_ref="prov")


@pytest.fixture()
def stub_tool():
    adapter = _StubAdapter()

    async def _handler(user, args, db, a: Adapter) -> dict:
        res = await a.execute(user, "noop", args, db)
        return {**res.data, "_provider_ref": res.provider_ref}

    tool = ToolDef(
        name="test_grant_echo",
        description="Echo used by grant tests.",
        input_schema={"type": "object", "properties": {"text": {"type": "string"}}, "required": ["text"]},
        handler=_handler,
        adapter=adapter,
        category="native",
        risk="low",
        action_type="api_call",
    )
    mcp_registry.register(tool)
    yield tool, adapter
    mcp_registry._REGISTRY.pop(tool.name, None)


async def _seed_user(db) -> User:
    user = User(
        id=new_id(),
        email=f"u-{new_id()[:8]}@example.com",
        hashed_password="x",
        name="Tester",
        plan="enterprise",
    )
    db.add(user)
    # MCP dispatcher stashes a client id on the user at auth time; since we
    # bypass _resolve_bearer in these tests we set it directly.
    db.add(PlatformConnection(
        id=new_id(), user_id=user.id, platform="claude", status="connected",
        webhook_secret=None, config={},
    ))
    await db.commit()
    await db.refresh(user)
    object.__setattr__(user, "_mcp_client_id", user.id)
    return user


@pytest.mark.asyncio
async def test_default_mode_is_allow(db_session, stub_tool):
    tool, _ = stub_tool
    user = await _seed_user(db_session)

    assert await tool_grants.get_grant_mode(db_session, user.id, tool.name) == "allow"
    defs = await _tool_definitions_for_user(user, db_session)
    assert any(d["name"] == tool.name for d in defs)


@pytest.mark.asyncio
async def test_deny_hides_tool_from_list(db_session, stub_tool):
    tool, _ = stub_tool
    user = await _seed_user(db_session)

    await tool_grants.set_grant(db_session, user.id, tool.name, "deny", granted_by=user.id)
    await db_session.commit()

    defs = await _tool_definitions_for_user(user, db_session)
    assert not any(d["name"] == tool.name for d in defs)


@pytest.mark.asyncio
async def test_deny_blocks_tools_call(db_session, stub_tool):
    tool, adapter = stub_tool
    user = await _seed_user(db_session)

    await tool_grants.set_grant(db_session, user.id, tool.name, "deny", granted_by=user.id)
    await db_session.commit()

    req = {
        "jsonrpc": "2.0",
        "id": 1,
        "method": "tools/call",
        "params": {"name": tool.name, "arguments": {"text": "hi"}},
    }
    resp = await _dispatch(req, user, db_session)

    # Must be a JSON-RPC error, and the adapter MUST NOT have been called.
    assert "error" in resp
    assert "denied" in resp["error"]["message"].lower()
    assert adapter.call_count == 0


@pytest.mark.asyncio
async def test_require_approval_flags_tools_list(db_session, stub_tool):
    tool, _ = stub_tool
    user = await _seed_user(db_session)

    await tool_grants.set_grant(db_session, user.id, tool.name, "require_approval", granted_by=user.id)
    await db_session.commit()

    defs = await _tool_definitions_for_user(user, db_session)
    match = next((d for d in defs if d["name"] == tool.name), None)
    assert match is not None
    assert match["_stryda"]["requires_approval"] is True


@pytest.mark.asyncio
async def test_require_approval_forces_action_required(db_session, stub_tool):
    """A grant-driven require_approval must short-circuit to
    ``action_required`` before the pipeline touches the adapter. Full
    escalation-row plumbing lives in S3 — S1 guarantees the adapter does
    not fire."""
    tool, adapter = stub_tool
    user = await _seed_user(db_session)

    await tool_grants.set_grant(db_session, user.id, tool.name, "require_approval", granted_by=user.id)
    await db_session.commit()

    req = {
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/call",
        "params": {"name": tool.name, "arguments": {"text": "hi"}},
    }
    resp = await _dispatch(req, user, db_session)

    assert "result" in resp
    assert resp["result"]["structuredContent"]["status"] == "action_required"
    assert adapter.call_count == 0


@pytest.mark.asyncio
async def test_deleting_grant_reverts_to_default(db_session, stub_tool):
    tool, _ = stub_tool
    user = await _seed_user(db_session)

    await tool_grants.set_grant(db_session, user.id, tool.name, "deny", granted_by=user.id)
    await db_session.commit()
    assert await tool_grants.get_grant_mode(db_session, user.id, tool.name) == "deny"

    removed = await tool_grants.delete_grant(db_session, user.id, tool.name)
    await db_session.commit()
    assert removed is True
    assert await tool_grants.get_grant_mode(db_session, user.id, tool.name) == "allow"


@pytest.mark.asyncio
async def test_set_grant_rejects_unknown_mode(db_session, stub_tool):
    tool, _ = stub_tool
    user = await _seed_user(db_session)

    with pytest.raises(ValueError):
        await tool_grants.set_grant(db_session, user.id, tool.name, "unknown-mode")  # type: ignore[arg-type]


@pytest.mark.asyncio
async def test_bulk_get_grant_modes_covers_missing_tools(db_session, stub_tool):
    tool, _ = stub_tool
    user = await _seed_user(db_session)
    await tool_grants.set_grant(db_session, user.id, tool.name, "require_approval", granted_by=user.id)
    await db_session.commit()

    modes = await tool_grants.get_grant_modes(db_session, user.id, [tool.name, "other.tool"])
    assert modes[tool.name] == "require_approval"
    # A tool with no grant row falls through to the "allow" default.
    assert modes["other.tool"] == "allow"


@pytest.mark.asyncio
async def test_deny_short_circuit_writes_audit_row(db_session, stub_tool):
    """Session 3 regression: a grant-denied tools/call must leave an audit
    trail. Before the fix the dispatcher early-returned with ``-32000`` and
    wrote nothing, so deny decisions were invisible to compliance review.

    Covers:
    * tool-invoke audit row lands in ``audit_logs`` with ``decision=denied``
    * JSON-RPC error uses ``-32601`` (method not found), not ``-32000``
      (generic server error)
    * Adapter is never called
    """
    tool, adapter = stub_tool
    user = await _seed_user(db_session)

    await tool_grants.set_grant(db_session, user.id, tool.name, "deny", granted_by=user.id)
    await db_session.commit()

    req = {
        "jsonrpc": "2.0",
        "id": 42,
        "method": "tools/call",
        "params": {"name": tool.name, "arguments": {"text": "hi"}},
    }
    resp = await _dispatch(req, user, db_session)

    # Error code is -32601 (method not found) — matches the fact that deny
    # also hides the tool from tools/list, so callers should see a single
    # coherent "this tool does not exist for you" shape on both surfaces.
    assert "error" in resp, resp
    assert resp["error"]["code"] == -32601, (
        f"Expected -32601 (method not found), got {resp['error']['code']}"
    )

    # Adapter must never have run — denial lives entirely in the dispatcher.
    assert adapter.call_count == 0

    # Audit row for this exact (user, tool, decision=denied) MUST exist.
    rows = (await db_session.execute(
        select(AuditLog).where(AuditLog.user_id == user.id)
    )).scalars().all()
    matching = [
        r for r in rows
        if r.resource_type == "mcp_tool"
        and r.resource_id == tool.name
        and r.action == "mcp_tool_call:denied"
    ]
    assert len(matching) == 1, (
        f"Expected exactly one mcp_tool_call:denied audit row for {tool.name!r}, "
        f"got {len(matching)}. All rows: {[(r.action, r.resource_id) for r in rows]}"
    )
    row = matching[0]
    assert row.details.get("decision") == "denied"
    assert row.details.get("outcome") == "error"
    assert row.details.get("gate") == "user_tool_grant"
    assert row.details.get("error") == "user_tool_grant=deny"


@pytest.mark.asyncio
async def test_require_approval_short_circuit_writes_audit_row(db_session, stub_tool):
    """Companion to the deny-audit test: the dispatcher's
    require_approval short-circuit must also record an audit row so
    compliance can see *every* tool-invoke attempt, approved or not."""
    tool, adapter = stub_tool
    user = await _seed_user(db_session)

    await tool_grants.set_grant(
        db_session, user.id, tool.name, "require_approval", granted_by=user.id
    )
    await db_session.commit()

    req = {
        "jsonrpc": "2.0",
        "id": 43,
        "method": "tools/call",
        "params": {"name": tool.name, "arguments": {"text": "hi"}},
    }
    resp = await _dispatch(req, user, db_session)

    assert "result" in resp, resp
    assert resp["result"]["structuredContent"]["status"] == "action_required"
    assert adapter.call_count == 0

    rows = (await db_session.execute(
        select(AuditLog).where(AuditLog.user_id == user.id)
    )).scalars().all()
    matching = [
        r for r in rows
        if r.resource_type == "mcp_tool"
        and r.resource_id == tool.name
        and r.action == "mcp_tool_call:escalated"
    ]
    assert len(matching) == 1, (
        f"Expected exactly one mcp_tool_call:escalated audit row, "
        f"got {len(matching)}."
    )
    assert matching[0].details.get("gate") == "user_tool_grant"
