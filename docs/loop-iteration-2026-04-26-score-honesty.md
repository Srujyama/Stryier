# Loop iteration 2 — 2026-04-26 — F3 (governance_score honesty)

## Pick

F3 — `governance_score=65` returned for the seeded user despite zero
active policies, zero compliance frameworks, zero violations.

CLAUDE.md seed-honesty rule #2 explicitly cites
`_compute_governance_score` as a past offender ("returned 80 on empty
accounts (fabricated 50-base + bonuses)"). Production was repeating
the pattern.

## What I found

**Two distinct fabrication sites**, not one:

1. `_compute_governance_score()` (used by `/api/governance/dashboard`):
   The empty-state guard only fired when both `total_systems == 0
   AND total_violations == 0`. The seeded user had `total_systems=1`
   (one MCP client connected, no governance configured) — guard
   didn't trip, formula fell through to `50` baseline plus bonuses
   for "0 violations" and "low budget utilization". Total: 65.

2. `governance_score_detail()` at `/api/governance/dashboard/score`:
   Three separate fabrications:
   - `approval_responsiveness = 100` when no approvals decided
     ("100% responsive" out of zero data)
   - `cost_governance = 50` when `account.amount = 0`
     ("perfect midpoint" out of zero data)
   - `cost_governance = 100` when budget auto-created with default
     `100.0` and never used ("perfect cost governance!")
   - `overall` computed by zero-fill aggregation that diluted real
     signals with fabricated ones

## What I changed

Both sites in `backend/routes_audit.py`:

- `_compute_governance_score`: tightened guard to `active_policies > 0
  OR compliance_summary` — the two opt-in dimensions. System
  registration alone is not engagement.
- `governance_score_detail`: moved cost_governance to read-only budget
  lookup (no auto-create) and gated it on real spend > 0; nulled
  approval_responsiveness on no decisions; reweighted `overall` from
  present components only (or null when no signal).

Six new tests in `backend/tests/test_governance_score_honesty.py`
covering both helper-level and endpoint-level honesty. Pre-existing
suite stayed green.

## Test gate

481 → 487 passing (+6), 0 broke.

## Deploy + verify

- Build: `stryda-build:874b1019-...` SUCCEEDED
- ECS: td:40 PRIMARY/COMPLETED
- Live `/api/governance/dashboard` returns `governance_score: null`
  (was `65`)
- Live `/api/governance/dashboard/score` returns `null` for the
  three fabricated components, `0.0` / `100.0` for the two real
  signals, `overall: 50.0` honestly computed from those two

## Notes for future iterations

- The `governance_dashboard` aggregation at line ~1499 still does
  cross-tenant joins through `WorkflowRun → Workflow.user_id` for
  `pending_approvals` and `current_spend`. Stryda's MCP-native users
  don't have Workflows, so these always return 0 — but the join is
  load-bearing if/when that surface ever returns. Worth a future
  audit: should the score path even consult Workflow at all, or is
  it a vestige of pre-pivot code?

- `governance_dashboard` line 1571 calls `get_or_create_account_budget`
  directly; that does still create a default budget for any user
  who hits the dashboard. That's the pattern that gave the seeded
  user a $100 default budget without their consent. Worth changing
  to read-only in the same way I just did for `governance_score_detail`
  — a future iteration.
