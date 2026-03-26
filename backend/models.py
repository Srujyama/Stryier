import uuid
from datetime import datetime, timezone
from sqlalchemy import String, Float, Boolean, Integer, Text, DateTime, ForeignKey, JSON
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
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    workflows: Mapped[list["Workflow"]] = relationship(back_populates="owner", cascade="all, delete-orphan")
    budget_config: Mapped["BudgetConfig | None"] = relationship(back_populates="user", uselist=False, cascade="all, delete-orphan")


class Workflow(Base):
    __tablename__ = "workflows"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    # The visual canvas data: nodes, edges, positions
    canvas_data: Mapped[dict] = mapped_column(JSON, default=dict)
    # Workflow-level budget cap per run (in USD)
    budget_limit_per_run: Mapped[float] = mapped_column(Float, default=1.0)
    # Monthly budget cap for this workflow
    monthly_budget: Mapped[float] = mapped_column(Float, default=50.0)
    is_active: Mapped[bool] = mapped_column(Boolean, default=False)
    is_template: Mapped[bool] = mapped_column(Boolean, default=False)
    template_category: Mapped[str] = mapped_column(String(100), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow, onupdate=utcnow)

    owner: Mapped["User"] = relationship(back_populates="workflows")
    runs: Mapped[list["WorkflowRun"]] = relationship(back_populates="workflow", cascade="all, delete-orphan")


class WorkflowRun(Base):
    __tablename__ = "workflow_runs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    workflow_id: Mapped[str] = mapped_column(String(36), ForeignKey("workflows.id"), nullable=False)
    # Status: running, paused_hitl, paused_budget, completed, failed, cancelled
    status: Mapped[str] = mapped_column(String(50), default="running")
    # Which node is currently executing
    current_node_id: Mapped[str] = mapped_column(String(100), default="")
    # Input data for this run
    input_data: Mapped[dict] = mapped_column(JSON, default=dict)
    # Output / results collected so far
    output_data: Mapped[dict] = mapped_column(JSON, default=dict)
    # Per-node execution results
    node_results: Mapped[dict] = mapped_column(JSON, default=dict)
    # Cost tracking
    total_cost: Mapped[float] = mapped_column(Float, default=0.0)
    # Token usage
    total_input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    total_output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    started_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    workflow: Mapped["Workflow"] = relationship(back_populates="runs")
    approvals: Mapped[list["Approval"]] = relationship(back_populates="run", cascade="all, delete-orphan")


class Approval(Base):
    __tablename__ = "approvals"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    run_id: Mapped[str] = mapped_column(String(36), ForeignKey("workflow_runs.id"), nullable=False)
    node_id: Mapped[str] = mapped_column(String(100), nullable=False)
    # Why was approval requested: hitl_gate, budget_exceeded
    reason: Mapped[str] = mapped_column(String(50), nullable=False)
    # Context for the approver
    context_data: Mapped[dict] = mapped_column(JSON, default=dict)
    # Status: pending, approved, rejected, timeout
    status: Mapped[str] = mapped_column(String(50), default="pending")
    decided_by: Mapped[str | None] = mapped_column(String(255), nullable=True)
    decided_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    run: Mapped["WorkflowRun"] = relationship(back_populates="approvals")


class BudgetConfig(Base):
    __tablename__ = "budget_configs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(String(36), ForeignKey("users.id"), unique=True, nullable=False)
    # Global monthly budget across all workflows
    global_monthly_budget: Mapped[float] = mapped_column(Float, default=100.0)
    # Alert threshold (percentage, e.g. 80 = alert at 80% spent)
    alert_threshold_pct: Mapped[int] = mapped_column(Integer, default=80)
    # Current month spend
    current_month_spend: Mapped[float] = mapped_column(Float, default=0.0)
    month_start: Mapped[datetime] = mapped_column(DateTime, default=utcnow)

    user: Mapped["User"] = relationship(back_populates="budget_config")


class CostLog(Base):
    """Granular cost tracking per API call"""
    __tablename__ = "cost_logs"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    run_id: Mapped[str] = mapped_column(String(36), ForeignKey("workflow_runs.id"), nullable=False)
    node_id: Mapped[str] = mapped_column(String(100), nullable=False)
    provider: Mapped[str] = mapped_column(String(50), nullable=False)  # anthropic, openai
    model: Mapped[str] = mapped_column(String(100), nullable=False)
    input_tokens: Mapped[int] = mapped_column(Integer, default=0)
    output_tokens: Mapped[int] = mapped_column(Integer, default=0)
    cost: Mapped[float] = mapped_column(Float, default=0.0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=utcnow)
