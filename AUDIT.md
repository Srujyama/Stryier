# Stryda Repository Audit — Architecture Brief

**Audited repo**: `/Users/srujanyamali/Downloads/Coding/Websites/zapier` (internal name still `zapier` — legacy; product is Stryda)
**Audited branch**: `session-c-docs-sdk`
**Date**: 2026-04-21
**Scope**: Full-stack, code-grounded. Supplements `docs/mcp-architecture.md` by reading actual code paths, not prose.

Legend: **[C]** = Certain (directly verified in code). **[I]** = Inferred (best read from context, not 100% verified).

---

# 1. Executive Summary

## What this repo currently is

A FastAPI + React SaaS codebase that has **pivoted mid-life** from a Zapier/workflow-platform clone into an **MCP-native AI-governance control plane**. The pivot is partial and visible: the backend has a clean, well-engineered MCP pipeline with hash-chained audit ledger + Ed25519 attestations bolted on top of a much larger, older `engine.py` (2,724 LOC workflow runtime) and `agent_engine.py` (1,002 LOC ReAct loop). The frontend has switched its information architecture to governance (Dashboard, AI Registry, Policies, Compliance, Risk, Audit, Runs, Approvals), but ~21 legacy "Zapier-clone" pages (WorkflowEditor, ChatbotEditor, TableEditor, FormBuilder, Deploy, ApiGateway, Marketplace, etc.) still sit in `src/pages/` as dead code that the build compiles.

## What the product is actually shipping today

A **hosted MCP governance broker**. Concretely: a customer:

1. Signs up (Firebase auth → FastAPI JWT).
2. Registers an "agent" on `/register-agent` (aka the old `/onboarding`), which mints a Stryda bearer token and returns an MCP config block for Claude Desktop / Cursor / Zapier / n8n / Make / custom.
3. Their agent calls `POST /api/mcp` with `tools/call` — only two tools are actually registered: **`stryda.check_action`** and **`stryda.record_outcome`**.
4. Every call is validated → policy-evaluated → optionally escalated to `/approvals` → audited to `AccountabilityLedger` (hash-chained per-user) + `AuditLog` → attested with an Ed25519 JWT.
5. The customer watches runs / approvals / costs / compliance / risk from the React app.

The `engine.py` / workflow / chatbot / form-builder surface is **vestigial**. The stated product direction is: Stryda is not an execution platform; agents execute themselves and call Stryda's two governance tools for permission + record-keeping. The MCP architecture doc confirms this (`backend/mcp/tools/governance.py:1-11`).

## Is the current architecture coherent or confused?

**Confused but recoverable.** The MCP governance subsystem (`backend/mcp/*`, ~3.5k LOC) is architecturally sharp, well-layered, and production-grade. Everything around it — `engine.py`, `agent_engine.py`, `routes_workflows.py`, `routes_agents.py`, the 21 dead frontend pages, `firestoreApi.ts` (91KB of legacy Firestore wrappers), the "stub empty list" endpoints for `/api/chatbots` in `main.py` — is leftover from the pre-pivot product. Two non-trivial execution engines (`engine.py` and `agent_engine.py`) still exist and both call `governance_engine.evaluate_action()`. The ancient ones keep booting, keep holding models, keep colouring the mental model.

## Top 5 strategic observations

1. **The MCP pipeline is the crown jewel.** `backend/mcp/pipeline.py` (671 LOC) enforces validate → idempotency → policy → budget → adapter → audit → attestation as a single choke point. It is the only caller of `adapter.execute()`. This is the foundation you keep.
2. **The product model has collapsed from "workflow platform" to "decision broker with two tools".** The two-tool contract (`stryda.check_action`, `stryda.record_outcome`) is a legitimate, defensible product shape — but roughly 60% of backend code and 50% of frontend pages are still written for the old model.
3. **Governance logic is real, not theatre.** `governance_engine.evaluate_action()` runs real scope-rule matching (fnmatch), real cost caps (per-rule/per-run/daily/monthly with SQL aggregation), real HITL with multi-approver + state serialization, real PII regex guardrails, and writes a real per-user hash-chained ledger with Ed25519 attestations. This part is differentiated and production-grade.
4. **Infrastructure is genuinely lightweight.** Single Docker container on ECS Fargate, SQLite on an EBS volume, nginx reverse proxy. No Postgres, no Redis required, no background worker pool. This is fine for the current scale but is the #1 structural bottleneck the moment usage grows. (Redis/Upstash and Pinecone are wired as optional.)
5. **The frontend has a coherent design system and a broken IA.** `src/index.css` + shadcn/ui + Tailwind tokens are editorial-grade. But 21 unrouted pages sit in `src/pages/`, `CostControlPage.tsx` is 2,289 lines of mega-component, and `firestoreApi.ts` (91KB) is a misnamed legacy layer. Clean IA exists in `Sidebar.tsx` (Govern / Data / Connect / Settings) and `AppLayout.tsx` breadcrumbs — the product the user sees is coherent. What's in the repo is not.

---

# 2. Repository Structure

## High-level tree (actual, not aspirational)

```
zapier/                                  # repo name is legacy; product is Stryda
├── backend/                             # FastAPI + SQLAlchemy + SQLite
│   ├── main.py                          # app entry; mounts 40+ routers; SPA fallback
│   ├── mcp/                             # ← MCP governance plane (keep this)
│   │   ├── pipeline.py                  # 671 LOC — THE enforcement core
│   │   ├── policy.py                    # wrapper over governance_engine
│   │   ├── audit.py                     # durable audit w/ retry queue
│   │   ├── attestations.py              # Ed25519 JWT attestations
│   │   ├── attestation_keys.py          # key mgmt + rotation
│   │   ├── registry.py                  # in-memory tool registry (2 tools)
│   │   ├── adapters/base.py             # Protocol only, no concrete adapters
│   │   └── tools/governance.py          # stryda.check_action, stryda.record_outcome
│   ├── mcp_server.py                    # JSON-RPC transport; Streamable HTTP + SSE
│   ├── mcp_auth.py                      # Argon2id bearer tokens, prefix-indexed
│   ├── governance_engine.py             # 1,109 LOC — scope/policy/ledger core
│   ├── engine.py                        # 2,724 LOC — legacy workflow runtime
│   ├── agent_engine.py                  # 1,002 LOC — legacy agent ReAct loop
│   ├── compliance_checker.py            # Colorado SB24-205 / EU AI Act / NIST / ISO
│   ├── guardrails.py                    # PII regex + content filter
│   ├── models.py                        # ~2,100 LOC — all ORM tables
│   ├── routes_*.py                      # 48 route files, ~40 mounted
│   ├── observability/                   # capture + models for audit capture
│   ├── adapters/ (note: NOT the MCP adapters) — does not exist
│   └── tests/ + root tests/             # 38 test files, ~8.3k LOC
├── src/                                 # Vite + React 19 SPA
│   ├── App.tsx                          # 16 active routes, 21 dead pages
│   ├── pages/                           # 43 files, ~22 actively routed
│   ├── components/
│   │   ├── layout/ (AppLayout, Sidebar) # coherent IA
│   │   ├── ui/                          # shadcn/ui
│   │   ├── governance/, approvals/, dashboard/
│   │   ├── workflow/ (NodeCanvas, NodeConfigPanel 1,145 LOC) — DEAD, still compiles
│   │   └── common/                      # Toaster, CommandPalette, ErrorBoundary …
│   ├── api/
│   │   ├── firestoreApi.ts (91KB)       # misnamed — mostly Firestore-backed helpers
│   │   ├── backendApi.ts                # small FastAPI client (workflow only)
│   │   ├── types.ts                     # ~14KB shared types
│   │   └── useApi.ts                    # thin singleton wrapper
│   ├── lib/authedFetch.ts               # ← the actual HTTP layer pages use
│   ├── stores/ (Zustand: auth, theme, loading, error) — minimal
│   └── hooks/
├── marketing/                           # Astro site (marketing pages at stryda.ai)
├── docs/                                # Architecture + session contracts + OAuth
├── infra/                               # ECS task def + deploy script
├── e2e/                                 # Playwright
├── tests/                               # top-level Python test dir
├── scripts/                             # backup scripts
├── demos/                               # demo assets (low-signal)
├── Dockerfile                           # multi-stage: Node build + Python run
├── nginx.conf                           # reverse proxy to :8080
├── firebase.json / firestore.rules      # Firestore defined, never deployed [I]
├── buildspec.yml                        # CodeBuild CI (pytest + docker)
├── deploy-aws.sh                        # legacy EC2 tarball deploy
├── stryda.db                            # 1.4MB SQLite — seed data only [C]
├── AWSCLIV2.pkg                         # 55MB installer accidentally committed
└── CLAUDE.md                            # mandatory-check guardrails
```

## What each major directory actually does

