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
        environment="production" if (os.getenv("PRODUCTION") or os.getenv("AWS_EXECUTION_ENV")) else "development",
    )
    logging.getLogger(__name__).info("Sentry initialized")
from fastapi.responses import FileResponse
from database import init_db
from auth import get_current_user, get_current_user_or_api_key
# ── Active routes ──
from routes_auth import router as auth_router
from routes_budget import router as budget_router
from routes_dashboard import router as dashboard_router
from routes_notifications import router as notifications_router
from routes_teams import router as teams_router
from routes_secrets import router as secrets_router
from routes_billing import (
    router as billing_router,
    gov_router as gov_billing_router,
)
from routes_audit import (
    router as audit_router,
    reports_router as audit_report_router,
    dashboard_router as governance_dashboard_router,
    anomalies_router as anomaly_router,
)
from routes_admin import router as admin_router
from routes_files import router as files_router
from routes_policies import router as policies_router
from routes_compliance import router as compliance_router
from routes_risk import router as risk_router
from routes_registry import router as registry_router
from routes_scopes import router as scopes_router
from routes_escalations import router as escalations_router
from routes_ledger import (
    router as ledger_router,
    verify_router as ledger_verify_router,
    admin_verify_router as ledger_admin_verify_router,
)
from routes_slack import router as slack_router
from routes_channels import router as channels_router
from routes_channel_webhooks import router as channel_webhooks_router
from routes_evidence import router as evidence_router
from routes_policy_packs import router as policy_packs_router
from mcp_server import router as mcp_router
from routes_mcp_clients import (
    router as mcp_clients_router,
    public_router as mcp_public_router,
)
from routes_callbacks import router as callbacks_router
from routes_sdk import router as sdk_router
from routes_platform_keys import router as platform_keys_router
from routes_auth_device import router as auth_device_router
from routes_demo import router as public_demo_router
from routes_templates import router as templates_router
from routes_account import router as account_router
from routes_agent_decisions import router as agent_decisions_router
from routes_onboarding import router as onboarding_router
from routes_attestations import (
    public_router as attestations_public_router,
    router as attestations_router,
)

logger = logging.getLogger(__name__)

# Static files directory — built React app (SPA for the authed surface)
STATIC_DIR = Path(__file__).parent.parent / "dist"

# Marketing static output — Astro build under /marketing/dist. Populated
# by `cd marketing && npm run build`. The SPA fallback resolves marketing
# first: if a path has a prerendered Astro page we serve it, otherwise we
# fall through to the React SPA. Missing directory is fine — dev
# environments may not have built Astro yet.
MARKETING_DIR = Path(__file__).parent.parent / "marketing" / "dist"


async def _escalation_expiry_loop():
    """Background loop that marks stale governance escalations as expired.

    Runs every 60 seconds. Any ``Escalation`` row with ``status='pending'`` and
    ``expires_at < now`` is flipped to ``status='expired'`` and the matching
    idempotency row is marked ``rejected`` so the agent's replay returns
    ``action_required`` with a clear expiry reason rather than re-opening a
    stale escalation.
    """
    from database import async_session
    from sqlalchemy import select, update
    from datetime import datetime, timezone
    from models import Escalation

    while True:
        try:
            await asyncio.sleep(60)
            now = datetime.now(timezone.utc)
            async with async_session() as db:
                result = await db.execute(
                    update(Escalation)
                    .where(
                        Escalation.status == "pending",
                        Escalation.expires_at.is_not(None),
                        Escalation.expires_at < now,
                    )
                    .values(status="expired", decided_at=now)
                    .returning(Escalation.id)
                )
                ids = [row[0] for row in result.all()]
                if ids:
                    await db.commit()
                    logger.info("Escalation expiry: marked %d expired", len(ids))
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error(f"Escalation expiry check failed: {e}", exc_info=True)
            await asyncio.sleep(10)


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Fail fast if required env vars are missing in production — better to
    # crash-loop the container than silently boot and 500 on first request.
    from config import validate_config
    validate_config()

    await init_db()

    # Fail boot if any registered MCP tool schema forgot ``additionalProperties: false``.
    # Importing the tools package triggers registration as a side-effect, so the
    # check has to happen after every router that registers tools is in scope.
    import mcp.tools  # noqa: F401 — registration side-effect
    from mcp.pipeline import assert_tool_schemas_locked_down
    assert_tool_schemas_locked_down()

    # Attestation signing key must exist and not be the dev seed in production —
    # unsigned governance decisions fail compliance audits.
    from mcp.attestation_keys import require_attestation_key
    require_attestation_key()

    # Warm the public-demo tenant so the first homepage visitor doesn't pay
    # for the bootstrap (creates the ``demo@stryda.local`` user + seeds the
    # starter refund policies the marketing LiveDemo showcases). Idempotent:
    # subsequent boots are a single SELECT on ``users.email``. Best-effort —
    # a failure here shouldn't block API boot, we'll bootstrap on first
    # request instead.
    try:
        from database import async_session
        from routes_demo import ensure_demo_user
        async with async_session() as _demo_db:
            await ensure_demo_user(_demo_db)
    except Exception as _demo_err:  # noqa: BLE001
        logger.warning("Demo user warm-up failed (will bootstrap on first request): %s", _demo_err)

    # Background loops are owned by the worker tier (backend/worker.py).
    # When ``STRYDA_ROLE=worker`` is deployed as a separate container, the
    # API process must NOT run these — that would double-fire ticks.
    #
    # For dev convenience, setting ``STRYDA_RUN_BACKGROUND_LOOPS=1`` brings
    # them back in-process so a single ``uvicorn main:app`` still exercises
    # escalation expiry without needing to run the worker separately.
    run_background_loops = os.getenv("STRYDA_RUN_BACKGROUND_LOOPS") == "1"
    tasks: list[asyncio.Task] = []
    if run_background_loops:
        tasks.append(asyncio.create_task(_escalation_expiry_loop()))
        logger.info("API tier started background tasks (dev mode)")

    yield

    for task in tasks:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
    if tasks:
        logger.info("Stopped in-process background tasks")


