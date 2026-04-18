"""Shared pytest fixtures for the top-level test suite.

Two jobs:

1. Put backend/ on sys.path and point DATABASE_URL at a temp-file SQLite DB
   *before* any backend module imports, so the app's own
   ``database.engine`` / ``database.async_session`` resolve to the same DB
   the fixtures use. That lets FastAPI routes read/write rows that tests
   seeded without a second, disconnected in-memory DB.
2. Provide reusable fixtures: ``async_session`` (a raw AsyncSession), seed
   objects (``test_user``, ``test_workflow``, ``test_run``, ``test_api_key``),
   a dependency-overridden ``client``, an ``anon_client`` for 401 checks,
   and lightweight mocks for Firebase / Stripe / Resend.

Route tests under ``tests/test_routes/`` and service tests under
``tests/test_services/`` should lean on these — they are the single source
of truth so every test file doesn't reinvent setup.
"""
from __future__ import annotations

import asyncio
import hashlib
import os
import sys
import tempfile
from pathlib import Path
from typing import AsyncIterator, Iterator
from unittest.mock import MagicMock

# ── sys.path + env: must happen BEFORE any backend import ────────────
_BACKEND = Path(__file__).resolve().parent.parent / "backend"
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

_TMP_DB = tempfile.NamedTemporaryFile(prefix="stryda_test_", suffix=".db", delete=False)
_TMP_DB.close()
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{_TMP_DB.name}"
os.environ.setdefault("JWT_SECRET", "test-secret-do-not-use-in-prod")
os.environ.setdefault("ENCRYPTION_KEY", "test-encryption-key-do-not-use-32b")
os.environ.setdefault("RESEND_API_KEY", "")
os.environ.setdefault("STRIPE_SECRET_KEY", "")
os.environ.setdefault("ENV", "development")

import pytest
import pytest_asyncio


def _install_missing_route_shims() -> None:
    """Session 2 is mid-consolidation: ``routes_governance_dashboard``,
    ``routes_audit_report``, and ``routes_anomaly`` have been deleted but
    ``backend/main.py`` still ``from X import router``. Until Session 2
    commits the main.py edit, every test that imports ``main`` would blow
    up with ModuleNotFoundError.

    Workaround: register empty ``APIRouter`` stubs under those module names
    BEFORE ``main`` is imported, so the include_router lines are a no-op.
    When Session 2 finishes, main.py will stop importing these and this
    shim quietly becomes dead code — delete freely.
    """
    import importlib
    import types

    try:
        from fastapi import APIRouter
    except Exception:
        return

    ghost_modules: dict[str, dict[str, str]] = {
        "routes_governance_dashboard": {"router": "/api/governance/dashboard"},
        "routes_audit_report": {"router": "/api/governance/reports"},
        "routes_anomaly": {"router": "/api/governance/anomalies"},
        "routes_stripe_governance": {
            "gov_billing_router": "/api/governance/billing",
            "agency_router": "/api/governance/agencies",
            "setup_router": "/api/governance/connections",
        },
    }

    for name, attrs in ghost_modules.items():
        if name in sys.modules:
            continue
        try:
            importlib.import_module(name)
        except ModuleNotFoundError:
            mod = types.ModuleType(name)
            for attr, prefix in attrs.items():
                setattr(mod, attr, APIRouter(prefix=prefix))
            sys.modules[name] = mod


_install_missing_route_shims()


def pytest_sessionfinish(session, exitstatus):
    """Remove the temp DB file at the end of the run."""
    try:
        os.unlink(_TMP_DB.name)
    except OSError:
        pass


# ── Session-scoped schema bootstrap ──────────────────────────────────
@pytest_asyncio.fixture(scope="session", autouse=True)
async def _init_schema():
    """Create the full schema once per session, wipe between tests."""
    from database import Base, engine
    import models  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)
        await conn.run_sync(Base.metadata.create_all)
    yield
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.drop_all)


