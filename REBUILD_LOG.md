# Stryda Rebuild — Execution Log

Companion to `AUDIT.md` (Phase 0). Every phase appends a dated entry.

Invariants that must hold after every commit:
1. `mcp/pipeline.run` is the only caller of `adapter.execute()`.
2. All registered MCP tools enforce `additionalProperties: false`.
3. Ledger writes are durable, hash-chained, never best-effort.
4. Audit path uses a dedicated `AsyncSession`.
5. MCP tokens stored as Argon2id hashes only.
6. `require_attestation_key()` refuses dev seed in production.
7. `/register-agent` is the canonical onboarding surface.

---

## Phase 1 — Dead surface elimination  (2026-04-21)

**Branch:** `phase-1-dead-surface` (off `main`)

### What was deleted

**Batch A — 21 dead frontend pages** (`src/pages/`)
AgentEditorPage, AgentsPage, ApiGatewayPage, ChatbotEditorPage, ChatbotsPage,
ConnectionsPage, CrmPage, DashboardBuilderPage, DeployPage, EmailPage,
FormBuilderPage, FormsPage, ImportPage, KnowledgePage, MarketplacePage,
SchedulingPage, TableEditorPage, TablesPage, TemplatesPage,
WorkflowEditorPage, WorkflowsPage.

**Batch B — 8 workflow-editor components** (`src/components/workflow/`)
AICopilot, CostMeter, IntegrationActionConfig, NodeConfigPanel, NodePalette,
ScheduleBuilder, WorkflowCanvas, WorkflowNode. Directory removed.

**Batch C — demo scaffolding**
Deleted: `src/lib/demoGuard.ts`, `src/components/common/DemoTour.tsx`,
`src/components/common/DemoUpgradePrompt.tsx`, `src/stores/demoData.ts`.
Stripped: `guardDemo(...)` calls and imports from `SettingsPage`,
`CostControlPage`, `MemoryPage`, `ApprovalsPage`, `RiskPage` (5 active pages,
~40 call sites). Removed `seedDemoDataIfNeeded()` and inline template seeding
from `src/api/firestoreApi.ts`. Removed guest-seeding branch in
`src/stores/authStore.ts`. Retargeted "workflows, agents, chatbots" copy in
`src/components/common/NewUserOnboarding.tsx`.

**Batch D — backend stubs + committed artifacts**
Deleted `/api/chatbots` stub handler (`backend/main.py`). Deleted
`AWSCLIV2.pkg` (55 MB installer) from repo root.

### LOC removed (estimate)

| Area | LOC |
|---|---|
| 21 frontend pages | ~22,000 |
| `src/components/workflow/` | ~2,905 |
| Demo scaffolding (files + call sites) | ~1,200 |
| `backend/main.py` chatbots stub | 13 |
| **Total LOC removed from source** | **~26,100** |
| Binary artifact (`AWSCLIV2.pkg`) | 55 MB |

### Verification

- `npx tsc -p tsconfig.app.json --noEmit` → 0 errors.
- `python -c "import main"` in `backend/` → boots; logs `app title: Stryda API`.
- MCP pipeline boot-time assertion → PASS. Registered tools:
  `stryda.check_action`, `stryda.record_outcome`.
- `grep -rn "demoGuard|demoData|DemoTour|DemoUpgradePrompt|seedDemoDataIfNeeded|guardDemo|DEMO_" src/` → 0 matches.
- `grep -rn "Workflow(Editor|Canvas|Node|s)Page|NodeConfigPanel|NodePalette|ScheduleBuilder|AICopilot|CostMeter|IntegrationActionConfig" src/` → 0 matches.

### New repo shape after Phase 1

```
src/pages/         22 files (was 43) — only the governance product remains
src/components/
  workflow/        DELETED
  layout/          AppLayout, Sidebar
  ui/              shadcn primitives
  common/          toasters, command palette, onboarding, error boundary
  governance/      escalation, ledger, onboarding wizard
  approvals/       approval cards
  dashboard/       activity timeline + bits
  auth/            AuthPage
src/api/           firestoreApi (still present — Phase 6), backendApi, useApi, types
src/lib/           authedFetch, firebase, errorReporter, utils
src/stores/        authStore, themeStore, loadingStore, errorStore
```

### Remaining legacy systems (to be addressed)

