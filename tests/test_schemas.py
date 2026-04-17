"""Tests for backend/schemas.py — the Pydantic models used across routes.

Catches accidental changes to field names, required-ness, or defaults that
would silently break the frontend contract.
"""
from datetime import datetime, timezone

import pytest
from pydantic import ValidationError

from schemas import (
    UserOut, ProfileUpdate, WorkflowCreate, WorkflowUpdate, RunWorkflowRequest,
    ApprovalDecision, BudgetIn, ApiKeyCreate, ProviderKeySet, WebhookCreate,
    MemoryCreate,
)


# ── UserOut ────────────────────────────────────────────────────────────

class TestUserOut:
    def test_minimal(self):
        u = UserOut(id="u1", email="a@b.co", name="A")
        assert u.plan == "free"
        assert u.has_ai_access is False
        assert u.avatar_url == ""

    def test_requires_id_email_name(self):
        for drop in ("id", "email", "name"):
            kwargs = {"id": "u", "email": "e@x.co", "name": "n"}
            del kwargs[drop]
            with pytest.raises(ValidationError):
                UserOut(**kwargs)


# ── ProfileUpdate ──────────────────────────────────────────────────────

class TestProfileUpdate:
    def test_all_optional(self):
        p = ProfileUpdate()
        assert p.name is None
        assert p.email is None

    def test_partial_update(self):
        p = ProfileUpdate(name="new")
        assert p.name == "new"
        assert "name" in p.model_dump(exclude_unset=True)
        assert "email" not in p.model_dump(exclude_unset=True)


# ── WorkflowCreate ────────────────────────────────────────────────────

class TestWorkflowCreate:
    def test_name_required(self):
        with pytest.raises(ValidationError):
            WorkflowCreate()

    def test_defaults(self):
        w = WorkflowCreate(name="My Workflow")
        assert w.description == ""
        assert w.canvas_data == {}
        assert w.budget_limit_per_run == 1.0
        assert w.daily_budget == 10.0
        assert w.monthly_budget == 50.0
        assert w.trigger_type == "manual"
        assert w.cron_expression == ""

    def test_custom_values_stick(self):
        w = WorkflowCreate(
            name="X",
            canvas_data={"nodes": [{"id": "1"}]},
            budget_limit_per_run=5.0,
            trigger_type="schedule",
            cron_expression="0 * * * *",
        )
        assert w.canvas_data == {"nodes": [{"id": "1"}]}
        assert w.trigger_type == "schedule"


# ── WorkflowUpdate (partial) ──────────────────────────────────────────

class TestWorkflowUpdate:
    def test_all_optional(self):
        u = WorkflowUpdate()
        assert u.model_dump(exclude_unset=True) == {}

    def test_is_active_toggle(self):
        u = WorkflowUpdate(is_active=False)
        assert u.model_dump(exclude_unset=True) == {"is_active": False}


# ── RunWorkflowRequest ─────────────────────────────────────────────────

class TestRunWorkflowRequest:
    def test_default_empty_input(self):
        r = RunWorkflowRequest()
        assert r.input_data == {}

    def test_accepts_nested_data(self):
        r = RunWorkflowRequest(input_data={"users": [{"id": 1}]})
        assert r.input_data["users"][0]["id"] == 1


# ── ApprovalDecision ──────────────────────────────────────────────────

class TestApprovalDecision:
    def test_action_required(self):
        with pytest.raises(ValidationError):
            ApprovalDecision()


# ── BudgetIn ──────────────────────────────────────────────────────────

class TestBudgetIn:
    def test_minimal_account_scope(self):
        b = BudgetIn(scope="account", amount=500.0)
        assert b.scope == "account"
        assert b.amount == 500.0
        assert b.alert_threshold_pct == 80  # default
        assert b.enforcement_action == "alert_only"  # default

    def test_requires_scope_and_amount(self):
        with pytest.raises(ValidationError):
            BudgetIn(amount=100.0)  # missing scope
        with pytest.raises(ValidationError):
            BudgetIn(scope="account")  # missing amount

    def test_workflow_scope_with_id(self):
        b = BudgetIn(scope="workflow", scope_id="wf-123", amount=50.0)
        assert b.scope_id == "wf-123"


# ── ApiKeyCreate ──────────────────────────────────────────────────────

class TestApiKeyCreate:
    def test_default_name(self):
        """Name has a default of 'Default', so no args is valid."""
        k = ApiKeyCreate()
        assert k.name == "Default"

    def test_custom_name(self):
        k = ApiKeyCreate(name="prod-key")
        assert k.name == "prod-key"


# ── ProviderKeySet ────────────────────────────────────────────────────

class TestProviderKeySet:
    def test_requires_provider_and_key(self):
        with pytest.raises(ValidationError):
            ProviderKeySet(provider="anthropic")
        with pytest.raises(ValidationError):
            ProviderKeySet(api_key="sk-x")


# ── WebhookCreate ─────────────────────────────────────────────────────

class TestWebhookCreate:
    def test_minimal(self):
        w = WebhookCreate(name="order-received")
        assert w.name == "order-received"


# ── MemoryCreate ──────────────────────────────────────────────────────

class TestMemoryCreate:
    def test_minimal(self):
        m = MemoryCreate(type="user", content="the user prefers dark mode")
        assert m.type == "user"


# ── Stability: field-name drift guards ────────────────────────────────
#
# These tests exist so renaming a field shows up as a test failure, not a
# silent frontend 500. The frontend hard-codes field names in firestoreApi.ts
# and backendApi.ts.

def test_workflowcreate_field_names_stable():
    assert set(WorkflowCreate.model_fields.keys()) == {
        "name", "description", "canvas_data",
        "budget_limit_per_run", "daily_budget", "monthly_budget",
        "trigger_type", "cron_expression",
    }


def test_runworkflowrequest_field_names_stable():
    assert set(RunWorkflowRequest.model_fields.keys()) == {"input_data"}