# /docs is reserved for the Astro docs site on docs.stryda.ai, and
# stryda.ai/docs/* redirects there. Move FastAPI's Swagger/ReDoc to
# an internal path so it doesn't intercept the redirect in production
# — we still expose it for developers at /_api-docs.
app = FastAPI(
    title="Stryda API",
    description="Stryda — MCP-native governance and enforcement for AI agents",
    version="0.1.0",
    lifespan=lifespan,
    docs_url="/_api-docs",
    redoc_url="/_api-redoc",
    openapi_url="/_api-openapi.json",
)

from config import ALLOWED_ORIGINS, IS_PRODUCTION, FRONTEND_URL, EMBED_ALLOWED_ORIGINS
import time
from starlette.middleware.base import BaseHTTPMiddleware

# ── Trusted hosts ──────────────────────────────────────────────────────────
# Reject Host-header spoofing in prod (cache poisoning, password-reset link
# poisoning, SSRF against internal services). Dev keeps the wildcard so
# `localhost`, `127.0.0.1`, and tunneling tools (ngrok) still work.
#
# Carve-outs (paths that MUST accept any Host):
#   - /api/health            — ALB health checks send Host: <task-IP>, not
#                              the public hostname. Without this carve-out
#                              the ALB target deregisters us 30 seconds
#                              after launch (HTTP 400 from TrustedHost).
#                              Host-spoofing has no attack value on a
#                              health endpoint that returns a fixed JSON.
#   - /api/.well-known/*     — JWKS / external verifiers may call by IP
#                              or via private-link DNS. The endpoint is
#                              public, cacheable, and doesn't read Host.
class HealthAwareTrustedHost(BaseHTTPMiddleware):
    """TrustedHost with a path allowlist that bypasses validation.

    Wraps the standard ``TrustedHostMiddleware`` so the configured
    ``allowed_hosts`` still apply to every other route — we are not
    relaxing the spoofing defense for the auth, billing, or ledger
    surfaces. Only health + JWKS paths bypass the check.
    """

    BYPASS_PREFIXES: tuple[str, ...] = (
        "/api/health",
        "/api/.well-known/",
    )

    def __init__(self, app, allowed_hosts: list[str]) -> None:
        super().__init__(app)
        self._allowed = [h.lower() for h in allowed_hosts]

    async def dispatch(self, request: Request, call_next):
        path = request.url.path
        if any(path.startswith(p) for p in self.BYPASS_PREFIXES):
            return await call_next(request)
        host = (request.headers.get("host") or "").split(":")[0].lower()
        for allowed in self._allowed:
            if allowed == "*" or host == allowed:
                return await call_next(request)
            if allowed.startswith("*.") and host.endswith(allowed[1:]):
                return await call_next(request)
        from starlette.responses import PlainTextResponse
        return PlainTextResponse("Invalid host header", status_code=400)


if IS_PRODUCTION:
    _trusted_hosts_env = os.getenv("TRUSTED_HOSTS", "stryda.ai,www.stryda.ai,docs.stryda.ai")
    _trusted_hosts = [h.strip() for h in _trusted_hosts_env.split(",") if h.strip()]
    app.add_middleware(HealthAwareTrustedHost, allowed_hosts=_trusted_hosts)

