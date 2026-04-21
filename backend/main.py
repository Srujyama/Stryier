"""
Stryda — AI Governance Platform
Backend server: FastAPI + SQLite + Claude AI
Runtime enforcement, approval gates, cost governance, and compliance.
"""

import os
import asyncio
import logging
from pathlib import Path
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import JSONResponse

# ── Structured JSON logging (must be installed before anything logs) ──
from logging_config import configure_logging
configure_logging()

# ── Sentry error tracking ──
from config import SENTRY_DSN
if SENTRY_DSN:
    import sentry_sdk

    sentry_sdk.init(
        dsn=SENTRY_DSN,
        traces_sample_rate=0.1,
        profiles_sample_rate=0.1,
        # Sentry's Python integration auto-captures unhandled exceptions from
        # the FastAPI app and any logging record at ERROR+ as breadcrumbs.
        send_default_pii=False,
        environment="production" if os.getenv("PRODUCTION") or os.getenv("FLY_APP_NAME") else "development",
    )
    logging.getLogger(__name__).info("Sentry initialized")
from fastapi.responses import FileResponse
from database import init_db
from auth import get_current_user
# ── Active routes ──
from routes_auth import router as auth_router
from routes_approvals import router as approvals_router
from routes_budget import router as budget_router
from routes_dashboard import router as dashboard_router
from routes_memory import router as memory_router
from routes_notifications import router as notifications_router
from routes_webhooks import router as webhooks_router
from routes_teams import router as teams_router
from routes_secrets import router as secrets_router
from routes_agents import router as agents_router  # Used by governance agent registration
from routes_billing import (
    router as billing_router,
    gov_router as gov_billing_router,
    agency_router,
)
from routes_audit import (
    router as audit_router,
    reports_router as audit_report_router,
    dashboard_router as governance_dashboard_router,
    anomalies_router as anomaly_router,
)
from routes_public_api import router as public_api_router
from routes_admin import router as admin_router
from routes_files import router as files_router
from routes_policies import router as policies_router
from routes_compliance import router as compliance_router
from routes_risk import router as risk_router
from routes_registry import router as registry_router
from routes_webhook_governance import router as webhook_governance_router
from routes_scopes import router as scopes_router
from routes_escalations import router as escalations_router
from routes_ledger import (
    router as ledger_router,
    verify_router as ledger_verify_router,  # [SESSION-2]
    admin_verify_router as ledger_admin_verify_router,  # [SESSION-2]
)
from routes_platform_connectors import router as platform_connectors_router
from routes_slack import router as slack_router
from routes_byok import router as byok_router
from routes_evidence import router as evidence_router
from routes_discovery import router as discovery_router
from routes_semantic_search import router as semantic_search_router
from routes_policy_packs import router as policy_packs_router
from routes_data_lake import router as data_lake_router
from routes_integrations import router as integrations_router
from routes_workflows import router as workflows_router
from mcp_server import router as mcp_router
from routes_mcp_clients import (
    router as mcp_clients_router,
    public_router as mcp_public_router,
)
# ── [SESSION-4] ──
from routes_callbacks import router as callbacks_router
from routes_sdk import router as sdk_router
# ── [/SESSION-4] ──
# ── [SESSION-2: signed-attestations] ──
from routes_attestations import (
    public_router as attestations_public_router,
    router as attestations_router,
)
# ── [/SESSION-2] ──
from seed import seed_templates

logger = logging.getLogger(__name__)

# Static files directory — built React app (SPA for the authed surface)
STATIC_DIR = Path(__file__).parent.parent / "dist"

# Marketing static output — Astro build under /marketing/dist. Populated
# by `cd marketing && npm run build`. The SPA fallback resolves marketing
# first: if a path has a prerendered Astro page we serve it, otherwise we
# fall through to the React SPA. Missing directory is fine — dev
# environments may not have built Astro yet.
MARKETING_DIR = Path(__file__).parent.parent / "marketing" / "dist"


async def _approval_expiry_loop():
    """Background loop that checks for expired approvals every 60 seconds."""
    from database import async_session
    from engine import check_expired_approvals

    while True:
        try:
            await asyncio.sleep(60)
            async with async_session() as db:
                await check_expired_approvals(db)
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error(f"Approval expiry check failed: {e}", exc_info=True)
            await asyncio.sleep(10)


