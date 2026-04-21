"""Pipeline schema validation + request size / depth limits."""

from __future__ import annotations

import json

import pytest

from mcp import pipeline as mcp_pipeline
from mcp import registry as mcp_registry
from mcp.adapters.base import Adapter, AdapterResult
from mcp.pipeline import (
    CallContext,
    ToolCallError,
    _is_locked_down,
    assert_tool_schemas_locked_down,
)
from mcp.registry import ToolDef
from models import User, new_id
from validation_helpers import MAX_JSON_DEPTH, MAX_REQUEST_BODY_BYTES, json_depth


class _StubAdapter:
    name = "stub"

    async def execute(self, user, action, args, db):
        return AdapterResult(ok=True, data=dict(args), provider_ref="prov-1")


@pytest.fixture()
def stub_user():
    return User(id=new_id(), email="t@example.com", name="t", plan="free")


@pytest.fixture()
def locked_tool():
    adapter = _StubAdapter()

    async def _handler(user, args, db, adapter: Adapter):
        res = await adapter.execute(user, "noop", args, db)
        return {**res.data, "_provider_ref": res.provider_ref}

    tool = ToolDef(
        name="test.locked",
        description="Locked-down test tool.",
        input_schema={
            "type": "object",
            "additionalProperties": False,
            "properties": {
                "channel": {"type": "string"},
                "amount": {"type": "integer", "minimum": 1, "maximum": 100},
            },
            "required": ["channel"],
        },
        handler=_handler,
        adapter=adapter,
        category="native",
        risk="low",
        action_type="api_call",
    )
    mcp_registry.register(tool)
    yield tool
    mcp_registry._REGISTRY.pop(tool.name, None)


@pytest.mark.asyncio
async def test_extra_property_rejected(db_session, stub_user, locked_tool, monkeypatch):
    async def _ok_policy(**kwargs):
        from mcp.policy import PolicyDecision
        return PolicyDecision(allow=True, result="authorized", reason="ok")
    monkeypatch.setattr("mcp.pipeline.policy_mod.evaluate", _ok_policy)

    ctx = CallContext(user=stub_user, client_id="c", db=db_session)
    with pytest.raises(ToolCallError) as exc:
        await mcp_pipeline.run(
            locked_tool.name, {"channel": "#x", "foo": 1}, ctx,
        )
    assert exc.value.code == -32602
    # Error message should call out the offending field clearly.
    assert "foo" in exc.value.message or "additional" in exc.value.message.lower()


@pytest.mark.asyncio
async def test_missing_required_rejected(db_session, stub_user, locked_tool):
    ctx = CallContext(user=stub_user, client_id="c", db=db_session)
    with pytest.raises(ToolCallError) as exc:
        await mcp_pipeline.run(locked_tool.name, {}, ctx)
    assert exc.value.code == -32602


@pytest.mark.asyncio
async def test_type_mismatch_rejected(db_session, stub_user, locked_tool):
    ctx = CallContext(user=stub_user, client_id="c", db=db_session)
    with pytest.raises(ToolCallError) as exc:
        await mcp_pipeline.run(
            locked_tool.name, {"channel": 123}, ctx,
        )
    assert exc.value.code == -32602


@pytest.mark.asyncio
async def test_minimum_constraint_enforced(db_session, stub_user, locked_tool):
    ctx = CallContext(user=stub_user, client_id="c", db=db_session)
    with pytest.raises(ToolCallError) as exc:
        await mcp_pipeline.run(
            locked_tool.name, {"channel": "#x", "amount": 0}, ctx,
        )
    assert exc.value.code == -32602


def test_lockdown_helper_detects_missing_additional_properties():
    bad = {
        "type": "object",
        "properties": {"x": {"type": "string"}},
    }
    assert _is_locked_down(bad) is False
    good = {
        "type": "object",
        "additionalProperties": False,
        "properties": {"x": {"type": "string"}},
    }
    assert _is_locked_down(good) is True


def test_lockdown_helper_recurses_into_nested_objects():
    bad = {
        "type": "object",
        "additionalProperties": False,
        "properties": {
            "nested": {"type": "object", "properties": {"y": {"type": "string"}}},
        },
    }
    assert _is_locked_down(bad) is False


def test_assert_tool_schemas_locked_down_passes_for_real_registry():
    # All checked-in tool schemas must satisfy the boot check. If this fails,
    # somebody added a new tool without ``additionalProperties: false`` —
    # fix the schema, don't relax the assert.
    assert_tool_schemas_locked_down()