# ── Security headers ───────────────────────────────────────────────────────
# Defaults applied to every response. Skip /api/embed/* (chatbot widget runs
# on customer sites — embedding is the whole point) and /api/.well-known/*
# (JWKS must be cacheable cross-origin by verifiers).
class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response = await call_next(request)
        path = request.url.path
        if path.startswith("/api/embed/"):
            return response
        # Always-safe headers (apply even in dev)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        # Block iframe embedding except for the embed widget path handled above.
        response.headers.setdefault("X-Frame-Options", "DENY")
        # CSP: keep it permissive enough for the SPA + Sentry + Firebase, tight
        # enough to block obvious XSS sinks. SPA bundle is hashed by Vite, so
        # 'self' covers our scripts; 'unsafe-inline' on style-src is unavoidable
        # for Tailwind injections.
        response.headers.setdefault(
            "Content-Security-Policy",
            "default-src 'self'; "
            "img-src 'self' data: https:; "
            "script-src 'self' 'unsafe-inline' https://apis.google.com https://*.firebaseapp.com; "
            "style-src 'self' 'unsafe-inline'; "
            "connect-src 'self' https: wss:; "
            "frame-ancestors 'none'; "
            "base-uri 'self'; "
            "form-action 'self'",
        )
        # HSTS only in prod (browsers ignore it on http://localhost anyway,
        # but emitting it locally trains people not to notice the header).
        if IS_PRODUCTION:
            response.headers.setdefault(
                "Strict-Transport-Security",
                "max-age=31536000; includeSubDomains",
            )
        return response

app.add_middleware(SecurityHeadersMiddleware)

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
# When `allow_credentials=True`, browsers refuse to honor wildcard
# `Access-Control-Allow-Methods` / `Access-Control-Allow-Headers`. Wildcards
# here also widened the CSRF surface — any cross-origin caller could send
# arbitrary methods + headers (Authorization, x-api-key) with credentials
# attached. Pin both lists to what the SPA + SDK actually use.
app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=[
        "Authorization",
        "Content-Type",
        "x-api-key",
        "x-stryda-correlation-id",
        "x-stryda-idempotency-key",
        "x-stryda-tenant",
        "x-requested-with",
    ],
    expose_headers=[
        "x-stryda-correlation-id",
    ],
    max_age=600,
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


