"""
Stryda — AI Agent Workflow Platform
Backend server: FastAPI + SQLite + Claude AI
Serves both the API and the built React frontend.
"""

import os
import asyncio
import logging
from pathlib import Path
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from database import init_db
from routes_auth import router as auth_router
from routes_workflows import router as workflows_router
from routes_approvals import router as approvals_router
from routes_budget import router as budget_router
from routes_dashboard import router as dashboard_router
from routes_templates import router as templates_router
from routes_memory import router as memory_router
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
            await asyncio.sleep(10)  # Back off on error


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    await seed_templates()

    # Start background approval expiry checker
    expiry_task = asyncio.create_task(_approval_expiry_loop())
    logger.info("Started approval expiry background checker")

    yield

    # Shutdown: cancel background task
    expiry_task.cancel()
    try:
        await expiry_task
    except asyncio.CancelledError:
        pass
    logger.info("Stopped approval expiry background checker")


app = FastAPI(
    title="Stryda API",
    description="Stryda — Workflow + HITL + Cost Control for AI Agents",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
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


@app.get("/api/health")
async def health():
    return {"status": "ok", "service": "stryda"}


# Serve static frontend in production
if STATIC_DIR.exists():
    # Serve static assets (JS, CSS, images)
    app.mount("/assets", StaticFiles(directory=str(STATIC_DIR / "assets")), name="assets")

    # Serve other static files at root (favicon, etc.)
    @app.get("/favicon.svg")
    async def favicon():
        fp = STATIC_DIR / "favicon.svg"
        if fp.exists():
            return FileResponse(str(fp))
        return {"error": "not found"}

    # SPA fallback — serve index.html for all non-API routes
    @app.get("/{full_path:path}")
    async def spa_fallback(request: Request, full_path: str):
        # Don't catch API routes
        if full_path.startswith("api/"):
            return {"error": "not found"}
        # Serve actual files if they exist in dist
        file_path = STATIC_DIR / full_path
        if file_path.is_file():
            return FileResponse(str(file_path))
        # Otherwise serve index.html (SPA routing)
        return FileResponse(str(STATIC_DIR / "index.html"))


if __name__ == "__main__":
    import uvicorn
    port = int(os.environ.get("PORT", 8000))
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=os.environ.get("FLY_APP_NAME") is None)
