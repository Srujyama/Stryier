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