- **`backend/mcp/`** — The only path that matters for the MCP governance product. Every `tools/call` RPC runs here. ~3.5k LOC total, tight code, well-commented, [SESSION-1/2/4] markers show deliberate staged hardening.
- **`backend/` (top-level)** — Mix of current and legacy: `routes_mcp_clients.py`, `routes_approvals.py`, `routes_audit.py`, `routes_policies.py`, `routes_compliance.py`, `routes_risk.py`, `routes_registry.py`, `routes_ledger.py`, `routes_attestations.py`, `routes_callbacks.py`, `routes_sdk.py` are the MCP-governance product. `routes_workflows.py`, `routes_agents.py`, `engine.py`, `agent_engine.py`, the chatbot stub, the import/deploy/form/table routes are legacy.
- **`src/pages/`** — 22 routed pages for the governance product; 21 unrouted legacy pages that still compile.
- **`src/components/workflow/`** — 2,915 LOC across 8 files (NodeConfigPanel is 1,145 LOC alone). No routed page imports these [I from agent + App.tsx read]. Dead weight that still bloats the bundle and confuses developers.
- **`marketing/`** — Standalone Astro site; served by FastAPI SPA fallback before the React SPA. Independent `package.json`. Low coupling.
- **`docs/`** — `mcp-architecture.md` is accurate except for the adapter/tool inventory (claims `native.py`, `workflow.py`, `comms.py`, `payments.py`, `crm.py` exist — they do not). `session1-contract.md` is the authoritative contract for the two governance tools.
- **`infra/`** — Minimal ECS task definition + deploy script.
- **`e2e/`** — Playwright smoke; won't block a rebuild but won't catch it either.

## Which directories matter most to the product core?

1. `backend/mcp/` + `backend/mcp_server.py` + `backend/mcp_auth.py` — **keep, harden**.
2. `backend/governance_engine.py` + `backend/models.py` (governance tables) + `backend/ledger_verify.py` — **keep**, refactor entry points to make MCP context first-class.
3. `backend/routes_{approvals,audit,compliance,policies,risk,registry,ledger,attestations,escalations,policy_packs,scopes,evidence,discovery,dashboard,webhook_governance,mcp_clients,platform_connectors,slack,callbacks,sdk}.py` — **keep**, these back the current UI.
4. `backend/routes_billing.py` + `backend/stripe_service.py` — **keep**, live Stripe integration.
5. `src/pages/{Dashboard,AiRegistry,Policies,Compliance,Risk,Audit,Approvals,RunExplorer,Onboarding,ScopeBuilder,AgentDetail,Billing,Settings,CostControl}Page.tsx` — **keep**, actively routed.
6. Everything else in `src/pages/`, `backend/routes_workflows.py`, `backend/routes_agents.py`, `backend/engine.py`, `backend/agent_engine.py`, `src/components/workflow/*`, `src/api/firestoreApi.ts` — **candidates for deprecation or deletion.**

---

# 3. System Architecture

## Frontend architecture

**Stack [C]**: React 19, TypeScript, Vite 8, Tailwind 4, React Router 7, Zustand 5, shadcn/ui (Radix + CVA), Firebase JS SDK 12, React Flow (for the now-dead workflow canvas), PostHog, Sentry.

**Composition**:
- Routing is flat and centralized in `App.tsx`. 16 protected routes behind `ProtectedRoute → AppLayout`. Pages are `React.lazy()` chunks with a stale-chunk auto-reload guard (`App.tsx:15-26`).
- Layout tree: `AppLayout` = `Sidebar` + main content + `Breadcrumbs` (map-driven, `AppLayout.tsx:17-33`) + `Toaster`, `CommandPalette`, `WhatsNew`, `KeyboardShortcutsHelp`, `NavigationProgress`.
- State is intentionally minimal: Zustand only for `authStore`, `themeStore`, `loadingStore`, `errorStore`. Per-page state is local `useState`. No React Query, no global data cache [C].
- Data access funnels through `src/lib/authedFetch.ts` (131 LOC): waits for Firebase init, retries on 401 after token refresh, dedupes in-flight GETs [C]. ~30 pages import it directly [I].
- `src/api/firestoreApi.ts` (91KB) is a hybrid — some exports wrap Firestore (`users/{uid}/...` collections) for workflows/runs/approvals/memories/webhooks/platformKeys, but the pages that matter (Dashboard, Policies, Compliance, Risk, Audit, Approvals) call `authedFetch` against the FastAPI backend, not firestoreApi. This file is **legacy from the workflow era** [I].
- Design system: custom editorial palette in `:root` / `.dark` CSS vars + DM Sans + Instrument Serif. Coherent tokens, consistent shadcn usage [C per frontend agent].

**Information architecture (what the user actually sees)**:
- **Govern**: Dashboard, AI Registry, Scopes, Policies, Escalations, Compliance, Risk
- **Data**: Run Explorer, Audit Ledger, Data Explorer, Costs, Memory
- **Connect**: Register Agent
- **Settings**: Settings, Billing

This is a clean governance product IA. The old Workflows/Chatbots/Tables/Forms/Scheduling IA is gone from the sidebar, but the page files remain.

## Backend architecture

**Stack [C]**: FastAPI 0.115, SQLAlchemy 2 async + aiosqlite, Pydantic 2.9, Anthropic SDK 0.49, OpenAI SDK, Stripe SDK, Firebase-admin (optional, for ID-token verification only), cryptography (Fernet for secrets; PyCryptodome is not pinned — attestations use stdlib + cryptography), jsonschema (Draft 2020-12), prometheus-client, sentry-sdk[fastapi], croniter, upstash-redis (optional), pinecone-client (optional), resend (email), posthog, argon2-cffi.

**Composition**:
- `main.py` is the app entry. Middleware order (outermost first): Gzip → EmbedCORS → CORS → MetricsMiddleware → GlobalRateLimitMiddleware → RequestSizeAndDepthMiddleware → CorrelationIdMiddleware. Starlette wraps last-added innermost, so CorrelationId runs first per request. Clean.
- ~40 routers mounted. A `/metrics` Prometheus endpoint, a `/api/health` liveness, a `/_api-docs` Swagger (moved off `/docs` because the docs subdomain owns that).
- SPA fallback is fancier than usual: first tries marketing Astro build (`marketing/dist`), then React `dist/`, with a `_REACT_ONLY_PREFIXES` guard so authed-app paths always go to React. Injects SEO meta and PostHog key server-side into `index.html` per route (`main.py:779-797`).
- Lifespan tasks: DB init, template seeding, startup assertion that every registered MCP tool schema has `additionalProperties: false`, attestation-key validation, three background loops (approval expiry, cron scheduler, token-expiry warnings) — all `asyncio.create_task` on a single process.
- Error handling: custom `StrydaError` exception class with code + action + details + status → JSON shape.

**Core flow for the MCP product path**:

```
Client agent (Claude Desktop, Cursor, Zapier…)
  → POST /api/mcp   [mcp_server.py]
  → _resolve_bearer   Argon2id token → PlatformConnection + MCPClientToken
  → JSON-RPC dispatch   initialize / tools/list / tools/call
  → For tools/call:
      registry.get(name)
      tool_grants check (deny/require_approval/allow, per-user)
      mcp_pipeline.run(name, args, ctx)
        → schema validation (Draft 2020-12, additionalProperties:false enforced)
        → redact + hash input
        → idempotency claim (user_id, idempotency_key)
        → policy.evaluate → governance_engine.evaluate_action
              → hard rules (self_modify, financial_approval, delete gate)
              → scope rule match (fnmatch)
              → cost caps (per-rule, per-run, daily, monthly)
              → governance policy eval (rate/PII/content/approval/timeout/compliance)
              → reputation / compliance_score gate
              → Escalation row if needed
              → AccountabilityLedger hash-chained write
        → budget_service.reserve
        → tool.handler(user, args, db, adapter)
              → for check_action: emit Ed25519 JWT attestation
              → for record_outcome: write action_recorded audit
        → audit.record (dedicated session, file-backed retry queue)
        → idempotency mark_succeeded
```

## Data layer

- **SQLite only** via `aiosqlite`. WAL mode enabled, `synchronous=NORMAL`, `cache_size=-8000` [C]. Foreign keys enabled per connection.
- `database.py` runs ~40 hand-written `ALTER TABLE ADD COLUMN` statements on boot with regex-validated identifiers. This is a **homegrown micro-migration system**, not Alembic [C].
- `Base.metadata.create_all()` on boot. No separate migration state.
- ~60 tables in `models.py`. Core governance tables (per governance agent): `AccountabilityLedger`, `AuthorizationScope`, `Escalation`, `GovernancePolicy`, `PolicyViolation`, `Agent`, `AgentDataLake`, `ComplianceFramework`, `ComplianceRequirement`, `RiskAssessment`, `AISystemRegistry`, `DiscoveredAgent`, `AuditLog`, `Approval`, `Budget`, `BudgetReservation`, `CostLog`, `PlatformConnection`, `MCPClientToken`, `UserToolGrant`, `IdempotentExecution`, `RegisteredCallback`, `GovernanceSubscription`, `Workflow`, `WorkflowRun`.
- Hash-chained ledger: per-user chain, `previous_hash` + `integrity_hash` persisted, `ledger_verify.compute_chain_hash()` is canonical. Boot-time backfill runs (`database.py:369-391`).
- Persistent volume: `/data` mount; production uses `sqlite+aiosqlite:////data/stryda.db`.

## Auth model

- **Firebase ID token → backend verification → per-request user**:
  - Frontend logs in with Firebase (Google popup / email+password / anonymous guest).
  - Zustand `authStore` caches user object including `firebaseUser` [C].
  - `authedFetch` attaches the Firebase ID token as `Bearer` on every request.
  - `backend/auth.py::get_current_user` verifies via `firebase_admin.auth.verify_id_token` (hard dependency at import time in practice) [I].
  - Firestore itself is **not used from the backend** [I, per infra agent]. Firebase is effectively just a JWT issuer.
