import uuid
from datetime import datetime, timezone
from sqlalchemy import String, Float, Boolean, Integer, Text, DateTime, ForeignKey, JSON, Index, text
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
    # Billing
    plan: Mapped[str] = mapped_column(String(20), default="free")  # free, starter, pro, team, enterprise
    stripe_customer_id: Mapped[str] = mapped_column(String(100), default="")
    stripe_subscription_id: Mapped[str] = mapped_column(String(100), default="")
    billing_email: Mapped[str] = mapped_column(String(255), default="")
    trial_ends_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    # Timestamp of the FIRST successful user_defaults seed. Load-bearing:
    # ensure_user_defaults checks this, NOT a row count. Using "zero rows"
    # as a proxy for "never seeded" meant deletion of seeded policies
    # triggered a re-seed on the next GET — users hit an immortal
    # "Refund requires approval" / "Refund hard cap" pair. Once stamped,
    # never re-seed. See backend/user_defaults.py for rationale.
    defaults_seeded_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    workflows: Mapped[list["Workflow"]] = relationship(back_populates="owner", cascade="all, delete-orphan")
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
    # Last timestamp this workflow's cron fired at. Persisted so the scheduler
    # can tell "needs a run" from "already ran recently" across restarts.
    last_cron_fired_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    webhook_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("webhook_endpoints.id"), nullable=True)
    status: Mapped[str] = mapped_column(String(20), default="draft")
    published_canvas_data: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    # Execution policy / governance
    rate_limit_per_minute: Mapped[int] = mapped_column(Integer, default=0)  # 0 = unlimited
    max_execution_timeout_seconds: Mapped[int] = mapped_column(Integer, default=300)
    retry_policy: Mapped[dict] = mapped_column(JSON, default=dict)  # {max_retries, backoff_type, initial_delay_ms}
    compliance_tags: Mapped[list] = mapped_column(JSON, default=list)  # ["gdpr", "hipaa", "sox"]

    owner: Mapped["User"] = relationship(back_populates="workflows")
    runs: Mapped[list["WorkflowRun"]] = relationship(back_populates="workflow", cascade="all, delete-orphan")
    versions: Mapped[list["WorkflowVersion"]] = relationship(back_populates="workflow", cascade="all, delete-orphan")