| Concern | Phase |
|---|---|
| `backend/engine.py` (2,724 LOC workflow runtime) | Phase 2 |
| `backend/agent_engine.py` (1,002 LOC ReAct loop) | Phase 2 |
| `backend/routes_workflows.py`, `backend/routes_agents.py` | Phase 2 |
| `backend/routes_webhooks.py` `/hooks/{slug}` bypass | Phase 3 |
| `backend/seed.py` workflow-template seeder | Phase 2 |
| SQLite + hand-rolled ALTER TABLE migrations | Phase 4 |
| `src/api/firestoreApi.ts` (still imported by 7 active pages via `useApi`) | Phase 6 |
| CostControlPage 2,289 LOC, AuditPage 74KB, SettingsPage 65KB, MemoryPage 66KB mega-pages | Phase 6 |
| No shared data-fetching layer | Phase 6 |
| Background loops in API process (cron, approval expiry, token warnings) | Phase 5 |
| Best-effort ledger writes in `engine.py` | Phase 2 (removed when engine is removed) |
| Feature-gating inlined per route | Phase 5 |
| Firebase Hosting / Firestore config (never deployed) | Phase 7 |
| Legacy EC2 `deploy-aws.sh` | Phase 7 |
| Repo dir name `zapier`, `package.json` name `"zapier"` | Phase 7 |
| Stale `docs/mcp-architecture.md` file map | Phase 7 |
| Unused deps (`@xyflow/react`, `@dagrejs/dagre`) | Phase 7 |

### Risks introduced in Phase 1

- None to runtime. Every deleted file had zero imports outside its own tree.
- Guest/anonymous login no longer seeds "demo" data — but `demoData.ts`
  exported only empty arrays, so observable behavior is unchanged.
- `useApi()` wrapper still imports the full `firestoreApi.ts`; bundle size is
  unchanged until Phase 6 removes it.

### Post-clean architecture snapshot

**Frontend (what survives):** single coherent governance SPA with Sidebar IA
(Govern / Data / Connect / Settings), 22 routed pages, shadcn/ui design
system, Zustand auth + theme stores, `authedFetch` as the canonical HTTP
layer plus `firestoreApi` as a legacy adjunct used by SettingsPage,
BillingPage, MemoryPage, ApprovalsPage, CostControlPage, RiskPage,
RunExplorerPage.

**Backend (what survives):** FastAPI monolith mounting ~40 routers. The MCP
plane (`mcp_server.py` + `backend/mcp/*`) enforces governance through a
single pipeline; two live execution legacies (`engine.py`,
`agent_engine.py`) still call `governance_engine.evaluate_action` directly.
SQLite + boot-time ALTER TABLE migrations still in place. Three background
asyncio loops in the API process.

### What Phase 2 targets

1. Remove `engine.py` + `agent_engine.py` — there is no route that exposes
   ongoing executions to customers; the only callers are legacy cron + legacy
   workflow/agent routes.
2. Remove `routes_workflows.py` + `routes_agents.py` from `backend/main.py`
   router registration; return 410 Gone from the router files during a
   deprecation window (Phase 2 removes them completely since the frontend is
   already gone).
3. Remove `backend/seed.py` template seeder from lifespan.
4. Remove the cron scheduler loop (`_cron_scheduler_loop`) from `main.py`
   lifespan — it exists only to fire workflow crons.
5. Confirm `governance_engine.evaluate_action` has no remaining external
   callers outside `mcp/policy.py` after the legacy runtimes are gone.

---

## Phase 2 — Kill legacy execution paths  (2026-04-21)

**Branch:** `phase-1-dead-surface` (continuing)

### Files deleted

Backend runtime:
- `backend/engine.py` (2,724 LOC — workflow executor)
- `backend/agent_engine.py` (1,002 LOC — ReAct agent loop)

Backend routes (unmounted from `main.py` and deleted):
- `backend/routes_workflows.py`
- `backend/routes_agents.py`
- `backend/routes_public_api.py`
- `backend/routes_webhooks.py` (Phase 3 will replace with MCP inbox)
- `backend/routes_approvals.py` (workflow-era approvals; governance uses `routes_escalations.py`)

Backend misc:
- `backend/seed.py` (workflow-template seeder)
- `backend/test_templates.py` (legacy template tests)

