"""Tests for /api/v1/* (public API, authenticated via x-api-key).

Uses the ``test_api_key`` fixture which seeds a hashed PlatformApiKey row;
tests send the raw value in the ``x-api-key`` header. Unlike the other
route suites we do NOT override ``get_current_user`` — ``get_api_user``
does its own auth via the DB.
"""
from __future__ import annotations

import pytest


# ── Auth ─────────────────────────────────────────────────────────────
def test_missing_api_key(anon_client):
    r = anon_client.get("/api/v1/workflows")
    assert r.status_code == 401
    assert "x-api-key" in r.json()["detail"].lower()


def test_invalid_api_key(anon_client):
    r = anon_client.get("/api/v1/workflows", headers={"x-api-key": "bogus"})
    assert r.status_code == 401


# ── Workflows ────────────────────────────────────────────────────────
async def test_list_workflows_empty(anon_client, test_api_key):
    raw, _ = test_api_key
    r = anon_client.get("/api/v1/workflows", headers={"x-api-key": raw})
    assert r.status_code == 200, r.text
    assert r.json() == {"workflows": [], "total": 0}


async def test_list_workflows_happy(anon_client, test_api_key, test_workflow):
    raw, _ = test_api_key
    r = anon_client.get("/api/v1/workflows", headers={"x-api-key": raw})
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1
    assert body["workflows"][0]["id"] == test_workflow.id


async def test_list_workflows_pagination(
    anon_client, test_api_key, async_session, test_user,
):
    from models import Workflow

    for i in range(6):
        async_session.add(
            Workflow(
                user_id=test_user.id,
                name=f"wf-{i}",
                status="published",
            )
        )
    await async_session.commit()

    raw, _ = test_api_key
    r = anon_client.get(
        "/api/v1/workflows?limit=2&offset=0",
        headers={"x-api-key": raw},
    )
    body = r.json()
    assert body["total"] == 6
    assert len(body["workflows"]) == 2


def test_list_workflows_invalid_limit(anon_client, test_api_key):
    raw, _ = test_api_key
    r = anon_client.get(
        "/api/v1/workflows?limit=999",
        headers={"x-api-key": raw},
    )
    assert r.status_code == 400


# TODO(session-3-found-bug): routes_webhooks.py:426 and routes_public_api.py:86
# both register ``POST /api/v1/workflows/{workflow_id}/run``. The webhook
# router wins because it is included first in backend/main.py, which means
# the x-api-key header auth in routes_public_api.py is dead code for this
# path — only ``Authorization: Bearer <raw_key>`` works. This is a routing
# collision: one of the two handlers should be renamed, or the public_api
# one should use a different verb/path. Until that's resolved we test
# against the webhooks variant.
async def test_run_workflow_404(anon_client, test_api_key):
    raw, _ = test_api_key
    r = anon_client.post(
        "/api/v1/workflows/does-not-exist/run",
        headers={"Authorization": f"Bearer {raw}"},
        json={},
    )
    assert r.status_code == 404, f"got {r.status_code}: {r.text}"


async def test_run_other_users_workflow_404(
    anon_client, test_api_key, async_session, other_user,
):
    """Cross-tenant isolation: API key can't trigger someone else's workflow."""
    from models import Workflow

    async_session.add(
        Workflow(id="other-wf", user_id=other_user.id, name="theirs")
    )
    await async_session.commit()

    raw, _ = test_api_key
    r = anon_client.post(
        "/api/v1/workflows/other-wf/run",
        headers={"Authorization": f"Bearer {raw}"},
        json={},
    )
    assert r.status_code == 404


# ── MCP / public (no key needed) ─────────────────────────────────────
def test_mcp_tools_public(anon_client):
    r = anon_client.get("/api/v1/mcp/tools")
    assert r.status_code == 200
    body = r.json()
    assert isinstance(body, (dict, list))


def test_list_integrations_public(anon_client):
    r = anon_client.get("/api/v1/integrations")
    assert r.status_code == 200
    body = r.json()
    assert "integrations" in body
    assert "total" in body


# ── Memory ───────────────────────────────────────────────────────────
async def test_list_memory_empty(anon_client, test_api_key):
    raw, _ = test_api_key
    r = anon_client.get("/api/v1/memory", headers={"x-api-key": raw})
    assert r.status_code == 200
    assert r.json() == {"memories": [], "total": 0}
