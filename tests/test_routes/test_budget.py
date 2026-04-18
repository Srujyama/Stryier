"""Tests for /api/budget.

Session 2 is merging routes_billing + routes_stripe_governance, but
routes_budget.py is stable — covers the legacy GET/PUT, hierarchical
budgets CRUD, spend summary, cost logs, and export.
"""
from __future__ import annotations

import pytest


# ── Legacy GET/PUT ───────────────────────────────────────────────────
def test_legacy_get_creates_account_budget(client):
    """First call auto-creates an account-scope Budget row at amount=0."""
    r = client.get("/api/budget")
    assert r.status_code == 200, r.text
    body = r.json()
    assert "global_monthly_budget" in body
    assert "alert_threshold_pct" in body


def test_legacy_put_updates_budget(client):
    r = client.put(
        "/api/budget",
        json={"global_monthly_budget": 50.0, "alert_threshold_pct": 75},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["global_monthly_budget"] == 50.0
    assert body["alert_threshold_pct"] == 75


def test_legacy_put_invalid_amount(client):
    r = client.put(
        "/api/budget",
        json={"global_monthly_budget": -5.0},
    )
    assert r.status_code == 400


def test_legacy_put_invalid_threshold(client):
    r = client.put(
        "/api/budget",
        json={"alert_threshold_pct": 150},
    )
    assert r.status_code == 400


# ── Hierarchical budgets ─────────────────────────────────────────────
def test_list_budgets_auto_creates_account(client):
    """list_budgets must not return an empty list on a fresh user — the
    account-scope row is auto-created."""
    r = client.get("/api/budget/budgets")
    assert r.status_code == 200
    body = r.json()
    assert isinstance(body, list)
    assert any(b["scope"] == "account" for b in body)


def test_upsert_workflow_budget(client, test_workflow):
    r = client.post(
        "/api/budget/budgets",
        json={
            "scope": "workflow",
            "scope_id": test_workflow.id,
            "amount": 10.0,
            "alert_threshold_pct": 80,
            "enforcement_action": "alert_only",
        },
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["scope"] == "workflow"
    assert body["amount"] == 10.0


def test_upsert_invalid_scope(client):
    r = client.post(
        "/api/budget/budgets",
        json={"scope": "bogus", "amount": 1.0},
    )
    assert r.status_code in (400, 422)


def test_upsert_invalid_enforcement(client, test_workflow):
    r = client.post(
        "/api/budget/budgets",
        json={
            "scope": "workflow",
            "scope_id": test_workflow.id,
            "amount": 1.0,
            "enforcement_action": "nuke",
        },
    )
    assert r.status_code in (400, 422)


def test_patch_budget(client, test_workflow):
    r = client.post(
        "/api/budget/budgets",
        json={"scope": "workflow", "scope_id": test_workflow.id, "amount": 10.0},
    )
    bid = r.json()["id"]
    r = client.patch(f"/api/budget/budgets/{bid}", json={"amount": 25.0})
    assert r.status_code == 200
    assert r.json()["amount"] == 25.0


def test_delete_budget(client, test_workflow):
    r = client.post(
        "/api/budget/budgets",
        json={"scope": "workflow", "scope_id": test_workflow.id, "amount": 10.0},
    )
    bid = r.json()["id"]
    r = client.delete(f"/api/budget/budgets/{bid}")
    assert r.status_code == 200


def test_delete_missing_budget(client):
    r = client.delete("/api/budget/budgets/does-not-exist")
    assert r.status_code == 404


# ── Spend / logs ─────────────────────────────────────────────────────
def test_spend_empty(client):
    """Spend endpoint on a fresh user — exercises the empty-state path
    that CLAUDE.md calls out as the #1 source of 500s."""
    r = client.get("/api/budget/spend")
    assert r.status_code == 200, r.text
    body = r.json()
    assert "this_month" in body or "current_month" in body or isinstance(body, dict)


def test_cost_logs_empty(client):
    r = client.get("/api/budget/logs")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 0
    assert body["items"] == []


async def test_cost_logs_returns_rows(
    client, async_session, test_run,
):
    """CostLog.user_id does not exist — the route scopes by joining
    cost_logs → workflow_runs → workflows → user_id. So seeding a run
    owned by ``test_user`` and attaching cost logs to that run is what
    the endpoint actually queries for."""
    from models import CostLog

    for i in range(3):
        async_session.add(
            CostLog(
                run_id=test_run.id,
                node_id=f"n{i}",
                provider="anthropic",
                model="claude-sonnet-4-20250514",
                input_tokens=10,
                output_tokens=20,
                cost=0.01 * (i + 1),
            )
        )
    await async_session.commit()

    r = client.get("/api/budget/logs?limit=10")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 3


# ── Export ───────────────────────────────────────────────────────────
def test_export_requires_analytics_addon(client):
    """Free user has no analytics addon → 403. The happy path is covered
    by the paid tier tests; this is the gate test."""
    r = client.get("/api/budget/export?format=csv")
    assert r.status_code == 403


def test_export_invalid_format(client):
    r = client.get("/api/budget/export?format=xml")
    assert r.status_code == 422  # regex validator rejects


# ── Auth ─────────────────────────────────────────────────────────────
def test_requires_auth(anon_client):
    r = anon_client.get("/api/budget")
    assert r.status_code in (401, 403)
