# Prioritized persona asks — 2026-04-23

Four personas interviewed. Each asked for one concrete Layer-3
enforcement mechanism. All four asks pass MISSION.md (runtime
action-layer, not prompt-layer or offline dashboard). Below is the
prioritized build order with MISSION + pricing cross-checks.

## P0 — Already-promised in pricing, not yet shipped

These close a gap between marketing claims and product reality. Per
CLAUDE.md "anything aspirational lives in NOT_CLAIMED", shipping
these stops us from shipping fabricated claims.

### 1. MaliciousAgent — Destructive-action quorum
Server-side: any `action_type` matching `destructive_patterns`
(e.g. `delete_*`, `drop_*`, `revoke_*`, `transfer_*`) auto-escalates
regardless of cost. Attestation JWT withheld until N distinct human
approvers sign off.

- **Marketing claim:** `marketing/src/content/pricing.ts:109`
  ("Destructive actions can be enabled with mandatory approval") —
  Compliance tier.
- **Also covers:** `pricing.ts:107` / `154`
  ("Multi-approver workflows") — same tier.
- **Gate:** Compliance plan (Governance/Starter see a single-approver
  fallback). `Escalation.required_approvals` already exists on the
  model (`models.py:1627`) and `current_approvals` tracks it, but no
  code path enforces `N > 1`. Infrastructure is 50% done.
- **Scope:** ~150 lines across `policy.py` + the escalation approval
  path in `routes_escalations.py` + a persona test.

## P1 — Net-new Layer-3 features aligned with MISSION

### 2. FinanceBot — Approval fingerprint binding
When a human approves an escalation, Stryda computes an
`approval_fingerprint = SHA-256(canonicalize(args ∩ sensitive_fields))`.
A replay `check_action` with the same idempotency_key but **different
sensitive-field args** returns `escalate` with reason
`approval_scope_violation` instead of replaying the allow.

- **MISSION fit:** closes the confused-deputy gap between
  idempotency and authorization. Strengthens the existing idempotency
  replay (just shipped in commit `a5542b6`) — builds on, not replaces.
- **Novel:** not currently promised in pricing.ts, but squarely in
  the Layer-3 wedge. Valid SOC-2 story beat.
- **Scope:** ~100 lines in `backend/mcp/tools/governance.py` +
  per-tool `sensitive_fields` config + a persona test. Requires
  picking a default `sensitive_fields` taxonomy per action_type (e.g.
  `payment_refund` → `["order_id","amount_usd","currency"]`).

### 3. SalesAssistant — Outcome TTL + quarantine
Extend attestation JWT with `outcome_required`, `outcome_ttl_ms`,
`expected_action_hash`. If `record_outcome` doesn't arrive before
TTL, Stryda writes a synthetic `outcome=missing` ledger entry,
refunds the budget reserve, and trips a per-agent circuit breaker
forcing the next `check_action` from that `agent_id` into `escalate`
until a human clears it.

- **MISSION fit:** closes the authorization-vs-accountability gap.
  Direct Layer-3 enforcement. Matches the "runtime reliability for
  agent fleets" positioning.
- **Novel:** not in pricing.ts today. Probably belongs in the
  Compliance tier ("SOC 2-aligned" is the closest hook).
- **Scope:** ~200-300 lines. Needs a timer/worker path for the TTL
  sweep, budget refund wiring, and the circuit-breaker state. The
  heaviest lift of the four.

### 4. ComplianceAuditor — Saga tracking (two-phase commit over tool chains)
Optional `saga_id` + `saga_step` params on `check_action`. Stryda
refuses a new `check_action` for step N if step N-1 has no
`record_outcome` after `saga_timeout_ms`. Ledger stores the full
saga DAG hash.

- **MISSION fit:** same wedge as #3 (accountability across tool
  chains). Cleaner story but depends on #3's TTL infrastructure
  being there first.
- **Novel:** not in pricing.ts. Differentiator vs. AGT + L5
  compliance tools because it's *live* saga tracking, not
  post-hoc.
- **Scope:** ~300 lines + a new `saga_state` table + Alembic
  migration. Biggest ship of the four, best saved for after #3.

## Build order recommendation

1. **Ship #1 first (destructive quorum).** It closes a fabricated
   marketing claim — that's the highest-leverage bug-shaped work.
   ~150 lines. Green-gate clean. One commit.
2. **Ship #2 second (approval fingerprint).** Extends the idempotency
   replay I already shipped. Small, bounded scope. Improves the
   FinanceBot persona's passing run into a stronger assertion.
   ~100 lines.
3. **Queue #3 + #4 for the improvement loop** (task #10). They're
   bigger lifts that benefit from overnight iteration on top of the
   scorecard the loop maintains.