async def _token_expiry_warning_loop():
    """Once every 6 hours, email users whose OAuth tokens are within the warning
    window. The idempotence key (last-sent timestamp) lives on the Integration
    row itself, so parallel workers and restarts don't re-send.
    """
    from database import async_session
    from routes_integrations import check_and_notify_expiring_tokens

    # Stagger initial run 60s after startup so we don't spam during deploys.
    try:
        await asyncio.sleep(60)
    except asyncio.CancelledError:
        return

    # 6 hours between checks. The per-integration email interval (3 days) is
    # what actually rate-limits the user-visible mail — this interval just
    # bounds how long after token rotation we could miss the window.
    interval_seconds = 6 * 60 * 60

    while True:
        try:
            async with async_session() as db:
                summary = await check_and_notify_expiring_tokens(db)
            if summary["sent"]:
                logger.info(f"Token expiry warnings: {summary}")
            await asyncio.sleep(interval_seconds)
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error(f"Token expiry warning loop failed: {e}", exc_info=True)
            await asyncio.sleep(600)


async def _cron_scheduler_loop():
    """Background loop that fires cron-triggered workflows.

    Idempotence: ``Workflow.last_cron_fired_at`` is persisted every time we
    queue a run so restarts, parallel workers, and tight loops can't double-
    fire. The fire condition is ``prev_scheduled(now) > last_cron_fired_at``
    where ``prev_scheduled(now)`` is the most recent time the cron should have
    run at or before ``now``.

    Catch-up: we only enqueue the single most recent missed run. If the
    backend is offline for 3 hours on an hourly cron we fire *once*, not
    three times — overspending on catch-up is worse than skipping.
    """
    from database import async_session
    from sqlalchemy import select
    from models import Workflow, WorkflowRun, new_id
    from croniter import croniter
    from datetime import datetime, timezone, timedelta

    while True:
        try:
            await asyncio.sleep(60)
            now = datetime.now(timezone.utc)
            async with async_session() as db:
                result = await db.execute(
                    select(Workflow).where(
                        # Support both legacy 'schedule' and canonical 'cron' trigger names
                        Workflow.trigger_type.in_(("schedule", "cron")),
                        Workflow.is_active == True,  # noqa: E712 — SQLA needs ==
                        Workflow.cron_expression != "",
                    )
                )
                workflows = result.scalars().all()

                for wf in workflows:
                    try:
                        # Most-recent scheduled tick at-or-before ``now``. croniter's
                        # get_prev() returns the strictly-previous tick, so a job
                        # scheduled for exactly now() would be missed — we bias by
                        # a microsecond so "prev of (now + 1µs)" includes the current
                        # tick and the scheduler still fires on its own boundary.
                        bias = now + timedelta(microseconds=1)
                        cron = croniter(wf.cron_expression, bias)
                        prev_scheduled = cron.get_prev(datetime)

                        # Ensure both sides are timezone-aware for comparison
                        if prev_scheduled.tzinfo is None:
                            prev_scheduled = prev_scheduled.replace(tzinfo=timezone.utc)

                        already_fired = wf.last_cron_fired_at
                        if already_fired is not None and already_fired.tzinfo is None:
                            already_fired = already_fired.replace(tzinfo=timezone.utc)

                        if already_fired is not None and already_fired >= prev_scheduled:
                            continue  # already handled this tick

                        # Budget dispatch gate — skip cron tick when a blocking
                        # scope is over cap. The scheduler is the first line of
                        # defense for `pause_new_runs`; engine re-checks per node.
                        from budget_service import can_start_run
                        allowed, reason = await can_start_run(db, wf.user_id, wf.id)
                        if not allowed:
                            logger.info(
                                "Cron trigger skipped for workflow %s: %s",
                                wf.id, reason,
                            )
                            # Mark the tick as handled so we don't re-evaluate
                            # this same scheduled time next minute. Budget
                            # caps naturally unwind on the 1st of the month
                            # and the next scheduled tick will fire then.
                            wf.last_cron_fired_at = now
                            await db.commit()
                            continue

                        run = WorkflowRun(
                            id=new_id(),
                            workflow_id=wf.id,
                            status="running",
                            input_data={
                                "trigger": "cron",
                                "scheduled_at": prev_scheduled.isoformat(),
                                "fired_at": now.isoformat(),
                            },
                            triggered_by="schedule",
                        )
                        db.add(run)
                        wf.last_cron_fired_at = now
                        await db.commit()
                        logger.info(
                            "Cron trigger: enqueued run %s for workflow %s (%s)",
                            run.id, wf.name, wf.id,
                        )
                        asyncio.create_task(_cron_run_bg(run.id))
                    except Exception:
                        logger.exception("Cron evaluation failed for workflow %s", wf.id)
        except asyncio.CancelledError:
            break
        except Exception:
            logger.exception("Cron scheduler tick failed")
            await asyncio.sleep(30)


