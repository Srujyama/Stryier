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

# ── Sentry error tracking ──
from config import SENTRY_DSN
if SENTRY_DSN:
    import sentry_sdk
    sentry_sdk.init(
        dsn=SENTRY_DSN,
        traces_sample_rate=0.1,
        profiles_sample_rate=0.1,
        environment="production" if os.getenv("PRODUCTION") or os.getenv("FLY_APP_NAME") else "development",
    )
    logging.getLogger(__name__).info("Sentry initialized")
from fastapi.responses import FileResponse
from database import init_db
from auth import get_current_user
from routes_auth import router as auth_router
from routes_workflows import router as workflows_router
from routes_approvals import router as approvals_router
from routes_budget import router as budget_router
from routes_dashboard import router as dashboard_router
from routes_templates import router as templates_router
from routes_memory import router as memory_router
from routes_notifications import router as notifications_router
from routes_integrations import router as integrations_router
from routes_webhooks import router as webhooks_router
from routes_teams import router as teams_router
from routes_secrets import router as secrets_router
from routes_chatbots import router as chatbots_router, embed_router
from routes_agents import router as agents_router
from routes_tables import router as tables_router
from routes_forms import router as forms_router, form_public_router
from routes_billing import router as billing_router
from routes_audit import router as audit_router
from routes_public_api import router as public_api_router
from routes_admin import router as admin_router
from routes_deploy import router as deploy_router
from routes_import import router as import_router
from routes_compat import router as compat_router
from routes_crm import router as crm_router
from routes_knowledge import router as knowledge_router
from routes_dashboards import router as dashboards_router
from routes_files import router as files_router
from routes_domains import router as domains_router
from routes_api_gateway import router as api_gateway_router
from routes_email import router as email_router
from routes_notification_channels import router as notification_channels_router
from routes_scheduling import router as scheduling_router
from routes_marketplace import router as marketplace_router
from routes_policies import router as policies_router
from routes_compliance import router as compliance_router
from routes_risk import router as risk_router
from routes_registry import router as registry_router
from routes_governance_dashboard import router as governance_dashboard_router
from routes_webhook_governance import router as webhook_governance_router
from routes_scopes import router as scopes_router
from routes_escalations import router as escalations_router
from routes_ledger import router as ledger_router
from routes_platform_connectors import router as platform_connectors_router
from routes_seed import router as seed_router
from routes_audit_report import router as audit_report_router
from routes_slack import router as slack_router
from routes_stripe_governance import router as gov_billing_router, agency_router, setup_router as gov_setup_router
from routes_byok import router as byok_router
from routes_evidence import router as evidence_router
from routes_discovery import router as discovery_router
from routes_semantic_search import router as semantic_search_router
from routes_anomaly import router as anomaly_router
from routes_policy_packs import router as policy_packs_router
from routes_data_lake import router as data_lake_router
from seed import seed_templates

logger = logging.getLogger(__name__)

# Static files directory — built React app
STATIC_DIR = Path(__file__).parent.parent / "dist"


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


async def _cron_scheduler_loop():
    """Background loop that checks for cron-triggered workflows every 60 seconds."""
    from database import async_session
    from sqlalchemy import select
    from models import Workflow, WorkflowRun, new_id
    from engine import execute_workflow
    from croniter import croniter
    from datetime import datetime, timezone

    last_check = datetime.now(timezone.utc)

    while True:
        try:
            await asyncio.sleep(60)
            now = datetime.now(timezone.utc)
            async with async_session() as db:
                result = await db.execute(
                    select(Workflow).where(
                        Workflow.trigger_type == "schedule",
                        Workflow.is_active == True,
                        Workflow.cron_expression != "",
                    )
                )
                workflows = result.scalars().all()

                for wf in workflows:
                    try:
                        cron = croniter(wf.cron_expression, last_check)
                        next_time = cron.get_next(datetime)
                        if next_time <= now:
                            run = WorkflowRun(
                                id=new_id(),
                                workflow_id=wf.id,
                                status="running",
                                input_data={"trigger": "cron", "scheduled_at": now.isoformat()},
                                triggered_by="schedule",
                            )
                            db.add(run)
                            await db.commit()
                            logger.info(f"Cron trigger: starting run for workflow '{wf.name}' ({wf.id})")
                            asyncio.create_task(_cron_run_bg(run.id))
                    except Exception as e:
                        logger.warning(f"Cron check failed for workflow {wf.id}: {e}")

            last_check = now
        except asyncio.CancelledError:
            break
        except Exception as e:
            logger.error(f"Cron scheduler error: {e}", exc_info=True)
            await asyncio.sleep(30)