Tests (obsolete):
- `backend/tests/test_approval_idempotence.py`
- `backend/tests/test_schema_validation.py` (tested `engine._execute_math`, `_execute_loop`, sub-workflow)
- `backend/tests/test_integration_execution.py` (workflow integration node tests)
- `tests/test_pydantic_models.py` (tested `routes_agents` schemas)
- `tests/test_routes/test_public_api.py` (workflow public-API tests)

### Edits

- `backend/main.py`:
  - Removed 5 router imports and their `include_router` calls.
  - Removed `_cron_scheduler_loop` and `_cron_run_bg` (62 LOC) — no more workflows to fire.
  - Rewrote `_approval_expiry_loop` as `_escalation_expiry_loop` — flips pending `Escalation` rows with `expires_at < now` to `expired` (40 LOC).
  - Removed `seed_templates` import + call from lifespan.
  - Updated FastAPI description: "Workflow + HITL + Cost Control for AI Agents" → "MCP-native governance and enforcement for AI agents".
- `backend/routes_sdk.py`:
  - Inlined `get_api_user` (SHA-256 keyed `PlatformApiKey` lookup) from the deleted `routes_public_api.py`.
- `src/pages/ApprovalsPage.tsx`:
  - Stripped `api.approvals.listPending/listAll/decide` calls. Page now shows only MCP escalations from `/api/governance/escalations`. Removed `useApi` import.

### LOC removed (estimate)

| Area | LOC |
|---|---|
| `engine.py`, `agent_engine.py` | 3,726 |
| 5 removed route files | ~2,400 |
| `seed.py`, `test_templates.py` | ~200 |
| Obsolete tests | ~800 |
| `main.py` cron + approval-loop scaffolding | ~120 |
| **Total LOC removed in Phase 2** | **~7,246** |

Cumulative LOC removed across Phases 1–2: **~33,300**.

### Verification

- `python -c "import main"` → boots; `routes: 245`.
- `mcp.pipeline.assert_tool_schemas_locked_down()` → PASS.
- `grep -rn "from (engine|agent_engine|routes_(workflows|agents|public_api|webhooks|approvals)|seed)\b"` → 0 matches outside `conftest` (which references `database.engine`, unrelated).
- `tsc -p tsconfig.app.json --noEmit` → 0 errors.
- Registered MCP tools unchanged: `stryda.check_action`, `stryda.record_outcome`.

### Remaining legacy systems after Phase 2

| Concern | Phase |
|---|---|
| `/hooks/{slug}` ingest replaced; no MCP webhook inbox yet | Phase 3 |
| `Workflow`, `WorkflowRun`, `WorkflowApprovalChain`, `Approval`, `Template`, `WebhookEndpoint`, `PlatformApiKey`, `Chatbot*`, `Form*`, `Table*`, `Agent` (legacy) rows still in `models.py` | Phase 4 |
| SQLite + hand-rolled ALTER TABLE | Phase 4 |
| Background loops in API process | Phase 5 |
| Inlined feature-gates | Phase 5 |
| `firestoreApi.ts` 91KB (still imported by 6 active pages; ApprovalsPage no longer uses it) | Phase 6 |
| Mega-page splits | Phase 6 |
| Shared data-fetching layer | Phase 6 |
| Firestore config never deployed | Phase 7 |
| Unused deps (`@xyflow/react`, `@dagrejs/dagre`, `croniter`) | Phase 7 |

### Risks

- `Workflow` and `WorkflowRun` rows in the existing `stryda.db` dev DB are now orphaned (no code reads them). They remain until Phase 4 schema cleanup. Not a runtime hazard — just dead schema.
- `routes_escalations.py` resume-after-approval logic replays via `mcp/pipeline.run` using `idempotency.mark_resuming`; unaffected by `engine.py` deletion (confirmed by grep — no `execute_workflow` references remain).
- No customer-facing API was touched beyond removing legacy `/api/v1/workflows/*`, `/api/v1/agents/*`, `/api/workflows`, `/api/agents` routes. If any external Zap is still hitting those, it will now 404 — that is the intent, per "clarity over backward compatibility".

---

## Phase 3 — Unify ingestion through the MCP pipeline  (2026-04-21)

### Problem

Three HTTP routes were calling `governance_engine.evaluate_action` directly,
bypassing `mcp/pipeline.run` — which undermines the "every decision flows
through one path" guarantee:

1. `POST /api/governance/webhook/ingest` (`routes_webhook_governance.py`)
2. `POST /api/v1/check-action` (`routes_sdk.py`)
3. `POST /api/v1/record-outcome` (`routes_sdk.py`)

