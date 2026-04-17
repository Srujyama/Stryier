from pydantic import BaseModel
from datetime import datetime
from typing import Any


# ── Auth ──
class UserOut(BaseModel):
    id: str
    email: str
    name: str
    avatar_url: str = ""
    plan: str = "free"
    has_ai_access: bool = False


class ProfileUpdate(BaseModel):
    name: str | None = None
    email: str | None = None
    avatar_url: str | None = None


# ── Workflow ──
class WorkflowCreate(BaseModel):
    name: str
    description: str = ""
    canvas_data: dict[str, Any] = {}
    budget_limit_per_run: float = 1.0
    daily_budget: float = 10.0
    monthly_budget: float = 50.0
    trigger_type: str = "manual"
    cron_expression: str = ""


class WorkflowUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    canvas_data: dict[str, Any] | None = None
    budget_limit_per_run: float | None = None
    daily_budget: float | None = None
    monthly_budget: float | None = None
    is_active: bool | None = None
    is_template: bool | None = None
    template_category: str | None = None
    trigger_type: str | None = None
    cron_expression: str | None = None


class WorkflowOut(BaseModel):
    id: str
    name: str
    description: str
    canvas_data: dict[str, Any]
    budget_limit_per_run: float
    daily_budget: float
    monthly_budget: float
    is_active: bool
    is_template: bool
    template_category: str
    trigger_type: str
    cron_expression: str
    webhook_id: str | None = None
    status: str = "draft"
    published_canvas_data: dict[str, Any] = {}
    rate_limit_per_minute: int = 0
    max_execution_timeout_seconds: int = 300
    retry_policy: dict[str, Any] = {}
    compliance_tags: list[str] = []
    created_at: datetime
    updated_at: datetime


# ── Workflow Runs ──
class RunOut(BaseModel):
    id: str
    workflow_id: str
    workflow_name: str = ""
    status: str
    current_node_id: str
    input_data: dict[str, Any]
    output_data: dict[str, Any]
    node_results: dict[str, Any]
    total_cost: float
    total_input_tokens: int
    total_output_tokens: int
    triggered_by: str = "manual"
    started_at: datetime
    completed_at: datetime | None


class RunWorkflowRequest(BaseModel):
    input_data: dict[str, Any] = {}


# ── Approvals ──
class ApprovalOut(BaseModel):
    id: str
    run_id: str
    node_id: str
    node_label: str = ""
    reason: str
    context_data: dict[str, Any]
    status: str
    decided_by: str | None
    decided_at: datetime | None
    timeout_minutes: int = 0
    timeout_action: str = "reject"
    assigned_to: str | None = None
    edited_output: dict[str, Any] | None = None
    notes: str | None = None
    reject_reason: str | None = None
    created_at: datetime


class ApprovalDecision(BaseModel):
    action: str  # approve, reject
    edited_output: dict[str, Any] | None = None  # Optional: edited AI output
    notes: str | None = None  # Optional: decision notes
    reason: str | None = None  # Required when rejecting


# ── Hierarchical budgets ──
class BudgetIn(BaseModel):
    scope: str  # 'account' | 'workflow' | 'run'
    scope_id: str | None = None  # workflow_id when scope is 'workflow' or 'run'
    amount: float
    alert_threshold_pct: int = 80
    enforcement_action: str = "alert_only"  # alert_only | pause_new_runs | require_approval | hard_stop
    reset_cadence: str = "monthly"


class BudgetPatch(BaseModel):
    amount: float | None = None
    alert_threshold_pct: int | None = None
    enforcement_action: str | None = None
    reset_cadence: str | None = None


class BudgetOut(BaseModel):
    id: str
    scope: str
    scope_id: str | None
    amount: float
    alert_threshold_pct: int
    enforcement_action: str
    reset_cadence: str


class PerWorkflowSpend(BaseModel):
    workflow_id: str
    workflow_name: str
    spend: float
    run_count: int
    # ── per-workflow budget resolution ──
    budget_amount: float
    budget_inherited: bool
    utilization_pct: float
    alert_threshold_pct: int
    alert_triggered: bool
    enforcement_action: str


class RunBudgetSummary(BaseModel):
    """Per-workflow default cap for a single run (per-task scope)."""
    workflow_id: str
    workflow_name: str
    amount: float
    alert_threshold_pct: int
    enforcement_action: str
    # Average + max run cost so far this month — the UI shows utilization
    # of the per-run cap against real recent runs.
    avg_run_cost: float
    max_run_cost: float
    run_count: int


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


# ── Memory ──
class MemoryCreate(BaseModel):
    content: str
    type: str = "user"  # user, agent, system
    tags: list[str] = []
    workflow_id: str | None = None
    workflow_name: str = ""


class MemoryOut(BaseModel):
    id: str
    type: str
    content: str
    tags: list[str]
    workflow_id: str | None
    workflow_name: str
    relevance: float
    created_at: datetime


# ── Integrations / Connections ──
class IntegrationOut(BaseModel):
    id: str
    provider: str
    status: str
    scopes: str
    metadata: dict[str, Any]
    connected_at: datetime


class IntegrationConnect(BaseModel):
    provider: str
    access_token: str = ""
    refresh_token: str = ""
    scopes: str = ""
    metadata: dict[str, Any] = {}


# ── Webhooks ──
class WebhookCreate(BaseModel):
    name: str
    workflow_id: str | None = None


class WebhookOut(BaseModel):
    id: str
    name: str
    slug: str
    url: str = ""
    is_active: bool
    events_count: int
    last_triggered_at: datetime | None
    created_at: datetime


# ── Platform API Keys ──
class ApiKeyCreate(BaseModel):
    name: str = "Default"


class ApiKeyOut(BaseModel):
    id: str
    name: str
    key_prefix: str
    last_used_at: datetime | None
    created_at: datetime


class ApiKeyCreated(ApiKeyOut):
    """Returned only on creation — includes the raw key (shown once)."""
    raw_key: str


# ── User Provider Keys (BYOK) ──
class ProviderKeySet(BaseModel):
    provider: str  # anthropic, openai
    api_key: str


class ProviderKeyOut(BaseModel):
    id: str
    provider: str
    key_prefix: str
    is_valid: bool
    last_tested_at: datetime | None
    created_at: datetime


# ── Team ──
class TeamMemberOut(BaseModel):
    id: str
    user_id: str
    name: str = ""
    email: str = ""
    role: str
    joined_at: datetime


class TeamInvite(BaseModel):
    email: str
    role: str = "editor"


# ── Secrets ──
class SecretCreate(BaseModel):
    name: str
    value: str


class SecretOut(BaseModel):
    id: str
    name: str
    created_at: datetime
    updated_at: datetime


# ── Notifications ──
class NotificationOut(BaseModel):
    model_config = {"from_attributes": True}

    id: str
    type: str
    title: str
    body: str
    link: str
    is_read: bool
    metadata: dict[str, Any] = {}
    created_at: datetime

    @classmethod
    def model_validate(cls, obj: Any, **kwargs: Any) -> "NotificationOut":
        """Map the model's extra_metadata field to the schema's metadata field."""
        if hasattr(obj, 'extra_metadata') and not hasattr(obj, 'metadata'):
            # Create a dict copy with the field name mapped
            data = {
                "id": obj.id, "type": obj.type, "title": obj.title,
                "body": obj.body, "link": obj.link, "is_read": obj.is_read,
                "metadata": obj.extra_metadata or {},
                "created_at": obj.created_at,
            }
            return cls(**data)
        return super().model_validate(obj, **kwargs)