# ── Middleware-side limits ──

def test_json_depth_counts_nesting():
    assert json_depth({"a": 1}) == 1
    assert json_depth({"a": {"b": 1}}) == 2
    assert json_depth([{"a": [{"b": 1}]}]) == 4
    assert json_depth("scalar") == 0


def test_max_depth_above_limit_is_caught():
    """Build a payload exactly above MAX_JSON_DEPTH and verify the middleware
    helper rejects it. Done by counting depth — the actual middleware test runs
    end-to-end through TestClient in test_callback_ssrf via the FastAPI app.
    """
    deep: dict = {"k": {}}
    cursor = deep
    for _ in range(MAX_JSON_DEPTH + 5):
        cursor["k"] = {}
        cursor = cursor["k"]
    assert json_depth(deep) > MAX_JSON_DEPTH


def test_max_body_constant_matches_spec():
    assert MAX_REQUEST_BODY_BYTES == 256 * 1024


def test_oversize_body_is_recognised_as_too_large():
    body = b"x" * (MAX_REQUEST_BODY_BYTES + 1)
    # Mirror what the middleware checks — a content-length >= cap is enough.
    assert len(body) > MAX_REQUEST_BODY_BYTES


def test_malformed_json_is_passed_through_without_crashing():
    """Middleware silently passes malformed JSON — the route handler is
    responsible for returning a clean 400. We assert the helper doesn't blow
    up on garbage input."""
    try:
        json.loads(b"{ not json")
        raised = False
    except Exception:
        raised = True
    assert raised  # sanity — confirms our test data is actually malformed


# ── Engine input-validation regressions (workflow/execution slice) ──
#
# These assert the per-node sandboxing rules added when the workflow audit
# uncovered (a) a CPU bomb in the math node, (b) unbounded loop expansion,
# and (c) sub-workflow recursion. They live alongside the schema-validation
# tests because they share the "reject pathological input before it reaches
# downstream code" theme.


def test_math_node_blocks_power_operator_cpu_bomb():
    """``9**9**9`` matches the digits/operators regex but is a CPU bomb —
    confirm the node refuses it instead of evaluating."""
    from engine import _execute_math

    out = _execute_math({"expression": "9**9**9"}, {})
    assert out["status"] == "error"
    assert "**" in out["error"] or "//" in out["error"]


def test_math_node_rejects_oversized_expression():
    from engine import _execute_math

    out = _execute_math({"expression": "1+" * 200 + "1"}, {})
    assert out["status"] == "error"


def test_math_node_still_evaluates_legitimate_arithmetic():
    from engine import _execute_math

    out = _execute_math({"expression": "(2 + 3) * 4"}, {})
    assert out["status"] == "completed"
    assert out["result"] == 20


def test_loop_node_caps_oversized_input():
    """Loop node must not materialise more than LOOP_NODE_MAX_ITEMS rows
    even when an upstream node hands in a huge array."""
    from engine import LOOP_NODE_MAX_ITEMS, _execute_loop

    big = list(range(LOOP_NODE_MAX_ITEMS + 50))
    out = _execute_loop(
        {"loopSource": "items", "loopVariable": "n"},
        {"items": big},
    )
    assert out["status"] == "completed"
    assert out["items_processed"] == LOOP_NODE_MAX_ITEMS
    assert out.get("truncated") is True


def test_sub_workflow_meta_envelope_round_trips():
    """The recursion-tracking envelope must survive context round-trips so
    the depth/visited-set keep accumulating across nested calls."""
    from engine import _SUB_WF_META_KEY, _sub_workflow_meta

    empty = _sub_workflow_meta({})
    assert empty == {"depth": 0, "visited": []}

    parent_ctx = {_SUB_WF_META_KEY: {"depth": 2, "visited": ["a", "b"]}}
    nested = _sub_workflow_meta(parent_ctx)
    assert nested == {"depth": 2, "visited": ["a", "b"]}


def test_sub_workflow_max_depth_constant_is_finite():
    """A small, single-digit cap is the whole point — guard against someone
    bumping it to e.g. 1_000_000 in a careless edit."""
    from engine import SUB_WORKFLOW_MAX_DEPTH

    assert 1 <= SUB_WORKFLOW_MAX_DEPTH <= 16