async def _cron_run_bg(run_id: str):
    from database import async_session
    from engine import execute_workflow
    try:
        async with async_session() as db:
            await execute_workflow(run_id, db)
    except Exception:
        logger.exception("Cron background run %s failed", run_id)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Fail fast if required env vars are missing in production — better to
    # crash-loop the container than silently boot and 500 on first request.
    from config import validate_config
    validate_config()

    await init_db()
    await seed_templates()

    # Fail boot if any registered MCP tool schema forgot ``additionalProperties: false``.
    # Importing the tools package triggers registration as a side-effect, so the
    # check has to happen after every router that registers tools is in scope.
    import mcp.tools  # noqa: F401 — registration side-effect
    from mcp.pipeline import assert_tool_schemas_locked_down
    assert_tool_schemas_locked_down()

    # [SESSION-2] Attestation signing key must exist and not be the dev seed
    # in production — unsigned governance decisions fail compliance audits.
    from mcp.attestation_keys import require_attestation_key
    require_attestation_key()

    # Start background tasks
    expiry_task = asyncio.create_task(_approval_expiry_loop())
    cron_task = asyncio.create_task(_cron_scheduler_loop())
    token_warning_task = asyncio.create_task(_token_expiry_warning_loop())
    logger.info("Started background tasks (approval expiry + cron scheduler + token expiry warnings)")

    yield

    # Shutdown: cancel background tasks
    for task in [expiry_task, cron_task, token_warning_task]:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
    logger.info("Stopped background tasks")


# /docs is reserved for the Astro docs site on docs.stryda.ai, and
# stryda.ai/docs/* redirects there. Move FastAPI's Swagger/ReDoc to
# an internal path so it doesn't intercept the redirect in production
# — we still expose it for developers at /_api-docs.
app = FastAPI(
    title="Stryda API",
    description="Stryda — Workflow + HITL + Cost Control for AI Agents",
    version="0.1.0",
    lifespan=lifespan,
    docs_url="/_api-docs",
    redoc_url="/_api-redoc",
    openapi_url="/_api-openapi.json",
)

from config import ALLOWED_ORIGINS, IS_PRODUCTION, FRONTEND_URL, EMBED_ALLOWED_ORIGINS
import time
from starlette.middleware.base import BaseHTTPMiddleware

app.add_middleware(GZipMiddleware, minimum_size=500)

# ── Request logging middleware — logs every API request with status + duration ──
class RequestLoggingMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        start = time.time()
        response = await call_next(request)
        duration = (time.time() - start) * 1000
        path = request.url.path
        # Only log API requests (skip static assets)
        if path.startswith("/api/") or path.startswith("/hooks/"):
            status = response.status_code
            method = request.method
            level = logging.WARNING if status >= 400 else logging.INFO
            logger.log(level, "%s %s → %d (%.0fms)", method, path, status, duration)
        return response
app.add_middleware(RequestLoggingMiddleware)

# Embed widget CORS — chatbot runs on customer websites, so we allow configured origins only.
# No credentials accepted on /api/embed/*, so a permissive (non-credentialed) CORS policy is safe.
# Restrict to a configured allowlist via EMBED_ALLOWED_ORIGINS env var (default "*").
class EmbedCORSMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        path = request.url.path
        # Only act on actual embed endpoints — guard against prefix collisions with
        # future routes that happen to share the string prefix.
        if not path.startswith("/api/embed/"):
            return await call_next(request)

        origin = request.headers.get("origin", "")
        allow = "*" in EMBED_ALLOWED_ORIGINS
        if not allow and origin in EMBED_ALLOWED_ORIGINS:
            allow = True

        response = await call_next(request)
        if allow:
            response.headers["Access-Control-Allow-Origin"] = "*" if "*" in EMBED_ALLOWED_ORIGINS else origin
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
            response.headers["Access-Control-Allow-Headers"] = "Content-Type"
            # Credentials are intentionally NOT allowed on /api/embed/* —
            # this keeps wildcard-origin safe from CSRF.
            response.headers["Vary"] = "Origin"
        return response