- **MCP clients use a separate bearer scheme**: Argon2id-hashed `stryda_*` tokens keyed on first 12 chars (`mcp_auth.py`). Tokens live in `MCPClientToken` + `PlatformConnection` [C].
- Ed25519 attestations signed by a key loaded from `STRYDA_ATTESTATION_PRIVATE_KEY_PEM`; previous keys from `STRYDA_ATTESTATION_PREVIOUS_KEYS` for verify-only. Dev-seed key refused in production boot (`attestation_keys.py:require_attestation_key`, main.py:299).

## State management

- **Frontend**: Zustand + local state; no query cache. Intentional minimalism [C].
- **Backend**: Request-scoped `AsyncSession` injected via FastAPI `Depends`. Audit path uses a **dedicated independent session** (`audit.py:138`) so caller rollback cannot erase the audit record — important correctness property.
- **Context vars** for correlation_id / user_id propagate into JSON logs.

## Integration model

- **Webhook ingest** at `POST /hooks/{slug}` (routes_webhooks.py) — HMAC-signed, 5-min replay window, budget-gated, async execution.
- **Platform connections** (Zapier, Make, n8n, Gumloop, ElevenLabs) — stored in `PlatformConnection`, tokens encrypted via `platform_connection_tokens.py` (Fernet), real OAuth2 or API-key flows in `routes_platform_connectors.py` + `platform_clients.py`.
- **OAuth integrations** (Slack, Gmail, Sheets, Discord, …) — `routes_integrations.py` + `integrations_catalog.py`, tokens in `Integration` table. SSRF guard on webhook URLs [C per integrations agent].
- **Two-way Slack**: outbound escalations + inbound button clicks at `/api/governance/slack/interact`.
- **BYOK** (Bring Your Own Key) for model providers: `routes_byok.py` + `UserProviderKey` (encrypted).
- **Outbound callbacks**: `RegisteredCallback` + HMAC-signed deliveries, `routes_callbacks.py`, `callback_client.py` — SESSION-4 work.

## Deployment model

- **ECS Fargate** primary: `infra/ecs-task-definition.json`, image in ECR `744574782424.dkr.ecr.us-east-1.amazonaws.com/stryda:latest`. `/data` volume mount expected for SQLite persistence [C]. Task env includes `JWT_SECRET`, `ENCRYPTION_KEY`, `ANTHROPIC_API_KEY` from Secrets Manager.
- **Legacy EC2 path**: `deploy-aws.sh` builds locally, tars, SCPs to `52.52.34.129`, loads docker image. Should be retired.
- **CodeBuild CI**: `buildspec.yml` runs `pytest -q` with dummy env vars, then builds/pushes the Docker image.
- **Single process**: uvicorn with `WEB_WORKERS=1` in prod by default (main.py:808). All three background loops live in that process. Horizontal scale will require moving approval-expiry + cron + token-warning loops to a leader-elected runner or external scheduler.
- **Single container** serves API, React SPA, Astro marketing, and `/docs` subdomain routing. Minimal ops surface.
- **Firebase Hosting / Firestore**: config exists, never deployed [I]. Vestigial.

## Billing / pricing implementation

- Full Stripe integration in `stripe_service.py` + `routes_billing.py` [C per integrations agent].
- Three tiers explicit for governance product: `starter` ($49), `governance` ($199), `compliance` ($499) with feature flags (`authorization_scopes`, `email_escalations`, `slack_escalations`, `pdf_compliance_report`, `byok`, `scope_certificates`, `soc2_ready_export`, `agent_registry`, `multi_approver`, `priority_support`).
- Add-ons: advanced_memory, audit_compliance, advanced_analytics, priority_support, white_label, team_collab.
- Legacy standard plans (cloud/self-hosted, starter/pro/team) still present.
- Usage metering is post-hoc via `CostLog` + `AccountabilityLedger`. No real-time metered-billing.
- Stripe webhooks handled: `checkout.session.completed`, `customer.subscription.updated`, `invoice.payment_succeeded`, `charge.refunded`.
- `feature_gates.py` exists but governance-plan features are gated inline at scope-creation and at policy-eval time (mixed, not centralized) [I].

---

# 4. End-to-End Product Flows

## User signup / login

1. User hits `/signup` → `AuthPage variant="signup"` lazy-loaded.
2. `useAuthStore.registerWithEmail(email, password, name)` (or Google popup) → Firebase createUser.
3. Backend `createUserProfile()` is called async (non-blocking) to ensure a `User` row exists keyed on Firebase uid [I].
4. Zustand caches the user; `PostLoginRedirect` probes `/api/mcp/clients` — zero clients → `/register-agent`, else → `/dashboard`.
5. For guest/anonymous: `signInAnonymously` + `seedDemoDataIfNeeded` (currently all empty arrays — no demo seeding actually happens; `demoData.ts` exports empty constants). `demoGuard.ts` then blocks destructive actions with "Sign up free" toasts.

## Onboarding (Register Agent)

Flow lives entirely in `src/pages/OnboardingPage.tsx` (53KB) + `backend/routes_mcp_clients.py` + `backend/routes_platform_connectors.py`:

1. Step 1: pick host (Claude Desktop, Cursor, Zapier, n8n, Make, Gumloop, ElevenLabs, custom).
2. Step 2: `POST /api/mcp/clients` — creates a `PlatformConnection` + `MCPClientToken` (Argon2id-hashed, plaintext returned **once**, stored in state).
3. Step 3: render host-specific snippet (JSON config for Claude Desktop/Cursor; curl for custom).
4. Step 4: connect tools — OAuth integrations or API-key connectors via `routes_platform_connectors.py`.
5. Step 5: set rules — scope / policy creation via `ScopeBuilderPage` or inline.

Legacy paths `/onboarding`, `/agents/new`, `/connections/setup` are all `Navigate`-redirects to `/register-agent` (`App.tsx:188-190`). Clean.

## Creating an agent / workflow / governance object

- **Agent**: effectively a row in `Agent` (+ `AgentRun`, `AgentActionLog`) created via `routes_agents.py`. Still exposed, but the user-facing "agent" today is **the MCP client** (a row in `PlatformConnection`, not in `Agent`).
- **Scope**: `AuthorizationScope` rows with a `rules: JSON` blob (`[{action_type, permission, cost_limit?}]`) and `cost_caps: JSON` (`{per_run, daily, monthly}`). Built in `ScopeBuilderPage`, persisted via `routes_scopes.py`.
- **Policy**: `GovernancePolicy` rows — types are `cost_limit`, `rate_limit`, `pii_handling`, `content_filter`, `timeout`, `approval`, `compliance`. Built in `PoliciesPage`, persisted via `routes_policies.py`.
- **AI Registry entry**: `AISystemRegistry` rows — `has_guardrails`, `has_approval_gates`, `is_customer_facing`, `risk_level`, etc. `routes_registry.py`.
- **Workflow**: `Workflow` + `WorkflowRun` via `routes_workflows.py` and `engine.py`. **Still works, but is not on the active sidebar**.

## Ingesting actions / events / webhooks

Three distinct ingest paths exist — clear signal the system is stuck between two product models:

1. **`POST /api/mcp`** — MCP JSON-RPC — the current product. Auth: bearer. Enforces governance.
2. **`POST /hooks/{slug}`** — legacy workflow webhook. Auth: HMAC signature. Looks up `WebhookEndpoint` → `Workflow`. Fires `engine.execute_workflow` async.
3. **`POST /api/governance/webhook/ingest`** — stubbed for platform-connector events; **no handler found** [confirmed by integrations agent]. The setup docs hand out the URL, but inbound events to platform connectors have no governance path.

This is the single biggest product-model fracture: decisions should flow through the MCP pipeline; the legacy webhook path sits outside it.

## Applying governance / policy checks

For the MCP path (`mcp/pipeline.py:run`):

1. Registry lookup + JSON schema validation.
2. Redact + hash input, fingerprint for idempotency.
3. Try to claim an `IdempotentExecution` row. Replays return cached result. Approved escalations transition pending→running.
4. Call `policy.evaluate()` → `governance_engine.evaluate_action()`:
   - **Hard rules**: agents cannot self-modify scope; financial actions always escalate; delete actions blocked on free/starter plans; agent-spawning always escalates.
   - **Scope rule match**: fnmatch on `action_type` against `scope.rules`. `permission ∈ {auto_approve, require_approval, deny}`.
   - **Cost caps**: per-rule → per-run → daily → monthly, using SQL sums against `AccountabilityLedger`.
   - **Governance policies**: rate_limit, pii_handling (via `guardrails.detect_pii`), content_filter, timeout, approval (pattern-based), compliance (requires RiskAssessment).
   - **Reputation**: new agents with >$1 actions escalate; compliance_score < 70 always escalates.
   - Writes `AccountabilityLedger` row (hash-chained per-user), returns decision.
5. Tool-grant re-check (per-user `UserToolGrant`), overlay with `requires_approval=True` if tool is flagged.
6. If escalated: stash call spec on `Escalation`, park idempotency row as `pending_approval`, return `action_required`.
7. Budget reserve → handler → attestation → audit → idempotency `mark_succeeded`.

For the legacy `engine.py` path: `governance_engine.evaluate_action` is called per tool-invocation inside node execution (`engine.py:371-412`, `436-475`), but ledger writes are marked **best-effort** (`# noqa: BLE001 — ledger is best-effort post-success`) — a gap the integrations agent correctly flagged as silent failure risk.

## Logging / auditing

Two intentional audit surfaces:

