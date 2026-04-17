"""Tests for Pydantic request models used by routes_agents.py and
routes_approvals.py. These guard against validation regressions — if someone
drops a Field(max_length=...) the test catches it before prod.
"""
import pytest
from pydantic import ValidationError

from routes_agents import (
    GenerateAgentRequest,
    CreateAgentRequest,
    DecideApprovalRequest,
    BulkDeleteAgentsRequest,
    UpdateAgentRequest,
    RunAgentRequest,
    UpdateGuardrailsRequest,
    UpdatePermissionsRequest,
    ToggleSandboxRequest,
    VALID_MODELS,
    VALID_TRIGGERS,
)
from routes_approvals import BulkDecideRequest


# ── GenerateAgentRequest ──────────────────────────────────────────────

class TestGenerateAgentRequest:
    def test_valid(self):
        m = GenerateAgentRequest(description="Build a research agent")
        assert m.description == "Build a research agent"

    def test_strips_whitespace(self):
        m = GenerateAgentRequest(description="  hello  ")
        assert m.description == "hello"

    def test_empty_raises(self):
        with pytest.raises(ValidationError):
            GenerateAgentRequest(description="")

    def test_whitespace_only_raises(self):
        with pytest.raises(ValidationError):
            GenerateAgentRequest(description="   ")

    def test_over_max_length_raises(self):
        with pytest.raises(ValidationError):
            GenerateAgentRequest(description="x" * 4001)

    def test_exactly_max_length_ok(self):
        GenerateAgentRequest(description="x" * 4000)


# ── CreateAgentRequest ────────────────────────────────────────────────

class TestCreateAgentRequest:
    def test_minimal_valid(self):
        m = CreateAgentRequest(name="test")
        assert m.name == "test"
        assert m.model == "claude-sonnet-4-20250514"
        assert m.trigger_type == "manual"
        assert m.max_actions_per_run == 10

    def test_defaults_are_applied(self):
        m = CreateAgentRequest(name="test")
        assert m.allowed_integrations == []
        assert m.allowed_actions == []
        assert m.require_approval is False

    def test_empty_name_raises(self):
        with pytest.raises(ValidationError):
            CreateAgentRequest(name="")

    def test_name_over_max_raises(self):
        with pytest.raises(ValidationError):
            CreateAgentRequest(name="x" * 201)

    def test_invalid_model_raises(self):
        with pytest.raises(ValidationError) as exc:
            CreateAgentRequest(name="test", model="gpt-5-turbo-pro-max")
        assert "Invalid model" in str(exc.value)

    def test_all_valid_models_accepted(self):
        for model in VALID_MODELS:
            m = CreateAgentRequest(name="test", model=model)
            assert m.model == model

    def test_invalid_trigger_raises(self):
        with pytest.raises(ValidationError):
            CreateAgentRequest(name="test", trigger_type="magic")

    def test_all_valid_triggers_accepted(self):
        for trig in VALID_TRIGGERS:
            m = CreateAgentRequest(name="test", trigger_type=trig)
            assert m.trigger_type == trig

    def test_max_actions_over_bound_raises(self):
        with pytest.raises(ValidationError):
            CreateAgentRequest(name="test", max_actions_per_run=1001)

    def test_max_actions_under_bound_raises(self):
        with pytest.raises(ValidationError):
            CreateAgentRequest(name="test", max_actions_per_run=0)

    def test_max_cost_negative_raises(self):
        with pytest.raises(ValidationError):
            CreateAgentRequest(name="test", max_cost_per_run=-0.01)

    def test_max_cost_over_bound_raises(self):
        with pytest.raises(ValidationError):
            CreateAgentRequest(name="test", max_cost_per_run=1000.01)

    def test_goal_over_length_raises(self):
        with pytest.raises(ValidationError):
            CreateAgentRequest(name="test", goal="x" * 5001)

    def test_instructions_over_length_raises(self):
        with pytest.raises(ValidationError):
            CreateAgentRequest(name="test", instructions="x" * 50001)

    def test_integrations_over_length_raises(self):
        with pytest.raises(ValidationError):
            CreateAgentRequest(name="test", allowed_integrations=[f"i{i}" for i in range(101)])

    def test_name_stripped(self):
        m = CreateAgentRequest(name="  padded  ")
        assert m.name == "padded"


# ── DecideApprovalRequest ─────────────────────────────────────────────

class TestDecideApprovalRequest:
    def test_approve_valid(self):
        m = DecideApprovalRequest(action="approve")
        assert m.action == "approve"

    def test_reject_valid(self):
        m = DecideApprovalRequest(action="reject")
        assert m.action == "reject"

    def test_invalid_action_raises(self):
        for bad in ["accept", "REJECT", "yes", "", "delete"]:
            with pytest.raises(ValidationError):
                DecideApprovalRequest(action=bad)


