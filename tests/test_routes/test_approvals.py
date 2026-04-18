"""Tests for /api/approvals.

Endpoints: list pending, list all (with status filter), overdue, stats,
bulk-decide, decide (single). Covers the empty-state case, happy paths,
permission denials, invalid input, and pagination.
"""
from __future__ import annotations

import pytest
from datetime import datetime, timezone, timedelta


@pytest.fixture
async def pending_approval(async_session, test_run):
    from models import Approval

    a = Approval(
        id="ap-1",
        run_id=test_run.id,
        node_id="n1",
        node_label="Send email",
        reason="human_in_loop",
        context_data={},
        status="pending",
    )
    async_session.add(a)
    await async_session.commit()
    await async_session.refresh(a)
    return a


# ── Empty state ──────────────────────────────────────────────────────
def test_list_pending_empty(client):
    r = client.get("/api/approvals")
    assert r.status_code == 200
    body = r.json()
    assert body == {"items": [], "total": 0}


def test_list_all_empty(client):
    r = client.get("/api/approvals/all")
    assert r.status_code == 200
    assert r.json() == {"items": [], "total": 0}


def test_stats_empty(client):
    """Stats must not crash on a DB with zero approvals."""
    r = client.get("/api/approvals/stats")
    assert r.status_code == 200
    body = r.json()
    assert body["total_pending"] == 0
    assert body["total_decided"] == 0
    assert body["approval_rate_percent"] == 0.0
    assert body["overdue_count"] == 0


def test_overdue_empty(client):
    r = client.get("/api/approvals/overdue")
    assert r.status_code == 200
    assert r.json()["count"] == 0


# ── Happy paths ──────────────────────────────────────────────────────
async def test_list_pending_returns_item(client, pending_approval):
    r = client.get("/api/approvals")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1
    assert body["items"][0]["id"] == pending_approval.id


async def test_list_all_status_filter(client, pending_approval):
    r = client.get("/api/approvals/all?status=pending")
    assert r.status_code == 200
    assert r.json()["total"] == 1

    r = client.get("/api/approvals/all?status=approved")
    assert r.status_code == 200
    assert r.json()["total"] == 0


async def test_decide_approval_happy(client, pending_approval):
    r = client.post(
        f"/api/approvals/{pending_approval.id}",
        json={"action": "approve", "notes": "looks good"},
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["status"] == "approved"
    assert body["decided_by"] == "test@example.com"


async def test_decide_reject_requires_reason(client, pending_approval):
    r = client.post(
        f"/api/approvals/{pending_approval.id}",
        json={"action": "reject"},
    )
    assert r.status_code == 400


async def test_decide_idempotence(client, pending_approval):
    r1 = client.post(
        f"/api/approvals/{pending_approval.id}",
        json={"action": "approve"},
    )
    assert r1.status_code == 200
    r2 = client.post(
        f"/api/approvals/{pending_approval.id}",
        json={"action": "approve"},
    )
    assert r2.status_code == 400
    assert "already" in r2.json()["detail"].lower()


# ── Permission / isolation ───────────────────────────────────────────
async def test_decide_other_users_approval_404(
    client, async_session, other_user,
):
    """Can't decide on an approval owned by someone else."""
    from models import Workflow, WorkflowRun, Approval

    wf = Workflow(id="other-wf", user_id=other_user.id, name="x", status="draft")
    run = WorkflowRun(id="other-run", workflow_id="other-wf", status="paused_hitl")
    approval = Approval(
        id="other-ap",
        run_id="other-run",
        node_id="n1",
        reason="human_in_loop",
        status="pending",
    )
    async_session.add_all([wf, run, approval])
    await async_session.commit()

    r = client.post(
        "/api/approvals/other-ap",
        json={"action": "approve"},
    )
    assert r.status_code == 404


def test_requires_auth(anon_client):
    r = anon_client.get("/api/approvals")
    assert r.status_code in (401, 403)


# ── Invalid input ────────────────────────────────────────────────────
def test_invalid_status_filter(client):
    r = client.get("/api/approvals/all?status=bogus")
    assert r.status_code == 400


def test_invalid_action_pydantic(client):
    # Empty ids list -> pydantic validation fails (min_length=1)
    r = client.post(
        "/api/approvals/bulk-decide",
        json={"ids": [], "action": "approve"},
    )
    assert r.status_code == 422


def test_bulk_reject_requires_reason(client):
    r = client.post(
        "/api/approvals/bulk-decide",
        json={"ids": ["anything"], "action": "reject"},
    )
    assert r.status_code == 400


# ── Pagination ───────────────────────────────────────────────────────
async def test_list_pagination(client, async_session, test_run):
    from models import Approval

    for i in range(15):
        async_session.add(
            Approval(
                id=f"ap-{i}",
                run_id=test_run.id,
                node_id=f"n{i}",
                node_label=f"step {i}",
                reason="human_in_loop",
                status="pending",
            )
        )
    await async_session.commit()

    r = client.get("/api/approvals?limit=5&offset=0")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 15
    assert len(body["items"]) == 5

    r = client.get("/api/approvals?limit=5&offset=10")
    assert len(r.json()["items"]) == 5


# ── Overdue ──────────────────────────────────────────────────────────
async def test_overdue_detects_old_pending(
    client, async_session, test_run,
):
    from models import Approval

    old = Approval(
        id="old-ap",
        run_id=test_run.id,
        node_id="n1",
        reason="human_in_loop",
        status="pending",
        created_at=datetime.now(timezone.utc) - timedelta(hours=6),
    )
    async_session.add(old)
    await async_session.commit()

    r = client.get("/api/approvals/overdue?timeout_hours=4")
    assert r.status_code == 200
    body = r.json()
    assert body["count"] == 1
    assert body["overdue"][0]["id"] == "old-ap"
