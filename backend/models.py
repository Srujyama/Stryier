import uuid
from datetime import datetime, timezone
from sqlalchemy import String, Float, Boolean, Integer, Text, DateTime, ForeignKey, JSON, Index
from sqlalchemy.orm import Mapped, mapped_column, relationship
from database import Base


def utcnow():
    return datetime.now(timezone.utc)


def new_id():
    return str(uuid.uuid4())


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    email: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    name: Mapped[str] = mapped_column(String(255), default="")
    avatar_url: Mapped[str] = mapped_column(String(500), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    workflows: Mapped[list["Workflow"]] = relationship(back_populates="owner", cascade="all, delete-orphan")
    budget_config: Mapped["BudgetConfig | None"] = relationship(back_populates="user", uselist=False, cascade="all, delete-orphan")
    memories: Mapped[list["Memory"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    integrations: Mapped[list["Integration"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    webhook_endpoints: Mapped[list["WebhookEndpoint"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    api_keys: Mapped[list["PlatformApiKey"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    user_provider_keys: Mapped[list["UserProviderKey"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    team_memberships: Mapped[list["TeamMember"]] = relationship(back_populates="user", foreign_keys="TeamMember.user_id", cascade="all, delete-orphan")
    secrets: Mapped[list["Secret"]] = relationship(back_populates="user", cascade="all, delete-orphan")
    notifications: Mapped[list["Notification"]] = relationship(back_populates="user", cascade="all, delete-orphan")


class Workflow(Base):
    __tablename__ = "workflows"
    __table_args__ = (Index("ix_workflows_user_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    canvas_data: Mapped[dict] = mapped_column(JSON, default=dict)
    budget_limit_per_run: Mapped[float] = mapped_column(Float, default=1.0)
    daily_budget: Mapped[float] = mapped_column(Float, default=10.0)
    monthly_budget: Mapped[float] = mapped_column(Float, default=50.0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=False)
    is_template: Mapped[bool] = mapped_column(Boolean, default=False)
    template_category: Mapped[str] = mapped_column(String(100), default="")
    # Trigger configuration
    trigger_type: Mapped[str] = mapped_column(String(50), default="manual")  # manual, webhook, cron, api
    cron_expression: Mapped[str] = mapped_column(String(100), default="")
    webhook_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("webhook_endpoints.id"), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    owner: Mapped["User"] = relationship(back_populates="workflows")
    runs: Mapped[list["WorkflowRun"]] = relationship(back_populates="workflow", cascade="all, delete-orphan")


class WorkflowRun(Base):
    __tablename__ = "workflow_runs"
    __table_args__ = (
        Index("ix_runs_workflow_status", "workflow_id", "status"),
        Index("ix_runs_started_at", "started_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    workflow_id: Mapped[str] = mapped_column(String(36), ForeignKey("workflows.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(50), default="running")
    current_node_id: Mapped[str] = mapped_column(String(100), default="")
    input_data: Mapped[dict] = mapped_column(JSON, default=dict)
    output_data: Mapped[dict] = mapped_column(JSON, default=dict)
    node_results: Mapped[dict] = mapped_column(JSON, default=dict)
    total_cost: Mapped[float] = mapped_column(Float, default=0.0)
    total_input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    total_output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    triggered_by: Mapped[str] = mapped_column(String(50), default="manual")  # manual, webhook, cron, api
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    workflow: Mapped["Workflow"] = relationship(back_populates="runs")
    approvals: Mapped[list["Approval"]] = relationship(back_populates="run", cascade="all, delete-orphan")


class Approval(Base):
    __tablename__ = "approvals"
    __table_args__ = (Index("ix_approvals_run_status", "run_id", "status"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    run_id: Mapped[str] = mapped_column(String(36), ForeignKey("workflow_runs.id"), nullable=False)
    node_id: Mapped[str] = mapped_column(String(100), nullable=False)
    reason: Mapped[str] = mapped_column(String(50), nullable=False)
    context_data: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(50), default="pending")
    decided_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Timeout configuration
    timeout_minutes: Mapped[int] = mapped_column(Integer, default=0)  # 0 = no timeout
    timeout_action: Mapped[str] = mapped_column(String(20), default="reject")  # approve, reject, skip
    # Optional: assigned reviewer
    assigned_to: Mapped[str | None] = mapped_column(String(255), nullable=True)
    # Output editing
    edited_output: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    run: Mapped["WorkflowRun"] = relationship(back_populates="approvals")


class BudgetConfig(Base):
    __tablename__ = "budget_configs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), unique=True, nullable=False)
    global_monthly_budget: Mapped[float] = mapped_column(Float, default=100.0)
    global_daily_budget: Mapped[float] = mapped_column(Float, default=10.0)
    alert_threshold_pct: Mapped[int] = mapped_column(Integer, default=80)
    current_month_spend: Mapped[float] = mapped_column(Float, default=0.0)
    month_start: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    user: Mapped["User"] = relationship(back_populates="budget_config")


class CostLog(Base):
    """Granular cost tracking per API call"""
    __tablename__ = "cost_logs"
    __table_args__ = (
        Index("ix_costlogs_run_id", "run_id"),
        Index("ix_costlogs_created_at", "created_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    run_id: Mapped[str] = mapped_column(String(36), ForeignKey("workflow_runs.id"), nullable=False)
    node_id: Mapped[str] = mapped_column(String(100), nullable=False)
    provider: Mapped[str] = mapped_column(String(50), nullable=False)
    model: Mapped[str] = mapped_column(String(100), nullable=False)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cost: Mapped[float] = mapped_column(Float, default=0.0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Memory ──

class Memory(Base):
    """Agent memory — stores learned patterns, user preferences, and system insights."""
    __tablename__ = "memories"
    __table_args__ = (Index("ix_memories_user_type", "user_id", "type"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    type: Mapped[str] = mapped_column(String(20), nullable=False)  # user, agent, system
    content: Mapped[str] = mapped_column(Text, nullable=False)
    tags: Mapped[list] = mapped_column(JSON, default=list)
    workflow_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    workflow_name: Mapped[str] = mapped_column(String(255), default="")
    relevance: Mapped[float] = mapped_column(Float, default=1.0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    user: Mapped["User"] = relationship(back_populates="memories")


# ── Integrations / Connections ──

class Integration(Base):
    """OAuth-connected third-party integrations."""
    __tablename__ = "integrations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    provider: Mapped[str] = mapped_column(String(50), nullable=False)  # slack, gmail, sheets, etc.
    status: Mapped[str] = mapped_column(String(20), default="connected")  # connected, disconnected, error
    access_token_encrypted: Mapped[str] = mapped_column(Text, default="")
    refresh_token_encrypted: Mapped[str] = mapped_column(Text, default="")
    token_expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    scopes: Mapped[str] = mapped_column(Text, default="")
    provider_metadata: Mapped[dict] = mapped_column("metadata", JSON, default=dict)  # provider-specific data (workspace name, email, etc.)
    connected_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    user: Mapped["User"] = relationship(back_populates="integrations")


class WebhookEndpoint(Base):
    """Inbound webhook endpoints that receive external events and trigger workflows."""
    __tablename__ = "webhook_endpoints"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)  # wh_xxxx — URL path component
    secret: Mapped[str] = mapped_column(String(255), nullable=False)  # HMAC secret for signature verification
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    events_count: Mapped[int] = mapped_column(Integer, default=0)
    last_triggered_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    user: Mapped["User"] = relationship(back_populates="webhook_endpoints")


# ── API Keys (Platform-level, for triggering workflows via REST) ──

class PlatformApiKey(Base):
    """API keys for programmatic access to Stryda API."""
    __tablename__ = "platform_api_keys"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), default="Default")
    key_hash: Mapped[str] = mapped_column(String(64), nullable=False)  # SHA-256 hash of the raw key
    key_prefix: Mapped[str] = mapped_column(String(20), nullable=False)  # First 12 chars for identification
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    user: Mapped["User"] = relationship(back_populates="api_keys")


# ── User Provider Keys (Anthropic/OpenAI API keys per user) ──

class UserProviderKey(Base):
    """Encrypted API keys for AI providers, stored per-user (BYOK)."""
    __tablename__ = "user_provider_keys"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    provider: Mapped[str] = mapped_column(String(50), nullable=False)  # anthropic, openai
    encrypted_key: Mapped[str] = mapped_column(Text, nullable=False)
    key_prefix: Mapped[str] = mapped_column(String(20), default="")  # For display: "sk-ant-...f8a3"
    is_valid: Mapped[bool] = mapped_column(Boolean, default=True)
    last_tested_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    user: Mapped["User"] = relationship(back_populates="user_provider_keys")


# ── Team ──

class Team(Base):
    """Team / workspace for multi-user collaboration."""
    __tablename__ = "teams"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    owner_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    members: Mapped[list["TeamMember"]] = relationship(back_populates="team", cascade="all, delete-orphan")


class TeamMember(Base):
    """Team membership with role."""
    __tablename__ = "team_members"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    team_id: Mapped[str] = mapped_column(String(36), ForeignKey("teams.id"), nullable=False)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    role: Mapped[str] = mapped_column(String(20), default="editor")  # owner, editor, viewer
    invited_email: Mapped[str] = mapped_column(String(255), default="")
    joined_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    team: Mapped["Team"] = relationship(back_populates="members")
    user: Mapped["User"] = relationship(back_populates="team_memberships")


# ── Secrets Vault ──

class Secret(Base):
    """Encrypted secrets vault. Referenced in workflows as {{$secrets.SECRET_NAME}}."""
    __tablename__ = "secrets"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)  # e.g. STRIPE_API_KEY
    encrypted_value: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    user: Mapped["User"] = relationship(back_populates="secrets")


# ── Notifications ──

class Notification(Base):
    """In-app notifications for approvals, budget alerts, etc."""
    __tablename__ = "notifications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    type: Mapped[str] = mapped_column(String(50), nullable=False)  # approval_required, budget_alert, run_completed, etc.
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    body: Mapped[str] = mapped_column(Text, default="")
    link: Mapped[str] = mapped_column(String(500), default="")
    is_read: Mapped[bool] = mapped_column(Boolean, default=False)
    extra_metadata: Mapped[dict] = mapped_column("metadata", JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    user: Mapped["User"] = relationship(back_populates="notifications")