app.add_middleware(EmbedCORSMiddleware)

# CORS — production domains + localhost for dev
_cors_origins = [
    "https://stryda.ai",
    "https://www.stryda.ai",
]
if not IS_PRODUCTION:
    _cors_origins += [
        "http://localhost:5173",
        "http://localhost:8000",
        "http://localhost:5050",
        "http://localhost:3000",
    ]
if FRONTEND_URL and FRONTEND_URL not in _cors_origins:
    _cors_origins.append(FRONTEND_URL)
_cors_origins += [o for o in ALLOWED_ORIGINS if o not in _cors_origins]
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ── Observability + safety middlewares ──────────────────────────────────────
# Order matters: Starlette wraps the last-added middleware *innermost*, so the
# correlation-ID middleware is added **last** to ensure it runs **first** per
# request. Rate-limit sits above metrics so a 429 is still metered.
from metrics import MetricsMiddleware
from rate_limit import GlobalRateLimitMiddleware
from logging_middleware import CorrelationIdMiddleware
from validation_helpers import RequestSizeAndDepthMiddleware

app.add_middleware(MetricsMiddleware)
app.add_middleware(GlobalRateLimitMiddleware)
# Body-size + JSON-depth gate runs before everything except correlation-id so
# oversize/malformed bodies are rejected before any business logic touches them.
app.add_middleware(RequestSizeAndDepthMiddleware)
app.add_middleware(CorrelationIdMiddleware)

# ── Custom exception handler: convert StrydaError → consistent JSON shape ──
from exceptions import StrydaError


@app.exception_handler(StrydaError)
async def _stryda_error_handler(request: Request, exc: StrydaError) -> JSONResponse:
    # Log with traceback for server-side debugging; structured logger attaches
    # correlation ID + user ID automatically.
    logger.warning(
        "stryda_error code=%s action=%s details=%s",
        exc.code, exc.action or "-", exc.details,
    )
    from metrics import record_error
    record_error(exc.code)
    return JSONResponse({"error": exc.to_dict()}, status_code=exc.status_code)


# ── /health + /metrics (loadbalancer + Prometheus targets) ──
from health import router as health_router
from metrics import metrics_endpoint

app.include_router(health_router)


@app.get("/metrics", include_in_schema=False)
async def _metrics_scrape():
    return await metrics_endpoint()


# ── Active API routes ──
app.include_router(auth_router)
app.include_router(approvals_router)
app.include_router(budget_router)
app.include_router(dashboard_router)
app.include_router(memory_router)
app.include_router(notifications_router)
app.include_router(webhooks_router)
app.include_router(teams_router)
app.include_router(secrets_router)
app.include_router(agents_router)  # Used by governance agent registration
app.include_router(billing_router)
app.include_router(audit_router)
app.include_router(public_api_router)
app.include_router(admin_router)
app.include_router(files_router)

app.include_router(policies_router)
app.include_router(compliance_router)
app.include_router(risk_router)
app.include_router(registry_router)
app.include_router(governance_dashboard_router)
app.include_router(webhook_governance_router)
app.include_router(scopes_router)
app.include_router(escalations_router)
app.include_router(ledger_router)
app.include_router(platform_connectors_router)
app.include_router(audit_report_router)
app.include_router(slack_router)
app.include_router(gov_billing_router)
app.include_router(agency_router)
# Note: /api/governance/connections/setup/{platform} is owned by
# platform_connectors_router (registered above). The legacy gov_setup_router
# was a duplicate and has been removed.
app.include_router(byok_router)
app.include_router(evidence_router)
app.include_router(discovery_router)
app.include_router(semantic_search_router)
app.include_router(anomaly_router)
app.include_router(data_lake_router)
app.include_router(policy_packs_router)
app.include_router(integrations_router)
app.include_router(workflows_router)
app.include_router(mcp_router)
app.include_router(mcp_clients_router)
app.include_router(mcp_public_router)
# ── [SESSION-4] ──
app.include_router(callbacks_router)
app.include_router(sdk_router)
# ── [/SESSION-4] ──

