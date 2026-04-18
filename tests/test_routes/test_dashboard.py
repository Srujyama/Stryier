"""Tests for /api/dashboard.

Covers the empty-state case (CLAUDE.md mandatory check #2), a single-row
happy path, a many-row pagination-ish case, and the 401 path without auth.
Dashboard is a single endpoint so 'pagination' here means confirming the
``recent_runs`` limit of 8 holds as more rows land.
"""
from __future__ import annotations

import pytest
from datetime import datetime, timezone


# ── Empty state ──────────────────────────────────────────────────────
def test_dashboard_empty_user(client):
    """New user, zero workflows, zero runs — must not 500 on SUM(None)."""
    r = client.get("/api/dashboard")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["total_workflows"] == 0
    assert body["active_workflows"] == 0
    assert body["total_runs"] == 0
    assert body["runs_today"] == 0
    assert body["pending_approvals"] == 0
    assert body["total_spend_this_month"] == 0.0
    # Account-scope budget is auto-created with amount=0 so these stay finite
    assert body["budget_remaining"] == body.get("budget_remaining")  # not NaN
    assert body["recent_runs"] == []
    assert body["pending_approval_items"] == []


# ── Happy path with one workflow + run ───────────────────────────────
def test_dashboard_single_workflow_run(client, test_workflow, test_run):
    r = client.get("/api/dashboard")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["total_workflows"] == 1
    assert body["active_workflows"] == 1  # fixture sets is_active=True
    assert body["total_runs"] == 1
    assert len(body["recent_runs"]) == 1
    assert body["recent_runs"][0]["id"] == test_run.id


# ── Many runs: verify recent_runs limit of 8 ─────────────────────────
async def test_dashboard_many_runs_limits_recent(
    client, async_session, test_workflow,
):
    from models import WorkflowRun

    for i in range(15):
        async_session.add(
            WorkflowRun(
                id=f"run-{i}",
                workflow_id=test_workflow.id,
                status="completed",
                input_data={},
                output_data={},
                total_cost=0.0,
                triggered_by="manual",
            )
        )
    await async_session.commit()

    r = client.get("/api/dashboard")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["total_runs"] == 15
    assert len(body["recent_runs"]) == 8  # hardcoded in routes_dashboard.py:57


# ── Auth: no user ────────────────────────────────────────────────────
def test_dashboard_requires_auth(anon_client):
    r = anon_client.get("/api/dashboard")
    assert r.status_code in (401, 403)


# ── Cross-tenant isolation ───────────────────────────────────────────
async def test_dashboard_ignores_other_users(
    client, async_session, other_user,
):
    """Workflows owned by a different user must not show up in the stats."""
    from models import Workflow

    async_session.add(
        Workflow(
            id="other-wf",
            user_id=other_user.id,
            name="Other's",
            is_active=True,
            status="published",
        )
    )
    await async_session.commit()

    r = client.get("/api/dashboard")
    assert r.status_code == 200
    assert r.json()["total_workflows"] == 0