# ── BulkDeleteAgentsRequest ───────────────────────────────────────────

class TestBulkDeleteAgentsRequest:
    def test_valid(self):
        m = BulkDeleteAgentsRequest(agent_ids=["a", "b", "c"])
        assert len(m.agent_ids) == 3

    def test_empty_raises(self):
        with pytest.raises(ValidationError):
            BulkDeleteAgentsRequest(agent_ids=[])

    def test_over_max_raises(self):
        with pytest.raises(ValidationError):
            BulkDeleteAgentsRequest(agent_ids=[f"id{i}" for i in range(101)])

    def test_exactly_max_ok(self):
        m = BulkDeleteAgentsRequest(agent_ids=[f"id{i}" for i in range(100)])
        assert len(m.agent_ids) == 100


# ── UpdateAgentRequest ────────────────────────────────────────────────

class TestUpdateAgentRequest:
    def test_empty_is_valid(self):
        """Partial-update: zero fields is a no-op but still valid."""
        m = UpdateAgentRequest()
        assert m.model_dump(exclude_unset=True) == {}

    def test_single_field(self):
        m = UpdateAgentRequest(name="new-name")
        dumped = m.model_dump(exclude_unset=True)
        assert dumped == {"name": "new-name"}

    def test_explicit_null_is_preserved(self):
        """Setting a field to None explicitly should appear in exclude_unset dump."""
        m = UpdateAgentRequest(guardrails_config=None)
        # Was explicitly set, so it's in the dump even though value is None.
        assert "guardrails_config" in m.model_dump(exclude_unset=True)

    def test_name_empty_raises(self):
        with pytest.raises(ValidationError):
            UpdateAgentRequest(name="")

    def test_invalid_model_raises(self):
        with pytest.raises(ValidationError):
            UpdateAgentRequest(model="fictional-model")

    def test_max_actions_bound_enforced(self):
        with pytest.raises(ValidationError):
            UpdateAgentRequest(max_actions_per_run=0)
        with pytest.raises(ValidationError):
            UpdateAgentRequest(max_actions_per_run=1001)


# ── RunAgentRequest ───────────────────────────────────────────────────

class TestRunAgentRequest:
    def test_defaults_to_empty_dict(self):
        m = RunAgentRequest()
        assert m.input_data == {}

    def test_accepts_arbitrary_json(self):
        m = RunAgentRequest(input_data={"k": 1, "nested": {"x": [1, 2, 3]}})
        assert m.input_data["nested"]["x"] == [1, 2, 3]


# ── Guardrails / Permissions / Sandbox ────────────────────────────────

class TestUpdateGuardrailsRequest:
    def test_default_none(self):
        m = UpdateGuardrailsRequest()
        assert m.guardrails_config is None

    def test_accepts_dict(self):
        m = UpdateGuardrailsRequest(guardrails_config={"pii": True})
        assert m.guardrails_config == {"pii": True}


class TestUpdatePermissionsRequest:
    def test_scopes_over_max_raises(self):
        with pytest.raises(ValidationError):
            UpdatePermissionsRequest(permission_scopes=[f"s{i}" for i in range(201)])

    def test_dangerous_action_approval_flag(self):
        m = UpdatePermissionsRequest(dangerous_action_approval=True)
        assert m.dangerous_action_approval is True


class TestToggleSandboxRequest:
    def test_default_none(self):
        m = ToggleSandboxRequest()
        assert m.sandbox_mode is None

    def test_explicit_true(self):
        assert ToggleSandboxRequest(sandbox_mode=True).sandbox_mode is True

    def test_explicit_false(self):
        assert ToggleSandboxRequest(sandbox_mode=False).sandbox_mode is False


# ── BulkDecideRequest (routes_approvals.py) ───────────────────────────

class TestBulkDecideRequest:
    def test_approve_valid(self):
        m = BulkDecideRequest(ids=["a"], action="approve")
        assert m.action == "approve"
        assert m.reason is None

    def test_reject_with_reason_valid(self):
        m = BulkDecideRequest(ids=["a", "b"], action="reject", reason="bad stuff")
        assert m.reason == "bad stuff"

    def test_invalid_action_raises(self):
        with pytest.raises(ValidationError):
            BulkDecideRequest(ids=["a"], action="defer")

    def test_empty_ids_raises(self):
        with pytest.raises(ValidationError):
            BulkDecideRequest(ids=[], action="approve")

    def test_over_max_ids_raises(self):
        with pytest.raises(ValidationError):
            BulkDecideRequest(ids=[f"id{i}" for i in range(51)], action="approve")

    def test_reason_stripped(self):
        m = BulkDecideRequest(ids=["a"], action="reject", reason="  padded  ")
        assert m.reason == "padded"

    def test_reason_over_max_raises(self):
        with pytest.raises(ValidationError):
            BulkDecideRequest(ids=["a"], action="reject", reason="x" * 2001)
