# PLAN.md — Palantir-grade hardening

**Direction:** become the runtime substrate + verifiable system-of-record for AI agent tool calls. Internal compass is "Palantir for AI agents" (see `MISSION.md`). This file is the engineering arc that closes the gap between *structurally correct* and *defensibly load-bearing for a regulated customer's agent fleet.*

This plan is derived from the 2026-04-25 backend audit. Each item names the file, the change, the why, and the acceptance test. Items in **Phase 1** are the focused-weekend pass; **Phase 2** is the multi-week north-star arc.

If this plan disagrees with `MISSION.md`, MISSION wins. If a proposed feature does not fit one of the items below, do not slot it in — open a separate proposal.

---

## Status (2026-04-25)

**Phase 1 — SHIPPED.** All four items landed in 6 commits between
`539037c` (this plan) and `5120b5f` (adapter-error tests). 418
backend tests passing, +28 new tests covering matched-rule evidence,
chain versioning, durability across policy mutation, principal hook,
rate-limit gate, and adapter-failure paths. One xfailed test
documents a pre-existing kill-switch engine bug found during PLAN #1
implementation (kill-switch check lives inside the synthetic-MCP elif
branch — fix is independent of PLAN scope).

Phase 2 items below remain open.

## Phase 1 — Weekend hardening (substrate-grade today)

These four close the gaps the audit flagged. Order matters: (1) is the prerequisite for any honest compliance-export claim and ships first.

### 1. Capture the matched policy rule in the audit row ✅ SHIPPED

- **File:** `backend/mcp/pipeline.py` (audit-write path around line 502/569), `backend/mcp/policy.py` (the `evaluate()` return shape), `backend/models.py` (`AuditLog` / accountability ledger row).
- **Change:** `policy_mod.evaluate()` already returns the decision (allow/deny/escalate). Extend the return to include the matched rule(s) — rule id, the boolean expression that fired, and the input fields it inspected. Persist that structure on the audit row (new JSON column, e.g. `policy_evidence`) and include its hash in the chained `integrity_hash` payload so tampering is detectable.
- **Why:** today the audit stores `policy_id` + `scope_id` only. An auditor or incident responder cannot replay *why* a denial happened without re-running the engine against the (possibly mutated) current policy. That defeats the system-of-record claim. Forensics-weak today; with this change, every ledger row is self-explaining.
- **Acceptance test:** new test in `backend/tests/test_mcp_pipeline.py` that (a) configures a deny rule, (b) runs `stryda.check_action`, (c) asserts the audit row contains the rule id + matched expression + inspected field values, (d) mutates the policy, (e) re-walks the chain and confirms the historical row still tells the original story.
- **Touches the chain format.** Bump `integrity_hash` payload version and write an Alembic backfill (set `policy_evidence` to `null` for pre-existing rows; chain re-verifies because `null` hashes deterministically).

### 2. Pipeline-internal rate limiter ✅ SHIPPED

- **File:** `backend/mcp/pipeline.py` (new gate near the top of `run()`, before validation).
- **Change:** in-process token bucket keyed on `(user_id, window)`; default 60 calls / 10s burst, configurable per-tier. On exceed: return a structured `rate_limited` result, write a single audit row marking the rejection, do NOT call policy/budget/adapter. Use the same lock primitive as `budget_service.py` (per-user asyncio.Lock) so the limiter and the reservation lock compose cleanly.
- **Why:** webhook (`routes_webhook_governance.py:58`, retired 2026-04-29 with the L2 layer) had its own limiter; MCP transport has none inside the pipeline. An agent hammering `tools/call` only hits the wall at the budget layer, after spending CPU on validation + policy. Worse, it grows the ledger unboundedly with attack traffic. The pipeline must be the gate.
- **Acceptance test:** new pytest that fires N+1 calls under the limit in one second, asserts the (N+1)th returns `rate_limited`, and asserts exactly one audit row was written for the rejected call (not zero, not N+1).
- **Out-of-scope (deliberately):** distributed rate limiting (Redis/dynamo). Single-process is the right default for current scale; revisit when the backend runs >1 ECS task concurrently for the same tenant. Mark as a Phase 2 item when that day comes.

### 3. End-to-end pipeline tests covering adapter exceptions ✅ SHIPPED

- **File:** `backend/tests/test_mcp_pipeline.py`.
- **Change:** the existing 6 tests monkeypatch `policy_mod.evaluate()` but never make the stub adapter raise. Add tests for: (a) adapter raises `AdapterError` after budget reserve → assert reservation is `released` not `settled`, attestation still issued (the decision was `allow`), audit row records `adapter_error` outcome; (b) adapter raises generic `Exception` → same; (c) audit-write itself raises → assert pipeline does not return `ok=true` while the ledger is missing the row.
- **Why:** these are the failure modes that hide in production. The audit found the multi-table write isn't all-or-nothing today; tests are the only thing that catches a regression here.
- **Acceptance test:** the tests above, plus coverage assertion that every branch in `_safe_settle` / `_safe_release` / `_persist_attestation_on_ctx` is exercised at least once.

### 4. Tenant-scope hook on the chain walker ✅ SHIPPED

- **File:** `backend/ledger_verify.py` (the per-user walker around line 138).
- **Change:** the walker takes `user_id` today. Refactor the function signature to take a generic `principal` dict (`{"kind": "user", "id": ...}`) and route the SQL filter through a single helper. No behavior change today — but when `tenant_id` is added to the User model, the helper is the one place that needs to learn about it.
- **Why:** the audit flagged that adding tenants later will silently corrupt cross-tenant proofs because the walker is hard-coded to `user_id`. This is a five-line refactor today and a multi-week migration if deferred. Cheap insurance.
- **Acceptance test:** existing ledger-verify tests pass unchanged; new test that exercises the helper with a synthetic non-`user` principal kind and asserts `NotImplementedError` (not silent skip).