1. **`AccountabilityLedger`** — hash-chained per-user, written by `governance_engine.evaluate_action`. Legal/compliance artifact. Per-user chain: `previous_hash` + `integrity_hash` (SHA-256 over canonical JSON including `previous_hash`). `ledger_verify.py` holds `compute_chain_hash` + `next_previous_hash` + `backfill_all_chains`.
2. **`AuditLog`** — per-MCP-call operational record written by `mcp/audit.py` in a **dedicated session**, with a bounded file-backed retry queue at `MCP_AUDIT_RETRY_PATH` (`audit.py:75-85, 196`) on DB failure. Records redacted input, latency, cost, attestation hash + kid.
3. Ed25519 JWT attestations (`mcp/attestations.py`): signed over claims including `decision`, `tool`, `action_type`, `input_hash`, `policy_reason`, `ledger_entry_id`, `escalation_id`. Verified at `/api/.well-known/jwks.json`.
4. General `AuditLog` via `routes_audit.py:log_audit()` for workflow/agent/approval actions (legacy path).

## Billing / upgrade flow

1. `BillingPage` calls `/api/billing/portal` or `/api/billing/checkout` → Stripe hosted session → user returns with subscription.
2. Stripe webhook → `_dispatch_stripe_event` updates `User.plan`, `GovernanceSubscription.plan`, `sub.features` dict.
3. `GovernanceSubscription.features` is consulted at scope/policy/export creation time (inlined; not a single `feature_gates.py` chokepoint [I]).
4. Downgrade on refund handled (routes_billing.py:1293-1355 per integrations agent).

## Dashboard rendering

`DashboardPage` calls `/api/governance/dashboard` (and related sub-endpoints) via `authedFetch`. Shows: governance score, active policies, pending approvals, budget summary, risk distribution, recent violations, activity timeline. Renders in `AppLayout` → breadcrumbs → content. Pure backend-driven, no firestoreApi [I].

## Settings / integrations flow

- `SettingsPage` (65KB — large but coherent) handles profile, notifications, API keys, BYOK, webhooks, Slack config, platform connections.
- `/api/governance/slack/configure` + `/api/governance/slack/interact` for two-way Slack.
- `/api/byok/*` for provider keys (encrypted with Fernet).
- `/api/integrations/*` for OAuth providers; tokens stored encrypted.

---

# 5. Product Model Diagnosis

## What the product believes it is, based on the code

Two overlapping beliefs are visible in the code:

**Belief A (current, dominant, sidebar-level):** *A governance control plane for AI agents.* Agents — wherever they run (Claude Desktop, Cursor, Zapier, n8n, Make, custom scripts) — call Stryda's MCP server to ask "may I take this action?" and later to record "here's what happened". Stryda enforces scope + cost + policy + approval, writes a tamper-evident ledger, and returns a signed attestation. Evidence: `docs/mcp-architecture.md`, `backend/mcp/tools/governance.py:1-11`, `OnboardingPage.tsx`, `Sidebar.tsx`, all the "Govern / Data / Connect / Settings" IA, the compliance frameworks in `compliance_checker.py`, the pricing tiers (Starter / Governance / Compliance).

**Belief B (legacy, subordinate, still in the code):** *A Zapier-clone workflow + chatbot + form-builder + agent-runtime.* Evidence: `engine.py` (2,724 LOC workflow engine), `agent_engine.py` (1,002 LOC ReAct loop), `routes_workflows.py`, `routes_agents.py`, dead pages `WorkflowEditorPage`, `ChatbotEditorPage`, `FormBuilderPage`, `TableEditorPage`, `DeployPage`, `MarketplacePage`, `ApiGatewayPage`, `components/workflow/*`, 91KB `firestoreApi.ts`, the `stryda_*` seed data with 102 workflows.

## Is it webhooks, workflows, agents, governance, MCP, or mixed?

**It is MCP-native governance in the new parts, mixed with workflow/agent-runtime legacy everywhere else.** The two live side by side. The current product surface is governance-only; the legacy surface still boots, still maintains DB schema, still owns ~50% of lines, still confuses mental models, but is not on the active frontend IA.

## Evidence per conclusion

- **Governance-native**: `backend/mcp/tools/__init__.py` imports only `governance` (9 LOC). `registry.all_tools()` returns exactly `stryda.check_action` + `stryda.record_outcome`. Docs line 202-207 confirm legacy `stryda_*` tool names removed. `docs/mcp-architecture.md:9-19` states "Agent → Tools → Rules" is the onboarding, "no pasted platform API keys".
- **MCP pipeline is the choke point**: `pipeline.py:24-25` literal comment "The pipeline is the only caller of adapter.execute(). Tools MUST NOT bypass it." The only concrete tools use a `_NoopAdapter` that raises if called.
- **Workflow legacy still boots**: `main.py:492` mounts `workflows_router`. `engine.py` runs cron (`main.py:167-266` `_cron_scheduler_loop`). `models.py` still defines `Workflow`, `WorkflowRun`, `WorkflowApprovalChain`.
- **Frontend is cleaner than backend**: No workflow page is routed in `App.tsx`; `Sidebar.tsx` has no workflow/chatbot/form nav items; but the files remain.
- **Webhook fracture**: `/hooks/{slug}` ingests unauthenticated (signed) events bypassing MCP governance, exists alongside `POST /api/mcp`. Both paths are live.

## Mental model the code teaches a new engineer

"This is a FastAPI app that used to be a Zapier clone, has grown a large MCP governance plane, has retired most of the workflow UI but not the backend, and has consolidated the value proposition into two MCP tools + a compliance dashboard." The CLAUDE.md guardrails ("One server, not one per platform. Never bypass the pipeline. Onboarding is /register-agent.") are the strongest signal the pivot is intentional and load-bearing.

---

# 6. Technical Debt and Weaknesses

## Dead code (confirmed)

- **21 frontend pages** never imported: `AgentEditorPage`, `ChatbotEditorPage`, `ChatbotsPage`, `ConnectionsPage`, `CrmPage`, `DashboardBuilderPage`, `DeployPage`, `EmailPage`, `FormBuilderPage`, `FormsPage`, `ImportPage`, `MarketplacePage`, `TableEditorPage`, `TablesPage`, `TemplatesPage`, `WorkflowsPage`, `WorkflowEditorPage`, `AgentsPage`, `ApiGatewayPage`, `SchedulingPage`, `KnowledgePage` (per frontend agent).
- **`src/components/workflow/`** — NodeConfigPanel (1,145), WorkflowCanvas (545), WorkflowNode (347), NodePalette (273), ScheduleBuilder (209), AICopilot (146), CostMeter (90), IntegrationActionConfig (150) = 2,905 LOC. No routed page imports them.
- **`src/api/firestoreApi.ts`** (91KB). Some of it may still be reached via `useApi.ts` but the active governance pages bypass it entirely [I].
- **Stub `/api/chatbots` endpoint** in `main.py:519-521` that returns empty array to keep the frontend quiet — the frontend it's satisfying is also dead code.
- **`AWSCLIV2.pkg`** (55MB) committed at repo root. Should be removed and reinstalled from the official source.
- **`SchedulingPage` / `KnowledgePage`** — call `/api/scheduling/*` and `/api/knowledge/*` endpoints that aren't actually routed (didn't find those routers mounted in `main.py`) [I]. Dead.
- **Firebase Hosting / Firestore** — `firebase.json`, `.firebaserc`, `firestore.rules`, `firestore.indexes.json` — not deployed and not enforcing anything [I].

## Duplicate abstractions

- **Three execution engines**: `engine.py` (workflow runtime), `agent_engine.py` (ReAct agent loop), `mcp/pipeline.py` (MCP governance). All three call `governance_engine.evaluate_action`. Only the third is on the current product's critical path.
- **Notifications**: `notifications.py` (DB rows) + `notification_service.py` (dispatch) + `governance_emails.py` (templates) + `email_service.py` (generic email). Four files for one concern.
- **Approval models**: `Approval` (workflow approvals) + `Escalation` (MCP/governance escalations) + `AgentApproval` (dangerous actions) + `WorkflowApprovalChain` (multi-step). Overlapping semantics.
- **Billing webhook**: two endpoints (`/api/billing/webhook` + `/api/governance/billing/webhook`) sharing the same dispatcher but likely separate secrets — unnecessary surface area.

## Fragile coupling

- `engine.py` ledger writes are **best-effort** (`# noqa: BLE001 — ledger is best-effort post-success`). On DB/serialization failure, the workflow still succeeds silently. Compliance export becomes a best-effort mirror, not a guarantee. The MCP audit path correctly mitigates this (dedicated session + retry queue); the legacy workflow path does not.
- Cron scheduler, approval expiry loop, and token-warning loop all live in the single FastAPI process. Scale beyond one replica requires either leader election or moving these to an external scheduler.
- Boot-time `ALTER TABLE` migrations in `database.py` — safe on SQLite, but if you ever move to Postgres, this hand-rolled system will break (column-exists probing is dialect-dependent) and there is no Alembic/Goose history to fall back on.
- The attestation expiry is 600s (10 min) — short-lived enough that long-running agents will repeatedly re-attest; design choice [I], worth re-evaluating.

## Misleading naming

