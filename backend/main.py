"""
AgentFlow — AI Agent Workflow Platform
Backend server: FastAPI + SQLite + Claude AI

To run:
    cd backend
    pip install -r requirements.txt
    cp .env.example .env   # then edit .env with your API keys
    python main.py
"""

from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from database import init_db
from routes_auth import router as auth_router
from routes_workflows import router as workflows_router
from routes_approvals import router as approvals_router
from routes_budget import router as budget_router
from routes_dashboard import router as dashboard_router
from routes_templates import router as templates_router
from seed import seed_templates


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    await seed_templates()
    yield


app = FastAPI(
    title="AgentFlow API",
    description="AI Agent Workflow Platform — Workflow + HITL + Cost Control",
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://localhost:3000", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)
app.include_router(workflows_router)
app.include_router(approvals_router)
app.include_router(budget_router)
app.include_router(dashboard_router)
app.include_router(templates_router)


@app.get("/api/health")
async def health():
    return {"status": "ok", "service": "agentflow"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
