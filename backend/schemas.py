from pydantic import BaseModel, EmailStr
from datetime import datetime
from typing import Any


# ── Auth ──
class RegisterRequest(BaseModel):
    email: str
    password: str
    name: str = ""


class LoginRequest(BaseModel):
    email: str
    password: str


class AuthResponse(BaseModel):
    token: str
    user: "UserOut"


class UserOut(BaseModel):
    id: str
    email: str
    name: str


# ── Workflow ──
class WorkflowCreate(BaseModel):
    name: str
    description: str = ""
    canvas_data: dict[str, Any] = {}
    budget_limit_per_run: float = 1.0
    monthly_budget: float = 50.0


class WorkflowUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    canvas_data: dict[str, Any] | None = None
    budget_limit_per_run: float | None = None
    monthly_budget: float | None = None
    is_active: bool | None = None
    is_template: bool | None = None
    template_category: str | None = None


class WorkflowOut(BaseModel):
    id: str
    name: str
    description: str
    canvas_data: dict[str, Any]
    budget_limit_per_run: float
    monthly_budget: float
    is_active: bool
    is_template: bool
    template_category: str
    created_at: datetime
    updated_at: datetime


# ── Workflow Runs ──
class RunOut(BaseModel):
    id: str
    workflow_id: str
    status: str
    current_node_id: str
    input_data: dict[str, Any]
    output_data: dict[str, Any]
    node_results: dict[str, Any]
    total_cost: float
    total_input_tokens: int
    total_output_tokens: int
    started_at: datetime
    completed_at: datetime | None


class RunWorkflowRequest(BaseModel):
    input_data: dict[str, Any] = {}


# ── Approvals ──
class ApprovalOut(BaseModel):
    id: str
    run_id: str
    node_id: str
    reason: str
    context_data: dict[str, Any]
    status: str
    decided_by: str | None
    decided_at: datetime | None
    created_at: datetime


class ApprovalDecision(BaseModel):
    action: str  # "approve" or "reject"


# ── Budget ──
class BudgetConfigUpdate(BaseModel):
    global_monthly_budget: float | None = None
    alert_threshold_pct: int | None = None


class BudgetConfigOut(BaseModel):
    id: str
    global_monthly_budget: float
    alert_threshold_pct: int
    current_month_spend: float


class CostLogOut(BaseModel):
    id: str
    run_id: str
    node_id: str
    provider: str
    model: str
    input_tokens: int
    output_tokens: int
    cost: float
    created_at: datetime


# ── Dashboard ──
class DashboardStats(BaseModel):
    total_workflows: int
    active_workflows: int
    total_runs: int
    runs_today: int
    pending_approvals: int
    total_spend_this_month: float
    budget_remaining: float
    budget_utilization_pct: float
    recent_runs: list[RunOut]
    pending_approval_items: list[ApprovalOut]


# ── Templates ──
class TemplateOut(BaseModel):
    id: str
    name: str
    description: str
    canvas_data: dict[str, Any]
    template_category: str
    created_at: datetime