- Repo directory is `zapier`. Product is `Stryda`. Commits talk about Stryda. Confusing when grepping or sharing PR links.
- `src/api/firestoreApi.ts` does both Firestore access and (maybe) backend-API wrappers. Any new engineer will assume this is the canonical data layer.
- `backend/engine.py` vs `backend/agent_engine.py` vs `backend/mcp/pipeline.py` — three things named "engine" or "pipeline"; which one executes is not obvious.
- `PlatformConnection.webhook_secret` stores the MCP bearer token — explicitly called out in docs as a cosmetic artifact, still confusing.

## Fake / demo implementations

- `demoData.ts` exports only empty arrays. The "demo tour" is cosmetic — no fake workflows, no fake runs; users see real empty state. Not dangerous, but the `DemoTour` / `DemoUpgradePrompt` components imply a seeded experience that doesn't exist.
- `backend/tests/test_phase2_smoke.py` has multiple `raise NotImplementedError("phase-2")` stubs. Doesn't run in CI [I], but signals incomplete work.
- `AgentsPage.tsx`, `ApiGatewayPage.tsx`, `ChatbotsPage.tsx` contain only `console.error` debug calls — shells for removed features [per frontend agent].

## Incomplete features

- Platform connector webhook ingest (`POST /api/governance/webhook/ingest?connection=...`) — setup docs reference it, no handler found. Events from Zapier/Make/n8n connectors cannot land in the governance ledger through this path; they must be rewired to `POST /hooks/{slug}` or `POST /api/mcp`.
- Discovery (shadow-IT AI agent detection via `DiscoveredAgent`) — table and routes exist; **no evidence of a scheduled discovery job** [per governance agent].
- Risk scoring — `RiskAssessment` table exists; routes exist; no clear model/algorithm [I].
- Escalation expiry — `expires_at` persisted, but the only consumer is the background approval-expiry loop in `main.py:117-131`. Need to confirm it actually sets status to expired (likely does) — no tests shown [I].
- Compliance "recheck" — `compliance_checker.recheck_framework()` exists (461 LOC), but manual_override can lock any requirement to "met" — no override audit trail [per governance agent].

## Security concerns

1. **JWT_SECRET default behavior**: missing in production without `STRYDA_REQUIRE_PROD_ENV=1` logs ERROR but boots anyway with a random secret that doesn't survive restart. All tokens invalidate on every deploy [per infra agent]. `STRYDA_REQUIRE_PROD_ENV` is not set in the ECS task definition.
2. **SQLite on a single volume**: a corruption event is catastrophic; WAL files must be on the same persistent volume; backups are shell scripts in `scripts/`. Moving to RDS Postgres is table-stakes for an enterprise governance pitch.
3. **Firestore rules never deployed**: if anyone flips Firestore back on in the frontend, zero server-side enforcement.
4. **Committed `stryda.db`** (1.4MB) — per infra agent it's seed data, but worth scanning for real user rows before making the repo public.
5. **`.env` with `pk_live_...`** committed — safe (publishable key) but signals loose env hygiene.
6. **`AWSCLIV2.pkg`** committed.
7. **Retry queue for audit**: bounded file, drops oldest half on overflow (audit.py:75). Reconciliation script referenced but not verified. On a sustained DB outage, some ledger rows can be lost.
8. **Escalation resume relies on a server-set in-memory attribute** (`RESUMING_ATTR`). Good design, but reviewing that no client-path can set it is ongoing — docstrings claim coverage (`mcp_server.py:372` scrubs `resuming_from_escalation`).

## Architectural bottlenecks

- **Single uvicorn process**, single SQLite file, single volume. Every knob that matters (concurrency, failover, DB throughput) is capped by that.
- **Policy evaluation is synchronous and DB-heavy**: every MCP call does SQL aggregation over `AccountabilityLedger` for daily/monthly cost gates. On a busy account with a long history, this is going to become the hot path.
- **Tool registry is in-memory** (`mcp/registry.py`). To ship new tools at runtime (per-tenant tools, marketplace, etc.) requires a refactor.
- **The only concrete adapter is `_NoopAdapter`** — intentional for the two-tool governance product, but if you ever want Stryda to *execute* (instead of merely authorize) SaaS actions again, the adapter layer is a protocol only, with no implementations.

## UI/UX structural issues

- `CostControlPage.tsx` is 2,289 lines — tabbed monolith, should be split.
- `SettingsPage.tsx` is 65KB (~1,500 LOC) — similar mega-page.
- `AuditPage.tsx` is 74KB (~1,800 LOC) — same pattern.
- `MemoryPage.tsx` is 66KB.
- No per-feature error boundaries; only one global `ErrorBoundary` wraps everything.
- No React Query / SWR — every page does its own `useState + useEffect + authedFetch`. Loading/caching/revalidation patterns are re-implemented per page.
- `firestoreApi.ts` (91KB) is the single biggest file in `src/` and nobody reading the code can tell which functions are live.
- `demoGuard.ts` has 80+ hardcoded action labels across 10+ pages — maintenance hazard.

---

# 7. MCP Readiness Assessment

## What in this repo supports an MCP-native future

- **`backend/mcp/pipeline.py`** — already the sole enforcement point. Validate → idempotency → policy → budget → adapter → audit → attestation. Schema lock-down (`additionalProperties: false`) asserted at boot. This is the correct shape.
- **`mcp_server.py`** — proper JSON-RPC over Streamable HTTP + legacy SSE, Argon2id bearer auth, per-request audit of auth failures.
- **`mcp_auth.py`** — Argon2id-hashed tokens, prefix-indexed lookup, proper rotation primitives.
- **Hash-chained `AccountabilityLedger` + Ed25519 JWT attestations** — this is the kind of compliance artifact enterprise buyers ask for.
- **Two-tool contract** (`stryda.check_action`, `stryda.record_outcome`) — minimal, honest API surface. Crisp.
- **`CLAUDE.md`** guardrails (never bypass the pipeline, one MCP server, `/register-agent` is canonical) already expressed in the code.
- **MCP client catalog UI** (`/register-agent` `OnboardingPage`) — solid UX for the primary onboarding path.
- **Per-user `UserToolGrant`** with `deny / require_approval / allow` modes — a real multi-tenant tool-access control primitive.
- **Frontend IA** (`Sidebar.tsx`, `AppLayout.tsx`) is already governance-shaped.
- **Production-grade supporting code**: Fernet secrets, SSRF guards on webhooks, correlation-ID JSON logs, Prometheus metrics, Sentry, rate-limit + body-size middlewares.

## What actively blocks it

- **`engine.py` + `agent_engine.py`** — 3,700+ LOC of legacy workflow/agent runtime that still runs and still has a `# best-effort ledger` code path, weakening the "every action is governed" promise.
- **Legacy webhook ingest `/hooks/{slug}`** — wholly outside the MCP pipeline.
- **Platform-connector webhook ingest route** — claimed, not implemented.
- **~21 dead frontend pages + ~2,900 LOC of workflow components** — bundle bloat, cognitive load, suggestive of a pivot that wasn't finished.
- **Single SQLite process** — cannot plausibly host a real multi-tenant governance product.
- **Missing `additionalProperties:false` enforcement on legacy `Workflow`/`Agent` tables** — schema drift risk.
- **No per-tool adapter implementations** — if the roadmap says "Stryda executes Slack/HubSpot/Stripe actions too, not just authorizes them", the adapter layer is protocol-only.
- **No Postgres migration story** — `database.py`'s boot-time ALTER TABLE approach is SQLite-only.

## What would need to change for a real MCP-native rebuild

1. **Retire `engine.py` and `agent_engine.py` or make them thin shims** that route everything through `mcp/pipeline.run`. Today they each reach into `governance_engine` directly, which is almost-but-not-quite the same thing.
2. **Delete the legacy workflow/chatbot/form/table frontend pages** (21 pages + workflow components). Cuts ~10k LOC and removes the biggest source of confusion.
3. **Kill `firestoreApi.ts`** — replace remaining call sites with `authedFetch` against the FastAPI backend, move canonical data to Postgres.
4. **Migrate SQLite → Postgres**, with Alembic. Move cost-aggregation queries to indexed views or materialized tables so policy eval stays < 50 ms.
5. **Move background loops (cron, approval expiry, token warning) to a separate worker process / container** (or use something like APScheduler with a Postgres lock) so API scales horizontally.
6. **Wire `POST /api/governance/webhook/ingest`** into the MCP pipeline (synthesize a `tools/call` with the inbound event, re-use validate/policy/audit). Retire `/hooks/{slug}` for anything but strict back-compat.
7. **Firm up adapter implementations** — once native SaaS execution is in scope again, flesh out `mcp/adapters/native.py` and `workflow.py` (currently absent).
8. **Restructure `CostControlPage`, `AuditPage`, `SettingsPage`, `MemoryPage`** into per-tab sub-pages with suspense + local error boundaries.
9. **Replace hand-rolled state per page with a shared data layer** (TanStack Query or similar) so caching/loading/error is consistent.
10. **Stop shipping `demoData.ts`, `DemoTour`, `DemoUpgradePrompt`, and the `demoGuard` scaffolding** — or seed a real demo environment.

## What can be reused vs replaced