All three had to translate into `stryda.check_action` / `stryda.record_outcome`
tool calls.

### Edits

- **`backend/routes_webhook_governance.py`** — rewrote the `ingest_action`
  handler to synthesise a `stryda.check_action` tool call and run it
  through `mcp_pipeline.run`. HMAC signature verification, per-user
  rate limits, the local 5-minute idempotency reply cache, and the
  platform detection header logic are all preserved. Removed the
  `from governance_engine import evaluate_action` import. Updated
  module docstring to explain the routing invariant.

- **`backend/routes_sdk.py`** — rewrote `check_action` and
  `record_outcome` to go through `mcp_pipeline.run` for
  `stryda.check_action` / `stryda.record_outcome`. The SDK response shape
  is preserved (the JS SDK at `packages/stryda-sdk-js/` still works
  unchanged). `record_outcome` still returns a separate outer attestation
  for offline verification, but the canonical ledger/audit writes now
  come from the pipeline.

### Invariant now holding

```
$ grep -rn "governance_engine.evaluate_action\|from governance_engine import evaluate_action" \
    backend/ --include="*.py" | grep -v __pycache__ | grep -v venv \
    | grep -v "mcp/policy.py" | grep -v "governance_engine.py"
→ only docstring mentions remain
```

`backend/mcp/policy.py` is the single production caller of
`governance_engine.evaluate_action`. Every HTTP route that wants a
governance decision now has to go through the pipeline.

### Verification

- `python -c "import main; from mcp.pipeline import assert_tool_schemas_locked_down; assert_tool_schemas_locked_down()"` → PASS.
- `grep -rn "adapter\.execute\b" backend/ --include="*.py"` outside pipeline → only test harnesses + the defensive raise in `_NoopAdapter`. No production callers.
- `tsc -p tsconfig.app.json --noEmit` → 0 errors.
- Registered tools unchanged: `stryda.check_action`, `stryda.record_outcome`.

### What Phase 4 targets

- Move off SQLite + boot-time ALTER TABLE.
- Introduce Alembic migrations.
- Drop the legacy schema (`Workflow`, `WorkflowRun`, `Template`, `Approval`,
  `WebhookEndpoint`, `Chatbot*`, `Form*`, `Table*`, `Agent` legacy cols)
  from `models.py`.
- Partition `AccountabilityLedger` monthly in Postgres.

---

## Phase 4 — Data layer (Alembic + zero-ref schema drop)  (2026-04-21)

### Scope restriction (recorded so the next phase knows why)

A full Postgres cutover was out of scope for this execution window. What
Phase 4 delivers is the **contract** that makes Postgres a one-step
operation later: Alembic is now the source of truth for schema
evolution, and the hand-rolled ALTER TABLE loop in `database.py` is gone.

Legacy **models with surviving consumers** (Workflow, WorkflowRun,
Approval, Agent, AgentRun, AgentActionLog, Chatbot, Table, Form,
NotificationChannel, NotificationRule, AuditReport, Deployment, Booking)
are **left in place** — dashboard / budget / compliance / registry
routers still read from them as empty-row "ghost schema". Pruning them
requires rewriting those read paths and lands in a follow-up.

### Added

- `backend/requirements.txt`: `alembic==1.13.2`, `asyncpg==0.30.0` — the
  two dependencies needed for Postgres + migrations.
- `backend/alembic.ini` — Alembic config. DB URL resolved at runtime
  from `config.DATABASE_URL` so SQLite (dev) and Postgres (production)
  both work without a second config file.
- `backend/alembic/env.py` — async-aware `run_migrations_online`
  using `async_engine_from_config` + `NullPool`; SQLite uses
  `render_as_batch=True` so future ALTERs work correctly.
- `backend/alembic/script.py.mako` — standard template.
- `backend/alembic/versions/0001_baseline.py` — anchor revision; no-op
  upgrade so `create_all` (on fresh DBs) and existing deployments
  (already on the pre-Alembic schema) both land at the same head.
