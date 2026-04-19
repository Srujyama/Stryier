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

_is_sqlite = "sqlite" in DATABASE_URL

# Pool sizing:
#  - SQLite can't share a real pool across async tasks, so NullPool keeps
#    connections cheap without the pool warnings every new session would
#    otherwise emit.
#  - Postgres/MySQL get a proper pool with pre_ping to evict stale connections
#    after the DB bounces (ECS deploy, Fly restart, RDS failover).
_pool_kwargs: dict = {}
if _is_sqlite:
    from sqlalchemy.pool import NullPool
    _pool_kwargs["poolclass"] = NullPool
else:
    _pool_kwargs.update(
        pool_size=int(os.getenv("DB_POOL_SIZE", "10")),
        max_overflow=int(os.getenv("DB_POOL_MAX_OVERFLOW", "20")),
        pool_pre_ping=True,
        pool_recycle=int(os.getenv("DB_POOL_RECYCLE_SECONDS", "1800")),
    )

engine = create_async_engine(
    DATABASE_URL,
    echo=False,
    connect_args={"check_same_thread": False} if _is_sqlite else {},
    **_pool_kwargs,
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
                ("workflows", "last_cron_fired_at", "TEXT"),
                # Agent governance columns
                ("agents", "guardrails_config", "TEXT DEFAULT '{}'"),
                ("agents", "sandbox_mode", "BOOLEAN DEFAULT 0"),
                ("agents", "permission_scopes", "TEXT DEFAULT '[]'"),
                ("agents", "kill_switch", "BOOLEAN DEFAULT 0"),
                ("agents", "dangerous_action_approval", "TEXT DEFAULT '[]'"),
                # Approval decision notes and reject reason
                ("approvals", "notes", "TEXT"),
                ("approvals", "reject_reason", "TEXT"),
                ("approvals", "node_label", "TEXT DEFAULT ''"),
                # Compliance automated checker fields
                ("compliance_requirements", "auto_status", "TEXT DEFAULT ''"),
                ("compliance_requirements", "auto_evidence", "TEXT DEFAULT ''"),
                ("compliance_requirements", "manual_override", "BOOLEAN DEFAULT 0"),
                ("compliance_requirements", "last_auto_checked_at", "TEXT"),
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
                ("escalations", "required_approvals", "INTEGER DEFAULT 1"),
                ("escalations", "current_approvals", "INTEGER DEFAULT 0"),
                ("escalations", "approval_chain", "TEXT DEFAULT '[]'"),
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
                # [SESSION-2] AccountabilityLedger: previous_hash for per-user hash chain
                ("accountability_ledger", "previous_hash", "TEXT DEFAULT ''"),
            ]
            import re
            _SAFE_IDENT = re.compile(r"^[a-zA-Z_][a-zA-Z0-9_]*$")
            # Allow only the exact column-type specifications we actually use.
            # SQLite is permissive about column affinity, so this is purely
            # defense-in-depth: anything not on the list is refused rather than
            # blindly interpolated into DDL.
            _SAFE_COL_TYPE = re.compile(
                r"^(TEXT|INTEGER|REAL|BOOLEAN)(\s+DEFAULT\s+(\d+(\.\d+)?|'[^';]*'|CURRENT_TIMESTAMP))?$",
                re.IGNORECASE,
            )
            for table, column, col_type in migrations:
                if not _SAFE_IDENT.match(table) or not _SAFE_IDENT.match(column):
                    logger.error("Migration skipped: unsafe identifier %s.%s", table, column)
                    continue
                if not _SAFE_COL_TYPE.match(col_type.strip()):
                    logger.error(
                        "Migration skipped: unsafe col_type %r for %s.%s",
                        col_type, table, column,
                    )
                    continue
                try:
                    await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {col_type}"))
                    logger.info("Migration: added %s.%s", table, column)
                except Exception:
                    pass  # Column already exists

            # ── Hierarchical budgets: backfill + column adds ──
            # Every statement below is idempotent, and the rollback recipe
            # is listed in comments so a DBA can reverse by hand without
            # guessing.
            #
            # Forward:
            #   1. ALTER budgets ADD reset_cadence (default 'monthly')
            #   2. Backfill account-scope rows from legacy budget_configs
            #      (id 'account-<user>' collides with the unique index so
            #      INSERT OR IGNORE makes re-runs a no-op).
            #   3. Backfill run-scope rows from Workflow.budget_limit_per_run
            #      (id 'run-<workflow>'), carrying the legacy default forward
            #      so existing per-run caps keep working after the cutover.
            #   4. Drop legacy budget_configs table (step 2 captured its state).
            #
            # Rollback recipe (manual, since legacy data is captured in step 2):
            #   CREATE TABLE budget_configs (
            #       id TEXT PRIMARY KEY,
            #       user_id TEXT UNIQUE,
            #       global_monthly_budget REAL DEFAULT 100.0,
            #       global_daily_budget REAL DEFAULT 10.0,
            #       alert_threshold_pct INTEGER DEFAULT 80,
            #       current_month_spend REAL DEFAULT 0.0,
            #       month_start DATETIME
            #   );
            #   INSERT INTO budget_configs (id, user_id, global_monthly_budget, alert_threshold_pct)
            #     SELECT 'bc-' || user_id, user_id, amount, alert_threshold_pct
            #     FROM budgets WHERE scope='account';
            #   DELETE FROM budgets WHERE scope='run';
            #   ALTER TABLE budgets DROP COLUMN reset_cadence;
            #   DROP TABLE budget_alert_periods;
            try:
                await conn.execute(text(
                    "ALTER TABLE budgets ADD COLUMN reset_cadence TEXT DEFAULT 'monthly'"
                ))
                logger.info("Migration: added budgets.reset_cadence")
            except Exception:
                pass  # already exists

            try:
                # Check whether the legacy table still exists — after cutover
                # it won't, and the backfill is a one-time operation anyway.
                legacy_exists = (await conn.execute(text(
                    "SELECT name FROM sqlite_master WHERE type='table' AND name='budget_configs'"
                ))).scalar_one_or_none()
                if legacy_exists:
                    await conn.execute(text(
                        """
                        INSERT OR IGNORE INTO budgets
                            (id, user_id, scope, scope_id, amount,
                             alert_threshold_pct, enforcement_action,
                             reset_cadence, created_at, updated_at)
                        SELECT
                            'account-' || user_id,
                            user_id,
                            'account',
                            NULL,
                            COALESCE(global_monthly_budget, 100.0),
                            COALESCE(alert_threshold_pct, 80),
                            'alert_only',
                            'monthly',
                            CURRENT_TIMESTAMP,
                            CURRENT_TIMESTAMP
                        FROM budget_configs
                        """
                    ))
                    logger.info("Migration: backfilled account-scope budgets from budget_configs")
            except Exception as e:
                logger.warning(f"Budget backfill skipped: {e}")

            # Backfill run-scope budgets from Workflow.budget_limit_per_run so
            # every workflow with a non-default cap gets a first-class Budget
            # row. Workflows that were on the 1.0 default stay un-backfilled
            # and continue to fall through to the account cap.
            try:
                await conn.execute(text(
                    """
                    INSERT OR IGNORE INTO budgets
                        (id, user_id, scope, scope_id, amount,
                         alert_threshold_pct, enforcement_action,
                         reset_cadence, created_at, updated_at)
                    SELECT
                        'run-' || w.id,
                        w.user_id,
                        'run',
                        w.id,
                        COALESCE(w.budget_limit_per_run, 1.0),
                        80,
                        'alert_only',
                        'monthly',
                        CURRENT_TIMESTAMP,
                        CURRENT_TIMESTAMP
                    FROM workflows w
                    WHERE COALESCE(w.budget_limit_per_run, 1.0) > 0
                      AND COALESCE(w.budget_limit_per_run, 1.0) != 1.0
                    """
                ))
                logger.info("Migration: backfilled run-scope budgets from workflow.budget_limit_per_run")
            except Exception as e:
                logger.warning(f"Run-scope budget backfill skipped: {e}")

            # Drop the legacy budget_configs table. Safe to run on a fresh
            # DB (no-op), safe to re-run (idempotent), and reversible via
            # the rollback recipe above.
            try:
                await conn.execute(text("DROP TABLE IF EXISTS budget_configs"))
                logger.info("Migration: dropped legacy budget_configs table")
            except Exception as e:
                logger.warning(f"Drop budget_configs skipped: {e}")

            # ── [SESSION-1: token-auth] ────────────────────────────────
            # mcp_client_tokens + user_tool_grants tables are created by
            # Base.metadata.create_all above on a fresh DB. This block only
            # exists for future column adds on existing deployments.
            s1_migrations = [
                # Reserved — add ("mcp_client_tokens", "<col>", "<type>") here
                # when we extend the schema post-MERGED.
            ]
            for table, column, col_type in s1_migrations:
                if not _SAFE_IDENT.match(table) or not _SAFE_IDENT.match(column):
                    logger.error("S1 migration skipped: unsafe identifier %s.%s", table, column)
                    continue
                if not _SAFE_COL_TYPE.match(col_type.strip()):
                    logger.error(
                        "S1 migration skipped: unsafe col_type %r for %s.%s",
                        col_type, table, column,
                    )
                    continue
                try:
                    await conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {col_type}"))
                    logger.info("S1 migration: added %s.%s", table, column)
                except Exception:
                    pass  # already exists
            # ── [/SESSION-1] ───────────────────────────────────────────

            # ── [SESSION-5: budgets-ratelimit] ────────────────────────────
            # BudgetReservation is created by Base.metadata.create_all above.
            # Nothing to ALTER — the table is new and has no predecessor.
            # Left here as an intentional no-op so future columns can drop
            # in without touching the block layout. Sweeper logic in
            # budget_service lazily expires stale ``held`` rows on read.
            # ── [/SESSION-5] ──────────────────────────────────────────────

            # ── [SESSION-3: idempotency & escalation replay] ─────────────
            # IdempotentExecution is brand-new — Base.metadata.create_all
            # above takes care of it on a fresh DB. No ALTERs to existing
            # tables are required: escalation.execution_state already exists
            # and we extend its semantics (full call spec) without changing
            # the column. Backfill rule: existing pending escalations have
            # empty execution_state and will be replayed manually by their
            # callers (the approve handler logs and short-circuits when the
            # spec is missing).
            # ── [/SESSION-3] ─────────────────────────────────────────────

    # ── [SESSION-2] AccountabilityLedger hash-chain back-fill ──
    # Walk each user's rows in (created_at, id) order and recompute the
    # canonical chain hash (see backend/ledger_verify.py). Idempotent — rows
    # that already carry the expected previous_hash + integrity_hash are
    # left untouched. Runs after create_all + ALTER TABLE ADD COLUMN so the
    # previous_hash column is guaranteed to exist.
    try:
        from ledger_verify import backfill_all_chains
        async with async_session() as session:
            summary = await backfill_all_chains(session)
            if summary["rows_updated"]:
                await session.commit()
                logger.info(
                    "Ledger chain back-fill: %d user(s), %d row(s) updated of %d scanned",
                    summary["users"], summary["rows_updated"], summary["rows_scanned"],
                )
            else:
                logger.info(
                    "Ledger chain back-fill: %d user(s), %d row(s) scanned, nothing to update",
                    summary["users"], summary["rows_scanned"],
                )
    except Exception as e:
        logger.warning(f"Ledger chain back-fill skipped: {e}")