@pytest_asyncio.fixture(autouse=True)
async def _clean_db():
    """Wipe every user-owned row before each test. Cheaper than a full
    drop_all/create_all loop and preserves schema across tests."""
    from sqlalchemy import text
    from database import engine, Base

    async with engine.begin() as conn:
        for table in reversed(Base.metadata.sorted_tables):
            await conn.execute(text(f"DELETE FROM {table.name}"))
    yield


@pytest.fixture(autouse=True)
def _reset_rate_limit():
    """Reset every in-process rate limiter between tests.

    Two separate module-level dicts drive rate limiting:
      * ``rate_limit._buckets`` — ``GlobalRateLimitMiddleware`` (per-IP / per-user)
        plus every ``Depends(rate_limit(...))`` on routes.
      * ``main._client_error_buckets`` — the ``/api/client-errors`` ingress.

    We also raise the global IP cap for the duration of a test. Some tests
    (``test_every_protected_route_rejects_no_auth``) iterate hundreds of
    routes from the same ``TestClient`` — all sharing ``testclient`` as the
    client IP — and would otherwise trip the 100/min cap on themselves.
    The rate-limit-specific tests still set their own lower bounds to
    exercise the cap behaviour explicitly.

    Safe no-op if either module is renamed in a future consolidation pass."""
    try:
        import rate_limit
    except Exception:
        rate_limit = None  # type: ignore[assignment]

    original_ip_limit: int | None = None
    if rate_limit is not None:
        for attr in ("_buckets", "_counters", "_store"):
            obj = getattr(rate_limit, attr, None)
            if isinstance(obj, dict):
                obj.clear()

        mw = getattr(rate_limit, "GlobalRateLimitMiddleware", None)
        if mw is not None:
            original_ip_limit = mw.IP_LIMIT
            mw.IP_LIMIT = 100_000

    try:
        import main as _main
        cb = getattr(_main, "_client_error_buckets", None)
        if isinstance(cb, dict):
            cb.clear()
    except Exception:
        pass

    try:
        yield
    finally:
        if rate_limit is not None and original_ip_limit is not None:
            rate_limit.GlobalRateLimitMiddleware.IP_LIMIT = original_ip_limit


# ── DB session ────────────────────────────────────────────────────────
@pytest_asyncio.fixture
async def async_session() -> AsyncIterator:
    """Raw ``AsyncSession`` tied to the shared app engine."""
    from database import async_session as session_maker

    async with session_maker() as session:
        yield session


# ── Seed objects ──────────────────────────────────────────────────────
@pytest_asyncio.fixture
async def test_user(async_session):
    """A plain signed-up user with a free plan and no addons."""
    from models import User

    user = User(
        id="test-user-id",
        email="test@example.com",
        hashed_password="firebase",
        name="Test User",
        plan="free",
        is_admin=False,
    )
    async_session.add(user)
    await async_session.commit()
    await async_session.refresh(user)
    return user


@pytest_asyncio.fixture
async def other_user(async_session):
    """A second user, used to verify cross-tenant isolation."""
    from models import User

    user = User(
        id="other-user-id",
        email="other@example.com",
        hashed_password="firebase",
        name="Other User",
        plan="free",
    )
    async_session.add(user)
    await async_session.commit()
    await async_session.refresh(user)
    return user


@pytest_asyncio.fixture
async def test_workflow(async_session, test_user):
    """A minimal workflow owned by ``test_user``."""
    from models import Workflow

    wf = Workflow(
        id="wf-1",
        user_id=test_user.id,
        name="Test Workflow",
        description="fixture",
        canvas_data={"nodes": [], "edges": []},
        is_active=True,
        status="published",
        trigger_type="manual",
    )
    async_session.add(wf)
    await async_session.commit()
    await async_session.refresh(wf)
    return wf


@pytest_asyncio.fixture
async def test_run(async_session, test_workflow):
    """A completed run for ``test_workflow``."""
    from models import WorkflowRun

    run = WorkflowRun(
        id="run-1",
        workflow_id=test_workflow.id,
        status="completed",
        input_data={},
        output_data={"result": "ok"},
        total_cost=0.01,
        triggered_by="manual",
    )
    async_session.add(run)
    await async_session.commit()
    await async_session.refresh(run)
    return run


