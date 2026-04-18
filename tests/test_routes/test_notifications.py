"""Tests for /api/notifications.

Session 1 is consolidating notifications on the service side, but the
route module itself is stable. Covers list / unread-count / mark-read /
mark-all-read / delete / bulk-delete with empty + happy + invalid paths.
"""
from __future__ import annotations

import pytest


@pytest.fixture
async def notif(async_session, test_user):
    from models import Notification

    n = Notification(
        id="n-1",
        user_id=test_user.id,
        type="approval_required",
        title="Approve this",
        body="x",
        is_read=False,
    )
    async_session.add(n)
    await async_session.commit()
    await async_session.refresh(n)
    return n


# ── Empty state ──────────────────────────────────────────────────────
def test_list_empty(client):
    r = client.get("/api/notifications")
    assert r.status_code == 200
    assert r.json() == {"items": [], "total": 0}


def test_unread_count_empty(client):
    r = client.get("/api/notifications/unread-count")
    assert r.status_code == 200
    assert r.json() == {"count": 0}


# ── Happy paths ──────────────────────────────────────────────────────
# TODO(session-3-found-bug): backend/schemas.py:329-353 — NotificationOut.model_validate
# branches on ``hasattr(obj, 'metadata')``. On a SQLAlchemy ORM instance the
# declarative Base exposes ``metadata`` (the Table registry) as an attribute,
# so the mapping branch never runs and ``super().model_validate()`` then
# tries to cast SQLAlchemy's MetaData object into ``dict[str, Any]`` and
# fails with a ValidationError. Every /api/notifications list or mark-read
# call will 500 as soon as a row exists. The fix is to check for the raw
# ``extra_metadata`` column explicitly, e.g.
# ``if hasattr(obj, 'extra_metadata'):`` without the negative guard — or use
# the SQL column directly.
@pytest.mark.xfail(
    strict=True,
    reason="NotificationOut.model_validate bug — see TODO(session-3-found-bug)",
)
async def test_list_returns_row(client, notif):
    r = client.get("/api/notifications")
    assert r.status_code == 200
    body = r.json()
    assert body["total"] == 1
    assert body["items"][0]["id"] == notif.id


@pytest.mark.xfail(
    strict=True,
    reason="NotificationOut.model_validate bug — see TODO(session-3-found-bug)",
)
async def test_list_unread_only(client, notif, async_session, test_user):
    from models import Notification

    already_read = Notification(
        id="n-read",
        user_id=test_user.id,
        type="run_completed",
        title="done",
        is_read=True,
    )
    async_session.add(already_read)
    await async_session.commit()

    r = client.get("/api/notifications?unread_only=true")
    assert r.json()["total"] == 1


@pytest.mark.xfail(
    strict=True,
    reason="NotificationOut.model_validate bug — see TODO(session-3-found-bug)",
)
async def test_list_type_filter(client, notif):
    r = client.get("/api/notifications?type=budget_alert")
    assert r.json()["total"] == 0
    r = client.get("/api/notifications?type=approval_required")
    assert r.json()["total"] == 1


async def test_unread_count(client, notif):
    r = client.get("/api/notifications/unread-count")
    assert r.json() == {"count": 1}


async def test_mark_read(client, notif):
    r = client.post(f"/api/notifications/{notif.id}/read")
    assert r.status_code == 200
    assert r.json() == {"status": "ok"}
    assert client.get("/api/notifications/unread-count").json()["count"] == 0


async def test_mark_all_read(client, notif, async_session, test_user):
    from models import Notification

    async_session.add(
        Notification(
            id="n-2",
            user_id=test_user.id,
            type="approval_required",
            title="b",
            is_read=False,
        )
    )
    await async_session.commit()

    r = client.post("/api/notifications/read-all")
    assert r.status_code == 200
    assert client.get("/api/notifications/unread-count").json()["count"] == 0


async def test_delete(client, notif):
    r = client.delete(f"/api/notifications/{notif.id}")
    assert r.status_code == 200
    r = client.delete(f"/api/notifications/{notif.id}")
    assert r.status_code == 404


# ── Bulk delete ──────────────────────────────────────────────────────
async def test_bulk_delete(client, async_session, test_user):
    from models import Notification

    ids = []
    for i in range(3):
        n = Notification(
            id=f"bn-{i}",
            user_id=test_user.id,
            type="run_completed",
            title="x",
        )
        async_session.add(n)
        ids.append(f"bn-{i}")
    await async_session.commit()

    r = client.post("/api/notifications/bulk-delete", json={"ids": ids})
    assert r.status_code == 200
    assert r.json() == {"deleted": 3}


def test_bulk_delete_empty_list_400(client):
    r = client.post("/api/notifications/bulk-delete", json={"ids": []})
    assert r.status_code == 400


def test_bulk_delete_over_limit_400(client):
    r = client.post(
        "/api/notifications/bulk-delete",
        json={"ids": [f"id-{i}" for i in range(201)]},
    )
    assert r.status_code == 400


# ── Invalid input ────────────────────────────────────────────────────
def test_invalid_id_400(client):
    r = client.post("/api/notifications/!!bad!!/read")
    assert r.status_code == 400


def test_missing_notification_404(client):
    r = client.delete("/api/notifications/abc123")
    assert r.status_code == 404


# ── Cross-tenant isolation ───────────────────────────────────────────
async def test_cannot_delete_others_notification(
    client, async_session, other_user,
):
    from models import Notification

    n = Notification(
        id="other-notif",
        user_id=other_user.id,
        type="approval_required",
        title="x",
    )
    async_session.add(n)
    await async_session.commit()

    r = client.delete("/api/notifications/other-notif")
    assert r.status_code == 404  # cross-tenant leak → 404


def test_requires_auth(anon_client):
    r = anon_client.get("/api/notifications")
    assert r.status_code in (401, 403)
