"""Tests for /api/agents.

Covers list / create / get / update / delete / duplicate, plus the approval
sub-resource. Happy path + empty + 404 + invalid-input + pagination.

Skips the ``POST /generate`` endpoint because it makes a real LLM call;
the others use plain DB state and are safe to exercise.
"""
from __future__ import annotations

import pytest


@pytest.fixture
async def test_agent(async_session, test_user):
    from models import Agent

    a = Agent(
        id="agent-1",
        user_id=test_user.id,
        name="My Agent",
        goal="do things",
        instructions="be helpful",
        model="claude-sonnet-4-20250514",
        trigger_type="manual",
    )
    async_session.add(a)
    await async_session.commit()
    await async_session.refresh(a)
    return a


# ── List ──────────────────────────────────────────────────────────────
def test_list_agents_empty(client):
    r = client.get("/api/agents")
    assert r.status_code == 200
    body = r.json()
    assert body == {"agents": [], "total": 0}


async def test_list_agents_one(client, test_agent):
    r = client.get("/api/agents")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1
    assert body["agents"][0]["id"] == test_agent.id


async def test_list_agents_search(client, test_agent):
    r = client.get("/api/agents?search=Agent")
    assert r.json()["total"] == 1
    r = client.get("/api/agents?search=nomatch")
    assert r.json()["total"] == 0


async def test_list_agents_pagination(client, async_session, test_user):
    from models import Agent

    for i in range(12):
        async_session.add(
            Agent(
                user_id=test_user.id,
                name=f"Agent {i}",
                model="claude-sonnet-4-20250514",
            )
        )
    await async_session.commit()

    r = client.get("/api/agents?limit=5&offset=0")
    body = r.json()
    assert body["total"] == 12
    assert len(body["agents"]) == 5

    r = client.get("/api/agents?limit=5&offset=10")
    assert len(r.json()["agents"]) == 2


def test_list_agents_invalid_limit(client):
    r = client.get("/api/agents?limit=999")
    assert r.status_code == 422  # >200


# ── Create ────────────────────────────────────────────────────────────
def test_create_agent_happy(client):
    r = client.post(
        "/api/agents",
        json={
            "name": "Created",
            "goal": "summarize",
            "instructions": "be short",
            "model": "claude-sonnet-4-20250514",
        },
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["name"] == "Created"
    assert body["model"] == "claude-sonnet-4-20250514"


def test_create_agent_invalid_model(client):
    r = client.post(
        "/api/agents",
        json={"name": "bad", "model": "not-a-model"},
    )
    assert r.status_code == 422


def test_create_agent_empty_name(client):
    r = client.post("/api/agents", json={"name": ""})
    assert r.status_code == 422


# ── Get / update / delete ────────────────────────────────────────────
async def test_get_agent_happy(client, test_agent):
    r = client.get(f"/api/agents/{test_agent.id}")
    assert r.status_code == 200
    assert r.json()["id"] == test_agent.id


def test_get_agent_404(client):
    r = client.get("/api/agents/does-not-exist")
    assert r.status_code == 404


async def test_update_agent_renames(client, test_agent):
    r = client.put(
        f"/api/agents/{test_agent.id}",
        json={"name": "Renamed"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["name"] == "Renamed"


async def test_delete_agent(client, test_agent):
    r = client.delete(f"/api/agents/{test_agent.id}")
    assert r.status_code == 200
    r = client.get(f"/api/agents/{test_agent.id}")
    assert r.status_code == 404


# ── Cross-tenant / auth ──────────────────────────────────────────────
async def test_cannot_read_other_users_agent(
    client, async_session, other_user,
):
    from models import Agent

    a = Agent(
        id="other-agent",
        user_id=other_user.id,
        name="theirs",
        model="claude-sonnet-4-20250514",
    )
    async_session.add(a)
    await async_session.commit()

    r = client.get("/api/agents/other-agent")
    assert r.status_code == 404


def test_requires_auth(anon_client):
    r = anon_client.get("/api/agents")
    assert r.status_code in (401, 403)


# ── Approvals sub-resource ───────────────────────────────────────────
def test_list_agent_approvals_empty(client):
    r = client.get("/api/agents/approvals")
    assert r.status_code == 200
    assert r.json() == {"approvals": [], "total": 0}


def test_invalid_approval_status_filter(client):
    r = client.get("/api/agents/approvals?status=garbage")
    assert r.status_code == 400


# ── Guardrails / kill / resume ───────────────────────────────────────
async def test_kill_switch_flips(client, test_agent):
    r = client.post(f"/api/agents/{test_agent.id}/kill")
    assert r.status_code == 200
    assert r.json()["kill_switch"] is True

    r = client.post(f"/api/agents/{test_agent.id}/resume")
    assert r.status_code == 200
    assert r.json()["kill_switch"] is False


async def test_toggle_sandbox(client, test_agent):
    r = client.put(
        f"/api/agents/{test_agent.id}/sandbox",
        json={"sandbox_mode": True},
    )
    assert r.status_code == 200
    assert r.json()["sandbox_mode"] is True