async def _cron_run_bg(run_id: str):
    from database import async_session
    from engine import execute_workflow
    async with async_session() as db:
        await execute_workflow(run_id, db)


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    await seed_templates()

    # Start background tasks
    expiry_task = asyncio.create_task(_approval_expiry_loop())
    cron_task = asyncio.create_task(_cron_scheduler_loop())
    logger.info("Started background tasks (approval expiry + cron scheduler)")

    yield

    # Shutdown: cancel background tasks
    for task in [expiry_task, cron_task]:
        task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
    logger.info("Stopped background tasks")


app = FastAPI(
    title="Stryda API",
    description="Stryda — Workflow + HITL + Cost Control for AI Agents",
    version="0.1.0",
    lifespan=lifespan,
)

from config import ALLOWED_ORIGINS, IS_PRODUCTION, FRONTEND_URL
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

# Allow any origin for embed widget (chatbot runs on customer websites)
class EmbedCORSMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request, call_next):
        response = await call_next(request)
        if request.url.path.startswith("/api/embed/"):
            response.headers["Access-Control-Allow-Origin"] = "*"
            response.headers["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS"
            response.headers["Access-Control-Allow-Headers"] = "Content-Type"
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

# API routes
app.include_router(auth_router)
app.include_router(workflows_router)
app.include_router(approvals_router)
app.include_router(budget_router)
app.include_router(dashboard_router)
app.include_router(templates_router)
app.include_router(memory_router)
app.include_router(notifications_router)
app.include_router(integrations_router)
app.include_router(webhooks_router)
app.include_router(teams_router)
app.include_router(secrets_router)
app.include_router(chatbots_router)
app.include_router(embed_router)
app.include_router(agents_router)
app.include_router(tables_router)
app.include_router(forms_router)
app.include_router(form_public_router)
app.include_router(billing_router)
app.include_router(audit_router)
app.include_router(public_api_router)
app.include_router(admin_router)
app.include_router(deploy_router)
app.include_router(import_router)
app.include_router(compat_router)
app.include_router(crm_router)
app.include_router(knowledge_router)
app.include_router(dashboards_router)
app.include_router(files_router)
app.include_router(domains_router)
app.include_router(api_gateway_router)
app.include_router(email_router)
app.include_router(notification_channels_router)
app.include_router(scheduling_router)
app.include_router(marketplace_router)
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
app.include_router(seed_router)
app.include_router(audit_report_router)
app.include_router(slack_router)
app.include_router(gov_billing_router)
app.include_router(agency_router)
app.include_router(gov_setup_router)
app.include_router(byok_router)
app.include_router(evidence_router)
app.include_router(discovery_router)
app.include_router(semantic_search_router)
app.include_router(anomaly_router)
app.include_router(data_lake_router)
app.include_router(policy_packs_router)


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


# Serve static frontend in production
if STATIC_DIR.exists():
    # Hashed assets get long cache (1 year) — Vite content-hashes filenames
    @app.get("/assets/{file_path:path}")
    async def serve_asset(file_path: str):
        from fastapi.responses import JSONResponse
        fp = STATIC_DIR / "assets" / file_path
        if fp.is_file():
            return FileResponse(
                str(fp),
                headers={"Cache-Control": "public, max-age=31536000, immutable"},
            )
        # Don't serve index.html for missing assets — return 404 so the browser knows to reload
        return JSONResponse({"error": "Asset not found. Please refresh the page."}, status_code=404)

    @app.get("/favicon.svg")
    async def favicon():
        fp = STATIC_DIR / "favicon.svg"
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

    @app.get("/{full_path:path}")
    async def spa_fallback(request: Request, full_path: str):
        from fastapi.responses import JSONResponse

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