---

## Phase 2 — North-star (Palantir-grade, multi-week)

These are the items that move us from "good substrate" to "you can put a regulated fintech's agent fleet on it and pass an external audit." Each is an arc, not a weekend.

### 5. All-or-nothing semantics across the three-table write ✅ SHIPPED

- **Tables:** `IdempotentExecution`, `AttestationRecord`, `AuditLog` (+ ledger row).
- **Problem:** today, partial commits are possible — client sees `ok=true` while one of the three rows is missing. Acceptable graceful degradation for a SaaS, unacceptable for a system of record.
- **Direction:** treat the pipeline run as a single SQL transaction with explicit savepoints. On any failure post-attestation, either roll back all three writes and return `internal_error`, or write a `partial_commit_recovery` row to a separate table that a sweeper reconciles. Pick one — do not leave the current best-effort behavior in place.
- **Open design questions:** (a) where does the attestation JWT go if we roll back (it was already returned to the caller — is it now invalid)? (b) does the sweeper tolerate clock skew across tasks? (c) how do we surface partial-commit incidents on the operator dashboard?
- **Prerequisite:** Phase 1 item #3 (test coverage) lands first so we have a regression net before we touch the transaction shape.

### 6. Multi-tenant ledger isolation

- **Trigger:** the day a `tenant_id` FK is added to `User`.
- **Direction:** tenant-scoped chains (one chain per tenant, not one per user) with per-user sub-chains rooted in the tenant chain. JWKS publishes the tenant's active key. Verify endpoint takes `tenant_id` and walks both levels. Cross-tenant reads explicitly forbidden in SQL (RLS policy or query-builder guard).
- **Why now-ish:** the moment one customer asks for "we have three business units, separate compliance exports per unit," the per-user-only chain forces a painful migration. Phase 1 item #4 lays the groundwork; this is the full build-out.

### 7. Audit-replay tooling ✅ SHIPPED

- **What:** a CLI in `tools/` that, given a ledger row, reconstructs the policy state at that instant, replays the decision, and asserts the historical decision matches the replayed one. If they diverge, surface what changed in the policy between then and now.
- **Why:** this is the difference between "we have a record" and "we can prove the record." It is also the artifact regulated buyers actually ask for during procurement. Builds on Phase 1 item #1 (the row already contains the matched rule, so replay is a local computation, no engine state needed).
- **Stretch:** publish this as a standalone npm/pypi package so customers can run replays themselves. Aligns with the AGT compatibility posture in `CLAUDE.md` (verifier slice, not library fork).

### 8. Distributed rate limiting

- **Trigger:** the day the backend runs >1 ECS task per tenant.
- **Direction:** Redis-backed token bucket with the same `(user_id, window)` keying as Phase 1 item #2. Falls back to in-process limit when Redis is unreachable (fail-closed at a conservative cap, never fail-open).
- **Out-of-scope until trigger fires.**

### 9. Operator-grade incident surface

- **What:** when any of the above failure modes (partial commits, rate-limit hits, chain-walker mismatches) fire, surface them on a dedicated operator dashboard with paging hooks, not buried in `/api/logs`.
- **Why:** Palantir's operational story isn't just "we record everything" — it's "when something breaks, the operator knows in 30s." Today, multi-table partial commits would be discovered by a customer reading their own chain verify endpoint.

---

## Non-goals (things the plan deliberately does NOT include)

- **No no-code automation expansion.** `CLAUDE.md` already prohibits this; restated here so the plan can't drift.
- **No prompt-layer features.** That's L1, not us.
- **No "AI safety" or "responsible AI" framing in any new copy.** Engineering reliability for agent fleets, not ethics.
- **No second MCP server, no second pipeline, no second attestation format.** Single chokepoint or it isn't a chokepoint.
- **No new dashboards seeded with synthetic data.** Honor the seed-honesty rules in `CLAUDE.md`. Empty states stay empty until real data arrives.

---

## Sequencing

```
Phase 1  →  ship in order: 1, 2, 3, 4
                                    ↓
Phase 2  →  5 (depends on 3)
            6 (triggered by tenant_id)
            7 (depends on 1)
            8 (triggered by multi-task deploy)
            9 (depends on 5 + 8)
```

Phase 1 closes the audit gaps and makes the "system of record" claim honest today. Phase 2 makes it survive a regulated procurement.

## Changelog

- 2026-04-25 — Initial plan. Derived from the 2026-04-25 backend audit. Phase 1 = weekend; Phase 2 = north-star.
- 2026-04-25 — Phase 1 shipped (commits `9573c43` → `5120b5f`). 28 new tests, 418 passing total. Phase 2 still open.
- 2026-04-25 — Phase 2 #7 shipped (commits `721da53` → `7e02fc9`). Offline ledger replay: `tools/audit-replay.sh` + `backend/ledger_replay.py`. 36 new tests, 454 passing. Smoke-verified end-to-end against a live backend (3 real decisions exported, replayed, tampering detected). Phase 2 items #5, #8, #9 still open; #6 still trigger-gated.
- 2026-04-25 — Phase 2 #5 shipped (commits `22393ea` → `4c2d904`). Success-path atomicity: `ok=true` now implies AuditLog + AttestationRecord + idempotency state ALL durable in DB before response is sent. Failure modes downgrade to `ok=false, status="commit_failed"` carrying `ledger_entry_id`. New POST `/api/governance/ledger/{id}/attestation` re-issue endpoint, idempotent + tenant-isolated. 8 new atomicity tests, 462 passing. Phase 2 #8/#9 still trigger-gated; #6 trigger-gated; #7 shipped — Phase 2 effectively complete pending those triggers.
