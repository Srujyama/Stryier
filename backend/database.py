import logging
import os
from pathlib import Path
from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase
from config import DATABASE_URL

logger = logging.getLogger(__name__)

# Ensure the database directory exists (important for volume mounts)
if "sqlite" in DATABASE_URL:
    # Extract file path from SQLite URL: sqlite+aiosqlite:///path or sqlite+aiosqlite:////abs/path
    _db_path = DATABASE_URL.split("///", 1)[-1]
    _db_dir = os.path.dirname(os.path.abspath(_db_path))
    Path(_db_dir).mkdir(parents=True, exist_ok=True)
    logger.info(f"SQLite database path: {os.path.abspath(_db_path)}")

engine = create_async_engine(
    DATABASE_URL,
    echo=False,
    connect_args={"check_same_thread": False} if "sqlite" in DATABASE_URL else {},
)

# Enable foreign key enforcement on every SQLite connection
if "sqlite" in DATABASE_URL:
    from sqlalchemy import event as sa_event

    @sa_event.listens_for(engine.sync_engine, "connect")
    def _set_sqlite_pragma(dbapi_conn, connection_record):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()
async_session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


async def get_db():
    async with async_session() as session:
        yield session


async def init_db():
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

        # Enable WAL mode for SQLite — dramatically improves concurrent read perf
        if "sqlite" in DATABASE_URL:
            await conn.execute(text("PRAGMA journal_mode=WAL"))
            await conn.execute(text("PRAGMA synchronous=NORMAL"))
            await conn.execute(text("PRAGMA cache_size=-8000"))  # 8MB cache
            logger.info("SQLite WAL mode enabled")

            # Auto-migrate: add missing columns to existing tables
            # SQLite supports ALTER TABLE ADD COLUMN but not DROP/RENAME
            migrations = [
                ("workflows", "status", "TEXT DEFAULT 'draft'"),
                ("workflows", "published_canvas_data", "TEXT DEFAULT '{}'"),
                ("users", "plan", "TEXT DEFAULT 'free'"),
                ("users", "stripe_customer_id", "TEXT DEFAULT ''"),
                ("users", "stripe_subscription_id", "TEXT DEFAULT ''"),
                ("users", "billing_email", "TEXT DEFAULT ''"),
                ("users", "trial_ends_at", "TEXT"),
                ("agent_runs", "output", "TEXT DEFAULT '{}'"),
                ("users", "is_admin", "BOOLEAN DEFAULT 0"),
                # AgentActionLog columns (table created by create_all, migrations handle pre-existing tables)
                ("agent_action_logs", "step_number", "INTEGER DEFAULT 0"),
                ("agent_action_logs", "action_type", "TEXT DEFAULT ''"),
                ("agent_action_logs", "tool_name", "TEXT DEFAULT ''"),
                ("agent_action_logs", "tool_input", "TEXT DEFAULT '{}'"),
                ("agent_action_logs", "tool_output_summary", "TEXT DEFAULT ''"),
                ("agent_action_logs", "status", "TEXT DEFAULT 'success'"),
                ("agent_action_logs", "error_message", "TEXT DEFAULT ''"),
                ("agent_action_logs", "error_category", "TEXT DEFAULT ''"),
                ("agent_action_logs", "duration_ms", "INTEGER DEFAULT 0"),
                ("agent_action_logs", "cost", "REAL DEFAULT 0.0"),
                ("agent_action_logs", "input_tokens", "INTEGER DEFAULT 0"),
                ("agent_action_logs", "output_tokens", "INTEGER DEFAULT 0"),
                ("agent_action_logs", "model", "TEXT DEFAULT ''"),
                # Chatbot governance columns
                ("chatbots", "log_retention_days", "INTEGER DEFAULT 30"),
                ("chatbots", "moderation_enabled", "BOOLEAN DEFAULT 0"),
                ("chatbots", "moderation_config", "TEXT DEFAULT '{}'"),
                ("chatbots", "feedback_enabled", "BOOLEAN DEFAULT 1"),
                ("chatbots", "escalation_config", "TEXT DEFAULT '{}'"),
                # Workflow governance columns
                ("workflows", "rate_limit_per_minute", "INTEGER DEFAULT 0"),
                ("workflows", "max_execution_timeout_seconds", "INTEGER DEFAULT 300"),
                ("workflows", "retry_policy", "TEXT DEFAULT '{}'"),
                ("workflows", "compliance_tags", "TEXT DEFAULT '[]'"),
                # Agent governance columns
                ("agents", "guardrails_config", "TEXT DEFAULT '{}'"),
                ("agents", "sandbox_mode", "BOOLEAN DEFAULT 0"),
                ("agents", "permission_scopes", "TEXT DEFAULT '[]'"),
                ("agents", "kill_switch", "BOOLEAN DEFAULT 0"),
                ("agents", "dangerous_action_approval", "TEXT DEFAULT '[]'"),
                # Approval decision notes and reject reason
                ("approvals", "notes", "TEXT"),
                ("approvals", "reject_reason", "TEXT"),
                # Audit log integrity hash
                ("audit_logs", "integrity_hash", "TEXT DEFAULT ''"),
                # Accountability ledger columns (governance engine)
                ("accountability_ledger", "output_hash", "TEXT DEFAULT ''"),
                ("accountability_ledger", "human_reviewer", "TEXT"),
                # Escalation columns
                ("escalations", "execution_state", "TEXT DEFAULT '{}'"),
                ("escalations", "notification_sent", "BOOLEAN DEFAULT 0"),
                ("escalations", "notification_channels", "TEXT DEFAULT '[]'"),
                # Audit report columns
                ("audit_reports", "governance_score", "INTEGER DEFAULT 0"),
                ("audit_reports", "status", "TEXT DEFAULT 'generated'"),
                # Slack config columns
                ("slack_configs", "test_sent", "BOOLEAN DEFAULT 0"),
                ("slack_configs", "enabled", "BOOLEAN DEFAULT 1"),
                # Agent governance columns (added for governance pivot)
                ("agents", "compliance_score", "INTEGER DEFAULT 100"),
                ("agents", "reputation_tier", "TEXT DEFAULT 'new'"),
                ("agents", "identity_hash", "TEXT"),
                ("agents", "total_actions", "INTEGER DEFAULT 0"),
                ("agents", "total_violations", "INTEGER DEFAULT 0"),
                # AccountabilityLedger extra columns
                ("accountability_ledger", "scope_snapshot", "TEXT DEFAULT '{}'"),
                ("accountability_ledger", "source_platform", "TEXT DEFAULT ''"),
                ("accountability_ledger", "ip_address", "TEXT DEFAULT ''"),
                ("accountability_ledger", "scope_id", "TEXT"),
                ("accountability_ledger", "policy_id", "TEXT"),
                ("accountability_ledger", "tokens_used", "INTEGER DEFAULT 0"),
                ("accountability_ledger", "model_used", "TEXT DEFAULT ''"),
                ("accountability_ledger", "duration_ms", "INTEGER DEFAULT 0"),
                ("accountability_ledger", "input_hash", "TEXT DEFAULT ''"),
                ("accountability_ledger", "authorization_reason", "TEXT DEFAULT ''"),
                ("accountability_ledger", "agent_name", "TEXT DEFAULT ''"),
                # Escalation extra columns
                ("escalations", "decision_notes", "TEXT DEFAULT ''"),
                ("escalations", "agent_name", "TEXT DEFAULT ''"),
                ("escalations", "action_detail", "TEXT DEFAULT '{}'"),
                ("escalations", "expires_at", "TEXT"),
                ("escalations", "ledger_entry_id", "TEXT DEFAULT ''"),
                # PlatformConnection extra columns
                ("platform_connections", "webhook_secret", "TEXT"),
                ("platform_connections", "scope_id", "TEXT"),
                ("platform_connections", "discovered_agents", "INTEGER DEFAULT 0"),
                ("platform_connections", "last_sync_at", "TEXT"),
                # DiscoveredAgent extra columns
                ("discovered_agents", "scope_id", "TEXT"),
                ("discovered_agents", "total_actions", "INTEGER DEFAULT 0"),
                # Agent action log: raw AI response + governance correlation
                ("agent_action_logs", "raw_ai_response", "TEXT DEFAULT ''"),
                ("agent_action_logs", "governance_ledger_id", "TEXT"),
                # AccountabilityLedger: run_id for per-run correlation
                ("accountability_ledger", "run_id", "TEXT DEFAULT ''"),
            ]
            import re
            _SAFE_IDENT = re.compile(r"^[a-zA-Z_][a-zA-Z0-9_]*$")
            for table, column, col_type in migrations:
                if not _SAFE_IDENT.match(table) or not _SAFE_IDENT.match(column):
                    logger.error(f"Migration skipped: unsafe identifier {table}.{column}")
                    continue
                try:
                    await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {col_type}"))
                    logger.info(f"Migration: added {table}.{column}")
                except Exception:
                    pass  # Column already exists

            # ── Hierarchical budgets: backfill + index ──
            # Idempotent by design:
            #   - account rows get a fixed id ("account-<user>") so re-runs
            #     collide with the unique index and INSERT OR IGNORE
            #     silently no-ops.
            #   - the supporting (workflow_id, created_at) index on
            #     cost_logs is created via run_id since cost_logs doesn't
            #     store workflow_id directly.
            # Reversible: dropping the budgets table leaves all legacy
            # BudgetConfig rows intact, and nothing else in the schema
            # depends on budgets yet.
            try:
                await conn.execute(text(
                    """
                    INSERT OR IGNORE INTO budgets
                        (id, user_id, scope, scope_id, amount,
                         alert_threshold_pct, enforcement_action,
                         created_at, updated_at)
                    SELECT
                        'account-' || user_id,
                        user_id,
                        'account',
                        NULL,
                        COALESCE(global_monthly_budget, 100.0),
                        COALESCE(alert_threshold_pct, 80),
                        'alert_only',
                        CURRENT_TIMESTAMP,
                        CURRENT_TIMESTAMP
                    FROM budget_configs
                    """
                ))
                logger.info("Migration: backfilled account-scope budgets from budget_configs")
            except Exception as e:
                logger.warning(f"Budget backfill skipped: {e}")
