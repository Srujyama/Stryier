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
    # Billing
    plan: Mapped[str] = mapped_column(String(20), default="free")  # free, starter, pro, team, enterprise
    stripe_customer_id: Mapped[str] = mapped_column(String(100), default="")
    stripe_subscription_id: Mapped[str] = mapped_column(String(100), default="")
    billing_email: Mapped[str] = mapped_column(String(255), default="")
    trial_ends_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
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
    status: Mapped[str] = mapped_column(String(20), default="draft")
    published_canvas_data: Mapped[dict] = mapped_column(JSON, default=dict)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    # Execution policy / governance
    rate_limit_per_minute: Mapped[int] = mapped_column(Integer, default=0)  # 0 = unlimited
    max_execution_timeout_seconds: Mapped[int] = mapped_column(Integer, default=300)
    retry_policy: Mapped[dict] = mapped_column(JSON, default=dict)  # {max_retries, backoff_type, initial_delay_ms}
    compliance_tags: Mapped[dict] = mapped_column(JSON, default=list)  # ["gdpr", "hipaa", "sox"]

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
    knowledge_urls: Mapped[dict] = mapped_column(JSON, default=list)
    # Behavior
    max_tokens: Mapped[int] = mapped_column(Integer, default=1024)
    temperature: Mapped[float] = mapped_column(Float, default=0.7)
    # Connected integrations for escalation
    connected_integrations: Mapped[dict] = mapped_column(JSON, default=list)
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
    messages: Mapped[dict] = mapped_column(JSON, default=list)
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
    allowed_integrations: Mapped[dict] = mapped_column(JSON, default=list)
    allowed_actions: Mapped[dict] = mapped_column(JSON, default=list)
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
    permission_scopes: Mapped[dict] = mapped_column(JSON, default=list)  # ["slack:read", "slack:write", "gmail:send"]
    kill_switch: Mapped[bool] = mapped_column(Boolean, default=False)
    dangerous_action_approval: Mapped[dict] = mapped_column(JSON, default=list)  # ["gmail:send", "http_request"]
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
    steps: Mapped[dict] = mapped_column(JSON, default=list)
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
    fields: Mapped[dict] = mapped_column(JSON, default=list)  # [{id, name, type, required, default}]
    views: Mapped[dict] = mapped_column(JSON, default=list)   # [{id, name, filters, sort, hidden_fields}]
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
    fields: Mapped[dict] = mapped_column(JSON, default=list)  # [{id, label, type, required, options, placeholder}]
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
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)


# ── Plan limits ──
# Base plans: free, cloud (pay per task), self_hosted ($10/mo)
# Add-ons unlock premium features on top of any plan
PLAN_LIMITS = {
    "free":        {"tasks_per_month": 100,   "workflows": 5,   "team_members": 1,  "chatbots": 1,  "agents": 1,  "tables": 3,  "forms": 3,  "ai_models": 3,  "memory_entries": 50,   "audit_retention_days": 0,  "semantic_search": False},
    "cloud":       {"tasks_per_month": 99999, "workflows": 999, "team_members": 1,  "chatbots": 999,"agents": 999,"tables": 999,"forms": 999,"ai_models": 22, "memory_entries": 200,  "audit_retention_days": 7,  "semantic_search": False},
    "self_hosted":  {"tasks_per_month": 99999, "workflows": 999, "team_members": 999,"chatbots": 999,"agents": 999,"tables": 999,"forms": 999,"ai_models": 22, "memory_entries": 99999,"audit_retention_days": 30, "semantic_search": False},
    "enterprise":  {"tasks_per_month": 99999, "workflows": 999, "team_members": 999,"chatbots": 999,"agents": 999,"tables": 999,"forms": 999,"ai_models": 22, "memory_entries": 99999,"audit_retention_days": 365,"semantic_search": True},
}

# Add-on features — each unlocks on top of the base plan
ADDON_FEATURES = {
    "advanced_memory":    {"memory_entries": 99999, "semantic_search": True, "insights": True, "bulk_import": True, "export": True, "similar_search": True},   # $19/mo — Pinecone semantic search, unlimited memories, insights, import/export, similar search
    "audit_compliance":   {"audit_retention_days": 365, "export_access": True, "anomaly_detection": True, "compliance_reports": True},  # $29/mo — full audit trail, compliance export, anomaly detection
    "advanced_analytics": {"analytics_access": True, "export_access": True, "forecast_access": True},  # $19/mo — cost breakdowns, ROI, forecasting
    "priority_support":   {},                                                    # $49/mo — 2hr SLA, Slack channel
    "white_label":        {},                                                    # $29/mo — remove branding, custom domain
    "team_collab":        {"team_members": 25},                                  # $19/mo — 25 members, RBAC
}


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