class WorkflowVersion(Base):
    """Immutable snapshot of a workflow at a point in time."""
    __tablename__ = "workflow_versions"
    __table_args__ = (Index("ix_wf_versions_workflow", "workflow_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    workflow_id: Mapped[str] = mapped_column(String(36), ForeignKey("workflows.id"), nullable=False)
    version_number: Mapped[int] = mapped_column(Integer, nullable=False)
    canvas_data: Mapped[dict] = mapped_column(JSON, default=dict)
    published_by: Mapped[str] = mapped_column(String(255), default="")
    change_summary: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="draft")  # draft, published, archived
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    workflow: Mapped["Workflow"] = relationship(back_populates="versions")


class WorkflowApprovalChain(Base):
    """Multi-step approval chain for workflow changes and high-risk runs."""
    __tablename__ = "workflow_approval_chains"
    __table_args__ = (Index("ix_wf_approval_chains_workflow", "workflow_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    workflow_id: Mapped[str] = mapped_column(String(36), ForeignKey("workflows.id"), nullable=False)
    step_order: Mapped[int] = mapped_column(Integer, nullable=False)
    approver_email: Mapped[str] = mapped_column(String(255), nullable=False)
    approver_role: Mapped[str] = mapped_column(String(50), default="specific_user")  # specific_user, team_role, any_team_member
    is_required: Mapped[bool] = mapped_column(Boolean, default=True)
    timeout_minutes: Mapped[int] = mapped_column(Integer, default=60)
    timeout_action: Mapped[str] = mapped_column(String(20), default="reject")  # approve, reject, escalate
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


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
    node_label: Mapped[str] = mapped_column(String(255), default="")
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
    # Decision notes and reject reason
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    reject_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    run: Mapped["WorkflowRun"] = relationship(back_populates="approvals")


class Budget(Base):
    """Per-scope budget for hierarchical cost control.

    Three scopes are supported:
      - ``account`` — safety-net cap across all workflows. Exactly one per user.
      - ``workflow`` — per-workflow override. scope_id = workflow_id.
      - ``run`` — per-run (per-task) cap for a single workflow. scope_id = workflow_id.

    An enforcement pass walks the most-specific scope first (run → workflow →
    account) and, when multiple scopes trigger, the strictest action wins
    (``hard_stop`` > ``require_approval`` > ``pause_new_runs`` > ``alert_only``).

    ``reset_cadence`` is stored on every row but the UI currently only exposes
    ``monthly``. The column exists so daily/weekly cadences can ship without
    another migration.
    """
    __tablename__ = "budgets"
    __table_args__ = (
        Index("ix_budgets_user", "user_id"),
        Index("ux_budgets_user_scope_scope_id", "user_id", "scope", "scope_id", unique=True),
    )

    # Widened to 64 chars 2026-04-26 (migration 0008). Account-scope rows
    # are inserted with the synthetic id ``account-<uuid>`` (44 chars),
    # which overflowed VARCHAR(36) on Postgres and 500'd /api/governance/
    # dashboard for any user that hadn't been seeded with a Budget yet.
    # See backend/tests/test_governance_dashboard_seeded_user.py and
    # docs/loop-iteration-2026-04-26-budget-id-fix.md.
    id: Mapped[str] = mapped_column(String(64), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    scope: Mapped[str] = mapped_column(String(20), nullable=False)  # 'account' | 'workflow' | 'run'
    scope_id: Mapped[str | None] = mapped_column(String(36), nullable=True)  # workflow_id for 'workflow'/'run', None for 'account'
    amount: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)  # cap, USD
    alert_threshold_pct: Mapped[int] = mapped_column(Integer, nullable=False, default=80)
    enforcement_action: Mapped[str] = mapped_column(String(20), nullable=False, default="alert_only")  # alert_only | pause_new_runs | require_approval | hard_stop
    reset_cadence: Mapped[str] = mapped_column(String(20), nullable=False, default="monthly")  # monthly (daily/weekly reserved)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class BudgetAlertPeriod(Base):
    """Idempotency record — one row per (budget, period) that has already alerted.

    Prevents spamming the same threshold alert every time the enforcement
    check runs inside a period. ``period_key`` is the bucket id the caller
    computed (e.g. ``"2026-04"`` for monthly).
    """
    __tablename__ = "budget_alert_periods"
    __table_args__ = (
        Index("ux_budget_alert_period", "budget_id", "period_key", unique=True),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    budget_id: Mapped[str] = mapped_column(String(36), ForeignKey("budgets.id", ondelete="CASCADE"), nullable=False)
    period_key: Mapped[str] = mapped_column(String(20), nullable=False)
    fired_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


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
    __table_args__ = (
        Index("ux_platform_api_keys_hash", "key_hash", unique=True),
        Index("ix_platform_api_keys_user", "user_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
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


# ── Chatbots ──

class Chatbot(Base):
    """AI chatbot that can be embedded on any website."""
    __tablename__ = "chatbots"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), default="My Chatbot")
    instructions: Mapped[str] = mapped_column(Text, default="You are a helpful assistant.")
    model: Mapped[str] = mapped_column(String(100), default="claude-sonnet-4-20250514")
    welcome_message: Mapped[str] = mapped_column(String(500), default="Hi! How can I help you today?")
    placeholder_text: Mapped[str] = mapped_column(String(255), default="Type a message...")
    # Appearance
    primary_color: Mapped[str] = mapped_column(String(10), default="#7C3AED")
    position: Mapped[str] = mapped_column(String(20), default="bottom-right")
    avatar_url: Mapped[str] = mapped_column(String(500), default="")
    # Knowledge base
    knowledge_text: Mapped[str] = mapped_column(Text, default="")
    knowledge_urls: Mapped[list] = mapped_column(JSON, default=list)
    # Behavior
    max_tokens: Mapped[int] = mapped_column(Integer, default=1024)
    temperature: Mapped[float] = mapped_column(Float, default=0.7)
    # Connected integrations for escalation
    connected_integrations: Mapped[list] = mapped_column(JSON, default=list)
    # Status
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    embed_id: Mapped[str] = mapped_column(String(20), unique=True, default=lambda: "cb_" + new_id()[:12])
    # Governance
    log_retention_days: Mapped[int] = mapped_column(Integer, default=30)
    moderation_enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    moderation_config: Mapped[dict] = mapped_column(JSON, default=dict)  # {block_profanity, block_topics[], escalation_threshold, quality_monitoring}
    feedback_enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    escalation_config: Mapped[dict] = mapped_column(JSON, default=dict)  # {enabled, email, slack_channel, workflow_id, auto_escalate_after_messages}
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    conversations: Mapped[list["ChatbotConversation"]] = relationship(back_populates="chatbot", cascade="all, delete-orphan")


class ChatbotConversation(Base):
    """A conversation between a visitor and a chatbot."""
    __tablename__ = "chatbot_conversations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    chatbot_id: Mapped[str] = mapped_column(String(36), ForeignKey("chatbots.id"), nullable=False)
    session_id: Mapped[str] = mapped_column(String(100), nullable=False)
    messages: Mapped[list] = mapped_column(JSON, default=list)
    visitor_info: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(20), default="active")
    total_tokens: Mapped[int] = mapped_column(Integer, default=0)
    total_cost: Mapped[float] = mapped_column(Float, default=0.0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    chatbot: Mapped["Chatbot"] = relationship(back_populates="conversations")


class ChatbotFeedback(Base):
    """Visitor feedback on chatbot responses."""
    __tablename__ = "chatbot_feedback"
    __table_args__ = (Index("ix_chatbot_feedback_chatbot", "chatbot_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    conversation_id: Mapped[str] = mapped_column(String(36), ForeignKey("chatbot_conversations.id"), nullable=False)
    chatbot_id: Mapped[str] = mapped_column(String(36), nullable=False)
    rating: Mapped[int] = mapped_column(Integer, nullable=False)  # 1-5
    comment: Mapped[str] = mapped_column(Text, default="")
    message_index: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ChatbotModerationLog(Base):
    """Log of moderation actions on chatbot messages."""
    __tablename__ = "chatbot_moderation_logs"
    __table_args__ = (Index("ix_chatbot_mod_chatbot", "chatbot_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    conversation_id: Mapped[str] = mapped_column(String(36), nullable=False)
    chatbot_id: Mapped[str] = mapped_column(String(36), nullable=False)
    message_text: Mapped[str] = mapped_column(Text, default="")
    direction: Mapped[str] = mapped_column(String(10), default="inbound")  # inbound, outbound
    violation_type: Mapped[str] = mapped_column(String(50), nullable=False)  # profanity, off_topic, pii, harmful, blocked_topic
    action_taken: Mapped[str] = mapped_column(String(20), nullable=False)  # blocked, flagged, escalated, redacted
    confidence: Mapped[float] = mapped_column(Float, default=1.0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── AI Agents ──

class Agent(Base):
    """Autonomous AI agent that can take actions across connected apps."""
    __tablename__ = "agents"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), default="My Agent")
    goal: Mapped[str] = mapped_column(Text, default="")
    instructions: Mapped[str] = mapped_column(Text, default="")
    model: Mapped[str] = mapped_column(String(100), default="claude-sonnet-4-20250514")
    # Tool access
    allowed_integrations: Mapped[list] = mapped_column(JSON, default=list)
    allowed_actions: Mapped[list] = mapped_column(JSON, default=list)
    # Guardrails
    require_approval: Mapped[bool] = mapped_column(Boolean, default=False)
    max_actions_per_run: Mapped[int] = mapped_column(Integer, default=10)
    max_cost_per_run: Mapped[float] = mapped_column(Float, default=1.0)
    # Trigger
    trigger_type: Mapped[str] = mapped_column(String(20), default="manual")
    cron_expression: Mapped[str] = mapped_column(String(100), default="")
    # Status
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    # Governance
    guardrails_config: Mapped[dict] = mapped_column(JSON, default=dict)  # {pii_detection, pii_action, content_filter_keywords, ...}
    sandbox_mode: Mapped[bool] = mapped_column(Boolean, default=False)
    permission_scopes: Mapped[list] = mapped_column(JSON, default=list)  # ["slack:read", "slack:write", "gmail:send"]
    kill_switch: Mapped[bool] = mapped_column(Boolean, default=False)
    dangerous_action_approval: Mapped[list] = mapped_column(JSON, default=list)  # ["gmail:send", "http_request"]
    # Reputation system
    compliance_score: Mapped[int] = mapped_column(Integer, default=100)
    reputation_tier: Mapped[str] = mapped_column(String(20), default="new")  # new, established, trusted, verified, certified
    identity_hash: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)  # SHA-256, computed once at creation
    total_actions: Mapped[int] = mapped_column(Integer, default=0)
    total_violations: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    runs: Mapped[list["AgentRun"]] = relationship(back_populates="agent", cascade="all, delete-orphan")


class AgentRun(Base):
    """A single execution of an AI agent."""
    __tablename__ = "agent_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    agent_id: Mapped[str] = mapped_column(String(36), ForeignKey("agents.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(30), default="running")
    trigger: Mapped[str] = mapped_column(String(20), default="manual")
    input_data: Mapped[dict] = mapped_column(JSON, default=dict)
    output: Mapped[dict] = mapped_column(JSON, default=dict)
    steps: Mapped[list] = mapped_column(JSON, default=list)
    total_steps: Mapped[int] = mapped_column(Integer, default=0)
    total_tokens: Mapped[int] = mapped_column(Integer, default=0)
    total_cost: Mapped[float] = mapped_column(Float, default=0.0)
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    agent: Mapped["Agent"] = relationship(back_populates="runs")
    action_logs: Mapped[list["AgentActionLog"]] = relationship(back_populates="run", cascade="all, delete-orphan")


class AgentActionLog(Base):
    """Individual action taken by an agent during a run — queryable, indexed."""
    __tablename__ = "agent_action_logs"
    __table_args__ = (
        Index("ix_agent_action_logs_run_id", "run_id"),
        Index("ix_agent_action_logs_agent_id", "agent_id"),
        Index("ix_agent_action_logs_user_id", "user_id"),
        Index("ix_agent_action_logs_created_at", "created_at"),
        Index("ix_agent_action_logs_gov_ledger", "governance_ledger_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    run_id: Mapped[str] = mapped_column(String(36), ForeignKey("agent_runs.id"), nullable=False)
    agent_id: Mapped[str] = mapped_column(String(36), nullable=False)
    user_id: Mapped[str] = mapped_column(String(36), nullable=False)
    step_number: Mapped[int] = mapped_column(Integer, default=0)
    action_type: Mapped[str] = mapped_column(String(50), default="")  # thought, tool_call, tool_result, error, approval_request
    tool_name: Mapped[str] = mapped_column(String(100), default="")  # slack_send, gmail_send, http_request, etc.
    tool_input: Mapped[dict] = mapped_column(JSON, default=dict)  # sanitized input (no secrets)
    tool_output_summary: Mapped[str] = mapped_column(Text, default="")  # truncated output (first 2000 chars)
    status: Mapped[str] = mapped_column(String(20), default="success")  # success, error, timeout, blocked
    error_message: Mapped[str] = mapped_column(Text, default="")
    error_category: Mapped[str] = mapped_column(String(50), default="")  # api_error, auth_error, timeout, rate_limit, validation, unknown
    duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    cost: Mapped[float] = mapped_column(Float, default=0.0)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    model: Mapped[str] = mapped_column(String(100), default="")
    # Full AI response text for debugging (what the model actually said)
    raw_ai_response: Mapped[str] = mapped_column(Text, default="")
    # Link to AccountabilityLedger entry for governance correlation
    governance_ledger_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    run: Mapped["AgentRun"] = relationship(back_populates="action_logs")


class AgentApproval(Base):
    """Approval gate for dangerous agent actions."""
    __tablename__ = "agent_approvals"
    __table_args__ = (
        Index("ix_agent_approvals_run", "run_id"),
        Index("ix_agent_approvals_status", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    run_id: Mapped[str] = mapped_column(String(36), ForeignKey("agent_runs.id"), nullable=False)
    agent_id: Mapped[str] = mapped_column(String(36), nullable=False)
    user_id: Mapped[str] = mapped_column(String(36), nullable=False)
    action_type: Mapped[str] = mapped_column(String(50), nullable=False)
    tool_name: Mapped[str] = mapped_column(String(100), nullable=False)
    tool_input: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending, approved, rejected
    decided_by: Mapped[str] = mapped_column(String(255), default="")
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Tables (Spreadsheet Database) ──

class Table(Base):
    """User-created database table for storing structured data."""
    __tablename__ = "tables"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), default="Untitled Table")
    description: Mapped[str] = mapped_column(Text, default="")
    fields: Mapped[list] = mapped_column(JSON, default=list)  # [{id, name, type, required, default}]
    views: Mapped[list] = mapped_column(JSON, default=list)   # [{id, name, filters, sort, hidden_fields}]
    record_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    records: Mapped[list["TableRecord"]] = relationship(back_populates="table", cascade="all, delete-orphan")


class TableRecord(Base):
    """A single row in a user table."""
    __tablename__ = "table_records"
    __table_args__ = (Index("ix_table_records_table", "table_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    table_id: Mapped[str] = mapped_column(String(36), ForeignKey("tables.id", ondelete="CASCADE"), nullable=False)
    data: Mapped[dict] = mapped_column(JSON, default=dict)  # {field_id: value}
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    table: Mapped["Table"] = relationship(back_populates="records")


# ── Forms ──

class Form(Base):
    """User-created form that collects data and triggers workflows."""
    __tablename__ = "forms"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), default="Untitled Form")
    description: Mapped[str] = mapped_column(Text, default="")
    fields: Mapped[list] = mapped_column(JSON, default=list)  # [{id, label, type, required, options, placeholder}]
    # Appearance
    primary_color: Mapped[str] = mapped_column(String(10), default="#7C3AED")
    submit_text: Mapped[str] = mapped_column(String(100), default="Submit")
    success_message: Mapped[str] = mapped_column(String(500), default="Thank you for your submission!")
    # Connected table + workflow
    connected_table_id: Mapped[str] = mapped_column(String(36), default="")
    connected_workflow_id: Mapped[str] = mapped_column(String(36), default="")
    # Status
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    slug: Mapped[str] = mapped_column(String(30), unique=True, default=lambda: "f_" + new_id()[:12])
    submission_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    submissions: Mapped[list["FormSubmission"]] = relationship(back_populates="form", cascade="all, delete-orphan")


class FormSubmission(Base):
    """A single form submission from a visitor."""
    __tablename__ = "form_submissions"
    __table_args__ = (Index("ix_form_submissions_form", "form_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    form_id: Mapped[str] = mapped_column(String(36), ForeignKey("forms.id"), nullable=False)
    data: Mapped[dict] = mapped_column(JSON, default=dict)  # {field_id: value}
    visitor_info: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    form: Mapped["Form"] = relationship(back_populates="submissions")


# ── Billing ──

class Subscription(Base):
    """Stripe subscription tracking."""
    __tablename__ = "subscriptions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    plan: Mapped[str] = mapped_column(String(20), nullable=False)  # starter, pro, team, enterprise
    status: Mapped[str] = mapped_column(String(30), default="active")  # active, canceled, past_due, trialing
    stripe_subscription_id: Mapped[str] = mapped_column(String(100), default="")
    stripe_price_id: Mapped[str] = mapped_column(String(100), default="")
    current_period_start: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class Invoice(Base):
    """Payment/invoice history."""
    __tablename__ = "invoices"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    stripe_invoice_id: Mapped[str] = mapped_column(String(100), default="")
    amount_cents: Mapped[int] = mapped_column(Integer, default=0)
    currency: Mapped[str] = mapped_column(String(3), default="usd")
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending, paid, failed
    description: Mapped[str] = mapped_column(String(500), default="")
    invoice_url: Mapped[str] = mapped_column(String(500), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    paid_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


# ── Audit Trail ──

class Deployment(Base):
    """Cloud deployment of a workflow, agent, or chatbot."""
    __tablename__ = "deployments"
    __table_args__ = (
        Index("ix_deployments_user", "user_id"),
        Index("ix_deployments_resource", "resource_type", "resource_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    resource_type: Mapped[str] = mapped_column(String(20), nullable=False)  # workflow, agent, chatbot
    resource_id: Mapped[str] = mapped_column(String(36), nullable=False)
    resource_name: Mapped[str] = mapped_column(String(255), default="")
    deploy_target: Mapped[str] = mapped_column(String(30), default="serverless")  # serverless, container, edge
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending, building, deploying, active, stopped, failed, terminated
    deploy_url: Mapped[str] = mapped_column(String(500), default="")
    region: Mapped[str] = mapped_column(String(30), default="us-east-1")
    config: Mapped[dict] = mapped_column(JSON, default=dict)  # {memory_mb, timeout_seconds, min_instances, max_instances, env_vars}
    cost_estimate_monthly: Mapped[float] = mapped_column(Float, default=0.0)
    actual_cost_mtd: Mapped[float] = mapped_column(Float, default=0.0)  # month-to-date actual cost
    invocations_mtd: Mapped[int] = mapped_column(Integer, default=0)
    last_deployed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    last_invoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class DeploymentLog(Base):
    """Deployment action log."""
    __tablename__ = "deployment_logs"
    __table_args__ = (Index("ix_deploy_logs_deployment", "deployment_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    deployment_id: Mapped[str] = mapped_column(String(36), ForeignKey("deployments.id"), nullable=False)
    action: Mapped[str] = mapped_column(String(30), nullable=False)  # create, build, deploy, scale, stop, error, invoke
    status: Mapped[str] = mapped_column(String(20), default="success")
    details: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Email System ──

class EmailMessage(Base):
    """Sent/received email message — transactional, marketing, or notification."""
    __tablename__ = "email_messages"
    __table_args__ = (
        Index("ix_email_messages_user_id", "user_id"),
        Index("ix_email_messages_status", "status"),
        Index("ix_email_messages_contact_id", "contact_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    direction: Mapped[str] = mapped_column(String(10), default="outbound")  # inbound, outbound
    from_email: Mapped[str] = mapped_column(String(255), default="")
    from_name: Mapped[str] = mapped_column(String(255), default="")
    to_emails: Mapped[list] = mapped_column(JSON, default=list)
    cc_emails: Mapped[list] = mapped_column(JSON, default=list)
    bcc_emails: Mapped[list] = mapped_column(JSON, default=list)
    subject: Mapped[str] = mapped_column(String(500), default="")
    body_html: Mapped[str] = mapped_column(Text, default="")
    body_text: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="draft")  # draft, queued, sending, sent, delivered, bounced, failed
    provider: Mapped[str] = mapped_column(String(20), default="")  # resend, sendgrid, smtp
    provider_message_id: Mapped[str] = mapped_column(String(255), default="")
    opened_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    clicked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    contact_id: Mapped[str | None] = mapped_column(String(36), nullable=True)  # link to CRM contact
    workflow_run_id: Mapped[str | None] = mapped_column(String(36), nullable=True)  # triggered by workflow
    campaign_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("email_campaigns.id"), nullable=True)
    tags: Mapped[list] = mapped_column(JSON, default=list)
    scheduled_for: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


class EmailTemplate(Base):
    """Reusable email template with {{variable}} placeholders."""
    __tablename__ = "email_templates"
    __table_args__ = (Index("ix_email_templates_user_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    subject_template: Mapped[str] = mapped_column(String(500), default="")
    body_template: Mapped[str] = mapped_column(Text, default="")  # supports {{variable}} placeholders
    category: Mapped[str] = mapped_column(String(20), default="transactional")  # transactional, marketing, notification
    variables: Mapped[list] = mapped_column(JSON, default=list)  # list of variable names
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class EmailCampaign(Base):
    """Email campaign — bulk sends to a filtered audience."""
    __tablename__ = "email_campaigns"
    __table_args__ = (Index("ix_email_campaigns_user_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    template_id: Mapped[str] = mapped_column(String(36), ForeignKey("email_templates.id"), nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="draft")  # draft, sending, sent, paused
    audience_filter: Mapped[dict] = mapped_column(JSON, default=dict)  # {tags: [], statuses: [], custom: {}}
    total_recipients: Mapped[int] = mapped_column(Integer, default=0)
    sent_count: Mapped[int] = mapped_column(Integer, default=0)
    open_count: Mapped[int] = mapped_column(Integer, default=0)
    click_count: Mapped[int] = mapped_column(Integer, default=0)
    scheduled_for: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    messages: Mapped[list["EmailMessage"]] = relationship(
        back_populates="campaign", cascade="all, delete-orphan",
        foreign_keys="EmailMessage.campaign_id",
    )


# Add back-reference on EmailMessage
EmailMessage.campaign = relationship("EmailCampaign", back_populates="messages", foreign_keys=[EmailMessage.campaign_id])


# ── Notification Channels & Rules ──

class NotificationChannel(Base):
    """A configured notification delivery channel (email, SMS, Slack, webhook, push)."""
    __tablename__ = "notification_channels"
    __table_args__ = (Index("ix_notification_channels_user_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    channel_type: Mapped[str] = mapped_column(String(20), nullable=False)  # email, sms, slack, webhook, push
    config: Mapped[dict] = mapped_column(JSON, default=dict)  # {email: str, phone: str, slack_webhook: str, webhook_url: str}
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class NotificationRule(Base):
    """Rule that maps a trigger event to notification channels with conditions."""
    __tablename__ = "notification_rules"
    __table_args__ = (Index("ix_notification_rules_user_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    trigger_event: Mapped[str] = mapped_column(String(50), nullable=False)  # workflow_completed, workflow_failed, agent_error, budget_exceeded, approval_needed, deal_stage_changed, form_submitted
    channel_ids: Mapped[list] = mapped_column(JSON, default=list)  # list of NotificationChannel IDs
    conditions: Mapped[dict] = mapped_column(JSON, default=dict)  # {workflow_id: str, min_cost: float, stage: str}
    message_template: Mapped[str] = mapped_column(Text, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuditLog(Base):
    """Immutable audit log entry for compliance and transparency."""
    __tablename__ = "audit_logs"
    __table_args__ = (
        Index("ix_audit_user_created", "user_id", "created_at"),
        Index("ix_audit_resource", "resource_type", "resource_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    action: Mapped[str] = mapped_column(String(50), nullable=False)  # created, updated, deleted, run, approved, rejected, published
    resource_type: Mapped[str] = mapped_column(String(30), nullable=False)  # workflow, chatbot, agent, table, form, approval, run
    resource_id: Mapped[str] = mapped_column(String(36), default="")
    resource_name: Mapped[str] = mapped_column(String(255), default="")
    details: Mapped[dict] = mapped_column(JSON, default=dict)  # {node_id, cost, tokens, duration, inputs, outputs, errors}
    ip_address: Mapped[str] = mapped_column(String(45), default="")
    user_agent: Mapped[str] = mapped_column(String(500), default="")
    integrity_hash: Mapped[str] = mapped_column(String(64), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Plan limits ──
# Base plans: free, cloud (pay per task), self_hosted ($10/mo)
# Add-ons unlock premium features on top of any plan
PLAN_LIMITS = {
    "free":        {"tasks_per_month": 100,   "workflows": 5,   "team_members": 1,  "chatbots": 1,  "agents": 1,  "tables": 3,  "forms": 3,  "ai_models": 3,  "memory_entries": 50,   "audit_retention_days": -1,   "semantic_search": False},
    "cloud":       {"tasks_per_month": 99999, "workflows": 999, "team_members": 1,  "chatbots": 999,"agents": 999,"tables": 999,"forms": 999,"ai_models": 22, "memory_entries": 200,  "audit_retention_days": -1,   "semantic_search": False},
    "self_hosted":  {"tasks_per_month": 99999, "workflows": 999, "team_members": 999,"chatbots": 999,"agents": 999,"tables": 999,"forms": 999,"ai_models": 22, "memory_entries": 99999,"audit_retention_days": -1,   "semantic_search": False},
    "enterprise":  {"tasks_per_month": 99999, "workflows": 999, "team_members": 999,"chatbots": 999,"agents": 999,"tables": 999,"forms": 999,"ai_models": 22, "memory_entries": 99999,"audit_retention_days": -1,   "semantic_search": True},
}
# audit_retention_days = -1 means forever. All data retained indefinitely for every plan.

# Add-on features — each unlocks on top of the base plan
ADDON_FEATURES = {
    "advanced_memory":    {"memory_entries": 99999, "semantic_search": True, "insights": True, "bulk_import": True, "export": True, "similar_search": True},   # $19/mo — Pinecone semantic search, unlimited memories, insights, import/export, similar search
    "audit_compliance":   {"audit_retention_days": 365, "export_access": True, "anomaly_detection": True, "compliance_reports": True},  # $29/mo — full audit trail, compliance export, anomaly detection
    "advanced_analytics": {"analytics_access": True, "export_access": True, "forecast_access": True},  # $19/mo — cost breakdowns, ROI, forecasting
    "priority_support":   {},                                                    # $49/mo — 2hr SLA, Slack channel
    "white_label":        {},                                                    # $29/mo — remove branding, custom domain
    "team_collab":        {"team_members": 25},                                  # $19/mo — 25 members, RBAC
}


# ── Custom Dashboards ──

class Dashboard(Base):
    """User-created analytics dashboard with customizable widgets."""
    __tablename__ = "dashboards"
    __table_args__ = (Index("ix_dashboards_user_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), default="Untitled Dashboard")
    description: Mapped[str] = mapped_column(Text, default="")
    layout: Mapped[list] = mapped_column(JSON, default=list)  # array of widget positions
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    is_shared: Mapped[bool] = mapped_column(Boolean, default=False)
    share_token: Mapped[str | None] = mapped_column(String(64), unique=True, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    widgets: Mapped[list["DashboardWidget"]] = relationship(back_populates="dashboard", cascade="all, delete-orphan")


class DashboardWidget(Base):
    """A single widget on a dashboard — chart, KPI, table, etc."""
    __tablename__ = "dashboard_widgets"
    __table_args__ = (Index("ix_dashboard_widgets_dashboard_id", "dashboard_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    dashboard_id: Mapped[str] = mapped_column(String(36), ForeignKey("dashboards.id", ondelete="CASCADE"), nullable=False)
    widget_type: Mapped[str] = mapped_column(String(30), default="kpi")  # kpi, bar_chart, line_chart, pie_chart, table, metric, counter, list
    title: Mapped[str] = mapped_column(String(255), default="")
    data_source: Mapped[dict] = mapped_column(JSON, default=dict)  # {type, filters, aggregation, field, group_by, time_range}
    config: Mapped[dict] = mapped_column(JSON, default=dict)  # {color, size, format, show_trend}
    position: Mapped[dict] = mapped_column(JSON, default=dict)  # {x, y, w, h}
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    dashboard: Mapped["Dashboard"] = relationship(back_populates="widgets")


# ── File Storage ──

class StoredFile(Base):
    """User-uploaded file stored on disk."""
    __tablename__ = "stored_files"
    __table_args__ = (Index("ix_stored_files_user_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    original_name: Mapped[str] = mapped_column(String(255), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(100), default="application/octet-stream")
    file_size: Mapped[int] = mapped_column(Integer, default=0)
    storage_path: Mapped[str] = mapped_column(Text, nullable=False)
    folder: Mapped[str] = mapped_column(String(255), default="/")
    description: Mapped[str] = mapped_column(Text, default="")
    tags: Mapped[list] = mapped_column(JSON, default=list)
    is_public: Mapped[bool] = mapped_column(Boolean, default=False)
    public_url: Mapped[str] = mapped_column(String(500), default="")
    referenced_by: Mapped[list] = mapped_column(JSON, default=list)  # [{type: "workflow"|"agent"|"chatbot"|"knowledge", id: str}]
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class UserAddon(Base):
    """Tracks active add-on subscriptions per user."""
    __tablename__ = "user_addons"
    __table_args__ = (Index("ix_user_addons_user_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    addon_key: Mapped[str] = mapped_column(String(50), nullable=False)  # advanced_memory, audit_compliance, etc.
    stripe_subscription_id: Mapped[str] = mapped_column(String(100), default="")
    stripe_price_id: Mapped[str] = mapped_column(String(100), default="")
    status: Mapped[str] = mapped_column(String(20), default="active")  # active, canceled, past_due
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, default=False)
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


# ── CRM ──

class CrmCompany(Base):
    """Company record in the CRM."""
    __tablename__ = "crm_companies"
    __table_args__ = (Index("ix_crm_companies_user", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    domain: Mapped[str] = mapped_column(String(255), default="")
    industry: Mapped[str] = mapped_column(String(255), default="")
    size: Mapped[str] = mapped_column(String(50), default="")
    website: Mapped[str] = mapped_column(String(500), default="")
    logo_url: Mapped[str] = mapped_column(String(500), default="")
    address: Mapped[dict] = mapped_column(JSON, default=dict)
    custom_fields: Mapped[dict] = mapped_column(JSON, default=dict)
    tags: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    contacts: Mapped[list["CrmContact"]] = relationship(back_populates="company", cascade="all, delete-orphan")
    deals: Mapped[list["CrmDeal"]] = relationship(back_populates="company", cascade="all, delete-orphan")


class CrmContact(Base):
    """Contact record in the CRM."""
    __tablename__ = "crm_contacts"
    __table_args__ = (
        Index("ix_crm_contacts_user", "user_id"),
        Index("ix_crm_contacts_company", "company_id"),
        Index("ix_crm_contacts_email", "email"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    company_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("crm_companies.id"), nullable=True)
    first_name: Mapped[str] = mapped_column(String(255), default="")
    last_name: Mapped[str] = mapped_column(String(255), default="")
    email: Mapped[str] = mapped_column(String(255), default="")
    phone: Mapped[str] = mapped_column(String(50), default="")
    title: Mapped[str] = mapped_column(String(255), default="")
    avatar_url: Mapped[str] = mapped_column(String(500), default="")
    status: Mapped[str] = mapped_column(String(20), default="lead")  # active, inactive, lead, customer
    source: Mapped[str] = mapped_column(String(20), default="manual")  # manual, form, chatbot, import, workflow
    source_id: Mapped[str] = mapped_column(String(36), default="")
    custom_fields: Mapped[dict] = mapped_column(JSON, default=dict)
    tags: Mapped[list] = mapped_column(JSON, default=list)
    last_contacted_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    company: Mapped["CrmCompany | None"] = relationship(back_populates="contacts")
    activities: Mapped[list["CrmActivity"]] = relationship(back_populates="contact", cascade="all, delete-orphan")
    deals: Mapped[list["CrmDeal"]] = relationship(back_populates="contact", cascade="all, delete-orphan")


class CrmDeal(Base):
    """Deal/opportunity in the CRM pipeline."""
    __tablename__ = "crm_deals"
    __table_args__ = (
        Index("ix_crm_deals_user", "user_id"),
        Index("ix_crm_deals_stage", "stage"),
        Index("ix_crm_deals_contact", "contact_id"),
        Index("ix_crm_deals_company", "company_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    contact_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("crm_contacts.id"), nullable=True)
    company_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("crm_companies.id"), nullable=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    value: Mapped[float] = mapped_column(Float, default=0.0)
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    stage: Mapped[str] = mapped_column(String(30), default="lead")  # lead, qualified, proposal, negotiation, won, lost
    probability: Mapped[int] = mapped_column(Integer, default=0)  # 0-100
    expected_close_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    actual_close_date: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    assigned_to: Mapped[str] = mapped_column(String(255), default="")
    custom_fields: Mapped[dict] = mapped_column(JSON, default=dict)
    tags: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    contact: Mapped["CrmContact | None"] = relationship(back_populates="deals")
    company: Mapped["CrmCompany | None"] = relationship(back_populates="deals")


class CrmActivity(Base):
    """Activity log entry for a CRM contact or deal."""
    __tablename__ = "crm_activities"
    __table_args__ = (
        Index("ix_crm_activities_user", "user_id"),
        Index("ix_crm_activities_contact", "contact_id"),
        Index("ix_crm_activities_deal", "deal_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    contact_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("crm_contacts.id"), nullable=True)
    deal_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("crm_deals.id"), nullable=True)
    type: Mapped[str] = mapped_column(String(30), default="note")  # email_sent, email_received, call, meeting, note, form_submission, chatbot_conversation, workflow_triggered
    subject: Mapped[str] = mapped_column(String(500), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    extra_data: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    contact: Mapped["CrmContact | None"] = relationship(back_populates="activities")


class CrmPipeline(Base):
    """Custom deal pipeline with configurable stages."""
    __tablename__ = "crm_pipelines"
    __table_args__ = (Index("ix_crm_pipelines_user", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    stages: Mapped[list] = mapped_column(JSON, default=list)  # [{id, name, color, probability}]
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Knowledge Base ──

class KnowledgePage(Base):
    """Wiki page in the knowledge base."""
    __tablename__ = "knowledge_pages"
    __table_args__ = (
        Index("ix_knowledge_pages_user", "user_id"),
        Index("ix_knowledge_pages_parent", "parent_id"),
        Index("ix_knowledge_pages_slug", "slug"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    parent_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("knowledge_pages.id"), nullable=True)
    title: Mapped[str] = mapped_column(String(500), nullable=False)
    slug: Mapped[str] = mapped_column(String(500), unique=True, nullable=False)
    content: Mapped[str] = mapped_column(Text, default="")
    icon: Mapped[str] = mapped_column(String(10), default="")
    is_published: Mapped[bool] = mapped_column(Boolean, default=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    tags: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    children: Mapped[list["KnowledgePage"]] = relationship(
        back_populates="parent",
        cascade="all, delete-orphan",
    )
    parent: Mapped["KnowledgePage | None"] = relationship(
        back_populates="children",
        remote_side="KnowledgePage.id",
    )
    files: Mapped[list["KnowledgeFile"]] = relationship(back_populates="page", cascade="all, delete-orphan")


class KnowledgeFile(Base):
    """File attachment on a knowledge page."""
    __tablename__ = "knowledge_files"
    __table_args__ = (Index("ix_knowledge_files_page", "page_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    page_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("knowledge_pages.id"), nullable=True)
    filename: Mapped[str] = mapped_column(String(500), nullable=False)
    file_path: Mapped[str] = mapped_column(String(1000), default="")
    file_size: Mapped[int] = mapped_column(Integer, default=0)
    mime_type: Mapped[str] = mapped_column(String(100), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    page: Mapped["KnowledgePage | None"] = relationship(back_populates="files")


# ── Custom Domains ──

class CustomDomain(Base):
    """Custom domain mapping for user resources."""
    __tablename__ = "custom_domains"
    __table_args__ = (
        Index("ix_custom_domains_user", "user_id"),
        Index("ix_custom_domains_domain", "domain", unique=True),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    domain: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    resource_type: Mapped[str] = mapped_column(String(30), default="chatbot")  # chatbot, form, scheduling, api
    resource_id: Mapped[str] = mapped_column(String(36), default="")
    ssl_status: Mapped[str] = mapped_column(String(20), default="pending")  # pending, active, failed
    verification_token: Mapped[str] = mapped_column(String(64), default="")
    is_verified: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── API Gateway ──

class ApiEndpoint(Base):
    """User-defined API endpoint in the gateway."""
    __tablename__ = "api_endpoints"
    __table_args__ = (
        Index("ix_api_endpoints_user", "user_id"),
        Index("ix_api_endpoints_path", "path"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    path: Mapped[str] = mapped_column(String(500), nullable=False)
    method: Mapped[str] = mapped_column(String(10), default="GET")  # GET, POST, PUT, DELETE
    description: Mapped[str] = mapped_column(Text, default="")
    auth_type: Mapped[str] = mapped_column(String(20), default="none")  # none, api_key, bearer
    rate_limit: Mapped[int] = mapped_column(Integer, default=100)  # per minute
    connected_workflow_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("workflows.id"), nullable=True)
    response_template: Mapped[dict] = mapped_column(JSON, default=dict)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    request_count: Mapped[int] = mapped_column(Integer, default=0)
    last_called_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class ApiGatewayLog(Base):
    """Invocation log for API gateway endpoints."""
    __tablename__ = "api_gateway_logs"
    __table_args__ = (Index("ix_api_gateway_logs_endpoint", "endpoint_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    endpoint_id: Mapped[str] = mapped_column(String(36), ForeignKey("api_endpoints.id"), nullable=False)
    method: Mapped[str] = mapped_column(String(10), default="GET")
    path: Mapped[str] = mapped_column(String(500), default="")
    status_code: Mapped[int] = mapped_column(Integer, default=200)
    request_body: Mapped[dict] = mapped_column(JSON, default=dict)
    response_body: Mapped[dict] = mapped_column(JSON, default=dict)
    ip_address: Mapped[str] = mapped_column(String(50), default="")
    duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Scheduling / Calendar ──

class SchedulingPage(Base):
    """Calendly-like scheduling page for booking meetings."""
    __tablename__ = "scheduling_pages"
    __table_args__ = (
        Index("ix_scheduling_pages_user", "user_id"),
        Index("ix_scheduling_pages_slug", "slug"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    slug: Mapped[str] = mapped_column(String(100), unique=True, nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    duration_minutes: Mapped[int] = mapped_column(Integer, default=30)
    available_hours: Mapped[dict] = mapped_column(JSON, default=dict)  # {monday: [{start: "09:00", end: "17:00"}], ...}
    timezone: Mapped[str] = mapped_column(String(100), default="America/Los_Angeles")
    buffer_minutes: Mapped[int] = mapped_column(Integer, default=15)
    max_days_ahead: Mapped[int] = mapped_column(Integer, default=30)
    primary_color: Mapped[str] = mapped_column(String(10), default="#7C3AED")
    welcome_message: Mapped[str] = mapped_column(Text, default="")
    confirmation_message: Mapped[str] = mapped_column(Text, default="")
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    embed_id: Mapped[str] = mapped_column(String(20), unique=True, default=lambda: "sp_" + new_id()[:12])
    connected_workflow_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("workflows.id"), nullable=True)
    connected_calendar_integration_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("integrations.id"), nullable=True)
    custom_fields: Mapped[list] = mapped_column(JSON, default=list)  # extra fields to collect [{id, label, type, required}]
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    bookings: Mapped[list["Booking"]] = relationship(back_populates="scheduling_page", cascade="all, delete-orphan")


class Booking(Base):
    """A booking/appointment on a scheduling page."""
    __tablename__ = "bookings"
    __table_args__ = (
        Index("ix_bookings_scheduling_page", "scheduling_page_id"),
        Index("ix_bookings_start_time", "start_time"),
        Index("ix_bookings_status", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    scheduling_page_id: Mapped[str] = mapped_column(String(36), ForeignKey("scheduling_pages.id"), nullable=False)
    booker_name: Mapped[str] = mapped_column(String(255), nullable=False)
    booker_email: Mapped[str] = mapped_column(String(255), nullable=False)
    booker_phone: Mapped[str] = mapped_column(String(50), default="")
    start_time: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    end_time: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="confirmed")  # confirmed, cancelled, rescheduled, completed, no_show
    notes: Mapped[str] = mapped_column(Text, default="")
    custom_field_values: Mapped[dict] = mapped_column(JSON, default=dict)
    contact_id: Mapped[str | None] = mapped_column(String(36), ForeignKey("crm_contacts.id"), nullable=True)
    meeting_url: Mapped[str] = mapped_column(String(500), default="")
    cancellation_reason: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    scheduling_page: Mapped["SchedulingPage"] = relationship(back_populates="bookings")


# ── Marketplace ──

class MarketplaceListing(Base):
    """A listing in the marketplace for sharing/selling workflows, agents, chatbots."""
    __tablename__ = "marketplace_listings"
    __table_args__ = (
        Index("ix_marketplace_listings_user", "user_id"),
        Index("ix_marketplace_listings_category", "category"),
        Index("ix_marketplace_listings_status", "status"),
        Index("ix_marketplace_listings_resource", "resource_type", "resource_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    resource_type: Mapped[str] = mapped_column(String(20), nullable=False)  # workflow, agent, chatbot
    resource_id: Mapped[str] = mapped_column(String(36), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    long_description: Mapped[str] = mapped_column(Text, default="")
    icon: Mapped[str] = mapped_column(String(50), default="")
    category: Mapped[str] = mapped_column(String(50), default="operations")  # marketing, sales, support, operations, hr, finance, dev
    tags: Mapped[list] = mapped_column(JSON, default=list)
    pricing_type: Mapped[str] = mapped_column(String(20), default="free")  # free, one_time, subscription
    price_cents: Mapped[int] = mapped_column(Integer, default=0)
    currency: Mapped[str] = mapped_column(String(3), default="USD")
    screenshots: Mapped[list] = mapped_column(JSON, default=list)  # list of URLs
    demo_url: Mapped[str] = mapped_column(String(500), default="")
    documentation: Mapped[str] = mapped_column(Text, default="")
    version: Mapped[str] = mapped_column(String(20), default="1.0.0")
    status: Mapped[str] = mapped_column(String(20), default="draft")  # draft, pending_review, published, rejected, archived
    download_count: Mapped[int] = mapped_column(Integer, default=0)
    rating_avg: Mapped[float] = mapped_column(Float, default=0.0)
    rating_count: Mapped[int] = mapped_column(Integer, default=0)
    is_featured: Mapped[bool] = mapped_column(Boolean, default=False)
    published_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    reviews: Mapped[list["MarketplaceReview"]] = relationship(back_populates="listing", cascade="all, delete-orphan")
    installs: Mapped[list["MarketplaceInstall"]] = relationship(back_populates="listing", cascade="all, delete-orphan")


class MarketplaceReview(Base):
    """Review for a marketplace listing."""
    __tablename__ = "marketplace_reviews"
    __table_args__ = (
        Index("ix_marketplace_reviews_listing", "listing_id"),
        Index("ix_marketplace_reviews_user", "user_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    listing_id: Mapped[str] = mapped_column(String(36), ForeignKey("marketplace_listings.id"), nullable=False)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    rating: Mapped[int] = mapped_column(Integer, nullable=False)  # 1-5
    title: Mapped[str] = mapped_column(String(255), default="")
    body: Mapped[str] = mapped_column(Text, default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    listing: Mapped["MarketplaceListing"] = relationship(back_populates="reviews")


class MarketplaceInstall(Base):
    """Record of a user installing a marketplace listing."""
    __tablename__ = "marketplace_installs"
    __table_args__ = (
        Index("ix_marketplace_installs_listing", "listing_id"),
        Index("ix_marketplace_installs_user", "user_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    listing_id: Mapped[str] = mapped_column(String(36), ForeignKey("marketplace_listings.id"), nullable=False)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    installed_resource_id: Mapped[str] = mapped_column(String(36), default="")  # the cloned resource
    price_paid_cents: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="active")  # active, uninstalled
    installed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    uninstalled_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    listing: Mapped["MarketplaceListing"] = relationship(back_populates="installs")


# ── Governance: Policies ──

class GovernancePolicy(Base):
    """Governance policy with enforcement logic."""
    __tablename__ = "governance_policies"
    __table_args__ = (Index("ix_governance_policies_user", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    policy_type: Mapped[str] = mapped_column(String(50), nullable=False)  # approval, cost_limit, pii_handling, content_filter, rate_limit, timeout
    severity: Mapped[str] = mapped_column(String(20), default="medium")  # critical, high, medium, low
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    status: Mapped[str] = mapped_column(String(20), default="draft")  # active, draft, disabled
    enforcement_action: Mapped[str] = mapped_column(String(20), default="block")  # block, pause, alert, log
    scope: Mapped[str] = mapped_column(String(20), default="all")  # all, workflows, agents, chatbots
    violation_count: Mapped[int] = mapped_column(Integer, default=0)
    last_triggered_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class PolicyViolation(Base):
    """Record of a governance policy violation."""
    __tablename__ = "policy_violations"
    __table_args__ = (
        Index("ix_policy_violations_user", "user_id"),
        Index("ix_policy_violations_policy", "policy_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    policy_id: Mapped[str] = mapped_column(String(36), ForeignKey("governance_policies.id"), nullable=False)
    policy_name: Mapped[str] = mapped_column(String(255), nullable=False)
    system_type: Mapped[str | None] = mapped_column(String(50), nullable=True)
    # F26: widened from VARCHAR(36) to VARCHAR(64) so MCP-synthesized
    # agent_ids ("mcp:<uuid>" = 40 chars) fit. Migration 0009 widens
    # the column on Postgres; SQLite ignores VARCHAR length.
    system_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    system_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    violation_details: Mapped[dict] = mapped_column(JSON, default=dict)
    action_taken: Mapped[str | None] = mapped_column(String(20), nullable=True)
    resolved: Mapped[bool] = mapped_column(Boolean, default=False)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    resolved_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Governance: Compliance ──

class ComplianceFramework(Base):
    """Regulatory compliance framework tracking."""
    __tablename__ = "compliance_frameworks"
    __table_args__ = (Index("ix_compliance_frameworks_user", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    framework_key: Mapped[str] = mapped_column(String(50), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    total_requirements: Mapped[int] = mapped_column(Integer, default=0)
    completed_requirements: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="not_started")
    deadline: Mapped[str | None] = mapped_column(String(50), nullable=True)
    last_updated: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class ComplianceRequirement(Base):
    """Individual requirement within a compliance framework."""
    __tablename__ = "compliance_requirements"
    __table_args__ = (
        Index("ix_compliance_req_user", "user_id"),
        Index("ix_compliance_req_framework", "framework_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    framework_id: Mapped[str] = mapped_column(String(36), ForeignKey("compliance_frameworks.id"), nullable=False)
    framework_key: Mapped[str] = mapped_column(String(50), nullable=False)
    section: Mapped[str] = mapped_column(String(100), nullable=False)
    requirement_text: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="not_met")  # met, partial, not_met, not_applicable
    evidence_notes: Mapped[str] = mapped_column(Text, default="")
    category: Mapped[str] = mapped_column(String(20), default="general")  # developer, deployer, both, general
    # Automated checker fields. auto_status is what the rule engine last produced;
    # manual_override stays True once a human has clicked a status button, so the
    # next recheck leaves their decision alone.
    auto_status: Mapped[str] = mapped_column(String(20), default="")  # "", met, partial, not_met, unknown
    auto_evidence: Mapped[str] = mapped_column(Text, default="")
    manual_override: Mapped[bool] = mapped_column(Boolean, default=False)
    last_auto_checked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Governance: Risk Assessment ──

class RiskAssessment(Base):
    """Risk assessment for an AI system."""
    __tablename__ = "risk_assessments"
    __table_args__ = (Index("ix_risk_assessments_user", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    system_type: Mapped[str] = mapped_column(String(50), nullable=False)
    system_id: Mapped[str] = mapped_column(String(36), nullable=False)
    system_name: Mapped[str] = mapped_column(String(255), nullable=False)
    risk_score: Mapped[int] = mapped_column(Integer, default=0)
    risk_level: Mapped[str] = mapped_column(String(20), default="low")
    factors: Mapped[dict] = mapped_column(JSON, default=dict)
    recommendations: Mapped[list] = mapped_column(JSON, default=list)
    assessed_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


# ── Governance: AI System Registry ──

class AISystemRegistry(Base):
    """Catalog entry for an AI system."""
    __tablename__ = "ai_system_registry"
    __table_args__ = (Index("ix_ai_registry_user", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    system_type: Mapped[str] = mapped_column(String(50), nullable=False)
    model: Mapped[str] = mapped_column(String(100), default="")
    owner: Mapped[str] = mapped_column(String(255), default="")
    department: Mapped[str] = mapped_column(String(100), default="")
    risk_level: Mapped[str] = mapped_column(String(20), default="unassessed")
    status: Mapped[str] = mapped_column(String(20), default="active")
    has_guardrails: Mapped[bool] = mapped_column(Boolean, default=False)
    has_approval_gates: Mapped[bool] = mapped_column(Boolean, default=False)
    has_budget_cap: Mapped[bool] = mapped_column(Boolean, default=False)
    is_customer_facing: Mapped[bool] = mapped_column(Boolean, default=False)
    data_classification: Mapped[str] = mapped_column(String(20), default="internal")
    compliance_tags: Mapped[list] = mapped_column(JSON, default=list)
    linked_system_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    last_active_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    registered_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


# ── Governance Engine Models ──


class AccountabilityLedger(Base):
    """Tamper-evident log of every AI agent action evaluated by the governance engine."""
    __tablename__ = "accountability_ledger"
    __table_args__ = (
        Index("ix_ledger_user_id", "user_id"),
        Index("ix_ledger_agent_id", "agent_id"),
        Index("ix_ledger_created_at", "created_at"),
        Index("ix_ledger_result", "authorization_result"),
        Index("ix_ledger_policy_id", "policy_id"),
        Index("ix_ledger_run_id", "run_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    # ``agent_id`` is polymorphic — can reference either agents.id,
    # discovered_agents.id, or a synthetic ``mcp:<client_id>`` identifier
    # for MCP tool calls (see backend/mcp/policy.py). No FK enforced for
    # that reason; see governance_engine for the dispatch rules. Width 64
    # accommodates the prefix + full 36-char UUID.
    agent_id: Mapped[str] = mapped_column(String(64), nullable=False)
    run_id: Mapped[str] = mapped_column(String(36), default="")  # Links to AgentRun for per-run correlation
    agent_name: Mapped[str] = mapped_column(String(255), default="")
    action_type: Mapped[str] = mapped_column(String(100), nullable=False)  # read, write, delete, send, execute, api_call
    action_detail: Mapped[dict] = mapped_column(JSON, default=dict)
    authorization_result: Mapped[str] = mapped_column(String(20), nullable=False)  # authorized, escalated, denied
    authorization_reason: Mapped[str] = mapped_column(String(500), default="")
    scope_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    policy_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    cost_usd: Mapped[float] = mapped_column(Float, default=0.0)
    tokens_used: Mapped[int] = mapped_column(Integer, default=0)
    model_used: Mapped[str] = mapped_column(String(100), default="")
    duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    input_hash: Mapped[str] = mapped_column(String(64), default="")  # SHA-256 of input
    output_hash: Mapped[str] = mapped_column(String(64), default="")  # SHA-256 of output
    integrity_hash: Mapped[str] = mapped_column(String(64), default="")  # SHA-256 of entire entry for tamper detection
    # [SESSION-2] Per-user hash chain — previous entry's integrity_hash, or "0"*64 genesis.
    # Enables cross-row tamper detection: deleting or reordering a row breaks the chain.
    previous_hash: Mapped[str] = mapped_column(String(64), default="")
    human_reviewer: Mapped[str | None] = mapped_column(String(255), nullable=True)
    source_platform: Mapped[str] = mapped_column(String(50), default="")  # zapier, make, n8n, gumloop, elevenlabs, api, manual
    ip_address: Mapped[str] = mapped_column(String(45), default="")
    scope_snapshot: Mapped[dict] = mapped_column(JSON, default=dict)  # snapshot of scope rules at evaluation time
    # [PLAN #1.1/#1.4] Forensics evidence for the matched rule that drove this
    # decision. Nullable: rows written before the 0006 migration carry NULL
    # and are verified at payload_version=1; rows written after carry the full
    # evidence dict and verify at payload_version=2.
    # Schema: { rule_id, rule_name, matched, expression, decision,
    #           decision_reason, inspected_inputs, scope_id, scope_name,
    #           matched_by, payload_version }. See _serialize_policy_evidence.
    policy_evidence: Mapped[dict | None] = mapped_column(JSON, nullable=True, default=None)
    # [PLAN #1.3] Canonical-payload version. v1 = 9 fields (legacy),
    # v2 = adds policy_evidence to the chain hash. Verifier branches on this
    # so the chain stays valid across schema bumps without retroactively
    # mutating historical hashes.
    payload_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False, server_default="1")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class AuthorizationScope(Base):
    """Defines what an AI agent is allowed to do — action permissions and cost caps."""
    __tablename__ = "authorization_scopes"
    __table_args__ = (Index("ix_scopes_user_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    is_default: Mapped[bool] = mapped_column(Boolean, default=False)
    rules: Mapped[list] = mapped_column(JSON, default=list)
    # rules format: [
    #   { "action_type": "crm_read", "permission": "auto_approve" },
    #   { "action_type": "email_send", "permission": "require_approval" },
    #   { "action_type": "delete_*", "permission": "deny" },
    #   { "action_type": "api_call", "permission": "auto_approve", "cost_limit": 5.0 },
    # ]
    # permission values: auto_approve, require_approval, deny
    cost_caps: Mapped[dict] = mapped_column(JSON, default=dict)
    # { "per_run": 5.0, "daily": 25.0, "monthly": 500.0 }
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class Escalation(Base):
    """An action that requires human review before execution."""
    __tablename__ = "escalations"
    __table_args__ = (
        Index("ix_escalations_user_id", "user_id"),
        Index("ix_escalations_status", "status"),
        Index("ix_escalations_agent_id", "agent_id"),
        Index("ix_escalations_ledger_entry", "ledger_entry_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    # ledger_entry_id: soft reference; the ledger is append-only so rows never
    # vanish, but keeping this un-FK'd avoids circular cascade surprises.
    ledger_entry_id: Mapped[str] = mapped_column(String(36), nullable=False)
    # Width 64 mirrors AccountabilityLedger.agent_id — the MCP pipeline
    # synthesises ``mcp:<client_id>`` (4 + 36 = 40 chars) which would
    # overflow VARCHAR(36) and fail the secondary write inside
    # governance_engine._finalize, rolling back the whole transaction
    # (including the ledger row). Migration 0007 widens this on prod.
    agent_id: Mapped[str] = mapped_column(String(64), nullable=False)
    agent_name: Mapped[str] = mapped_column(String(255), default="")
    action_type: Mapped[str] = mapped_column(String(100), nullable=False)
    action_detail: Mapped[dict] = mapped_column(JSON, default=dict)
    reason: Mapped[str] = mapped_column(String(500), default="")
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending, approved, rejected, expired
    decided_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    decision_notes: Mapped[str] = mapped_column(Text, default="")
    execution_state: Mapped[dict] = mapped_column(JSON, default=dict)  # serialized state for resume
    notification_sent: Mapped[bool] = mapped_column(Boolean, default=False)
    notification_channels: Mapped[list] = mapped_column(JSON, default=list)  # ["slack", "email"]
    # Multi-approver support (Compliance plan)
    required_approvals: Mapped[int] = mapped_column(Integer, default=1)  # how many unique approvers needed
    current_approvals: Mapped[int] = mapped_column(Integer, default=0)  # how many have approved so far
    approval_chain: Mapped[list] = mapped_column(JSON, default=list)  # [{email, decided_at, notes}]
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Platform Connector Models ──


class PlatformConnection(Base):
    """Connection between a user's platform account (Zapier/Make/n8n/Gumloop/ElevenLabs) and Stryda governance."""
    __tablename__ = "platform_connections"
    __table_args__ = (Index("ix_platform_connections_user", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    platform: Mapped[str] = mapped_column(String(20), nullable=False)  # zapier, make, n8n, gumloop, elevenlabs
    status: Mapped[str] = mapped_column(String(20), default="connected")  # connected, disconnected, error
    # Fernet-encrypted at rest. NEVER read directly — go through
    # platform_connection_tokens.get_access_token / set_access_token so
    # decrypt happens and legacy plaintext rows stay backward-compatible.
    # Column names are historical (kept to avoid a schema migration);
    # contents are ciphertext. Size is ~1.33x plaintext + ~100 bytes of
    # Fernet overhead, so 1000 comfortably covers keys up to ~650 chars.
    access_token: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    refresh_token: Mapped[str | None] = mapped_column(String(1000), nullable=True)
    webhook_url: Mapped[str | None] = mapped_column(String(500), nullable=True)  # unique webhook URL
    webhook_secret: Mapped[str | None] = mapped_column(String(100), nullable=True)  # HMAC secret
    discovered_agents: Mapped[int] = mapped_column(Integer, default=0)
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    scope_id: Mapped[str | None] = mapped_column(String(36), nullable=True)  # default scope
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class DiscoveredAgent(Base):
    """An AI agent/workflow discovered on a connected platform."""
    __tablename__ = "discovered_agents"
    __table_args__ = (
        Index("ix_discovered_agents_user", "user_id"),
        Index("ix_discovered_agents_connection", "connection_id"),
        # A given Zap/scenario/workflow can only be "discovered" once per
        # connection — the ingestion code currently handles dedupe in Python,
        # but letting the DB enforce it makes that a guarantee, not a hope.
        Index("ux_discovered_agents_connection_external", "connection_id", "external_id", unique=True),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False)
    connection_id: Mapped[str] = mapped_column(String(36), ForeignKey("platform_connections.id", ondelete="CASCADE"), nullable=False)
    platform: Mapped[str] = mapped_column(String(20), nullable=False)
    external_id: Mapped[str] = mapped_column(String(100), nullable=False)  # Zap ID, scenario ID, workflow ID
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="active")  # active, inactive, paused
    scope_id: Mapped[str | None] = mapped_column(String(36), nullable=True)  # assigned governance scope
    action_count: Mapped[int] = mapped_column(Integer, default=0)
    last_action_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    cost_total: Mapped[float] = mapped_column(Float, default=0.0)
    risk_level: Mapped[str] = mapped_column(String(20), default="unassessed")
    metadata_: Mapped[dict] = mapped_column("metadata", JSON, default=dict)  # platform-specific metadata
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Audit Report Models ──


class AuditReport(Base):
    """Generated PDF audit report with integrity verification."""
    __tablename__ = "audit_reports"
    __table_args__ = (Index("ix_audit_reports_user_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    report_type: Mapped[str] = mapped_column(String(20), nullable=False)  # full, executive, agent
    date_range_start: Mapped[str | None] = mapped_column(String(50), nullable=True)
    date_range_end: Mapped[str | None] = mapped_column(String(50), nullable=True)
    total_actions: Mapped[int] = mapped_column(Integer, default=0)
    total_cost: Mapped[float] = mapped_column(Float, default=0.0)
    governance_score: Mapped[int] = mapped_column(Integer, default=0)
    integrity_hash: Mapped[str] = mapped_column(String(64), nullable=False)  # SHA-256 of the PDF content
    status: Mapped[str] = mapped_column(String(20), default="generated")  # generated, verified, expired
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class SlackConfig(Base):
    """Slack webhook configuration for a user."""
    __tablename__ = "slack_configs"
    __table_args__ = (Index("ix_slack_configs_user_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False, unique=True)
    webhook_url: Mapped[str] = mapped_column(String(500), nullable=False)
    channel: Mapped[str] = mapped_column(String(255), default="")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    test_sent: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Governance Billing ──


class GovernanceSubscription(Base):
    """Stripe-managed subscription for the AI governance product."""
    __tablename__ = "governance_subscriptions"
    __table_args__ = (Index("ix_gov_sub_user_id", "user_id"),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False, unique=True)
    plan: Mapped[str] = mapped_column(String(20), default="free")  # free, starter, professional, enterprise
    stripe_customer_id: Mapped[str] = mapped_column(String(100), default="")
    stripe_subscription_id: Mapped[str] = mapped_column(String(100), default="")
    status: Mapped[str] = mapped_column(String(20), default="active")  # active, past_due, canceled, trialing
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    ai_system_limit: Mapped[int] = mapped_column(Integer, default=3)
    scope_limit: Mapped[int] = mapped_column(Integer, default=1)
    audit_retention_days: Mapped[int] = mapped_column(Integer, default=30)
    features: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


# ── Agency Applications ──


class AgencyApplication(Base):
    """Application from an agency wanting to become a Stryda partner."""
    __tablename__ = "agency_applications"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    agency_name: Mapped[str] = mapped_column(String(255), nullable=False)
    website: Mapped[str] = mapped_column(String(500), default="")
    platform: Mapped[str] = mapped_column(String(50), default="")
    client_count: Mapped[str] = mapped_column(String(50), default="")
    email: Mapped[str] = mapped_column(String(255), nullable=False)
    message: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending, contacted, approved, rejected
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Data Lake — stores every piece of agent run data from all platforms ──


class AgentDataLake(Base):
    """Comprehensive data lake for all agent activity across platforms.

    Every run, step, input, output, error, and metric from Zapier, Make, n8n,
    Gumloop, and ElevenLabs is stored here for safe-keeping.
    """
    __tablename__ = "agent_data_lake"
    __table_args__ = (
        Index("ix_datalake_user_id", "user_id"),
        Index("ix_datalake_agent_id", "agent_id"),
        Index("ix_datalake_platform", "platform"),
        Index("ix_datalake_event_type", "event_type"),
        Index("ix_datalake_created_at", "created_at"),
        Index("ix_datalake_external_run_id", "external_run_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    # Width 64 — see AccountabilityLedger.agent_id + Escalation.agent_id.
    # Synthetic ``mcp:<uuid>`` agent_ids (40 chars) overflow VARCHAR(36)
    # and trigger StringDataRightTruncationError, rolling back the
    # whole _finalize transaction. Migration 0007 widens on prod.
    agent_id: Mapped[str] = mapped_column(String(64), nullable=False)  # DiscoveredAgent or Agent ID
    connection_id: Mapped[str] = mapped_column(String(36), default="")  # PlatformConnection ID
    platform: Mapped[str] = mapped_column(String(20), nullable=False)  # zapier, make, n8n, gumloop, elevenlabs
    external_run_id: Mapped[str] = mapped_column(String(200), default="")  # Platform's run/execution ID
    external_agent_id: Mapped[str] = mapped_column(String(200), default="")  # Zap ID, scenario ID, etc.

    # Event classification
    event_type: Mapped[str] = mapped_column(String(50), nullable=False)
    # run_started, run_completed, run_failed, step_executed, action_authorized,
    # action_denied, action_escalated, error_occurred, cost_logged, webhook_received

    # Run-level data
    run_status: Mapped[str] = mapped_column(String(20), default="")  # running, completed, failed, paused
    run_started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    run_completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    run_duration_ms: Mapped[int] = mapped_column(Integer, default=0)
    total_steps: Mapped[int] = mapped_column(Integer, default=0)

    # Step-level data
    step_number: Mapped[int] = mapped_column(Integer, default=0)
    step_name: Mapped[str] = mapped_column(String(255), default="")
    action_type: Mapped[str] = mapped_column(String(100), default="")

    # Full input/output capture
    input_data: Mapped[dict] = mapped_column(JSON, default=dict)
    output_data: Mapped[dict] = mapped_column(JSON, default=dict)
    error_data: Mapped[dict] = mapped_column(JSON, default=dict)  # error message, stack trace, category

    # Cost and token tracking
    cost_usd: Mapped[float] = mapped_column(Float, default=0.0)
    tokens_in: Mapped[int] = mapped_column(Integer, default=0)
    tokens_out: Mapped[int] = mapped_column(Integer, default=0)
    model_used: Mapped[str] = mapped_column(String(100), default="")

    # Governance decision (if any)
    governance_result: Mapped[str] = mapped_column(String(20), default="")  # authorized, denied, escalated, ""
    governance_reason: Mapped[str] = mapped_column(Text, default="")
    ledger_entry_id: Mapped[str] = mapped_column(String(36), default="")  # Link to AccountabilityLedger
    scope_id: Mapped[str] = mapped_column(String(36), default="")

    # Metadata and raw platform payload
    raw_payload: Mapped[dict] = mapped_column(JSON, default=dict)  # Full raw webhook/API response
    metadata_: Mapped[dict] = mapped_column("metadata", JSON, default=dict)  # Tags, labels, custom fields
    ip_address: Mapped[str] = mapped_column(String(45), default="")
    user_agent: Mapped[str] = mapped_column(String(500), default="")

    # Integrity
    data_hash: Mapped[str] = mapped_column(String(64), default="")  # SHA-256 of input+output for tamper detection

    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


def get_effective_limits(plan: str, active_addons: list[str]) -> dict:
    """Compute effective limits by merging base plan limits with active add-ons."""
    base = dict(PLAN_LIMITS.get(plan, PLAN_LIMITS["free"]))
    for addon_key in active_addons:
        overrides = ADDON_FEATURES.get(addon_key, {})
        for k, v in overrides.items():
            if isinstance(v, bool):
                base[k] = base.get(k, False) or v
            elif isinstance(v, (int, float)):
                base[k] = max(base.get(k, 0), v)
    return base


# ── [SESSION-6: test-harness-obs-scaffold] ─────────────────────────────
# Observability tables live in backend/observability/models.py. Importing
# them here registers the classes against Base.metadata so init_db's
# create_all picks them up on a fresh database without any extra wiring.
# Capture points that write to these tables are landed in Phase 3 by a
# follow-up session; the schema is ready ahead of time on purpose.
from observability.models import AgentTrace, ReasoningSpan  # noqa: E402,F401
# ── [/SESSION-6] ───────────────────────────────────────────────────────


# ── [SESSION-1: token-auth] ────────────────────────────────────────────────
# Tables introduced by the S1 hardening track. Keep them at the end of the
# file so other sessions' marker blocks can land cleanly alongside.


class MCPClientToken(Base):
    """Hashed MCP bearer token issued to a registered client.

    One PlatformConnection (the "MCP client") can have multiple tokens
    across its lifetime — rotation issues a new row and keeps the previous
    one usable for a short overlap before setting ``revoked_at``.

    The plaintext token is *never* stored. It is returned once at create /
    rotate time; afterwards only ``token_prefix`` (the first 12 chars, used
    to narrow the argon2-verify lookup) and metadata are available.
    """

    __tablename__ = "mcp_client_tokens"
    __table_args__ = (
        # Prefix is the hot-path lookup. Indexed so _resolve_bearer can find
        # the candidate row in O(log n) before running argon2.verify once.
        Index("ix_mcp_client_tokens_prefix", "token_prefix"),
        Index("ix_mcp_client_tokens_client", "client_id"),
        Index("ix_mcp_client_tokens_user", "user_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    # The "MCP client" in the onboarding UX is a PlatformConnection row with
    # platform="claude". We keep the FK there so existing audit + connection
    # tooling still works without a second catalog of clients.
    client_id: Mapped[str] = mapped_column(String(36), ForeignKey("platform_connections.id"), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    # First 12 chars of the plaintext. Not a secret — it is shown in the UI so
    # users can visually distinguish which of their tokens they are looking
    # at. Length 12 gives ~72 bits of entropy in the prefix alone, well past
    # the point where a prefix collision is a real concern in one user's set.
    token_prefix: Mapped[str] = mapped_column(String(32), nullable=False)
    label: Mapped[str] = mapped_column(String(120), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # Hard cap; enforced on every resolve. ``None`` means "no hard expiry" —
    # only rotation + explicit revoke end the token's life.
    expires_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    # When a token is issued by rotating a previous one, this points at the
    # previous token's id. The previous token's ``expires_at`` is set to
    # now+5min so in-flight clients keep working during the cutover.
    rotated_from: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("mcp_client_tokens.id"), nullable=True,
    )


class UserToolGrant(Base):
    """Per-user MCP tool grant.

    A missing row defaults to ``allow`` — tools are gated by the registry's
    ``requires_approval`` flag + the governance engine as before. A row with
    ``mode="deny"`` makes the tool invisible to ``tools/list`` and causes
    ``tools/call`` to reject. ``mode="require_approval"`` forces the call
    through the escalation path even if the tool itself is marked safe.
    """

    __tablename__ = "user_tool_grants"
    __table_args__ = (
        Index("ix_user_tool_grants_user", "user_id"),
        # One row per (user, tool) — the PATCH endpoint UPSERTs on this.
        Index("ux_user_tool_grants_user_tool", "user_id", "tool_name", unique=True),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    tool_name: Mapped[str] = mapped_column(String(120), nullable=False)
    # "allow" | "require_approval" | "deny" — string rather than Enum so
    # we can roll new modes out without a SQLite table rebuild.
    mode: Mapped[str] = mapped_column(String(20), nullable=False, default="allow")
    granted_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    # Admin/user id that set the grant. Free-form string so UI-driven grants
    # and bulk-import grants (e.g. "system:compliance-policy") both fit.
    granted_by: Mapped[str] = mapped_column(String(64), default="")


# ── [/SESSION-1] ───────────────────────────────────────────────────────────


# ── [SESSION-4: callbacks-validation-redaction] ─────────────────────────────
class RegisteredCallback(Base):
    """An outbound callback URL the user has explicitly registered for HMAC-
    signed delivery from Stryda. Pre-registration replaces the legacy "any URL
    on the request body" pattern — callers can no longer pivot us into SSRF by
    handing us an internal URL.

    Each row owns one HMAC secret. Rotation issues a new secret and keeps the
    old one accepted for a 10-minute overlap; ``last_rotated_at`` is the cutoff
    used by the receiver verification helper. Revocation is soft (``revoked_at``)
    so historical signed deliveries remain explainable.
    """

    __tablename__ = "registered_callbacks"
    __table_args__ = (
        Index("ix_registered_callbacks_user", "user_id"),
        Index("ix_registered_callbacks_secret_prefix", "secret_prefix"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    label: Mapped[str] = mapped_column(String(200), default="")
    url: Mapped[str] = mapped_column(String(2048), nullable=False)
    secret_hash: Mapped[str] = mapped_column(String(128), nullable=False)
    secret_prefix: Mapped[str] = mapped_column(String(16), default="")
    # Old secret kept around so an in-flight signed request signed with the
    # previous secret still verifies during the 10-minute rotation overlap.
    previous_secret_hash: Mapped[str] = mapped_column(String(128), default="")
    previous_secret_prefix: Mapped[str] = mapped_column(String(16), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_rotated_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
# ── [/SESSION-4] ────────────────────────────────────────────────────────────


# ── [SESSION-5: budgets-ratelimit] ─────────────────────────────────────
# Reservation-based budget enforcement. A reservation is "held" before the
# adapter call, "settled" with the actual cost on success, or "released" on
# failure/timeout. A sweeper expires stale ``held`` rows on read so a crashed
# request can never permanently block the cap.
class BudgetReservation(Base):
    __tablename__ = "budget_reservations"
    __table_args__ = (
        Index("ix_budget_reservations_user", "user_id"),
        Index("ix_budget_reservations_budget", "budget_id"),
        Index("ix_budget_reservations_status_expiry", "status", "expires_at"),
        Index(
            "ux_budget_reservations_idem",
            "user_id", "idempotency_key",
            unique=True,
            sqlite_where=text("idempotency_key IS NOT NULL"),
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    budget_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("budgets.id", ondelete="CASCADE"), nullable=False
    )
    amount_usd: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="held")
    # held | settled | released | expired
    idempotency_key: Mapped[str | None] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    settled_amount_usd: Mapped[float | None] = mapped_column(Float, nullable=True)
    settled_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
# ── [/SESSION-5] ───────────────────────────────────────────────────────


# ── [SESSION-3: idempotency & escalation replay] ───────────────────────────
# Tracks the outcome of every write-side MCP tool call keyed by
# (user_id, idempotency_key). Lets us safely retry after network blips and
# survive the "user clicks Approve twice" race on escalated actions.


class IdempotentExecution(Base):
    """One execution attempt per (user, idempotency_key).

    Pipeline writes this row at call time before doing anything side-effecting.
    Status transitions are:

        pending_approval ──(approve)──> running ──(ok)──> succeeded
                        │                        └─(err)──> failed
                        └─(reject)──> failed
        (no key row)    ──(call)────> running ──> {succeeded|failed}

    ``args_hash`` is a canonical SHA-256 of the sorted-key JSON of the args the
    caller sent. Collisions on the key with a different args_hash are a
    correctness error — the pipeline raises 409.
    ``result_json`` is the structured payload we returned to the MCP client
    on success; replays return it verbatim with ``replayed=true`` spliced in.
    """
    __tablename__ = "idempotent_executions"
    __table_args__ = (
        Index(
            "ux_idempotent_executions_user_key",
            "user_id",
            "idempotency_key",
            unique=True,
        ),
        Index("ix_idempotent_executions_status", "status"),
        Index("ix_idempotent_executions_escalation", "escalation_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
    )
    # client_id is the MCP bearer / PlatformConnection the call came in on.
    # Stored as a plain string (not FK) because we also want to keep rows
    # around after a client is revoked for post-incident forensics.
    client_id: Mapped[str] = mapped_column(String(64), nullable=False, default="")
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    tool_name: Mapped[str] = mapped_column(String(128), nullable=False)
    args_hash: Mapped[str] = mapped_column(String(64), nullable=False)
    # running | succeeded | failed | pending_approval
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="running")
    result_json: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    escalation_id: Mapped[str | None] = mapped_column(String(36), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

# ── [/SESSION-3] ───────────────────────────────────────────────────────────


# ── Compliance audit export (Compliance tier) ──
#
# Two concerns, one feature:
#
# 1. AttestationRecord — persists the full EdDSA JWT at issue time so a
#    third-party auditor replaying the export can verify the signatures
#    offline against the JWKS snapshot bundled in the tarball. Before this
#    table the JWT text was handed to the host and thrown away; only the
#    SHA-256 hash + kid + jti survived in the audit log, which is not
#    enough to re-verify the signature without the host's copy.
#
# 2. JWKSArchiveKey — row per (kid, public key) the product has ever
#    used to sign. Written lazily when a key is first observed; kept
#    forever so exports for older date ranges still find a matching
#    public key. We don't hold rotated-out private material — only the
#    public half, mirroring the in-memory ``STRYDA_ATTESTATION_PREVIOUS_KEYS``
#    mechanism.
#
# 3. ExportJob — async job row for the /compliance/export workflow.
#    Pattern: POST enqueues the row, worker picks it up, writes the
#    assembled tarball to local disk, flips status=completed. The
#    download endpoint streams from disk; a retention sweeper deletes
#    artifacts older than 30 days to satisfy GDPR hygiene.


class AttestationRecord(Base):
    """Persisted copy of every signed attestation JWT issued by the pipeline.

    Written by ``mcp.attestations.issue_attestation`` via a best-effort
    background task so a DB outage still lets the tool call proceed. The
    JWT is the authoritative compliance evidence — ``integrity_hash`` only
    tells you whether a single hash is well-formed, not whether an Ed25519
    signature verifies.
    """

    __tablename__ = "attestation_records"
    __table_args__ = (
        Index("ix_attestation_user_issued", "user_id", "issued_at"),
        Index("ix_attestation_jti", "jti", unique=True),
        Index("ix_attestation_ledger_entry", "ledger_entry_id"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    jti: Mapped[str] = mapped_column(String(64), nullable=False)
    kid: Mapped[str] = mapped_column(String(64), nullable=False)
    jwt: Mapped[str] = mapped_column(Text, nullable=False)
    hash_sha256: Mapped[str] = mapped_column(String(64), nullable=False)
    ledger_entry_id: Mapped[str] = mapped_column(String(36), default="")
    decision: Mapped[str] = mapped_column(String(20), default="")  # authorized | escalated | denied
    tool_name: Mapped[str] = mapped_column(String(128), default="")
    action_type: Mapped[str] = mapped_column(String(100), default="")
    issued_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class JWKSArchiveKey(Base):
    """Public key archive for historical attestation verification.

    Every ``kid`` the product has ever signed with has one row here. When
    the active key rotates, the old row stays (no delete) and a new row
    appears on first use. The compliance export walks this table to
    assemble the JWKS-snapshot.json bundled in the audit tarball so an
    auditor can verify signatures on attestations signed before a
    rotation.
    """

    __tablename__ = "jwks_archive_keys"
    __table_args__ = (Index("ix_jwks_archive_kid", "kid", unique=True),)

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    kid: Mapped[str] = mapped_column(String(64), nullable=False)
    # Raw Ed25519 public key, base64url-no-padding encoded (JWK "x" field).
    public_key_x: Mapped[str] = mapped_column(String(128), nullable=False)
    # Full JWK document as it appears in /.well-known/jwks.json.
    jwk: Mapped[dict] = mapped_column(JSON, default=dict)
    first_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)


class ComplianceExportJob(Base):
    """Async audit-export job (Compliance tier).

    Status lifecycle: ``queued`` → ``running`` → ``completed`` | ``failed``.
    When ``status=completed``, ``artifact_path`` points to the tarball on
    local disk; the download endpoint streams from there. A retention
    sweeper (30 days post-``completed_at``) drops both the DB row and the
    file.
    """

    __tablename__ = "compliance_export_jobs"
    __table_args__ = (
        Index("ix_export_user_created", "user_id", "created_at"),
        Index("ix_export_status", "status"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    # Inputs as submitted — used to re-run the export deterministically.
    start_date: Mapped[str] = mapped_column(String(20), nullable=False)  # ISO date
    end_date: Mapped[str] = mapped_column(String(20), nullable=False)
    agent_ids: Mapped[list] = mapped_column(JSON, default=list)
    include_redacted: Mapped[bool] = mapped_column(Boolean, default=False)
    framework: Mapped[str] = mapped_column(String(40), default="")  # "soc2" | ""
    # Lifecycle.
    status: Mapped[str] = mapped_column(String(20), default="queued")
    progress: Mapped[float] = mapped_column(Float, default=0.0)
    row_count: Mapped[int] = mapped_column(Integer, default=0)
    byte_count: Mapped[int] = mapped_column(Integer, default=0)
    chain_head_hash: Mapped[str] = mapped_column(String(64), default="")
    # File on disk. Absolute path; never rendered to the user.
    artifact_path: Mapped[str] = mapped_column(String(500), default="")
    artifact_sha256: Mapped[str] = mapped_column(String(64), default="")
    # Pre-authenticated download token (random, single-user-scoped).
    download_token: Mapped[str] = mapped_column(String(64), default="")
    error: Mapped[str] = mapped_column(String(1000), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)


# ── Stripe webhook dedup ──


class StripeWebhookEvent(Base):
    """Idempotency row per Stripe ``event.id``.

    Stripe delivers at-least-once. Without this table a retried
    ``checkout.session.completed`` would insert a second Subscription
    row and a retried ``invoice.payment_failed`` would double-flip
    ``past_due``. The handler inserts the row first under a unique
    constraint; a duplicate insert raises IntegrityError which we
    interpret as "already processed" and short-circuit.
    """

    __tablename__ = "stripe_webhook_events"
    __table_args__ = (Index("ix_stripe_webhook_events_created", "created_at"),)

    id: Mapped[str] = mapped_column(String(100), primary_key=True)  # event.id
    event_type: Mapped[str] = mapped_column(String(80), nullable=False)
    processed_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Tool-call usage snapshots (overage billing idempotency) ──


class ToolCallUsageSnapshot(Base):
    """Monthly total of tool calls written to Stripe as a usage record.

    Keyed by (user_id, period_start) with a uniqueness constraint so the
    end-of-month cron is safe to re-run. ``stripe_idempotency_key`` is
    the stable key we passed to Stripe; re-running with the same key
    lands the same row on Stripe's side.
    """

    __tablename__ = "tool_call_usage_snapshots"
    __table_args__ = (
        Index(
            "ux_tool_call_usage_user_period",
            "user_id",
            "period_start",
            unique=True,
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    plan: Mapped[str] = mapped_column(String(20), nullable=False)
    period_start: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    period_end: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    total_tool_calls: Mapped[int] = mapped_column(Integer, default=0)
    included_tool_calls: Mapped[int] = mapped_column(Integer, default=0)
    overage_units_10k: Mapped[int] = mapped_column(Integer, default=0)
    stripe_subscription_item_id: Mapped[str] = mapped_column(String(100), default="")
    stripe_idempotency_key: Mapped[str] = mapped_column(String(120), default="")
    reported_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Escalation channels (multi-platform routing of pipeline escalations) ──
#
# Distinct from the legacy workflow-era ``NotificationChannel``/
# ``NotificationRule`` models above — those belong to the retired
# Zapier-clone surface. This pair backs the MCP pipeline's escalation
# fan-out to Slack / Telegram / WhatsApp / SMS / Discord / email /
# generic webhook.


class EscalationChannel(Base):
    """A user-configured channel that receives escalation + denial alerts.

    One row per (user, channel) — severity filtering is stored on the
    row, not fanned out per message. Secret config (Twilio tokens,
    Telegram bot tokens, webhook HMAC secrets) is Fernet-encrypted at
    rest via ``backend/encryption.py`` before landing in ``config``.

    Plan-gate: ``backend/channels/limits.py`` caps how many of these a
    given plan can have. Starter = 1, email only. Governance = 5.
    Compliance = unlimited.
    """

    __tablename__ = "escalation_channels"
    __table_args__ = (
        Index("ix_esc_channels_user", "user_id"),
        Index("ix_esc_channels_kind", "user_id", "kind"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=False
    )
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    # slack | telegram | whatsapp | sms | discord | email | webhook
    name: Mapped[str] = mapped_column(String(200), default="")
    # Opaque per-kind dict. Sensitive fields are Fernet-encrypted; see
    # backend/channels/<kind>.py for the schema each adapter expects.
    config: Mapped[dict] = mapped_column(JSON, default=dict)
    verified_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    # Emails / Slack usernames / Discord user IDs allowed to approve.
    # Empty list ⇒ any authenticated teammate on the account may approve.
    approver_user_ids: Mapped[list] = mapped_column(JSON, default=list)
    # Severities this channel receives — subset of
    # ["low", "medium", "high", "critical"]. Empty = all.
    severity_filters: Mapped[list] = mapped_column(JSON, default=list)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=utcnow, onupdate=utcnow
    )


class EscalationChannelMessage(Base):
    """One outbound send per (channel, escalation).

    Carries the provider's message id (Slack ``ts``, Telegram
    ``message_id``, Twilio SID, etc.) so inbound webhooks can resolve a
    reply back to the originating escalation. ``state`` tracks delivery
    lifecycle so the UI can render per-channel status; failures stay in
    ``failed`` with ``reply_payload_redacted`` carrying the error.
    """

    __tablename__ = "escalation_channel_messages"
    __table_args__ = (
        Index("ix_esc_channel_messages_channel", "channel_id"),
        Index(
            "ix_esc_channel_messages_escalation", "escalation_id"
        ),
        Index(
            "ix_esc_channel_messages_external_msg",
            "channel_id",
            "external_message_id",
        ),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    channel_id: Mapped[str] = mapped_column(
        String(36),
        ForeignKey("escalation_channels.id", ondelete="CASCADE"),
        nullable=False,
    )
    escalation_id: Mapped[str] = mapped_column(String(36), nullable=False)
    external_message_id: Mapped[str] = mapped_column(String(200), default="")
    state: Mapped[str] = mapped_column(String(20), default="sent")
    # sent | delivered | replied | failed
    sent_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    replied_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    reply_payload_redacted: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


class OnboardingRequest(Base):
    """Inbound "Request access" submission from the marketing /onboarding form.

    Public, unauthenticated POST /api/onboarding-request inserts one row
    per submission. There is no UI for managing these inside the app yet
    — they're surfaced by Slack webhook + email at submit time. The row
    exists so a) we have a permanent record beyond the notification
    medium, and b) we can bulk-export to a CRM later without losing the
    backlog.

    Anti-abuse: the route is rate-limited per-IP, and we store the
    submitter's IP + UA so a future audit can spot bot floods. We do
    NOT store any other request headers — no cookies, no referer,
    nothing fingerprintable beyond what we need for abuse triage.
    """

    __tablename__ = "onboarding_requests"
    __table_args__ = (
        Index("ix_onboarding_requests_created", "created_at"),
        Index("ix_onboarding_requests_email", "email"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    company: Mapped[str] = mapped_column(String(200), default="")
    # Free-form "tell us about your agents" textarea. Capped server-side
    # to 4000 chars so a single accidental paste of a JSON dump doesn't
    # bloat the table.
    message: Mapped[str] = mapped_column(Text, default="")
    # Optional self-reported agent count. -1 means "not provided" so the
    # column stays NOT NULL and can be safely indexed/grouped later.
    agent_count: Mapped[int] = mapped_column(Integer, default=-1)
    # For abuse triage only — never surfaced in any product UI.
    source_ip: Mapped[str] = mapped_column(String(64), default="")
    user_agent: Mapped[str] = mapped_column(String(500), default="")
    # Lifecycle: new | reviewed | replied | spam. Default "new"; future
    # internal tooling will move rows along the pipeline.
    status: Mapped[str] = mapped_column(String(20), default="new")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Device Authorization Grant (RFC 8628) ──────────────────────────────────


class DeviceAuthCode(Base):
    """OAuth 2.0 Device Authorization Grant codes (RFC 8628).

    Backs the ``stryda login`` CLI. Flow:

      1. CLI calls ``POST /api/v1/auth/device/start``. Backend generates
         a ``device_code`` (long, secret, opaque) + a ``user_code``
         (short, human-readable, e.g. ``WDJB-MJHT``). Returns both, plus
         a ``verification_uri`` (the SPA's ``/auth/device`` page).
      2. CLI prints the ``user_code`` and tells the user to visit the
         URI to approve.
      3. User clicks Approve in the SPA. ``POST /api/v1/auth/device/{
         user_code}/approve`` — auth'd as the SPA session user — flips
         ``status`` to ``approved`` and mints a fresh ``stryda_live_*``
         PlatformApiKey, stored in ``minted_key_hash``. The plaintext
         key is returned in the approve response so the SPA can show it
         once if needed (CLI primarily reads it via the poll endpoint).
      4. CLI polls ``GET /api/v1/auth/device/{user_code}/status`` every
         few seconds. Once ``status == approved``, the response carries
         the plaintext key (read once; the row's ``status`` flips to
         ``consumed`` and the plaintext is wiped from the row).

    Security notes (this is auth-surface code — read carefully before
    changing):

    * **device_code is a secret** — it identifies the CLI to the
      backend. Treat it like a bearer. We store only the SHA-256 hash
      (``device_code_hash``); the plaintext is never persisted server-
      side after issuance.
    * **user_code is short** — must be human-typeable (8 chars,
      ABCDEFGHJKMNPQRSTUVWXYZ23456789 alphabet — no 0/O, 1/I/L). It is
      indexed but NOT a secret on its own; pairing with the device_code
      hash is what authenticates the polling caller. We rate-limit
      poll attempts at the route level.
    * **Short TTL (10 min)** — generous enough for a real human to read
      the code, switch windows, log in, and approve. Anything longer is
      cheap to abuse.
    * **One-shot** — once ``status`` flips to ``consumed`` (after the
      CLI poll reads the key), the row is dead. Re-poll returns 410.

    We deliberately do NOT support a ``polling_interval`` field beyond
    the RFC 8628 minimum (5s). Slow-polling clients are tolerated; the
    expiry kills runaways anyway.
    """

    __tablename__ = "device_auth_codes"
    __table_args__ = (
        # Polling reads by ``user_code``; lookup must be O(1).
        Index("ux_device_auth_codes_user_code", "user_code", unique=True),
        # Cleanup sweeps by expiry.
        Index("ix_device_auth_codes_expires_at", "expires_at"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)

    # Hash of the long random ``device_code`` returned to the CLI.
    # SHA-256 → 64 hex chars. Storing only the hash means a DB leak
    # can't be replayed.
    device_code_hash: Mapped[str] = mapped_column(String(64), nullable=False)

    # The short code the user types in the SPA. ~8 chars from a
    # restricted alphabet. Indexed unique.
    user_code: Mapped[str] = mapped_column(String(16), nullable=False)

    # Lifecycle: pending → approved → consumed. (denied is also a
    # terminal state if the user clicks "Deny" in the SPA.) Once a row
    # leaves ``pending``, ``status`` only moves to ``consumed`` (after
    # the CLI reads the key) or ``denied`` (terminal); approved rows
    # never go back to pending.
    status: Mapped[str] = mapped_column(String(16), default="pending")

    # Set when the user approves; identifies the user the CLI is
    # logging in as. Null in the pending state.
    user_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("users.id", ondelete="CASCADE"), nullable=True
    )

    # The freshly-minted PlatformApiKey row (one per approval). The
    # hash here matches a row in ``platform_api_keys.key_hash`` and is
    # what the CLI's saved key authenticates against. Stored on the
    # device-code row only as an audit pointer; the real auth surface
    # is ``platform_api_keys``.
    minted_key_hash: Mapped[str | None] = mapped_column(String(64), nullable=True)

    # Plaintext of the minted key — held ONLY between approve-time and
    # the CLI's first successful poll, then nulled. Never persisted to
    # backups (we make no extra effort, but the wiping is what keeps
    # the window short). Stored as plaintext in the row because the
    # CLI poll is the only consumer and it needs the raw value.
    minted_key_plaintext: Mapped[str | None] = mapped_column(String(80), nullable=True)

    # Optional CLI-supplied human-readable name ("MacBook Pro – Dev")
    # so the user can recognize the key in the approve UI.
    client_name: Mapped[str] = mapped_column(String(200), default="Stryda CLI")

    # IP that called /auth/device/start — written to platform_api_keys
    # at approval time so the user can audit "where was this key minted
    # from." Best-effort; behind a proxy this is the proxy IP.
    initiated_ip: Mapped[str] = mapped_column(String(64), default="")

    expires_at: Mapped[datetime] = mapped_column(DateTime, nullable=False)
    approved_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