@app.exception_handler(Exception)
async def _unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Last-resort 500 handler. Previously any non-``StrydaError`` that
    escaped a route (OperationalError under SQLite contention, a JSON
    serializer edge case, a bug) became a bare 500 with no server-side
    log line — our stress tests caught 42 of these and the ops log was
    silent. The right default is to log the full traceback, record a
    metric bucket, and still return a clean JSON body so the client can
    reason about it.
    """
    import sys as _sys
    import traceback as _tb
    # Belt-and-suspenders: write to stderr directly AND via the logger.
    # stderr is the lowest-level path that isn't blocked by a broken
    # logger configuration, and having both means this handler also
    # debugs itself — if the logger path goes silent we still see the
    # trace in the container's stderr stream.
    _tb_str = _tb.format_exc()
    print(
        f"[unhandled_exception] {request.method} {request.url.path}: {exc}\n{_tb_str}",
        file=_sys.stderr,
        flush=True,
    )
    logger.error(
        "unhandled_exception path=%s method=%s error=%s\n%s",
        request.url.path,
        request.method,
        exc,
        _tb_str,
    )
    try:
        from metrics import record_error
        record_error("unhandled_exception")
    except Exception:  # noqa: BLE001 — metric failure never escalates the original 500
        pass
    return JSONResponse(
        {"error": {"code": "internal_error", "message": "Internal server error"}},
        status_code=500,
    )


# ── /health + /metrics (loadbalancer + Prometheus targets) ──
from health import router as health_router
from metrics import metrics_endpoint

app.include_router(health_router)


@app.get("/metrics", include_in_schema=False)
async def _metrics_scrape():
    return await metrics_endpoint()


# ── Active API routes ──
app.include_router(auth_router)
app.include_router(budget_router)
app.include_router(dashboard_router)
app.include_router(notifications_router)
app.include_router(teams_router)
app.include_router(secrets_router)
app.include_router(billing_router)
app.include_router(audit_router)
app.include_router(admin_router)
app.include_router(files_router)

app.include_router(policies_router)
app.include_router(compliance_router)
app.include_router(risk_router)
app.include_router(registry_router)
app.include_router(governance_dashboard_router)
app.include_router(scopes_router)
app.include_router(escalations_router)
app.include_router(ledger_router)
app.include_router(audit_report_router)
app.include_router(slack_router)
app.include_router(channels_router)
app.include_router(channel_webhooks_router)
app.include_router(gov_billing_router)
app.include_router(evidence_router)
app.include_router(anomaly_router)
app.include_router(policy_packs_router)
app.include_router(mcp_router)
app.include_router(mcp_clients_router)
app.include_router(mcp_public_router)
app.include_router(callbacks_router)
app.include_router(sdk_router)
app.include_router(platform_keys_router)
app.include_router(auth_device_router)
app.include_router(public_demo_router)
app.include_router(templates_router)
app.include_router(account_router)
app.include_router(agent_decisions_router)
app.include_router(onboarding_router)

app.include_router(ledger_verify_router)
app.include_router(ledger_admin_verify_router)

app.include_router(attestations_public_router)
app.include_router(attestations_router)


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
#
# Operator-only debug surface. Captures every record at INFO+ from any logger
# in the process — including cross-tenant traffic — so it is admin-gated.
# The MCP debug story (auth failures, pipeline decisions, audit retries) leans
# on this buffer rendering full structured context, so we explicitly preserve
# `record.name` and any `extra={...}` keys the caller attached.
import collections
_log_buffer: collections.deque = collections.deque(maxlen=5000)

# Stdlib LogRecord attributes that aren't user-attached `extra` data. We
# subtract this set from `record.__dict__` to recover only the keys the
# caller passed in via `logger.warning(..., extra={...})`.
_LOG_RECORD_BUILTIN_ATTRS = frozenset({
    "args", "asctime", "created", "exc_info", "exc_text", "filename",
    "funcName", "levelname", "levelno", "lineno", "message", "module",
    "msecs", "msg", "name", "pathname", "process", "processName",
    "relativeCreated", "stack_info", "thread", "threadName", "taskName",
})

class BufferLogHandler(logging.Handler):
    def emit(self, record):
        try:
            msg = record.getMessage()
        except Exception:
            msg = str(getattr(record, "msg", ""))
        # Surface caller-attached extras (mcp_auth_reason, mcp_client_id, …)
        # so the MCP audit/auth lines render with full diagnostic context.
        extras = {
            k: v for k, v in record.__dict__.items()
            if k not in _LOG_RECORD_BUILTIN_ATTRS and not k.startswith("_")
        }
        _log_buffer.append({
            "time": time.strftime("%H:%M:%S", time.localtime(record.created)),
            "ts_epoch": record.created,
            "level": record.levelname,
            "logger": record.name,
            "msg": msg,
            "extra": extras,
        })

_buf_handler = BufferLogHandler()
_buf_handler.setLevel(logging.INFO)
logging.getLogger().addHandler(_buf_handler)
logger.addHandler(_buf_handler)

@app.get("/api/logs")
async def get_logs(
    n: int = 100,
    logger_prefix: str | None = None,
    level: str | None = None,
    _user=Depends(get_current_user_or_api_key),
):
    """Operator-only: view recent in-memory server logs.

    The ring buffer captures records from every tenant's traffic, so this
    endpoint is admin-gated. Filter by ``?logger_prefix=mcp`` to scope to
    MCP/audit lines, or ``?level=WARNING`` to drop INFO chatter. Bound by
    the buffer cap (5000 records); use CloudWatch / Sentry for retention.
    """
    if not getattr(_user, "is_admin", False):
        from fastapi import HTTPException
        raise HTTPException(status_code=403, detail="Admin access required")
    n = max(1, min(int(n or 100), 5000))
    items = list(_log_buffer)
    if logger_prefix:
        prefix = logger_prefix.strip()
        items = [r for r in items if (r.get("logger") or "").startswith(prefix)]
    if level:
        want = level.strip().upper()
        items = [r for r in items if (r.get("level") or "").upper() == want]
    return {"logs": items[-n:], "total": len(items), "buffer_capacity": _log_buffer.maxlen}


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

        # /pitch/book[...] → /pitch (301). Legacy unlisted path.
        # The pitch deep-dive used to live at /pitch/book; on 2026-04-30
        # it was promoted to /pitch (and the share-friendly artifact at
        # /pitch became /manifesto). Anyone who saved the old link
        # otherwise hits the SPA fallback at /pitch/book — handle the
        # redirect server-side so old shares don't quietly land on the
        # React shell.
        if not docs_subdomain:
            normalized = full_path.strip("/")
            if normalized == "pitch/book" or normalized.startswith("pitch/book/"):
                target = "/pitch"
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
        host="0.0.0.0",  # nosec B104 — container entrypoint; reachable only via ECS/ALB
        port=port,
        reload=not IS_PRODUCTION,
        workers=int(os.environ.get("WEB_WORKERS", 1)) if IS_PRODUCTION else 1,
    )