@pytest_asyncio.fixture
async def test_api_key(async_session, test_user):
    """An active platform API key for ``test_user``; returns (raw, record)."""
    from models import PlatformApiKey

    raw = "sk_test_" + "a" * 32
    key_hash = hashlib.sha256(raw.encode()).hexdigest()
    record = PlatformApiKey(
        user_id=test_user.id,
        name="pytest",
        key_hash=key_hash,
        key_prefix=raw[:12],
    )
    async_session.add(record)
    await async_session.commit()
    await async_session.refresh(record)
    return raw, record


# ── Authenticated TestClient ──────────────────────────────────────────
@pytest.fixture
def client(test_user):
    """TestClient for the real FastAPI app with ``get_current_user``
    overridden to the seeded user. The app uses its own
    ``database.async_session`` so seeded rows are visible to routes.
    """
    from fastapi.testclient import TestClient
    from main import app
    from auth import get_current_user

    async def _get_user_override():
        return test_user

    app.dependency_overrides[get_current_user] = _get_user_override

    with TestClient(app) as c:
        yield c

    app.dependency_overrides.pop(get_current_user, None)


@pytest.fixture
def anon_client():
    """TestClient with no auth override — use to confirm 401 on protected
    endpoints. No dependency overrides other than whatever ``client``
    leaves behind (cleared each test)."""
    from fastapi.testclient import TestClient
    from main import app

    with TestClient(app) as c:
        yield c


@pytest.fixture
def auth_headers():
    """Opaque bearer header. The ``client`` fixture overrides the real
    dependency, so the token value itself is ignored — this is mostly a
    readability helper for tests that want to set ``Authorization``."""
    return {"Authorization": "Bearer test-token"}


# ── External-service mocks ───────────────────────────────────────────
@pytest.fixture
def mock_firebase_admin(monkeypatch):
    """Short-circuit ``auth.verify_firebase_token_sync``.

    Returns a factory. Call ``mock_firebase_admin(uid="...", email="...")``
    inside a test to decide what the decoded token looks like.
    """
    def _install(uid: str = "test-user-id", email: str = "test@example.com", **extra):
        payload = {"uid": uid, "email": email, "name": "Mock", **extra}
        import auth as _auth

        def fake_verify(token: str):
            if not token:
                raise Exception("empty token")
            return dict(payload)

        monkeypatch.setattr(_auth, "verify_firebase_token_sync", fake_verify)
        return payload

    return _install


@pytest.fixture
def mock_stripe_client(monkeypatch):
    """Swap the module-level ``stripe`` reference inside stripe_service for
    a MagicMock. Tests set return values on the mock's methods to drive
    every branch without real network calls.

    The real ``stripe`` SDK exposes error classes at BOTH ``stripe.StripeError``
    AND ``stripe.error.StripeError``; stripe_service.py references the bare
    form. We install both so tests can raise either shape.
    """
    import stripe_service

    class _InvalidRequestError(Exception):
        pass

    class _StripeError(Exception):
        pass

    fake_stripe = MagicMock(name="stripe")
    fake_stripe.api_key = "sk_test_dummy"
    fake_stripe.StripeError = _StripeError
    fake_stripe.InvalidRequestError = _InvalidRequestError
    fake_stripe.error = MagicMock()
    fake_stripe.error.StripeError = _StripeError
    fake_stripe.error.InvalidRequestError = _InvalidRequestError

    monkeypatch.setattr(stripe_service, "stripe", fake_stripe, raising=False)
    return fake_stripe


@pytest.fixture
def mock_resend(monkeypatch):
    """Replace the resend/email send call with a recorder so tests can
    assert what the backend tried to send. Safe no-op if
    ``email_service`` moves during Session 1's consolidation."""
    sent: list[dict] = []

    try:
        import email_service  # type: ignore
    except Exception:
        return sent

    def _capture(*args, **kwargs):
        sent.append({"args": args, "kwargs": kwargs})
        return {"id": "resend-mock-id"}

    for name in ("send_email", "send", "send_email_async", "_send"):
        if hasattr(email_service, name):
            monkeypatch.setattr(email_service, name, _capture, raising=False)
    return sent