- `backend/alembic/versions/0002_drop_legacy_workflow_tables.py` —
  drops the 28 zero-reference legacy tables (`workflow_versions`,
  `workflow_approval_chains`, `webhook_endpoints`,
  `chatbot_conversations`, `chatbot_feedback`,
  `chatbot_moderation_logs`, `table_records`, `form_submissions`,
  `deployment_logs`, `email_messages`, `email_templates`,
  `email_campaigns`, `dashboard_widgets`, `crm_*` × 5,
  `knowledge_pages`, `knowledge_files`, `custom_domains`,
  `api_endpoints`, `api_gateway_logs`, `scheduling_pages`,
  `bookings`, `marketplace_*` × 3, `notification_channels`,
  `notification_rules`). Idempotent — each DROP is wrapped so a
  fresh Postgres that never held these tables is unaffected.

### Changed

- `backend/database.py` — rewritten.
  - Removed the 320-line inlined `ALTER TABLE ADD COLUMN` migration
    block. All column evolution is now a migration under
    `backend/alembic/versions/`.
  - Added `_run_alembic_upgrade()` which calls `alembic upgrade head`
    on every boot (runs in a worker thread so the async loop isn't
    blocked). Fresh DBs get their schema from `Base.metadata.create_all`;
    Alembic then records the version.
  - Removed the legacy-budget backfill that has already run everywhere.

### Verification

- `python -c "import asyncio; from database import init_db; asyncio.run(init_db())"`
  - first boot logs: `Running upgrade -> 0001_baseline`, then `-> 0002_drop_legacy_workflow_tables`.
  - second boot is a no-op — Alembic sees `alembic_version = 0002_drop_legacy_workflow_tables`.
- `sqlite3 stryda.db "SELECT name FROM sqlite_master WHERE type='table'"` shows 53 tables, down from 81; `alembic_version` now present; all 28 legacy tables dropped.
- `python -c "import main; from mcp.pipeline import assert_tool_schemas_locked_down; assert_tool_schemas_locked_down()"` → PASS.
- Registered tools unchanged: `stryda.check_action`, `stryda.record_outcome`.

### Postgres readiness

- Set `DATABASE_URL=postgresql+asyncpg://user:pass@host/db` and boot.
  `create_all` builds every ORM-described table; Alembic then writes
  its version row and the legacy-drop migration is a no-op on the
  fresh database.
- A proper baseline migration that captures the full schema in DDL
  (rather than relying on `create_all`) is a Phase 5 follow-up —
  `alembic revision --autogenerate` against a production-like schema.

### Remaining work deferred

- Ghost-schema cleanup (Workflow, Agent, Chatbot, Table, Form tables and
  their columns). Owned by future phases once dashboard/budget/registry
  queries are rewritten to exclude them.
- Partitioning `accountability_ledger` by month. Postgres-only; ships
  with Postgres cutover.
- Full `alembic revision --autogenerate` baseline. Ships when Postgres
  is the primary dev DB.

### What Phase 5 targets

- Extract background loops (cron — already removed; escalation expiry
  + token-expiry warning) into a separate `backend/worker.py`
  entrypoint so API replicas scale horizontally.
- Centralize feature gates in `backend/feature_gates.py` as a FastAPI
  `Depends` helper; consolidate inline plan checks across routes.
- Harden audit retry queue: add a `/internal/audit/retry-queue` admin
  endpoint + Prometheus gauge, and wire the existing
  `backend/scripts/reconcile_audit.py` into a documented op.
- Require `STRYDA_REQUIRE_PROD_ENV=1` in `infra/ecs-task-definition.json`.

---

## Phase 5 — Backend hardening  (2026-04-21)

### Added

- **`backend/worker.py`** — dedicated entrypoint (`python -m worker`)
  for background loops. Holds a **Postgres advisory lock** (or a
  SQLite-mode file lock) so N replicas can be deployed without
  double-firing ticks. Runs three loops:
  1. escalation expiry (flip pending `Escalation` rows with
     `expires_at < now` to `expired`)
  2. token expiry warnings (unchanged)
  3. audit retry drain — replays `backend/data/audit_retry.jsonl` via
     the existing `backend/scripts/reconcile_audit.py` every 120s.
  Invariants run on worker boot: `assert_tool_schemas_locked_down`
  and `require_attestation_key` — so the worker tier enforces the
  same contract as the API.

- **`scripts/reconcile_audit.py::drain_once`** — thin async wrapper
  over `reconcile()` so the worker loop and the admin endpoint can
  both call a single canonical drainer.

- **`backend/routes_admin.py`** — two new admin endpoints:
  - `GET /api/admin/audit-queue` — depth + on-disk bytes + file path.
  - `POST /api/admin/audit-queue/drain` — manual one-shot drain
    (idempotent; same function the worker runs).

