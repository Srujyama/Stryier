# Vision Audit — 2026-04-22

Pass performed against `MISSION.md`. Goal: for every significant surface in the repo, tag it **ALIGNED** (keep — directly supports the MCP-native L3 control-plane thesis), **VESTIGIAL** (pre-pivot, zero callers, safe to delete), or **UNCERTAIN** (needs user call).

Only files / modules that raise a real question are listed. If something is obviously aligned (e.g. `backend/mcp/pipeline.py`, `backend/ledger_verify.py`) it is not mentioned. All "callers = 0" claims were verified with `grep -rn` across `src/`, `marketing/src/`, and `backend/`.

---

## A. Backend routes (mounted in `backend/main.py`)

| Route module | Lines | Frontend callers | Classification | Notes |
|---|--:|--:|---|---|
| `routes_mcp_clients.py` | ~570 | many (onboarding, settings) | **ALIGNED** | Core MCP registration surface + new `/quickstart`. |
| `routes_ledger.py` | ~460 | many (Dashboard, Audit, Verify) | **ALIGNED** | Hash-chained ledger + new SSE tail. |
| `routes_attestations.py` | ~300 | Verify page + backend tests | **ALIGNED** | Ed25519 attestations + public verify. |
| `routes_sdk.py` | ~460 | SDK package | **ALIGNED** | Third enforcement transport. |
| `routes_webhook_governance.py` | ~480 | none in SPA | **ALIGNED (compat banner)** | Second transport for non-MCP orchestrators. Already banner-tagged `bf4d177`. |
| `routes_policies.py` / `routes_scopes.py` / `routes_policy_packs.py` | — | PoliciesPage, ScopesPage, ScopeBuilder | **ALIGNED** | Rulebook authoring for the pipeline. |
| `routes_escalations.py` / backend slack glue | — | ApprovalsPage | **ALIGNED** | Human-in-the-loop for check_action → escalate. |
| `routes_budget.py` | — | DashboardPage, BillingPage | **ALIGNED** | Reserve/settle caps. |
| `routes_audit.py` | ~590 | DashboardPage, AuditPage | **ALIGNED** | Append-only audit log, GDPR export path. |
| `routes_auth.py` | — | auth flow | **ALIGNED** | User + session management. Note: uses `Memory` model for GDPR export (keep model even though `/api/memory` route was deleted). |
| `routes_teams.py` | — | SettingsPage | **ALIGNED** | Team invites, role management. |
| `routes_billing.py` | — | BillingPage | **ALIGNED** | Stripe checkout + portal + plan upgrades. Contains `agency_router` + `gov_billing_router` — the "agency" portion is vestigial (see below). |
| `routes_byok.py` | — | SettingsPage provider keys | **ALIGNED** | BYO-key is a MISSION principle. |
| `routes_callbacks.py` | — | SettingsPage callbacks tab | **ALIGNED** | Registered callback URLs + HMAC signing. |
| `routes_registry.py` | — | AiRegistryPage | **ALIGNED** | Agent identity registry. |
| `routes_risk.py` | — | RiskPage | **ALIGNED** (see C for the page) | Per-system risk score derived from audit + policy + compliance signals. |
| `routes_compliance.py` | — | CompliancePage | **ALIGNED** (see C) | Framework checklist; evidence export feeds off the real ledger. |
| `routes_admin.py` | — | none externally-exposed | **ALIGNED** | Bootstrap + promote; protected by `ADMIN_SECRET`. Keep. |
| `routes_dashboard.py` | — | DashboardPage | **ALIGNED** | Aggregations over real decisions. |
| `routes_notifications.py` | — | bell menu / layout | **ALIGNED** | Wired. |
| `routes_evidence.py` | ~? | none in frontend | **UNCERTAIN** | Docstring: "Automated Evidence Collection — auto-gather compliance evidence from system state." Produces evidence artifacts. Likely Compliance-tier surface; not wired into UI. Recommend: **keep** if the Compliance PDF export flow uses it; otherwise flag. Need a 5-min inspection of `routes_compliance.py` imports. |
| `routes_files.py` | ~? | none in frontend | **VESTIGIAL CANDIDATE** | Docstring: "File Storage — upload, manage, and serve user files." No MCP-native reason to host user file uploads in the governance control plane. Zero frontend callers. Recommend: **delete** or confirm with user. |
| `routes_secrets.py` | ~? | none in frontend | **VESTIGIAL CANDIDATE** | Docstring: "Secrets vault routes — encrypted key-value store for workflow variables. Secrets can be referenced in workflow node configs as `{{$secrets.SECRET_NAME}}`." The workflow builder (the `{{$secrets.X}}` templating context) is the pre-pivot surface. Zero frontend callers. Recommend: **delete**. |
| `routes_integrations.py` | — | `firestoreApi.ts::firestoreIntegrations` (zero SPA callers to that object either — see E) | **VESTIGIAL CANDIDATE** | Legacy catalog + OAuth flow for `integrations_catalog.py`. Credential-brokering path already banner-tagged. No UI consumes this. Recommend: **delete route**, keep the banner on `integrations_catalog.py`. |
| `routes_platform_connectors.py` | — | ? | **UNCERTAIN** | Docstring: "Platform Connector Management — connect Zapier, Make, n8n, Gumloop, and ElevenLabs." Pre-pivot surface. But — it also exposes callback rotation endpoints that the onboarding flow might use. Need to check. |
| `anomalies_router` (in `backend/observability/`) | ~? | only 1 hit in `docs/risk.astro` | **VESTIGIAL CANDIDATE** | `observability/__init__.py` calls itself "scaffolding only" and the capture points are "intentional no-ops." No runtime behavior; no UI. Recommend: keep the models (they're in `NOT_CLAIMED` as Phase 3 scaffold), delete the **route** that serves a non-functional feature. |

## B. Non-route backend modules

| Module | Classification | Notes |
|---|---|---|
| `integrations_catalog.py`, `platform_clients.py`, `credential_validators.py` | **ALIGNED (compat banner)** | Banner-tagged in `bf4d177`. Keep; legacy retrofit. |
| `vector_service.py` | **VESTIGIAL CANDIDATE** | Referenced in prior CI hardening as MD5 feature hashing for embeddings. No MCP-native reason to ship a vector service. Zero test coverage mentioned in recent commits. Recommend: grep for actual callers; if zero → **delete**. |
| `ai_service.py` / `moderation.py` / `guardrails.py` | **UNCERTAIN** | Inherited from pre-pivot AI-workflow runner. Check for pipeline callers. |
| `email_service.py` / `governance_emails.py` / `notification_service.py` / `notifications.py` | **ALIGNED** | Email-based escalations are a pricing-tier feature. |
| `cost_estimator.py` | **ALIGNED** | Used by budget reservation. |
| `analytics.py` | **UNCERTAIN** | Possibly pre-pivot telemetry. Worth a grep. |
| `export_engine.py` | **ALIGNED** | Hash-chained audit export — Compliance tier pillar. |
| `worker.py` | **UNCERTAIN** | Background worker. Check what it actually runs. |

## C. SPA pages (`src/pages/`)

| Page | Routed in `App.tsx` | Classification | Notes |
|---|:-:|---|---|
| `DashboardPage` | ✓ | **ALIGNED** | Header claim: "No fake data." Aggregations over real endpoints. |
| `AuditPage` | ✓ | **ALIGNED** | Real ledger rows. |
| `ApprovalsPage` | ✓ | **ALIGNED** | Escalation UI for check_action → escalate. |
| `PoliciesPage` / `ScopesPage` / `ScopeBuilderPage` | ✓ | **ALIGNED** | Rulebook authoring. |
| `AiRegistryPage` / `AgentDetailPage` | ✓ | **ALIGNED** | Agent identity registry. |
| `BillingPage` | ✓ | **ALIGNED** | Stripe + plan upgrade UI. 932 lines — big but substantive. |
| `OnboardingPage` | ✓ (`/register-agent`) | **ALIGNED** | MCP client registration flow. |
| `SettingsPage` | ✓ | **ALIGNED** | 1219 lines — large but real (BYO-key + team + callbacks + notifications). Fake-data offenders already stripped. |
| `VerifyPage` | ✓ | **ALIGNED** | Attestation verifier. |
| `RiskPage` | ✓ | **ALIGNED** | Per-agent risk scoring. Sidebar-linked. |
| `CompliancePage` | ✓ | **ALIGNED** | Framework progress + evidence export. Compliance-tier pillar. |
| `NotFoundPage` | catch-all | **ALIGNED** | Trivial. |

**No vestigial SPA pages.** Good — the `4bc2ebd` cleanup commit already ripped out 9 dead pages pre-launch.

## D. Marketing (`marketing/`)

| Component | Used on homepage? | Classification |
|---|:-:|---|
| `Hero`, `StackPosition`, `Logos`, `FounderProof`, `FounderScenarios`, `LiveDemo`, `MetricsStrip`, `ProblemStatement`, `ControlPlaneOverview`, `RequestLifecycle`, `GovernanceGuarantees`, `ApprovalFlow`, `BudgetControls`, `CallbackSecurity`, `SecurityLayers`, `IntegrationsSurface`, `ArchitectureExplainer`, `Principles`, `RoadmapBoundary`, `DeepLinks`, `Comparison`, `Faq`, `WhatWeDontClaim`, `FinalCta` | ✓ | **ALIGNED** |
| `LedgerPreview`, `LedgerIsland` | unimported | **ALIGNED (banner-tagged, unwired)** | Per `cde4698`. Keep for the reuse path, do not delete. |
| `ArchitectureDeep`, `CallbackTargets`, `CallerSurfaces`, `ClientSample`, `CrossCutting`, `DataStores`, `DualCta`, `FailureModes`, `Guarantees`, `IntegrationDetail`, `IntegrationSurfaces`, `Lifecycle`, `OnboardingSteps` | ? | **UNCERTAIN** | Listed in `ls` but not imported by `index.astro`. Need to check whether they're used by other marketing pages (`/architecture`, `/integrations`, `/onboarding`, `/docs/*`). |
| Marketing pages (`/architecture`, `/integrations`, `/onboarding`, `/pricing`, `/docs/*`) | — | **ALIGNED** | All real pages. `docs/api.astro` has the pre-existing 15 typecheck errors. |

Quick check on orphan marketing components needed before deletion.

## E. Frontend API layer

| File | Lines | Classification |
|---|--:|---|
| `src/api/governance.ts` | 183 | **ALIGNED** | MCP-native endpoints. |
| `src/api/useApi.ts` | ~30 | **ALIGNED (partial)** | Re-exports 11 subkeys of `firestoreApi.ts`; only 3 are actually consumed (dashboard, platformKeys, settings). The other 8 re-exports are dead weight. |
| `src/api/firestoreApi.ts` | 1601 | **PARTIALLY VESTIGIAL** | 11 exported objects; **8 of them have zero call sites in the SPA**: `firestoreWorkflows`, `firestoreApprovals`, `firestoreBudget`, `firestoreTemplates`, `firestoreMemory`, `firestoreIntegrations`, `firestoreWebhooks`, `firestoreNotifications`. The 3 used (`firestoreDashboard`, `firestorePlatformKeys`, `firestoreSettings`) are real. Deleting the 8 unused objects should reclaim ~1000 lines. |
| `src/api/types.ts` | — | **ALIGNED** | Type exports; some unused after firestoreApi trim. |

---

## Vestigial strip — proposed scope (single commit)

**Tier 1 — zero-caller, zero-UI, safe deletes.** I will execute these unless you veto a specific item:

1. `backend/routes_files.py` + its import/mount in `main.py` — 0 frontend callers; "user file uploads" is not a MCP-governance-plane feature.
2. `backend/routes_secrets.py` + its import/mount — 0 frontend callers; references pre-pivot workflow-builder `{{$secrets.X}}` templating.
3. `backend/routes_integrations.py` + its import/mount — 0 frontend callers (the `firestoreIntegrations` object that wraps it has zero callers either). Keep the banner-tagged `integrations_catalog.py` module; just remove the HTTP route layer.
4. 8 dead `firestoreApi.ts` subobjects: `firestoreWorkflows`, `firestoreApprovals`, `firestoreBudget`, `firestoreTemplates`, `firestoreMemory`, `firestoreIntegrations`, `firestoreWebhooks`, `firestoreNotifications` — plus their matching `useApi.ts` re-exports. Saves ~1000 lines.
5. Marketing section files in `components/sections/` that aren't imported by any `pages/*.astro` — verify first, then delete.

**Tier 2 — flagged for your call, I will NOT execute without explicit yes:**

6. `backend/vector_service.py` — investigate callers first; if zero, delete. Big unknown.
7. `backend/ai_service.py` / `moderation.py` / `guardrails.py` — pre-pivot AI-runner artifacts. Dangerous to delete without verifying the pipeline doesn't call them.
8. `backend/worker.py` — background worker; what does it actually run? Check first.
9. `backend/observability/anomalies_router` — docstring says "scaffolding only," all capture points are no-ops. Could delete the route + keep the model. But you may want to keep the route as a "coming soon" so the frontend pages don't 404.
10. `routes_platform_connectors.py` — docstring is explicit Zapier/Make pre-pivot, but the file is 1400 lines and might have callback-rotation code the onboarding flow depends on. Needs a careful grep before any action.
11. `routes_billing.py::agency_router` — the agency-tier sub-router inside the billing module. Aligned with the killed agency ICP from MISSION.md. Could tear out without affecting Stripe.

---

## Recommendation

Execute **Tier 1 only** (items 1–5) in one commit: `chore(cleanup): strip vestigial dead-code surfaces per VISION_AUDIT.md`. Expected size: ~1500 lines deleted, zero new failures. Then punt Tier 2 to a follow-up pass post-launch (Monday) when there's time for careful verification of each item.

This leaves the repo **MCP-native, zero known dead routes, zero orphan frontend objects**, and crucially does **not** risk breaking anything time-sensitive before Friday's launch.

## Verification plan for Tier 1

For each item in order:
1. Make change.
2. Run `python -c "import main; print('ok')"` from `backend/` — backend still boots.
3. Run `pnpm astro check` in `marketing/` — typecheck doesn't regress past the pre-existing 15 errors in `docs/api.astro`.
4. Run `python -m pytest backend/tests/ -q` — 263 pass / 9 skip unchanged.
5. Run `PYTHONPATH=src python -m pytest tests/` in `packages/stryda-sdk-python/` — 5 pass.
6. Only if all five are green, commit.

---

# Tier 2 deep audit — 2026-04-22 (executed after Tier 1 commit 78e2b4b)

**Scope.** Investigate each Tier-2 flagged surface for actual callers.
Classify as **DELETE** (zero live callers, safe to rip), **BANNER** (live
dependency — tag as compat and move on), or **KEEP** (aligned, no action).
No code deletion is executed in the audit pass itself; recommendations go
in a separate follow-up commit.

## T2.1 — `backend/vector_service.py` (248 lines)

**Findings.**
* Grep across all Python files, tests, config: **zero importers**.
  Confirmed with `grep -rn "vector_service"` across the repo tree.
* Module docstring is explicit: "Pinecone vector DB + real embeddings for
  semantic memory search. This is Stryda's key differentiator over Zapier —
  every AI node automatically retrieves the most relevant memories based
  on semantic similarity."
* Pre-pivot surface. References Pinecone (`PINECONE_API_KEY`,
  `PINECONE_INDEX`) — not an MCP-governance-plane primitive. The "memory"
  search product it served was already ripped (`routes_memory` deleted in
  `d149f1b`).
* Config constants `PINECONE_API_KEY` + `PINECONE_INDEX` live in
  `backend/config.py`. Worth a quick grep for other users — my check
  shows only `vector_service.py` itself reads them.

**Classification: DELETE.** Also remove Pinecone config vars from
`backend/config.py` once `vector_service` is gone. Low risk — no live
callers, no tests, no config other than its own module.

## T2.2 — `backend/ai_service.py` (294 lines)

**Findings.**
* `backend/routes_byok.py:185` — `from ai_service import call_claude,
  call_openai, call_gemini, calculate_cost`. This is the BYOK provider-
  key test harness: when a user pastes their Anthropic/OpenAI/Gemini key
  in Settings → Provider Keys → "Test," this module makes the real
  provider call to validate it works. Live dependency.
* `tests/test_honesty.py:217,223,236` — imports `ai_service.PRICING`
  (model pricing table) in three places. The redaction + pricing
  honesty tests read from this table.

**Classification: KEEP.** Live BYOK validation surface + honesty test
dependency. No banner needed — this is genuinely aligned with MISSION
(BYO-key is a product principle; the test-provider-key UI uses it).

## T2.3 — `backend/guardrails.py` (110 lines)

**Findings.**
* `backend/governance_engine.py:301,303` — `from guardrails import
  detect_pii` inside the PII-handling policy branch. Live dependency in
  the core pipeline.
* `tests/test_honesty.py:604,605,628,634,640,646,652,661` — the honesty
  suite asserts **by source inspection** that governance_engine imports
  `detect_pii` from guardrails, and exercises 6 real-detection cases.
  Guardrails is explicitly described as "real PII detection" required by
  the honesty contract.

**Classification: KEEP.** Core pipeline dependency + honesty test
contract. Renaming or removing would fail tests immediately and break
the PII policy branch.

## T2.4 — `backend/moderation.py` (76 lines)

**Findings.**
* Grep across all Python files: **zero importers**.
* No test references.
* Given its name ("moderation"), likely the sibling of `guardrails.py`
  for content-moderation-style checks. Probably belonged to the
  pre-pivot AI-workflow runner that did content moderation inline.

**Classification: DELETE** — pending a final inspection of the file's
top-level functions to confirm no implicit side-effect registration
(e.g. a decorator that registers a policy into governance_engine on
import). Low risk if clean.

## T2.5 — `backend/worker.py` (depth check — it's live)

**Findings.**
* `backend/main.py:197` — explicitly cedes background-loop ownership to
  worker.py: "Background loops are owned by the worker tier
  (backend/worker.py)."
* `backend/worker.py` docstring: runs `_escalation_expiry_loop` (flips
  stale escalations to expired) and `_token_expiry_warning_loop` (emails
  users whose OAuth tokens are about to expire). Both are MCP-plane-
  aligned: escalation expiry is part of the approval flow; token expiry
  warning is part of the compat-tagged integrations path.
* Uses Postgres advisory lock / SQLite flock for single-leader election
  across replicas. Production-grade.

**Classification: KEEP.** Load-bearing production worker.

## T2.6 — `backend/observability/` + `anomalies_router`

**Findings.**
* `backend/observability/__init__.py` docstring is explicit:
  "**scaffolding only** for Phase 3 of the hardening plan. Nothing here
  is wired into the pipeline yet — the ``capture.*`` helpers are
  intentional no-ops."
* `backend/models.py:1854` re-exports `AgentTrace` + `ReasoningSpan` from
  observability — they're Alembic-tracked tables and already-migrated
  schemas. Cannot rip without an Alembic downgrade.
* `tests/test_observability_models.py` exists and exercises the models.
* `anomalies_router` turns out to live inside `routes_audit.py` (lines
  1847–2158), **not** in `observability/`. It is a statistical anomaly
  scanner over `AccountabilityLedger` rows (`GET
  /api/governance/anomalies/scan`, `/summary`). Zero frontend callers —
  but it's coupled to the ledger which is a live product surface.

**Classification: KEEP (both).** Observability scaffolding stays because
the tables migrated + tests guard it; marketing `NOT_CLAIMED` already
honestly tags the capture points as Phase-3. Anomalies router stays in
`routes_audit.py` because it's trivially cheap to keep, the surface
(`/api/governance/anomalies`) is coherent with the ledger product, and
pulling it out is a disproportionate surgery on a tested 460-line test
file.

## T2.7 — `backend/routes_platform_connectors.py` (1421 lines)

**Findings.**
* `backend/main.py:72,375` — mounted.
* **Frontend callers under `/platform-connectors` or `/platforms/*`:
  zero** in `src/` and `marketing/src/`.
* Marketing content references this file as a code citation only (not a
  runtime call) in `marketing/src/content/integrations.ts`,
  `landing.ts`, `onboarding.ts`.
* The route exposes 14 endpoints including per-platform `POST /zapier`,
  `POST /make`, `POST /n8n`, `POST /gumloop`, `POST /elevenlabs`, `POST
  /claude` — these are the pre-pivot per-platform webhook registration
  endpoints. There is also a `/claude` endpoint that may be the real
  MCP-client registration path. Needs a final read of `/claude`
  specifically to confirm.
* Secret rotation (`/{id}/regenerate-secret`, `/{id}/verify`) is
  generic — **these are live** and used by the callback-registration
  flow (`landing.ts:429` documents this endpoint as the rotation
  mechanism).

**Classification: BANNER + PARTIAL INLINE DELETE.** The file is a mix of
(a) pre-pivot per-platform registration endpoints we no longer feature,
and (b) generic callback-secret rotation that the governance plane
depends on. The cleanest follow-up is a single in-file pass that:
* Adds the COMPATIBILITY-LAYER banner at the top (same shape as the
  other compat banners) — tagging the per-platform-registration
  endpoints as retrofit surface.
* Deletes the six per-platform POST endpoints (zapier/make/n8n/gumloop/
  elevenlabs/claude) **only if** none of them are referenced by the
  onboarding flow. Verified: zero frontend callers.
* Keeps the generic rotation + list + sync + verify endpoints.

Risk: medium. This is 1400 lines; the delete needs careful confirmation
of what the six per-platform POSTs each do. If any of them back the
onboarding UI that users actually use, deleting breaks production.
**Recommend: banner now, delete after a manual UI test post-launch.**

## T2.8 — `agency_router` inside `backend/routes_billing.py`

**Findings.**
* Defined at `routes_billing.py:38` as a sub-router
  (`/api/governance/agencies`), 1 endpoint: `POST /apply` (agency
  applications).
* Formerly `routes_stripe_governance.py::agency_router` (the comment
  at line 1454 confirms the merge).
* **Zero frontend callers** in `src/` or `marketing/src/`. No UI
  consumes `/api/governance/agencies/apply`.
* MISSION.md explicitly kills the agency ICP. Any marketing for this
  endpoint would directly contradict the pinned mission.

**Classification: DELETE the inline sub-router.** Clean follow-up:
* Remove the `agency_router` definition at line 38.
* Remove the `POST /apply` endpoint (~30 lines inside the
  "Agency applications" section starting at line 1454).
* Remove the import + mount in `main.py`
  (`agency_router,` on line 57, `include_router(agency_router)` on line
  384).

Risk: low. Single endpoint, no callers, aligned with MISSION.

---

## Tier 2 follow-up — single commit proposal

Bundle the three actions with positive signal into one commit. Total
expected delta: ~300 lines removed, zero new test failures.

1. **DELETE** `backend/vector_service.py` (248 lines).
   - Also drop `PINECONE_API_KEY` + `PINECONE_INDEX` from `config.py`.
2. **DELETE** `backend/moderation.py` (76 lines).
   - Final inspection of the 76 lines beforehand to confirm no
     side-effect imports; abort if found.
3. **DELETE** `agency_router` sub-router in `backend/routes_billing.py`.
   - Remove the `agency_router` definition + its `POST /apply`
     endpoint (+ its docstring block at line 1454).
   - Drop the import + mount in `main.py`.

**DO NOT TOUCH** (pending manual UI check after launch):
* `backend/routes_platform_connectors.py` — banner only, no deletions.
  The per-platform POSTs might back a live UI call we haven't mapped;
  safer to banner now and prune Monday.

**KEEP** (aligned, no action):
* `backend/ai_service.py` — BYOK provider validator.
* `backend/guardrails.py` — core PII pipeline dependency.
* `backend/worker.py` — production background worker.
* `backend/observability/` + `anomalies_router` in `routes_audit.py` —
  tests + migrations guard these; honestly-tagged Phase-3 scaffolding.

## Green gate after Tier 2 follow-up

Run the same 5-step verify as Tier 1 (SPA typecheck, marketing astro
check, backend pytest, SDK pytest, backend boot). Only commit if all
green. Expected deltas are strictly internal — no route changes reach
the frontend.