| Part | Action | Notes |
|------|--------|-------|
| `backend/mcp/*` | **Reuse as-is** | Extend with more tools if needed. |
| `backend/governance_engine.py` | **Reuse, refactor entry points** | Make MCP context (`client_id`, `tool_name`) first-class. |
| `backend/models.py` governance tables | **Reuse** | Rename `PlatformConnection.webhook_secret` → `bearer_token_hash`. |
| `backend/ledger_verify.py` | **Reuse** | Already canonical for chain hashing. |
| `backend/compliance_checker.py` | **Reuse** | Framework integration is real. |
| `backend/stripe_service.py`, `routes_billing.py` | **Reuse** | Live Stripe integration. |
| `backend/engine.py`, `backend/agent_engine.py` | **Deprecate → replace** | Fold into MCP pipeline or delete. |
| `backend/routes_workflows.py`, `routes_agents.py` | **Deprecate** | Unless you commit to a workflow product again. |
| `backend/integrations_catalog.py` + `platform_clients.py` | **Reuse for OAuth catalog UI** | Good SSRF posture. |
| `backend/database.py` migrations | **Replace** | Move to Alembic + Postgres. |
| Frontend `Sidebar`, `AppLayout`, `ProtectedRoute`, design tokens | **Reuse** | IA is already governance-shaped. |
| Frontend `src/pages/*` (governance pages) | **Reuse, split mega-pages** | CostControl/Audit/Settings/Memory |
| Frontend dead pages + `components/workflow/*` | **Delete** | ~13k LOC. |
| `src/api/firestoreApi.ts` | **Delete + migrate callers** | ~91KB; unclear which exports are live. |
| `src/stores/demoData.ts`, `src/lib/demoGuard.ts`, `DemoTour` | **Delete** | All empty/cosmetic. |
| Infra: ECS task def, Dockerfile, buildspec | **Reuse, harden** | Add `STRYDA_REQUIRE_PROD_ENV=1`. |

---

# 8. Production Readiness Assessment

Each score with justification.

| Subsystem | Score | Justification |
|---|---|---|
| **Frontend** | **5/10** | Governance pages are production-grade and the design system is coherent; but ~21 dead pages, 2,900 LOC of dead workflow components, four 1,500–2,300 LOC mega-pages, a mis-named 91KB `firestoreApi.ts`, and no shared data-fetching layer drag the score down. The user-facing IA (Sidebar/AppLayout/breadcrumbs) is an 8; the codebase that produces it is a 4. |
| **Backend (overall)** | **6/10** | MCP pipeline + governance engine are 8/10. But 40 mounted routers mix current and legacy concerns, `engine.py` (2,724) and `agent_engine.py` (1,002) are dual-parallel execution engines, migrations are a home-grown ALTER-TABLE loop, single SQLite + single uvicorn worker. Solid inner core, crowded surface. |
| **Auth** | **7/10** | Firebase ID tokens for user auth is standard; backend verification via `firebase_admin.auth.verify_id_token` works; guest/anonymous path is graceful. MCP bearer tokens are Argon2id-hashed with prefix-indexed lookup and rotation — strong. JWT_SECRET fallback that silently permits boot in non-strict prod is a real sharp edge. |
| **Integrations** | **7/10** | OAuth flows to Zapier/Make/n8n/ElevenLabs/Gumloop/Slack/Gmail/Sheets are real, SSRF-protected, Fernet-encrypted tokens, backward-compat migration of plaintext rows. Slack is two-way. Credential validators are comprehensive. Concern: platform-connector webhook ingest route is referenced but missing. |
| **Governance enforcement** | **8/10** | Real scope/rule engine with wildcards, real cost caps at four levels, real HITL with multi-approver + state serialization + email/Slack, hash-chained ledger, Ed25519 attestations, defense-in-depth tool grants, idempotency with approved-escalation resume. Docked points: policy eval is SQL-heavy per call; `engine.py` and `agent_engine.py` paths mark ledger writes best-effort; no recency/decay on reputation scoring. |
| **Observability** | **7/10** | JSON logs with correlation-id propagation, Prometheus counters/histograms/gauges, /metrics endpoint, Sentry + PostHog optional, health check across DB/Firebase/Stripe/Resend with 30s cache, in-memory ring buffer of recent logs at `/api/logs`, client-error ingest at `/api/client-errors` with rate-limit + size cap. Missing: alerting on audit retry queue depth, no distributed traces (OpenTelemetry not wired), health check marks missing Stripe as `skipped` instead of degraded. |
| **Billing** | **7/10** | Real Stripe integration, three governance tiers + three standard tiers + six add-ons, webhooks handled (checkout/subscription/invoice/refund), downgrade on refund, BYOK flow. Docked: metering is post-hoc not real-time, feature-flag checks are inlined not centralized, two webhook endpoints share dispatcher. |
| **Infrastructure** | **4/10** | Single Docker container on ECS Fargate, single SQLite file on an EBS volume, uvicorn with one worker, three background asyncio loops in the API process. Works today. Does not survive a single-container crash elegantly, cannot scale horizontally without extracting the cron/approval-expiry loops, no Postgres, no migration framework. A governance platform that claims enterprise compliance credibility on this infra will be asked hard questions. |
| **Security** | **6/10** | Strong primitives: Fernet for secrets, Argon2id for tokens, Ed25519 for attestations, SSRF guards, request-size + JSON-depth middleware, rate limiting, HMAC on webhooks, content-security-policy via nginx. Weak spots: JWT_SECRET default, Firestore rules never deployed, committed `pk_live_...` and 55MB `.pkg` and 1.4MB `stryda.db`, `STRYDA_REQUIRE_PROD_ENV` not set in ECS task def, audit retry queue can drop on overflow, `admin` router exists (`routes_admin.py`) but audit visibility not reviewed here. |
| **Maintainability** | **4/10** | ~48k LOC backend + ~43k LOC frontend including ~20k LOC of legacy/dead code. Two (three?) overlapping execution engines. Four notifications files. Mixed naming. `CostControlPage` is 2,289 lines. `firestoreApi.ts` is 91KB. No Alembic. `MEMORY.md` says yes to tooling but that doesn't fix the code. This is the weakest link and the main driver of the rebuild case. |

**Weighted gut score: 6/10** for where the repo is today. The MCP/governance inner core is an 8; the surrounding surface is a 4. A rebuild that keeps the inner core and cuts everything else would land closer to 9.

---

# 9. Recommended Rebuild Priorities

## Must fix first (P0)

1. **Set `STRYDA_REQUIRE_PROD_ENV=1`** in the ECS task definition. Today missing `JWT_SECRET` / `ENCRYPTION_KEY` silently boots with degraded semantics.
2. **Delete the 21 dead frontend pages + `src/components/workflow/`**. One PR, ~13k LOC removed, massive cognitive + bundle win.
3. **Delete or thoroughly triage `src/api/firestoreApi.ts`**. Identify live exports, migrate to `authedFetch`, delete the rest. Rename whatever survives.
4. **Retire `AWSCLIV2.pkg` + re-audit `stryda.db`** in the repo; both should not be committed.
5. **Document and enforce that `/hooks/{slug}` goes through the MCP pipeline** (or retire it). Every ingress must flow through governance or it undermines the product's core promise.
6. **Make `engine.py`'s ledger writes non-best-effort** — either make them durable or remove the execution path (preferred).

## Should preserve (P1)

- `backend/mcp/*` (all of it) and `mcp_server.py`, `mcp_auth.py`, `routes_attestations.py`.
- `governance_engine.py`, `ledger_verify.py`, `compliance_checker.py`, `guardrails.py`, `redaction.py`, `encryption.py`, `idempotency.py`.
- `routes_{approvals,audit,compliance,policies,risk,registry,ledger,scopes,escalations,evidence,discovery,dashboard,mcp_clients,platform_connectors,slack,callbacks,sdk,billing,byok,policy_packs,data_lake,attestations,integrations}.py`.
- `routes_billing.py` + `stripe_service.py`.
- Frontend: `AppLayout`, `Sidebar`, governance pages (Dashboard, AiRegistry, Policies, Compliance, Risk, Audit, Approvals, RunExplorer, Onboarding, ScopeBuilder, AgentDetail, Billing, Settings).
- Design system (`index.css`, shadcn/ui, tokens).
- Firebase auth (for now — it works).
- ECS + Fargate + Dockerfile + nginx + buildspec scaffolding.

## Should deprecate (P2)

- `backend/engine.py` + `backend/agent_engine.py` (replace with thin shims or remove).
- `backend/routes_workflows.py`, `backend/routes_agents.py` (if product direction holds).
- `backend/notifications.py` or `backend/notification_service.py` (pick one, collapse).
- `firebase.json`, `firestore.rules`, `firestore.indexes.json`, `.firebaserc` (unless you deploy Firestore).
- `SchedulingPage`, `KnowledgePage` and any backend route that only serves these.
- `demoData.ts`, `DemoTour`, `DemoUpgradePrompt`, `demoGuard.ts` unless you commit to a seeded demo.
- Legacy webhook governance route stub.

## Should rewrite from scratch (P3)