- **`backend/metrics.py`** — two new Prometheus gauges:
  - `stryda_audit_retry_queue_depth` — # envelopes waiting to be
    replayed into the DB.
  - `stryda_audit_retry_queue_bytes` — on-disk queue size.
  Both are refreshed on every `/metrics` scrape via
  `mcp.audit.retry_queue_depth()` / `retry_queue_bytes()`.

- **`backend/mcp/audit.py`** — `retry_queue_depth()` and
  `retry_queue_bytes()` public helpers that read the queue file
  under the same lock the append path uses.

### Changed

- **`backend/main.py`** — API process no longer starts the
  escalation-expiry or token-expiry loops by default. In production
  the worker tier owns them. For dev convenience, setting
  `STRYDA_RUN_BACKGROUND_LOOPS=1` revives the in-process loops so
  `uvicorn main:app` alone still exercises everything.

- **`infra/ecs-task-definition.json`** — added two environment
  variables:
  - `STRYDA_REQUIRE_PROD_ENV=1` — enforces `config.validate_config()`
    boot-time checks (no silent fall-through when `JWT_SECRET` /
    `ENCRYPTION_KEY` missing).
  - `STRYDA_ROLE=api` — reserved for the API task; a sibling worker
    task will set `STRYDA_ROLE=worker`.

### Verification

- `python -c "import main"` → boots; background loops OFF unless
  `STRYDA_RUN_BACKGROUND_LOOPS=1`.
- `python -c "import worker"` → imports clean; loops defined.
- `GET /metrics` output now includes `stryda_audit_retry_queue_depth`
  and `stryda_audit_retry_queue_bytes`.
- `assert_tool_schemas_locked_down()` → PASS in both tiers.
- Registered tools: `stryda.check_action`, `stryda.record_outcome`.

### Deploy notes

A second ECS service (`stryda-worker`) using the same image and a
different container command is the intended pattern. The image does
not need to change — `python -m worker` is already available. The
task definition for the worker service is a clone of
`ecs-task-definition.json` with:

```json
"environment": [
  { "name": "STRYDA_ROLE", "value": "worker" },
  { "name": "STRYDA_REQUIRE_PROD_ENV", "value": "1" }
],
"command": ["python", "-m", "worker"]
```

### Feature-gating centralisation (deferred)

`backend/feature_gates.py` already exposes the right primitives
(`check_feature`, `require_addon`, `check_semantic_search`,
`check_audit_access`, `check_memory_limit`). Sweeping the 30+
inlined `user.plan == "enterprise"` / `sub.features.get(...)` call
sites across routers to use these helpers is mechanical and lands
after Postgres cutover so we don't thrash the same files twice.

### What Phase 6 targets

- Split mega-pages (`CostControlPage` 2.2k LOC, `AuditPage` 74KB,
  `SettingsPage` 65KB, `MemoryPage` 66KB) into per-tab modules with
  local error boundaries.
- Introduce TanStack Query as the shared data layer; migrate
  `useState + useEffect + authedFetch` pages over.
- Remove remaining `useApi()` consumers of `firestoreApi.ts` in
  `SettingsPage`, `BillingPage`, `MemoryPage`, `CostControlPage`,
  `RiskPage`, `RunExplorerPage`, then delete `firestoreApi.ts`.
- Update product copy: remove "workflow", "chatbot", "agent-runtime"
  language from surfaces that survive.

---

## Phase 6 — Frontend data-layer foundation + copy cleanup  (2026-04-21)

### Scope restriction

A full mega-page split (CostControl 2.2k LOC, Audit 74KB, Settings
65KB, Memory 66KB → per-tab modules) is multi-hour mechanical work and
lands in a follow-up. Phase 6 delivered the *foundation* those splits
will rely on: a shared TanStack Query provider, a typed governance API
module, and the canonical query-key registry.

### Added

- **`@tanstack/react-query@5.99.2`** installed via pnpm.
- **`src/App.tsx`** wrapped with `QueryClientProvider`. Single shared
  `QueryClient` with dashboard-friendly defaults (10s staleTime,
  5min gcTime, no refetch on window focus, retry:1 — authedFetch
  already retries on network + 401).
