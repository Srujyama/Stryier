# Loop iteration 3 — 2026-04-26 — F2 (auth unification, MCP-token reads)

## Pick

F2: 14 dashboard read endpoints used `Depends(get_current_user)`
(Firebase-only) — agents using their MCP token got 401 on the same
data they could write to via `/api/mcp`. Per MISSION.md, MCP tokens
are first-class auth for the user's own data.

## Scope decision

**Tier A (READ-only GETs)**: shipped — `get_current_user_or_api_key`
on 14 endpoints across 5 files. Safe — no state mutation possible.

**Tier B (POST/PUT/PATCH/DELETE — mutating)**: deliberately NOT
extended. An agent shouldn't be able to change billing config or
revoke its own keys via HTTP because of MCP-token reach. This is
a real product decision; flagged in tests as a regression net.

## What I changed

5 files: `routes_dashboard.py`, `routes_budget.py`, `routes_byok.py`,
`routes_audit.py`, `main.py`. Surgical Edit on each GET endpoint —
import update + dep swap. POST/PUT/PATCH/DELETE in the same files
left untouched.

3 new tests in `tests/test_dashboard_read_auth_unification.py`:
- Tier A list MUST use the dual-auth dep
- Tier B list MUST NOT (regression net for accidental scope creep)
- `/api/logs` (app-level mount, separate check)

Updated `tests/test_dashboard_empty.py` fixture to also override
`get_current_user_or_api_key` so its 5 pre-existing tests stay green.

## Latent bug surfaced + fixed

After the F2 deploy unmasked `/api/dashboard`, the next request
500'd with `asyncpg.exceptions.UndefinedFunctionError: operator
does not exist: boolean = integer`. The raw SQL had
`WHERE is_active = 1` — SQLite tolerates the int-coerce, Postgres
refuses. Same dialect-mismatch class as the budget-id widen.

Two-character fix (`= 1` → `= TRUE`) plus a regex regression test
that scans handler source for `boolean_col = [01]` patterns across
`is_active`, `is_template`, `is_admin`, `has_guardrails`,
`is_default`. Catches future re-introduction of the same trap.

## Test gate

487 → 491 passing (+4: 3 auth-unify + 1 postgres-compat). 0 broke.

## Deploys

- F2 build: `stryda-build:bd8ba59c-...` SUCCEEDED → td:41 PRIMARY
- Postgres-compat follow-up: `stryda-build:812a5aee-...` SUCCEEDED → td:42 PRIMARY/COMPLETED

## Live verification

13/13 Tier A endpoints return 200 with MCP token:
`/api/dashboard, /api/budget, /api/budget/budgets, /api/budget/spend,
/api/budget/reservations, /api/budget/logs, /api/budget/analytics,
/api/byok/usage, /api/audit, /api/audit/stats, /api/audit/anomalies,
/api/audit/compliance-report, /api/logs`.

Tier B canary `POST /api/byok/validate` correctly still returns 401.

## Notes for future iterations

- `/api/audit/export` was NOT in my Tier A list — it's a CSV/JSON
  download but per MISSION's "Compliance tier" pitch, MCP-token
  callers should be able to export their own data. Worth a
  follow-up.
- Tier B remains a real product question: should an agent be able
  to change its own budget config? Update its BYOK keys? Pause its
  own spend? Each is a coherent user story but each is also a fresh
  capability. NOT in this iteration's scope.
- The legacy `/api/dashboard` query joins `Workflow` and
  `WorkflowRun` — Stryda's MCP-native users have no workflows, so
  every count comes back 0. That's honest empty-state. The
  endpoint exists for legacy compatibility; consider sunsetting it
  once the SPA fully migrates to `/api/governance/dashboard`.