- **Data layer**: SQLite + boot ALTER-TABLE → Postgres + Alembic. Also add a read-replica pattern for dashboard/audit queries.
- **Background work**: move cron scheduler + approval-expiry + token-warning loops out of the API process (APScheduler w/ Postgres advisory lock, or a separate ECS service).
- **Frontend data layer**: introduce TanStack Query (or SWR) as the canonical API wrapper, kill per-page `useState + useEffect + authedFetch` repetition.
- **Mega-pages**: split `CostControlPage`, `AuditPage`, `SettingsPage`, `MemoryPage` into per-tab modules with local error boundaries.
- **Tool registry**: move from in-memory to DB-backed (`MCPTool` table) to support per-tenant tools, tool versioning, a marketplace.
- **Audit/ledger pipeline**: keep the hash chain + attestations, but move ledger writes to an append-only WAL-style table with partitioning by month, S3 Glacier archival for rows older than retention window. (Today it's a plain SQL table.)

## Can postpone (P4)

- BYOK UX polish.
- Policy-pack marketplace.
- Discovery / shadow-IT scanning automation.
- Multi-region failover.
- OpenTelemetry traces.
- Rate-limit tuning (currently default; fine for now).

---

# 10. SECOND PROMPT INPUT PACK

The following is purpose-built input for a future implementation prompt. Everything below is factual about this repo.

## Current stack

- **Frontend**: React 19 + TypeScript + Vite 8 + React Router 7 + Tailwind 4 + shadcn/ui (Radix + CVA) + Zustand 5 + Firebase JS SDK 12 + @xyflow/react (dead, used by workflow components) + PostHog + Sentry. No TanStack Query; per-page `useState + useEffect + authedFetch`.
- **Backend**: FastAPI 0.115 + SQLAlchemy 2 async + aiosqlite + Pydantic 2.9 + jsonschema Draft 2020-12 + Anthropic/OpenAI/Google SDKs + Stripe + cryptography (Fernet + Ed25519) + argon2-cffi + firebase-admin (optional) + upstash-redis (optional) + pinecone-client (optional) + resend + prometheus-client + sentry-sdk + croniter.
- **Data**: SQLite + WAL on a `/data` volume. Hand-rolled `ALTER TABLE` migrations at boot. ~60 tables.
- **Infra**: Single Docker image (Node build + Python run, non-root user); ECS Fargate in `us-east-1`; legacy EC2 tarball path still present. CodeBuild CI (`buildspec.yml`). nginx reverse proxy. Marketing is Astro, served by FastAPI SPA fallback before React.
- **Auth**: Firebase ID tokens → FastAPI verification; `authedFetch` attaches Bearer; MCP clients use separate Argon2id `stryda_*` bearer tokens.
- **Observability**: JSON logs (python-json-logger) with correlation IDs, Prometheus at `/metrics`, Sentry optional, PostHog optional, in-memory ring log at `/api/logs`.

## Core product problems (to fix in the rebuild)

1. Two live execution engines (`engine.py`, `agent_engine.py`) parallel to the MCP pipeline — confuses the "every action is governed" promise.
2. Legacy `/hooks/{slug}` webhook path bypasses MCP governance entirely; platform-connector webhook ingest is referenced but not implemented.
3. Large dead surface (~21 frontend pages, ~2,900 LOC of workflow components, ~91KB `firestoreApi.ts`, stub `/api/chatbots` endpoint, etc.).
4. Single SQLite + single uvicorn process — real-world scalability and failover ceiling is low.
5. Ledger writes in the legacy workflow path are best-effort, a compliance hole.
6. Hand-rolled boot-time `ALTER TABLE` migrations — no Alembic, no Postgres support.
7. Mega-pages (`CostControlPage` 2,289 LOC, `AuditPage` 74KB, `SettingsPage` 65KB, `MemoryPage` 66KB) — unmaintainable, no per-feature error boundaries, no shared data layer.
8. Feature gating is inlined per route rather than centralized in `feature_gates.py` — drift risk.
9. Attestation key hardening is correct in theory (dev-seed refused in prod) but `STRYDA_REQUIRE_PROD_ENV` is not set in the live task definition.
10. Committed artifacts to clean up: `AWSCLIV2.pkg` (55MB), `stryda.db` (1.4MB seed/test data), `pk_live_` in `.env`.

## Codebase constraints (hard rules the implementation agent must obey)

- **Never bypass `mcp/pipeline.run`.** The pipeline is the only caller of `adapter.execute`. Guardrail enforced in `pipeline.py:24-25` and `CLAUDE.md`.
- **Every registered MCP tool schema must set `additionalProperties: false`.** Boot-time assertion in `main.py:293-294` (`assert_tool_schemas_locked_down`). Fail-fast if violated.
- **The two-tool contract is authoritative**: `stryda.check_action` + `stryda.record_outcome` per `docs/session1-contract.md`. Do not add SaaS-execution tools unless the product direction changes.
- **`/register-agent` is the canonical onboarding surface.** `/onboarding`, `/agents/new`, `/connections/setup` are permanent redirects.
- **Mandatory checks before declaring a task done** (from `CLAUDE.md`):
  1. Frontend ↔ backend route sync — path + method + trailing slash + query.
  2. Empty-state curl check on changed endpoints (empty DB, one row, many rows).
  3. Never report UI-visible work done on type-check + tests alone; load in a browser or hit the endpoint.
  4. On 500, read `/api/logs` or server stdout before patching.
- **Ledger writes must be durable**, not `# noqa: BLE001` best-effort, on any governance-touching code path.
- **Attestation private key must not be the dev seed in production** (`attestation_keys.require_attestation_key`).
- **Bearer tokens are stored hashed** (Argon2id), never plaintext. Return plaintext once on creation.
- **Secrets at rest use Fernet** (`backend/encryption.py`); backward-compat plaintext is auto-re-encrypted on next write.
- **SSRF guard on all user-supplied URLs** (pattern in `routes_integrations.py:38-117`). Reject RFC1918 / loopback / link-local; Discord webhooks allowlisted to `hooks.slack.com` / `discord.com`.
- **Audit path uses a dedicated `AsyncSession`** (`mcp/audit.py:138`) so caller rollback cannot erase audit records; any replacement must preserve this.
- **Idempotency keys are `(user_id, idempotency_key)`**, not global. Approved-escalation resume only via server-side `RESUMING_ATTR`.

## Reusable subsystems (preserve as-is or with minimal refactor)

- `backend/mcp/pipeline.py`, `mcp/policy.py`, `mcp/audit.py`, `mcp/attestations.py`, `mcp/attestation_keys.py`, `mcp/registry.py`, `mcp/tools/governance.py`, `mcp/adapters/base.py`.
- `backend/mcp_server.py`, `backend/mcp_auth.py`, `backend/routes_attestations.py`, `backend/routes_mcp_clients.py`, `backend/routes_callbacks.py`, `backend/routes_sdk.py`, `backend/callback_client.py`.
- `backend/governance_engine.py`, `backend/ledger_verify.py`, `backend/compliance_checker.py`, `backend/guardrails.py`, `backend/redaction.py`, `backend/idempotency.py`, `backend/encryption.py`, `backend/rate_limit.py`, `backend/logging_config.py`, `backend/logging_middleware.py`, `backend/metrics.py`, `backend/validation_helpers.py`, `backend/exceptions.py`, `backend/health.py`.
- `backend/routes_{approvals,audit,compliance,policies,risk,registry,ledger,scopes,escalations,evidence,discovery,dashboard,webhook_governance,platform_connectors,slack,policy_packs,data_lake,integrations,billing,byok,secrets,teams,public_api,admin,files,notifications,memory,budget}.py`.
- `backend/stripe_service.py`, `backend/integrations_catalog.py`, `backend/platform_clients.py`, `backend/platform_connection_tokens.py`, `backend/credential_validators.py`, `backend/slack_integration.py`, `backend/email_service.py`, `backend/governance_emails.py`, `backend/budget_service.py`, `backend/quota_service.py`, `backend/tool_grants.py`.
- Frontend: `App.tsx` (minus legacy lazy imports if any), `src/components/layout/*`, `src/components/ui/*`, `src/components/common/*` (minus DemoTour/DemoUpgradePrompt), `src/components/governance/*`, `src/components/approvals/*`, `src/components/dashboard/*`, `src/lib/authedFetch.ts`, `src/lib/firebase.ts`, `src/lib/errorReporter.ts`, `src/lib/utils.ts`, `src/stores/authStore.ts`, `src/stores/themeStore.ts`, `src/stores/loadingStore.ts`, `src/stores/errorStore.ts`, `src/hooks/*`, `src/index.css`.
- Frontend pages to preserve: `DashboardPage`, `ApprovalsPage`, `CostControlPage` (split), `MemoryPage` (split), `SettingsPage` (split), `AuditPage` (split), `BillingPage`, `PoliciesPage`, `CompliancePage`, `RiskPage`, `AiRegistryPage`, `OnboardingPage`, `ScopeBuilderPage`, `AgentDetailPage`, `RunExplorerPage`, `VerifyPage`, `DataExplorerPage`, `LandingPage`, `NotFoundPage`, `landing/*`.

## Dangerous subsystems (handle with care or deprecate)

- `backend/engine.py` (2,724 LOC) — legacy workflow executor. Ledger writes marked best-effort. Cron + budget + HITL gates coexist with MCP pipeline's equivalents.
- `backend/agent_engine.py` (1,002 LOC) — legacy agent loop. Calls `governance_engine.evaluate_action` directly, not through `mcp/pipeline`.
- `backend/routes_workflows.py`, `backend/routes_agents.py` — expose the legacy surface to customers via API.
- `backend/routes_webhooks.py` — `POST /hooks/{slug}` ingress outside MCP.
- `backend/database.py` migration loop — SQLite-only, hand-rolled, adding a non-ASCII column name or a Postgres-specific type will silently break.
- `backend/notifications.py` + `backend/notification_service.py` — duplicate concerns, risk of drift.
- `src/api/firestoreApi.ts` (91KB) — hybrid legacy Firestore + backend wrappers; which exports are live is not obvious.
- `src/components/workflow/*` (2,905 LOC) — dead code that still compiles and bloats the bundle.
- `src/pages/*` — 21 unrouted pages; any accidental import lights up the dead surface.
- `demos/` directory — content unclear, triage before touching.
- `.env` (publishable Stripe key committed), `stryda.db` (seed data), `AWSCLIV2.pkg` (55MB).
- `firestore.rules` — never deployed; flipping Firestore on in the frontend would have no server-side enforcement.

## Recommended target architecture

```
Clients (Claude Desktop, Cursor, Zapier, n8n, Make, custom agents)
   │   Bearer: stryda_<argon2id-hashed>
   ▼
┌──────────────────────────────────────────────────────────────────┐
│  API tier (stateless, HTTP/2, 2+ replicas behind ALB)           │
│  FastAPI + uvicorn (workers tuned to CPU)                        │
│                                                                  │
│  /api/mcp  ← only governance ingress                             │
│  /api/governance/* ← admin/read surface for the React app        │
│  /api/billing/*, /api/integrations/*, /api/auth/*, /api/health   │
│                                                                  │
│  Every tools/call → mcp/pipeline.run                             │
│  Background loops extracted to worker service                    │
└──────────────────────────────────────────────────────────────────┘
   │                                                ▲
   ▼                                                │
┌───────────────────────────┐    ┌─────────────────────────────┐
│  Postgres (primary + RR)  │    │  Worker service             │
│  - Core OLTP              │    │  - Cron scheduler           │
│  - Alembic migrations     │    │  - Approval expiry          │
│  - Partitioned ledger     │    │  - Token expiry warnings    │
└───────────────────────────┘    │  - Audit retry queue drain  │
   │                             │  - Compliance rechecks      │
   ▼                             └─────────────────────────────┘
┌───────────────────────────┐
│  Object store (S3)        │
│  - Ledger archives (Glacier tier, > retention window)           │
│  - Compliance PDFs, evidence exports                             │
│  - Client-error payloads > 16KB                                  │
└───────────────────────────┘
   │
   ▼
┌───────────────────────────┐    ┌─────────────────────────────┐
│  Redis / Upstash          │    │  Secrets manager            │
│  - Rate limiting          │    │  - JWT_SECRET, ENCRYPTION_KEY│
│  - Idempotency hot cache  │    │  - Stripe, Anthropic, Ed25519│
│  - Tool-grant cache       │    │    private key + prev keys   │
└───────────────────────────┘    └─────────────────────────────┘
```

Observability: OpenTelemetry traces (new), JSON logs (kept), Prometheus + Grafana (kept), Sentry (kept), alerting on audit-retry-queue depth + policy-eval P95 latency + ledger-write-failure rate.

## Migration priorities (ordered)

1. **Cleanup PRs** (zero product change): delete 21 dead pages, delete `src/components/workflow/*`, delete `AWSCLIV2.pkg`, sanitize `stryda.db`, rename repo from `zapier` to `stryda`, remove legacy lazy imports, collapse `notifications.py` vs `notification_service.py`, retire `/onboarding` / `/agents/new` / `/connections/setup` redirects if analytics show no hits.
2. **Infra hardening**: set `STRYDA_REQUIRE_PROD_ENV=1` in ECS task definition, extract background loops to a worker service, add Alembic, plan Postgres migration (staging first).
3. **Governance completeness**: make `engine.py` + `agent_engine.py` ledger writes durable (or remove those execution paths), wire `POST /api/governance/webhook/ingest` through `mcp/pipeline`, add alerting on audit retry queue depth.
4. **Frontend refactor**: split `CostControlPage` / `AuditPage` / `SettingsPage` / `MemoryPage` into per-tab modules; introduce TanStack Query; retire `firestoreApi.ts`; add per-feature `ErrorBoundary`.
5. **Product direction commit**: either delete `engine.py` + `agent_engine.py` + `routes_workflows.py` + `routes_agents.py` entirely, or formalize them as a separately-gated "Stryda Run" product with real governance.
6. **Postgres migration**: Alembic baseline → dual-write phase → cutover → drop SQLite.
7. **Scale-out**: horizontal API scaling, extract tool registry to DB, add Redis-backed rate-limiting and idempotency cache.

## UI overhaul needs

- Kill dead pages + workflow components (immediate).
- Split the four mega-pages into per-tab modules with local error boundaries + suspense.
- Replace `useState + useEffect + authedFetch` repetition with TanStack Query; keep `authedFetch` as the underlying `fetch` wrapper (auth + retry + dedupe logic is good).
- Rename `firestoreApi.ts` or delete it; no more Firestore illusion.
- Drop `demoData.ts`, `demoGuard.ts`, `DemoTour`, `DemoUpgradePrompt` or replace with a real demo-account flow (seeded user + realistic ledger entries).
- Revisit `Sidebar.tsx` labels: "Escalations" (for `/approvals`) and "Audit Ledger" (for `/audit`) are already good; verify "AI Registry" isn't confusing given "Register Agent" is separate.
- Tighten breadcrumb map in `AppLayout.tsx:17-33` for new surfaces.
- Centralize plan-based feature gates in a `features` Zustand slice hydrated from `/api/governance/subscription`, so toggles disappear/enable uniformly.

## Backend overhaul needs

- Converge execution on `mcp/pipeline` as the sole governance-touching path.
- Retire SQLite + hand-rolled migrations → Postgres + Alembic.
- Extract cron/approval-expiry/token-warning loops to a worker service.
- Make ledger writes durable everywhere. Remove `# noqa: BLE001 — best-effort` on ledger.
- Partition `AccountabilityLedger` by month; archive to S3 past retention window; keep integrity chain verifiable.
- Add OpenTelemetry traces (propagate correlation_id → trace_id).
- Centralize feature gates (plan + add-on) in one module consulted at route-handler entry, not inline.
- Add alerting: audit retry queue depth, policy-eval P95 latency, ledger-write-failure rate, Stripe webhook failures.
- Surface a `/internal/attestations/rotate` admin endpoint (idempotent, logged) for key rotation drills.
- Expose `governance_engine.evaluate_action` as the single entry point; have `mcp/policy.py` be a thin wrapper and remove any direct callers outside it.

## Repo-specific instructions an implementation agent must know before editing

- **This repo's working directory is `/Users/srujanyamali/Downloads/Coding/Websites/zapier` but the product is Stryda.** Don't get thrown by the directory name.
- **`CLAUDE.md` at repo root is authoritative** and encodes the mandatory checks (route sync, empty-state curl, UI browser check, read logs before patching). Treat them as gates, not suggestions.
- **`docs/mcp-architecture.md`** is mostly accurate; the "File map" section is stale — `mcp/adapters/native.py`, `mcp/adapters/workflow.py`, `mcp/tools/comms.py`, `mcp/tools/payments.py`, `mcp/tools/crm.py`, `mcp/tools/workflow.py` **do not exist**. Only `adapters/base.py` + `tools/governance.py` are real.
- **`docs/session1-contract.md`** is the authoritative contract for the two governance tools. Schema changes there cascade into the Claude-facing product.
- **Pipeline invariants** (see "Codebase constraints" above) must hold through any refactor. Do not introduce a second path to `adapter.execute`. Do not add a tool without `additionalProperties: false`.
- **Background tasks live in the API process**. Any refactor that moves them must preserve: the 60s approval-expiry poll, the 60s cron tick, the 6h token-warning sweep, and the boot-time ledger backfill.
- **The `RESUMING_ATTR` contract** (approved-escalation resume) is set only server-side in `idempotency.mark_resuming`; MCP dispatcher scrubs client-supplied copies. Preserve.
- **Attestations are Ed25519 JWTs** (not HMAC). Claims include `iss`, `aud="mcp-governance"`, `sub=user_id`, `jti`, `decision`, `tool`, `action_type`, `input_hash`, `policy_reason`, `ledger_entry_id`, `escalation_id`. `kid` in header → JWKS at `/api/.well-known/jwks.json`. 10-minute TTL. Rotation: active key + verify-only previous keys.
- **Idempotency is `(user_id, idempotency_key)` keyed** and stores redacted input hash — rejecting replays and driving escalation resume.
- **Audit uses a dedicated session.** Any future batching/queuing must preserve caller-independence and the bounded file-backed retry queue (`MCP_AUDIT_RETRY_PATH`, default 50MB).
- **SSRF guards** live in `routes_integrations.py:38-117` — reuse them for any new URL-taking endpoint; do not roll your own.
- **Fernet is the encryption primitive** for secrets at rest. Backward-compat plaintext is auto-re-encrypted on next write (`platform_connection_tokens.py:43-56`). Do not break this.
- **Structured JSON logs** rely on `configure_logging()` being imported *before* any module logs anything. Keep the ordering in `main.py:18-20`.
- **`authedFetch` is the only sanctioned frontend HTTP path.** Any new data need should go through it; avoid `fetch` / `axios` imports in `src/pages/*` or `src/components/*`.
- **Playwright e2e in `/e2e`** is minimal — don't rely on it catching logic regressions.
- **`buildspec.yml` runs tests with dummy env vars**; don't write tests that require real Anthropic or Stripe keys.
- **Tests live in two roots**: `tests/` (integration-ish) and `backend/tests/` (unit-ish). Use `pytest.ini` in `backend/` for discovery.
- **Frontend dead pages are kept** in `src/pages/` — do not accidentally route them. Any new lazy import into `App.tsx` should come from the preserved page list above.

---

*End of audit. Ready for a follow-up implementation prompt that consumes the "SECOND PROMPT INPUT PACK" verbatim.*