# ── [SESSION-2: ledger-audit] ─────────────────────────────────────────
app.include_router(ledger_verify_router)
app.include_router(ledger_admin_verify_router)
# ── [/SESSION-2] ──────────────────────────────────────────────────────

# ── [SESSION-2: signed-attestations] ───────────────────────────────────
app.include_router(attestations_public_router)
app.include_router(attestations_router)
# ── [/SESSION-2] ───────────────────────────────────────────────────────


# ── Empty-state stubs for frontend-only features ──
# The React app still renders surfaces (Risk, Workflows, Chatbots…) that the
# current backend doesn't implement. Returning 200 + empty collections here
# keeps the Network tab clean on a fresh user and lets the UI render its
# empty state rather than flashing a toast. These stubs are intentionally
# unauthenticated-tolerant: they short-circuit before any DB work, so they
# can't leak data and can't 500.
@app.get("/api/chatbots")
async def _stub_list_chatbots(_user=Depends(get_current_user)):
    return {"chatbots": [], "total": 0}


@app.get("/api/health")
async def health():
    from database import async_session
    from sqlalchemy import text
    db_status = "ok"
    try:
        async with async_session() as session:
            await session.execute(text("SELECT 1"))
    except Exception:
        db_status = "error"
    status = "ok" if db_status == "ok" else "degraded"
    return {
        "status": status,
        "service": "stryda",
        "database": db_status,
        "version": os.environ.get("GIT_SHA", "dev"),
        "production": IS_PRODUCTION,
    }


# ── In-memory ring buffer for recent logs (viewable at /api/logs) ──
import collections
_log_buffer: collections.deque = collections.deque(maxlen=5000)

class BufferLogHandler(logging.Handler):
    def emit(self, record):
        _log_buffer.append({
            "ts": self.format(record).split(" ")[0] if hasattr(record, 'asctime') else "",
            "time": time.strftime("%H:%M:%S"),
            "level": record.levelname,
            "msg": record.getMessage(),
        })

_buf_handler = BufferLogHandler()
_buf_handler.setLevel(logging.INFO)
logging.getLogger().addHandler(_buf_handler)
logger.addHandler(_buf_handler)

@app.get("/api/logs")
async def get_logs(n: int = 100, _user=Depends(get_current_user)):
    """View recent server logs (authenticated). Use ?n=200 for more lines."""
    return {"logs": list(_log_buffer)[-n:]}


# ── Client-side error ingestion ──
# Unauthenticated by design — the frontend's global error reporter posts here
# from sessions that may not yet be authenticated (login pages, landing).
# We cap body size (16KB) and rate-limit per IP to keep this safe.
_client_error_buckets: dict[str, list[float]] = {}
_CLIENT_ERROR_WINDOW_S = 60
_CLIENT_ERROR_MAX_PER_WINDOW = 30
_CLIENT_ERROR_MAX_BODY = 16 * 1024

@app.post("/api/client-errors")
async def ingest_client_error(request: Request):
    # Size cap — drop anything oversized before parsing.
    body = await request.body()
    if len(body) > _CLIENT_ERROR_MAX_BODY:
        return {"ok": False, "reason": "too_large"}

    # Rate-limit per IP.
    client_host = request.client.host if request.client else "unknown"
    now = time.time()
    bucket = _client_error_buckets.setdefault(client_host, [])
    bucket[:] = [t for t in bucket if now - t < _CLIENT_ERROR_WINDOW_S]
    if len(bucket) >= _CLIENT_ERROR_MAX_PER_WINDOW:
        return {"ok": False, "reason": "rate_limited"}
    bucket.append(now)

    try:
        import json as _json
        payload = _json.loads(body or b"{}")
    except Exception:
        return {"ok": False, "reason": "bad_json"}

    # Surface in server logs + Sentry (if configured). The log buffer picks it
    # up automatically via our root handler; Sentry picks it up because we log
    # at WARNING level, which its Python integration captures as a breadcrumb.
    logger.warning(
        "client_error kind=%s url=%s msg=%s",
        payload.get("kind"),
        payload.get("url"),
        (payload.get("message") or "")[:500],
    )
    return {"ok": True}


