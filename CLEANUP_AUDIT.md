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

## Phase 5 — Demos/docs/scripts audit

Pending.