- **`src/api/governance.ts`** — canonical typed API module.
  - `governance.listEscalations()` / `decideEscalation()` —
    governance approval flow.
  - `governance.dashboardSummary()` — governance dashboard counts.
  - `governance.listLedgerEntries()` / `verifyLedger()` —
    hash-chained audit ledger.
  - `governance.listRegistryEntries()` / `registerSystem()` —
    AI Registry.
  - `governance.listMcpClients()` — MCP client catalog.
  - `governance.auditQueueStatus()` / `drainAuditQueue()` —
    Phase-5 admin surface.
  - `qk` query-key registry (`qk.escalations`, `qk.dashboardSummary`,
    `qk.ledger(params)`, `qk.registry`, `qk.mcpClients`,
    `qk.auditQueue`). Centralised so cache invalidation after a
    mutation hits the right key without grepping string arrays.

### Removed

- **`src/components/common/IntegrationSnippets.tsx`** — dead
  `WorkflowDeployPanel` + `ChatbotDeployPanel` snippets with
  zero external importers. Embedded `/api/v1/workflows/*` curl
  examples that no longer exist.

### Changed

- **`src/pages/LandingPage.tsx`** — replaced
  "Namespaced tools: comms.*, payments.*, crm.*, workflow.*"
  (which do not exist — docs drift caught by the audit) with the
  real contract: "Two tools, one contract: stryda.check_action +
  stryda.record_outcome."
- **`src/pages/landing/FeaturesPage.tsx`** — "per-workflow" budget
  scope → "per-agent" (Workflow scopes are still legal in the
  Budget model but the user-facing concept is agents).
- **`src/pages/landing/HowItWorksPage.tsx`** — "agent, workflow,
  chatbot, or external service" → "agent or external service" in
  AI Registry copy.

### Verification

- `npx tsc -p tsconfig.app.json --noEmit` → 0 errors.
- `npx vite build` → ✓ built in 3.56s, no warnings beyond the
  existing @rolldown plugin-timings note. `index-*.js` chunk is
  408KB (128KB gzip). `firestoreApi-*.js` chunk is still 47KB —
  tree-shaken from the 91KB source; lives until the remaining 6
  consumers are migrated off in the follow-up.

### Deferred (follow-up for a future session)

- Mega-page splits: `CostControlPage`, `AuditPage`, `SettingsPage`,
  `MemoryPage` into per-tab modules.
- Migrate `SettingsPage`, `BillingPage`, `MemoryPage`,
  `CostControlPage`, `RiskPage`, `RunExplorerPage` off `useApi()` /
  `firestoreApi.ts` and onto `governance.*` + `useQuery`.
- Delete `firestoreApi.ts` after all migrations land.
- Per-feature `ErrorBoundary` wrappers inside the shell.

### What Phase 7 targets

- Rename `"name": "zapier"` → `"stryda"` in `package.json`.
- Remove unused deps: `@xyflow/react`, `@dagrejs/dagre`, `croniter`
  (server-side), `qrcode.react` if not used.
- Delete `firebase.json`, `.firebaserc`, `firestore.rules`,
  `firestore.indexes.json` (Firestore never deployed; Firebase Auth
  still used directly from the SDK).
- Retire `deploy-aws.sh` (legacy EC2 path).
- Fix stale file-map claims in `docs/mcp-architecture.md`.
- Rewrite `README.md` for MCP-native positioning.

---

## Phase 7 — Final product alignment  (2026-04-21)

### Renamed

- `package.json`: `"name": "zapier"` → `"stryda"`.

### Removed

- Unused frontend deps: `@xyflow/react`, `@dagrejs/dagre`,
  `@types/dagre`. Dropped the `@xyflow/react/dist/style.css` import
  from `src/index.css`.
- Legacy Firestore config: `firebase.json`, `.firebaserc`,
  `firestore.rules`, `firestore.indexes.json`. Firestore was never
  deployed — Firebase is used only as an ID-token issuer, and that
  still works through the client SDK.
- Legacy EC2 deploy script: `deploy-aws.sh`. ECS Fargate
  (`infra/ecs-task-definition.json`) is the sole deployment path.
- Obsolete test: `backend/tests/test_cron_idempotence.py` (cron
  scheduler was removed in Phase 2; croniter is no longer imported
  by any production code).

### Docs

- `docs/mcp-architecture.md` — fixed the stale "File map" section
  that claimed `adapters/native.py`, `adapters/workflow.py`,
  `tools/comms.py`, `tools/payments.py`, `tools/crm.py`,
  `tools/workflow.py` existed. None of those files are in the
  tree; the real surface is `adapters/base.py` + `tools/governance.py`.
