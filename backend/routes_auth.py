"""Auth routes — Firebase-based. Sync endpoint + guest demo data seeding."""

import uuid
import random
from datetime import datetime, timezone, timedelta
from fastapi import APIRouter, Depends, Request, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, BudgetConfig, Workflow, WorkflowRun, Approval, CostLog
from auth import get_current_user, verify_firebase_token_sync, get_token_from_request
from schemas import UserOut
from seed import TEMPLATES
from pydantic import BaseModel

router = APIRouter(prefix="/api/auth", tags=["auth"])


class SyncRequest(BaseModel):
    uid: str
    email: str | None = None
    name: str | None = None
    is_guest: bool = False


@router.post("/sync")
async def sync_user(req: SyncRequest, request: Request, db: AsyncSession = Depends(get_db)):
    """Called after Firebase auth — creates/updates local user record and seeds guest data."""
    # Verify the token matches the uid
    token = get_token_from_request(request)
    try:
        claims = verify_firebase_token_sync(token)
    except ValueError as e:
        raise HTTPException(status_code=401, detail=str(e))

    uid = claims["uid"]
    if uid != req.uid:
        raise HTTPException(status_code=401, detail="Token UID mismatch")

    # Find or create user
    result = await db.execute(select(User).where(User.id == uid))
    user = result.scalar_one_or_none()

    if user:
        # Update name/email if changed
        if req.name and req.name != user.name:
            user.name = req.name
        if req.email and req.email != user.email:
            user.email = req.email
        await db.commit()
        return {"status": "updated", "uid": uid}

    # Create new user
    email = req.email or f"anon-{uid[:8]}@stryda.app"
    name = req.name or "User"

    user = User(id=uid, email=email, hashed_password="firebase", name=name)
    db.add(user)
    await db.flush()

    # Budget config
    budget = BudgetConfig(
        user_id=uid,
        global_monthly_budget=100.0,
        alert_threshold_pct=80,
        current_month_spend=0.0,
    )
    db.add(budget)

    # If guest, seed demo data
    if req.is_guest:
        await _seed_guest_data(uid, db)

    await db.commit()
    return {"status": "created", "uid": uid}


@router.get("/me", response_model=UserOut)
async def get_me(user: User = Depends(get_current_user)):
    return UserOut(id=user.id, email=user.email, name=user.name)


async def _seed_guest_data(user_id: str, db: AsyncSession):
    """Seed demo workflows, runs, approvals, and cost data for a guest user."""
    now = datetime.now(timezone.utc)

    for i, tmpl in enumerate(TEMPLATES):
        wf = Workflow(
            user_id=user_id,
            name=tmpl["name"],
            description=tmpl["description"],
            canvas_data=tmpl["canvas_data"],
            budget_limit_per_run=tmpl["budget_limit_per_run"],
            monthly_budget=tmpl["monthly_budget"],
            is_active=i < 2,
            created_at=now - timedelta(days=random.randint(5, 20)),
            updated_at=now - timedelta(hours=random.randint(1, 48)),
        )
        db.add(wf)
        await db.flush()

        statuses = ["completed", "completed", "completed", "paused_hitl", "completed"]
        for j, status in enumerate(statuses):
            cost = round(random.uniform(0.008, 0.12), 4)
            started = now - timedelta(hours=random.randint(1, 72 * (j + 1)))
            run = WorkflowRun(
                workflow_id=wf.id,
                status=status,
                current_node_id=tmpl["canvas_data"]["nodes"][-1]["id"] if status == "completed" else tmpl["canvas_data"]["nodes"][2]["id"],
                input_data={"source": "demo", "ticket_id": f"TK-{random.randint(1000, 9999)}"},
                output_data={"result": "processed"} if status == "completed" else {},
                node_results={},
                total_cost=cost,
                total_input_tokens=random.randint(200, 1500),
                total_output_tokens=random.randint(100, 800),
                started_at=started,
                completed_at=started + timedelta(seconds=random.randint(2, 30)) if status == "completed" else None,
            )
            db.add(run)
            await db.flush()

            for k, node in enumerate(tmpl["canvas_data"]["nodes"]):
                if node["data"].get("type") in ("ai_action", "ai_decision", "ai_transform"):
                    cl = CostLog(
                        run_id=run.id, node_id=node["id"],
                        provider="anthropic",
                        model=["claude-sonnet-4-20250514", "claude-3-haiku-20240307"][k % 2],
                        input_tokens=random.randint(100, 800),
                        output_tokens=random.randint(50, 400),
                        cost=round(cost / 3, 4),
                        created_at=started + timedelta(seconds=k * 3),
                    )
                    db.add(cl)

            if status == "paused_hitl":
                approval = Approval(
                    run_id=run.id,
                    node_id=tmpl["canvas_data"]["nodes"][2]["id"],
                    reason="hitl_gate",
                    context_data={
                        "node_label": tmpl["canvas_data"]["nodes"][2]["data"]["label"],
                        "workflow_name": tmpl["name"],
                        "accumulated_context": {
                            "ticket_id": f"TK-{random.randint(1000, 9999)}",
                            "customer": "Acme Corp",
                            "amount": f"${random.randint(25, 500)}.00",
                            "reason": "Product defect reported within warranty period",
                        },
                    },
                    status="pending",
                    created_at=started,
                )
                db.add(approval)

    # Budget-exceeded approval
    first_wf_result = await db.execute(select(Workflow).where(Workflow.user_id == user_id).limit(1))
    first_wf = first_wf_result.scalar_one_or_none()
    if first_wf:
        budget_run = WorkflowRun(
            workflow_id=first_wf.id, status="paused_budget",
            current_node_id="ai-1",
            input_data={"source": "api", "ticket_id": "TK-7721"},
            total_cost=0.48, total_input_tokens=2100, total_output_tokens=900,
            started_at=now - timedelta(minutes=15),
        )
        db.add(budget_run)
        await db.flush()
        db.add(Approval(
            run_id=budget_run.id, node_id="ai-2", reason="budget_exceeded",
            context_data={
                "current_cost": 0.48, "estimated_additional": 0.15,
                "projected_total": 0.63, "budget_limit": 0.50,
                "node_label": "Validate Refund", "workflow_name": first_wf.name,
            },
            status="pending", created_at=now - timedelta(minutes=15),
        ))

    # Update budget spend
    budget_result = await db.execute(select(BudgetConfig).where(BudgetConfig.user_id == user_id))
    bc = budget_result.scalar_one_or_none()
    if bc:
        bc.current_month_spend = 47.23
