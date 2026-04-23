# Cleanup Audit — Stryda (2026-04-22)

Living document. Each row lists: the surface, its callers, and the disposition.
Keep surfaces that carry frontend callers or are part of the MCP moat.
Delete surfaces with no callers AND no MCP role.

## Phase 4 — Backend route audit

Routes registered in `backend/main.py` that the prompt flagged for audit.
Caller counts come from `grep -rn` over `src/` + `marketing/src/`. Tests
are counted separately because deleting a route with test coverage is a
heavier change than deleting a dead route.

| Route module | Mount prefix | Frontend callers | Test coverage | Decision | Notes |
|---|---|---:|---|---|---|
| `routes_semantic_search.py` | `/api/governance/search` | 0 | `tests/test_honesty.py::TestSemanticSearchStructure`, `tests/claude_suite/coverage.py` (smoke path list) | **Deleted** | `semanticSearch()` in `src/api/firestoreApi.ts:1078` is a client-side keyword fallback that scans Firestore — it does NOT hit `/api/governance/search/query`. The other two hits (`semantic_search: true` on a separate endpoint's request) are unrelated request flags. Structural test in `test_honesty.py` removed in this commit; smoke-path entry removed. |
| `routes_data_lake.py` | `/api/governance/data-lake` | 0 | `tests/claude_suite/coverage.py` smoke list only | **Deleted** | Zero callers anywhere. Smoke-path entries (`data_lake`, `data_lake_stats`) removed. |
| `routes_discovery.py` | `/api/governance/discovery` | 0 | `tests/test_honesty.py::test_discovery_module_has_all_scanners`, `tests/claude_suite/coverage.py` smoke list | **Deleted** | Zero callers. Structural test + smoke-path entry removed. |
| `routes_memory.py` | `/api/memory` | 0 (frontend uses `firestoreApi.getAllDocs('memories')` directly against Firestore) | Substantial: `tests/test_all.py`, `tests/test_stress.py`, `tests/claude_suite/coverage.py` (many POST/GET/DELETE cases) | **Kept — flagged for user** | The memory route has deep test coverage but no frontend callers. Deleting it means removing ~60 lines of tests across 3 suites plus a write-side `create_memory` smoke case. That is bigger than a route deletion and out of scope for a Phase-4 route audit. Recommend a dedicated "delete memory feature" commit once the user confirms memory isn't a product surface. `coverage.py` still lists `/api/memory` paths. |
| `routes_registry.py` | `/api/governance/registry` | **≥2**: `src/api/governance.ts:146,152`, `src/pages/AgentDetailPage.tsx:242` | — | **Kept** | Frontend-visible. The AI registry is used by the agent detail page. Per prompt rule 5, not deleted without asking. |

### What changed in this commit

- `backend/routes_semantic_search.py` — deleted
- `backend/routes_data_lake.py` — deleted
- `backend/routes_discovery.py` — deleted
- `backend/main.py` — dropped imports + `include_router` calls for the three deleted routes
- `tests/claude_suite/coverage.py` — dropped smoke-path entries for `discovery_summary`, `data_lake`, `data_lake_stats`
- `tests/test_honesty.py` — dropped `TestSemanticSearchStructure`, `test_discovery_module_has_all_scanners`, and the entries for the three deleted modules in `TestNewFeatureModules.FEATURE_FILES` / `test_all_routers_registered_in_main`

### Verification

- `python3 -c 'import ast; ast.parse(open("backend/main.py").read())'` — OK
- `import routes_evidence, routes_memory, routes_registry` — OK from a fresh shell
- `pytest tests/test_honesty.py` — pre-existing failures unrelated to this commit: `TestNewFeatureModules` + `test_anomaly_module_has_all_detectors` fail because `backend/routes_anomaly.py` is missing from the repo (broken before this cleanup). This cleanup did not add any new failures.

## Phase 5 — Demos / docs / scripts audit

**Report only — await user confirmation before deleting.** Phase-5 prompt
explicitly says "audit first, report in CLEANUP_AUDIT.md, await
confirmation."

### `demos/`

All three demos hit the legacy workflow/chatbot/agent surface
(`/api/workflows`, `/api/chatbots`, `/api/agents`). None of them call
`/api/mcp` or demonstrate a `stryda.check_action` / `stryda.record_outcome`
tool call. Per prompt: "If the demo showcases Zapier/Make/n8n flows,
delete. Keep any demo that shows an MCP `tools/call`."

| File | Endpoints touched | Decision |
|---|---|---|
| `demos/content_pipeline.py` | `/api/workflows`, `/api/workflows/{id}/run`, `/api/workflows/{id}/runs/{run_id}` | **Recommend delete** — workflow builder, pre-pivot surface. |
| `demos/support_bot_app.py` | `/api/chatbots`, `/api/chatbots/{id}/test`, `https://stryda.ai/embed.js` | **Recommend delete** — chatbot/embed product, pre-pivot surface. |
| `demos/research_agent.py` | `/api/agents`, `/api/agents/{id}/run`, `/api/agents/{id}/runs/{run_id}` | **Recommend delete** — legacy agent-runner surface. No MCP call. |
| `demos/README.md` | — | **Recommend delete** — indexes the three demos above. |

If the user confirms, a follow-up commit can replace `demos/` with a
single MCP-native demo: a Python script that initializes an MCP client,
calls `stryda.check_action`, verifies the attestation, executes the
action, then calls `stryda.record_outcome`. That is the shape of a demo
aligned with MISSION.md.

### `docs/`

| File | Purpose | Decision |
|---|---|---|
| `docs/session1-contract.md` | Architecture contract | **Keep** (explicitly named in root CLAUDE.md). |
| `docs/system-architecture.md` | Full system architecture, names L1/L2/L3 | **Keep** (explicitly named). |
| `docs/mcp-architecture.md` | MCP control-plane design | **Keep** (explicitly named). |
| `docs/aws-deployment.md` | ECS Fargate + ALB deployment guide for the MCP server. Already has a `PARTIALLY STALE` banner noting the old adapter tool names. | **Keep** — deployment mechanics are current; only the tool-name examples in the smoke-test section are stale, and that's already flagged in the file. |
| `docs/OAUTH_SETUP.md` | OAuth env-var setup for legacy `integrations_catalog.py` surface (credential-brokering path, not MCP plane). | **Recommend adding a compatibility banner** rather than deleting. The retrofit path still needs this to work, but readers should know it is not the hero motion. Same banner we added to `backend/integrations_catalog.py` in Phase 1. |

### `scripts/`

| File | Purpose | Decision |
|---|---|---|
| `scripts/backup_db.sh` | SQLite → S3 nightly backup with inline cron entry. | **Keep** — ops script, no product positioning. |
| `scripts/backup-db-s3.sh` | Older variant of the same backup flow. | **Keep** — ops script. Consolidating with `backup_db.sh` is a separate concern, not a cleanup one. |

`backend/scripts/reconcile_audit.py` (explicitly listed as "keep" in the
prompt) lives under the backend tree, not the top-level `scripts/`. Left
untouched.

### Recommended follow-up commits (do NOT execute without user sign-off)

1. `chore(demos): delete pre-pivot workflow/chatbot/agent demos` — removes
   `demos/content_pipeline.py`, `demos/support_bot_app.py`,
   `demos/research_agent.py`, `demos/README.md`.
2. `chore(docs): tag OAUTH_SETUP.md as legacy-retrofit-only` — prepend the
   same "compatibility layer" banner used on the legacy backend modules.
3. `chore(cleanup): delete routes_memory` (only after the user confirms
   memory is not a product surface — see Phase 4 row). That change also
   has to remove the memory-related sections of `tests/test_all.py`,
   `tests/test_stress.py`, and `tests/claude_suite/coverage.py`.
