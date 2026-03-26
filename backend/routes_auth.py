import uuid
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from database import get_db
from models import User, BudgetConfig, Workflow, WorkflowRun, Approval, CostLog
from auth import hash_password, verify_password, create_token, get_current_user
from schemas import RegisterRequest, LoginRequest, AuthResponse, UserOut
from seed import TEMPLATES
from datetime import datetime, timezone, timedelta
import random

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/register", response_model=AuthResponse)
async def register(req: RegisterRequest, db: AsyncSession = Depends(get_db)):
    existing = await db.execute(select(User).where(User.email == req.email))
    if existing.scalar_one_or_none():
        raise HTTPException(status_code=400, detail="Email already registered")

    user = User(
        email=req.email,
        hashed_password=hash_password(req.password),
        name=req.name,
    )
    db.add(user)
    budget = BudgetConfig(user_id=user.id)
    db.add(budget)
    await db.commit()
    await db.refresh(user)

    token = create_token(user.id)
    return AuthResponse(
        token=token,
        user=UserOut(id=user.id, email=user.email, name=user.name),
    )


@router.post("/login", response_model=AuthResponse)
async def login(req: LoginRequest, db: AsyncSession = Depends(get_db)):
    result = await db.execute(select(User).where(User.email == req.email))
    user = result.scalar_one_or_none()
    if not user or not verify_password(req.password, user.hashed_password):
        raise HTTPException(status_code=401, detail="Invalid credentials")

    token = create_token(user.id)
    return AuthResponse(
        token=token,
        user=UserOut(id=user.id, email=user.email, name=user.name),
    )


@router.post("/guest", response_model=AuthResponse)
async def guest_login(db: AsyncSession = Depends(get_db)):
    """Create a guest account with pre-populated demo data."""
    guest_id = str(uuid.uuid4())[:8]
    email = f"guest-{guest_id}@agentflow.demo"

    user = User(
        email=email,
        hashed_password=hash_password("guest-demo"),
        name=f"Guest User",
    )
    db.add(user)

    budget = BudgetConfig(
        user_id=user.id,
        global_monthly_budget=100.0,
        alert_threshold_pct=80,
        current_month_spend=47.23,
    )
    db.add(budget)
    await db.flush()

    # ── Seed demo workflows with real-looking data ──
    now = datetime.now(timezone.utc)

    for i, tmpl in enumerate(TEMPLATES):
        wf = Workflow(
            user_id=user.id,
            name=tmpl["name"],
            description=tmpl["description"],
            canvas_data=tmpl["canvas_data"],
            budget_limit_per_run=tmpl["budget_limit_per_run"],
            monthly_budget=tmpl["monthly_budget"],
            is_active=i < 2,  # first two are active
            created_at=now - timedelta(days=random.randint(5, 20)),
            updated_at=now - timedelta(hours=random.randint(1, 48)),
        )
        db.add(wf)
        await db.flush()

        # Create demo runs for each workflow
        statuses = ["completed", "completed", "completed", "paused_hitl", "completed"]
        for j, status in enumerate(statuses):
            cost = round(random.uniform(0.008, 0.12), 4)
            inp_tok = random.randint(200, 1500)
            out_tok = random.randint(100, 800)
            started = now - timedelta(hours=random.randint(1, 72 * (j + 1)))
            run = WorkflowRun(
                workflow_id=wf.id,
                status=status,
                current_node_id=tmpl["canvas_data"]["nodes"][-1]["id"] if status == "completed" else tmpl["canvas_data"]["nodes"][2]["id"],
                input_data={"source": "demo", "ticket_id": f"TK-{random.randint(1000,9999)}"},
                output_data={"result": "processed successfully"} if status == "completed" else {},
                node_results={},
                total_cost=cost,
                total_input_tokens=inp_tok,
                total_output_tokens=out_tok,
                started_at=started,
                completed_at=started + timedelta(seconds=random.randint(2, 30)) if status == "completed" else None,
            )
            db.add(run)
            await db.flush()

            # Cost logs for each run
            providers = ["anthropic", "anthropic"]
            models = ["claude-sonnet-4-20250514", "claude-3-haiku-20240307"]
            for k, node in enumerate(tmpl["canvas_data"]["nodes"]):
                if node["data"].get("type") in ("ai_action", "ai_decision", "ai_transform"):
                    node_cost = round(cost / 3, 4)
                    cl = CostLog(
                        run_id=run.id,
                        node_id=node["id"],
                        provider=providers[k % 2],
                        model=models[k % 2],
                        input_tokens=random.randint(100, 800),
                        output_tokens=random.randint(50, 400),
                        cost=node_cost,
                        created_at=started + timedelta(seconds=k * 3),
                    )
                    db.add(cl)

            # Create pending approval for paused runs
            if status == "paused_hitl":
                approval = Approval(
                    run_id=run.id,
                    node_id=tmpl["canvas_data"]["nodes"][2]["id"],
                    reason="hitl_gate",
                    context_data={
                        "node_label": tmpl["canvas_data"]["nodes"][2]["data"]["label"],
                        "workflow_name": tmpl["name"],
                        "accumulated_context": {
                            "ticket_id": f"TK-{random.randint(1000,9999)}",
                            "customer": "Acme Corp",
                            "amount": f"${random.randint(25, 500)}.00",
                            "reason": "Product defect reported within warranty period",
                        },
                    },
                    status="pending",
                    created_at=started,
                )
                db.add(approval)

    # Also add a budget-exceeded approval
    first_wf_result = await db.execute(
        select(Workflow).where(Workflow.user_id == user.id).limit(1)
    )
    first_wf = first_wf_result.scalar_one_or_none()
    if first_wf:
        budget_run = WorkflowRun(
            workflow_id=first_wf.id,
            status="paused_budget",
            current_node_id="ai-1",
            input_data={"source": "api", "ticket_id": "TK-7721"},
            output_data={},
            node_results={},
            total_cost=0.48,
            total_input_tokens=2100,
            total_output_tokens=900,
            started_at=now - timedelta(minutes=15),
        )
        db.add(budget_run)
        await db.flush()

        budget_approval = Approval(
            run_id=budget_run.id,
            node_id="ai-2",
            reason="budget_exceeded",
            context_data={
                "current_cost": 0.48,
                "estimated_additional": 0.15,
                "projected_total": 0.63,
                "budget_limit": 0.50,
                "node_label": "Validate Refund",
                "workflow_name": first_wf.name,
            },
            status="pending",
            created_at=now - timedelta(minutes=15),
        )
        db.add(budget_approval)

    await db.commit()
    await db.refresh(user)

    token = create_token(user.id)
    return AuthResponse(
        token=token,
        user=UserOut(id=user.id, email=user.email, name=user.name),
    )


@router.get("/me", response_model=UserOut)
async def get_me(user: User = Depends(get_current_user)):
    return UserOut(id=user.id, email=user.email, name=user.name)