# Serve static frontend in production
if STATIC_DIR.exists():
    # Hashed assets get long cache (1 year) — Vite content-hashes filenames
    @app.get("/assets/{file_path:path}")
    async def serve_asset(file_path: str):
        from fastapi.responses import JSONResponse
        # Marketing (Astro) assets are checked first — both builds emit into
        # an /assets/ folder with content-hashed filenames so collisions are
        # impossible, but resolution order has to favor marketing or any
        # Astro-generated CSS/JS would 404 here before the SPA fallback runs.
        for base in (MARKETING_DIR / "assets", STATIC_DIR / "assets"):
            fp = base / file_path
            try:
                if fp.is_file() and base.resolve() in fp.resolve().parents:
                    return FileResponse(
                        str(fp),
                        headers={"Cache-Control": "public, max-age=31536000, immutable"},
                    )
            except (OSError, ValueError):
                continue
        # Don't serve index.html for missing assets — return 404 so the browser knows to reload
        return JSONResponse({"error": "Asset not found. Please refresh the page."}, status_code=404)

    @app.get("/favicon.svg")
    async def favicon():
        # Marketing favicon wins if both exist (Astro overrides during A2 migration).
        for base in (MARKETING_DIR, STATIC_DIR):
            fp = base / "favicon.svg"
            if fp.exists():
                return FileResponse(str(fp), headers={"Cache-Control": "public, max-age=86400"})
        return {"error": "not found"}

    # SPA fallback — serve index.html for all non-API routes
    # Block sensitive file patterns that scanners probe for
    _BLOCKED_PREFIXES = (
        ".env", ".git", ".aws", ".ssh", ".docker", ".vscode", ".travis",
        ".circleci", ".bitbucket", ".svn", ".hg",
        "wp-admin", "wp-content", "wp-includes", "wp-login",
        "debug.log", "error.log", "storage/logs",
        "config.yml", "config.json", "config.inc", "config/database",
        "settings.py", "settings.yml", "settings.json",
        "serverless.yml", "application.yml", "docker-compose",
        "backend/config", "api/config", "api/settings",
        "phpinfo", "info.php", "test.php",
        "_profiler", "horizon/api", "manage/env",
        "debug/default", "server-info",
        "aws-secret", "@vite",
    )

    # Paths that belong to the React SPA only — skip the marketing fallback
    # for these even if a stale Astro build has emitted a directory of the
    # same name. Without this guard, reloading e.g. /onboarding serves the
    # marketing page and the user loses their session context.
    _REACT_ONLY_PREFIXES = (
        "dashboard", "approvals", "costs", "memory", "settings", "audit",
        "billing", "policies", "compliance", "risk", "ai-registry",
        "onboarding", "connections", "scopes", "agents", "runs",
        "data-explorer", "login", "signup", "verify",
    )

    @app.get("/{full_path:path}")
    async def spa_fallback(request: Request, full_path: str):
        from fastapi.responses import JSONResponse, RedirectResponse

        # Block API routes that don't exist
        if full_path.startswith("api/"):
            return JSONResponse({"error": "not found"}, status_code=404)

        # Block sensitive file probes
        path_lower = full_path.lower()
        if any(path_lower.startswith(p) or path_lower == p for p in _BLOCKED_PREFIXES):
            return JSONResponse({"error": "not found"}, status_code=404)

        # Block hidden files/dirs (starting with .)
        if any(part.startswith(".") for part in full_path.split("/")):
            return JSONResponse({"error": "not found"}, status_code=404)

        host_header = (request.headers.get("host") or "").split(":")[0].lower()
        docs_subdomain = host_header == "docs.stryda.ai"

        # stryda.ai/docs[/...] → docs.stryda.ai[/...] (301).
        # Handled here, server-side, so crawlers without JS see the
        # canonical docs URL without needing to render the SPA. The React
        # DocsDomainRedirect route covers the same case for users who
        # bookmarked a deep path and get there via client-side nav.
        if not docs_subdomain:
            normalized = full_path.strip("/")
            if normalized == "docs" or normalized.startswith("docs/"):
                suffix = normalized[len("docs"):]  # "" or "/rest"
                target = f"https://docs.stryda.ai{suffix or '/'}"
                if request.url.query:
                    target = f"{target}?{request.url.query}"
                return RedirectResponse(target, status_code=301)

        # docs.stryda.ai serves the Astro docs subtree at the root of its
        # own domain. Every path on this host resolves against
        # marketing/dist/docs/ — anything outside that tree returns 404 so
        # we don't leak marketing pages (/security, /governance, …) on the
        # docs surface.
        if docs_subdomain:
            docs_root = MARKETING_DIR / "docs"
            if docs_root.exists():
                normalized = full_path.strip("/")
                docs_candidates = []
                if not normalized:
                    docs_candidates.append(docs_root / "index.html")
                else:
                    docs_candidates.append(docs_root / normalized / "index.html")
                    docs_candidates.append(docs_root / normalized)
                for candidate in docs_candidates:
                    try:
                        if candidate.is_file() and docs_root in candidate.resolve().parents:
                            headers = (
                                {"Cache-Control": "no-cache"}
                                if candidate.name == "index.html"
                                else {"Cache-Control": "public, max-age=31536000, immutable"}
                            )
                            return FileResponse(str(candidate), headers=headers)
                    except (OSError, ValueError):
                        continue
            return JSONResponse({"error": "not found"}, status_code=404)

        # React-only routes bypass the marketing fallback. These are the
        # authenticated app routes plus the auth pages — they must render
        # through React so the auth store runs and the user keeps their
        # session across reloads.
        first_segment = path_lower.strip("/").split("/", 1)[0]
        is_react_only = first_segment in _REACT_ONLY_PREFIXES

        # Serve marketing (Astro) output first (unless React owns this path). Two shapes to check:
        #   /foo      → marketing/dist/foo/index.html   (Astro folder output)
        #   /foo.ext  → marketing/dist/foo.ext          (assets, robots, etc.)
        # Root /      → marketing/dist/index.html
        # If any of these exist the marketing site owns the path. If none
        # do, we fall through to the React SPA below — that's how /features,
        # /pricing, /dashboard, etc. keep working while the A2 migration
        # ports pages one at a time.
        if MARKETING_DIR.exists() and not is_react_only:
            normalized = full_path.strip("/")
            marketing_candidates = []
            if not normalized:
                marketing_candidates.append(MARKETING_DIR / "index.html")
            else:
                marketing_candidates.append(MARKETING_DIR / normalized / "index.html")
                marketing_candidates.append(MARKETING_DIR / normalized)
            for candidate in marketing_candidates:
                try:
                    if candidate.is_file() and MARKETING_DIR in candidate.resolve().parents:
                        # index.html goes out no-cache so copy tweaks land on refresh;
                        # everything else (hashed assets) gets the immutable header.
                        headers = (
                            {"Cache-Control": "no-cache"}
                            if candidate.name == "index.html"
                            else {"Cache-Control": "public, max-age=31536000, immutable"}
                        )
                        return FileResponse(str(candidate), headers=headers)
                except (OSError, ValueError):
                    # resolve() can raise on symlink loops; treat as miss.
                    continue

        # Serve actual static files from dist/
        file_path = STATIC_DIR / full_path
        if file_path.is_file() and STATIC_DIR in file_path.resolve().parents:
            return FileResponse(str(file_path))

        # SPA fallback — index.html for client-side routing
        # Inject SEO meta tags, pre-rendered content, and PostHog key
        import json as _json
        from config import POSTHOG_API_KEY
        from seo import inject_seo
        from fastapi.responses import HTMLResponse

        html_path = STATIC_DIR / "index.html"
        html_content = html_path.read_text()

        # Inject route-specific SEO content (meta tags + crawler-visible HTML)
        route_path = f"/{full_path}" if full_path else "/"
        html_content = inject_seo(html_content, route_path)

        # Inject PostHog analytics key
        if POSTHOG_API_KEY:
            html_content = html_content.replace(
                "if (window.POSTHOG_KEY)",
                f"window.POSTHOG_KEY={_json.dumps(POSTHOG_API_KEY)}; if (window.POSTHOG_KEY)"
            )

        return HTMLResponse(html_content, headers={"Cache-Control": "no-cache"})


if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=port,
        reload=not IS_PRODUCTION,
        workers=int(os.environ.get("WEB_WORKERS", 1)) if IS_PRODUCTION else 1,
    )