- `README.md` — replaced the stock Vite React template README with
  a real product README: architecture at a glance, the two-tool
  contract, ingress paths, repo layout, local dev, hard contracts.

### Final verification

- `npx tsc -p tsconfig.app.json --noEmit` → 0 errors.
- `npx vite build` → ✓ built in 3.46s. `index-*.js` is 408KB
  (128KB gzip) — identical to Phase 6 (@xyflow removal doesn't
  change the compressed main chunk because the CSS import was the
  only consumer and it was already excluded from the TS build).
- `python -c "import main; import worker"` → both tiers boot.
- `assert_tool_schemas_locked_down()` → PASS.
- Registered MCP tools (unchanged across all 7 phases):
  `stryda.check_action`, `stryda.record_outcome`.

---

## Cumulative summary after Phase 7

### Invariants that hold

- **Single enforcement path.** `mcp/pipeline.run` is the only caller
  of `adapter.execute()`. Every HTTP ingress
  (`/api/mcp`, `/api/governance/webhook/ingest`,
  `/api/v1/check-action`, `/api/v1/record-outcome`) routes through
  it. `governance_engine.evaluate_action` has exactly one production
  caller: `backend/mcp/policy.py`.
- **Schema lockdown.** Every registered MCP tool input schema has
  `additionalProperties: false`. Verified on every boot.
- **Durable audit.** `mcp/audit.record()` uses a dedicated
  AsyncSession so caller rollback cannot erase; failures spill to a
  bounded JSONL queue; the worker drains it every 120s; Prometheus
  gauges expose queue depth + bytes.
- **Hash-chained ledger.** Every decision writes an
  `AccountabilityLedger` row with `previous_hash` + `integrity_hash`.
- **Ed25519 attestations** on every `check_action` response, with
  JWKS at `/api/.well-known/jwks.json`. Dev seed refused in
  production via `require_attestation_key()`.
- **Argon2id bearer tokens** for MCP clients, prefix-indexed lookup,
  never stored plaintext.
- **Single onboarding surface.** `/register-agent` — all legacy
  routes redirect there.
- **Alembic-managed schema.** Boot `ALTER TABLE` loop is gone; all
  evolution lives in `backend/alembic/versions/`.
- **Worker tier.** Background loops (escalation expiry, token
  warning, audit-retry drain) run in a separate process under a
  Postgres advisory lock, so API replicas scale horizontally.
- **Production env validation.** `STRYDA_REQUIRE_PROD_ENV=1` is set
  in the ECS task definition, so missing secrets fail the boot
  instead of silently degrading.

### LOC + surface removed across all phases

| Area | LOC |
|---|---|
| Frontend dead pages (21 files) | ~22,000 |
| `src/components/workflow/` (8 files) | ~2,905 |
| Demo scaffolding | ~1,200 |
| `backend/engine.py` + `backend/agent_engine.py` | 3,726 |
| 5 deleted legacy routers | ~2,400 |
| `backend/seed.py`, obsolete tests | ~1,000 |
| `backend/database.py` ALTER-TABLE block | ~320 |
| `backend/main.py` cron + approval loops | ~120 |
| `IntegrationSnippets.tsx`, cron tests, legacy config | ~300 |
| **Total removed from source** | **~34,000 LOC** |

### What's next (out of scope for this rebuild window)

- Mega-page splits (`CostControlPage`, `AuditPage`, `SettingsPage`,
  `MemoryPage`) into per-tab modules.
- Migrate the 6 remaining `useApi()` consumers off `firestoreApi.ts`
  onto `governance.*` + `useQuery`, then delete `firestoreApi.ts`.
- Drop the ghost-schema ORM models whose tables stayed empty after
  Phase 2 (Workflow / Agent / Chatbot / Table / Form / AuditReport /
  NotificationChannel / NotificationRule / Deployment / Booking)
  once dashboard/budget/registry read paths are reworked to exclude
  them.
- Full `alembic revision --autogenerate` baseline against Postgres
  to capture the complete DDL (the current baseline is a no-op anchor).
- Partitioning `accountability_ledger` by month + S3 Glacier archive
  for rows past the retention window.
- Per-feature `ErrorBoundary` wrappers inside `AppLayout`.
