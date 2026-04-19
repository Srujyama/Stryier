# Stryda Hardening — Parallel Session Coordination

**Authoritative plan for production-hardening Stryda across 6 concurrent Claude Code sessions.**

This doc is the single source of truth. Every session reads it before starting and updates it when status changes. Do not delete history; strike-through or append.

---

## 0. Ground rules every session must follow

1. **Read the "Files you own" and "Files you must NOT touch" sections for your session before editing.** File boundaries are how we prevent merge hell.
2. **Claim a task before you start.** Change the status in §3 from `AVAILABLE` → `IN PROGRESS (session N, <short id>, <UTC date>)`. If it's already claimed by another session, pick a different one.
3. **Use a git worktree per session.** `git worktree add ../stryda-session-N -b session-N/<track-slug>`. Do not work on `main` directly.
4. **Follow `CLAUDE.md` guardrails.** Specifically: frontend↔backend route sync, empty-state curl check, read server logs before guessing 500s, never claim UI work done from type checks alone.
5. **Write tests in the track's test file only** (listed per task). Don't edit other tracks' tests.
6. **Shared-file edits go through §5 "Shared-file coordination".** If your change needs to touch `models.py`, `main.py`, `src/api/types.ts`, or `src/api/client.ts`, follow the append-only protocol there.
7. **Commit small and often on your branch.** One logical change per commit. Push to the session branch so other sessions can see progress.
8. **When done, update §3 to `READY FOR REVIEW`** and list the branch name + commit range. Do **not** merge to main yourself — the coordinator does final merges in the order specified in §6.
9. **Never skip phases.** Phase 2 testing happens before Phase 3 observability, per the original spec.

---

## 1. Ground truth about the current code (verified 2026-04-18)

Keep this section updated as sessions verify more. These are the facts the plan is built on.

- **DB:** SQLite (`stryda.db`, WAL mode). All migrations are hand-written in `backend/database.py` init paths. Assume SQLite for now; design schemas so Postgres migration is mechanical.
- **Redis:** `backend/redis_service.py` exists — verify whether it's actually connected in prod before relying on it. Sessions working on rate limiting / budget reservations must confirm and note findings here.
- **MCP bearer token today:** `PlatformConnection.webhook_secret` is used as the plaintext bearer, matched by equality in `backend/mcp_server.py:_resolve_bearer` (lines 83–118). There is **no** `MCPClient` or `MCPClientToken` table yet.
- **Ledger:** `AccountabilityLedger` (models.py:1523) has `integrity_hash` but **no `previous_hash`** — hash chain is not real yet.
- **Pipeline validator:** `backend/mcp/pipeline.py:_basic_validate` at line 66 is a hand-rolled basic validator, not a JSON Schema validator. No `additionalProperties: false` enforcement.
- **Escalation resume:** `Escalation.execution_state` (JSON) exists (models.py:1611) but the approval-replay path needs verification — does it re-enter `pipeline.run` or call the adapter directly? Track 4 session must confirm.
- **Callback URLs:** search `routes_webhooks.py` / `routes_webhook_governance.py` / `routes_platform_connectors.py` for arbitrary URL storage. Assume SSRF risk until proven otherwise.
- **Budget checks:** `backend/budget_service.py` is the central check; read-then-execute pattern suspected. Track 6 verifies.
- **Rate limit:** `backend/rate_limit.py` exists. Likely a global token bucket — Track 10 verifies and per-tenant-izes.

If a session discovers any of these are wrong, fix **this section first**, then adjust the relevant track.

---

## 2. The 11 hardening tracks, grouped into 6 sessions

Grouping rule: combine tracks that naturally touch the same files or depend on the same migration; keep independent tracks in their own session. Each session gets roughly one logical subsystem plus its tests.

| Session | Tracks | Why grouped |
|---|---|---|
| **S1 — Token & Auth** | 1 (Token Security) + 11 (Per-User Tool Grants) | Both live in auth/MCP-resolve path + a new table; grants piggyback on the same auth flow. |
| **S2 — Ledger & Audit Durability** | 2 (Hash-chained ledger) + 7 (Audit durability isolation) | Both rewrite how we persist accountability/audit rows; same files, same tests. |
| **S3 — Idempotency & Escalation Replay** | 3 (Idempotency) + 4 (Escalation replay) | Escalation replay **requires** idempotency keys; must be built together or the contract is broken. |
| **S4 — Callbacks & Schema Validation & Redaction** | 5 (Callback hardening) + 8 (Input validation) + 9 (Redaction) | All three are "hardening what comes in and goes out of the pipeline"; touch the same schema registry. |
| **S5 — Budgets & Rate Limit** | 6 (Budget reservations) + 10 (Rate limiting) | Both are concurrency-safe enforcement primitives; both need Redis or equivalent; shared infrastructure work. |
| **S6 — Test harness & observability scaffolding** | Phase 2 cross-cutting test harness + Phase 3 AgentTrace/ReasoningSpan **scaffolding only** (no capture points yet) | Can start in parallel because the harness and data models are independent of the other sessions' implementations. Integration/adversarial/load test *content* depends on S1–S5 and is written in each session's own test file. |

Final merge/sequence rules: §6.

---

## 3. Task board

Status values: `AVAILABLE` · `IN PROGRESS (session, id, utc-date)` · `BLOCKED (on: X)` · `READY FOR REVIEW (branch, commits)` · `MERGED`

### S1 — Token & Auth  — status: `MERGED (session-1/token-auth, 467d051..cca7305)`

**Branch:** `session-1/token-auth`
**Owns (edit freely):**
- `backend/mcp_server.py` (auth path only — NOT tool dispatch)
- `backend/routes_mcp_clients.py`
- `backend/tests/test_mcp_token_security.py` (new)
- `backend/tests/test_tool_grants.py` (new)
- new file `backend/mcp_auth.py` (hash verify helpers)
- new file `backend/tool_grants.py`
- `src/pages/ConnectionsPage.tsx` or the onboarding page that shows the token

**Must NOT touch:** `backend/mcp/pipeline.py` (S3/S4), `backend/mcp/policy.py` (S3), `backend/models.py` beyond the new tables below (shared — see §5).

**Deliverables:**
- New table `MCPClientToken` (cols: `id`, `user_id`, `client_id` FK to PlatformConnection, `token_hash` argon2id, `token_prefix` 12-char indexed, `created_at`, `last_used_at`, `revoked_at`, `expires_at`, `rotated_from` nullable FK self-ref, `label`).
- New table `UserToolGrant` (cols: `id`, `user_id`, `tool_name`, `mode` enum(`allow`/`require_approval`/`deny`), `granted_at`, `granted_by`).
- Migration logic in `database.py` init path (follow the existing `init_db` pattern — no Alembic in this repo).
- `_resolve_bearer` switched to prefix-indexed lookup + argon2 verify. Plaintext match removed.
- `/config` endpoint for MCP clients: never returns full plaintext secret. Token shown once at create, response includes `{ "token": "...", "token_prefix": "..." }`, subsequent GETs only return prefix + metadata.
- Rotation: `POST /api/mcp-clients/{id}/rotate` issues new token, records `rotated_from`, old token keeps working for a 5-minute overlap then `revoked_at` is set.
- Revocation: `DELETE /api/mcp-clients/{id}/tokens/{token_id}`.
- `tools/list` and `tools/call` consult `UserToolGrant`:
  - `list` hides tools in `deny` mode and marks `require_approval` ones.
  - `call` re-checks grant server-side (defense in depth — policy.py also gates, but this is the first line).
- Tests: token issue + verify + rotate + revoke happy paths, wrong-hash reject, deleted-token reuse reject, grant `deny` blocks `tools/call`, grant `require_approval` forces escalation path.

**Acceptance:**
- `curl` against old plaintext secret returns 401.
- DB leak scenario: export `mcp_client_tokens` table, confirm no plaintext recoverable.
- `tools/list` for a user with one tool set to `deny` does not include it.
- All existing tests still pass.

---

### S2 — Ledger & Audit Durability — status: `MERGED (session-2/ledger-audit, 9b978b7..c7ce81b)`

**Branch:** `session-2/ledger-audit`
**Owns:**
- `backend/mcp/audit.py`
- `backend/audit_helpers.py`
- `backend/routes_audit.py` (read endpoints + new verify endpoint)
- `backend/routes_ledger.py`
- `backend/tests/test_ledger_hashchain.py` (new)
- `backend/tests/test_audit_durability.py` (new)
- new file `backend/ledger_verify.py`
- `src/pages/AuditPage.tsx` — add "Verify chain" affordance

**Must NOT touch:** auth path, pipeline dispatch, budget service.

**Deliverables:**
- Add column `previous_hash` (String 64) to `AccountabilityLedger`. Back-fill existing rows by recomputing the chain at migration time (document the back-fill rule: chain starts at genesis `"0" * 64` per user).
- Canonical hashing: sort JSON keys, UTF-8, SHA-256 over `(id, user_id, agent_id, run_id, action_type, action_detail_canonical, authorization_result, created_at_iso, previous_hash)`.
- Per-user chains (avoids a global write hot spot). `previous_hash` looked up via `SELECT integrity_hash FROM accountability_ledger WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 1` — wrap the insert + lookup in a `BEGIN IMMEDIATE` SQLite txn to serialize within the user.
- Verify utility: walks a user's chain, returns `{ ok, first_bad_row_id, reason }`. Exposed at `GET /api/ledger/verify` (current user) and `GET /api/admin/ledger/verify?user_id=…` (admin).
- Audit isolation: `mcp.audit.write` opens its own `AsyncSession` (not the request's); on commit failure, enqueue to a simple in-process bounded retry queue (file-backed fallback at `backend/data/audit_retry.jsonl`). Never propagate audit failure to the caller.
- Reconciliation job: `backend/scripts/reconcile_audit.py` replays `audit_retry.jsonl` into the DB; safe to run repeatedly (idempotent on row id).

**Acceptance:**
- Delete or mutate any row in `accountability_ledger` → verify endpoint returns `ok: false` with the row id.
- Kill the main request transaction mid-call (test with a simulated rollback) → audit row still exists or is in the retry queue.
- Empty-state curl: `GET /api/ledger/verify` for a user with 0 rows returns `{ ok: true }` (no crash).

---

### S3 — Idempotency & Escalation Replay — status: `MERGED (session-3/idempotency-escalation, 8a517fc)`

**Branch:** `session-3/idempotency-escalation`
**Owns:**
- `backend/mcp/pipeline.py`
- `backend/mcp/policy.py`
- `backend/routes_approvals.py`
- `backend/routes_escalations.py`
- `backend/tests/test_approval_idempotence.py` (extend — existing file)
- `backend/tests/test_idempotent_execution.py` (new)
- `backend/tests/test_escalation_replay.py` (new)
- new file `backend/idempotency.py`
- `src/pages/ApprovalsPage.tsx`

**Must NOT touch:** audit internals (S2), token auth (S1), budgets (S5), callback hardening (S4).

**Deliverables:**
- New table `IdempotentExecution` (cols: `id`, `user_id`, `client_id`, `idempotency_key`, `tool_name`, `args_hash`, `status` enum(`running`/`succeeded`/`failed`/`pending_approval`), `result_json`, `escalation_id` nullable, `created_at`, `completed_at`, unique `(user_id, idempotency_key)`).
- Pipeline contract: non-idempotent tools (mark via `tool.side_effects != "readonly"` in tool definitions) require `ctx.idempotency_key`. Missing key → 400 with clear error.
- Replay behavior:
  - same key + same `args_hash` + status `succeeded` → return stored `result_json` with `"replayed": true`.
  - same key + same `args_hash` + status `running` → 409 conflict.
  - same key + different `args_hash` → 409 with reason `"idempotency_key_conflict"`.
- Escalation flow: when pipeline escalates, create `IdempotentExecution(status=pending_approval, escalation_id=…)` **before** creating the `Escalation` row. Store full original call spec on the escalation in `execution_state` (tool_name, args, ctx minus secrets, idempotency_key).
- Approval resume (`routes_approvals.py` approve handler): reload spec from `execution_state`, re-enter `pipeline.run` with a marker `ctx.resuming_from_escalation=escalation.id` so pipeline skips re-escalating. The marker is trusted only when set by the approval route (not client-settable).
- Policy.py: recognize the marker and auto-approve once per escalation. After execution, update `IdempotentExecution.status` and the `Escalation.status`.
- Concurrency: approving the same escalation twice or retrying the same idempotency_key during approval → resolves to a single execution. Use `BEGIN IMMEDIATE` around the state transition `pending_approval → running`.

**Acceptance:**
- Kick off the same `payments.refund` twice with the same idempotency key → second call returns the first result, no duplicate refund.
- Approve the same escalation twice in quick succession → one execution, one ledger row.
- Change args between calls with same key → 409.
- Missing idempotency key on a write tool → 400 explaining the requirement.

---

### S4 — Callbacks, Schema Validation, Redaction — status: `MERGED (session-4/callbacks-validation-redaction, 90e2864..9f586df)`

**Branch:** `session-4/callbacks-validation-redaction`
**Owns:**
- `backend/routes_webhook_governance.py`
- `backend/routes_webhooks.py` (outgoing callback parts only)
- `backend/routes_platform_connectors.py` (callback registration)
- `backend/validation_helpers.py`
- `backend/mcp/pipeline.py` — **ONLY** the `_basic_validate` replacement and the redaction hook. Coordinate with S3 via §5 if the pipeline signature changes.
- `backend/mcp/tools/*.py` — schema annotations (`additionalProperties: false`, `x-sensitive: true` field markers)
- `backend/tests/test_callback_ssrf.py` (new)
- `backend/tests/test_schema_validation.py` (new)
- `backend/tests/test_redaction.py` (new)
- new file `backend/callback_client.py`
- new file `backend/redaction.py`

**Must NOT touch:** token auth (S1), ledger hashing (S2), idempotency (S3), budget service (S5).

**Deliverables:**
- Replace `_basic_validate` with `jsonschema.Draft202012Validator`. Enforce `additionalProperties: false` on every registered tool schema. Add a startup check that fails boot if any registered tool schema is missing it.
- Size limits: reject request bodies > 256 KB before parsing (FastAPI middleware or per-route `Body(max_length=…)`). Reject JSON with depth > 16.
- New table `RegisteredCallback` (cols: `id`, `user_id`, `url`, `secret_hash`, `secret_prefix`, `created_at`, `revoked_at`, `last_rotated_at`). Arbitrary URLs are no longer accepted; only callbacks registered here fire.
- URL validation (runs on registration AND before every send):
  - must be HTTPS;
  - reject hostnames resolving to 127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16, ::1, fc00::/7, fe80::/10;
  - reject `localhost` + any hostname whose DNS returns a private IP;
  - resolve DNS at send time (not just registration) and re-validate.
- Signing: `X-Stryda-Timestamp`, `X-Stryda-Signature: t=<unix>,v1=<hex-hmac-sha256>`. HMAC over `f"{timestamp}.{body}"`. Receivers reject if timestamp skew > 5 min.
- Secret rotation: `POST /api/callbacks/{id}/rotate` — new secret returned once, old secret accepted for 10-minute overlap.
- Redaction module: walks payloads using the tool schema; fields marked `x-sensitive: true` (or matching the fallback regex pack for email/phone/SSN/API-key-looking strings) are replaced with `"[REDACTED:<kind>]"` before ledger write and before reasoning payload capture. Recursive for nested objects/arrays.
- Raw execution payloads go through adapter without redaction; redaction is applied at the **audit/ledger boundary**, not in the adapter call.

**Acceptance:**
- Register `http://localhost:5000/x` → 400. Register `https://169.254.169.254/latest` → 400 (AWS metadata). Register `https://example.com/hook` → 200.
- Send signed callback to a test receiver, verify HMAC, tamper the body, verify rejection.
- Schema with extra property `{ "foo": 1 }` on a locked-down tool → 400.
- Ledger row for a refund shows `"card_number": "[REDACTED:pan]"`, not the raw PAN.

---

### S5 — Budgets & Rate Limit — status: `MERGED (session-5/budgets-ratelimit, 6a5cbe6..4d48982)`

**Branch:** `session-5/budgets-ratelimit`
**Owns:**
- `backend/budget_service.py`
- `backend/rate_limit.py`
- `backend/redis_service.py` (extend if needed)
- `backend/routes_budget.py`
- `backend/tests/test_budget_reservations.py` (new)
- `backend/tests/test_rate_limit_tenant.py` (new)
- `backend/tests/test_budget_service.py` (extend — existing)
- `src/pages/CostControlPage.tsx`

**Must NOT touch:** auth, ledger hashing, pipeline dispatch, callback client.

**Deliverables:**
- New table `BudgetReservation` (cols: `id`, `user_id`, `budget_id`, `amount_usd`, `status` enum(`held`/`settled`/`released`/`expired`), `idempotency_key` nullable, `created_at`, `expires_at` (default +60s), `settled_amount_usd` nullable, `settled_at` nullable).
- Reservation flow:
  1. Before adapter call: `reserve(budget_id, estimated_cost, idempotency_key)`. Uses `BEGIN IMMEDIATE`; checks `SUM(held) + SUM(settled-this-period) + estimated <= cap`; fails fast if over. Returns reservation id.
  2. On success: `settle(reservation_id, actual_cost)`.
  3. On failure/timeout: `release(reservation_id)`. A sweeper expires stale `held` rows on read.
- Budget checks everywhere else (`budget_service.py:check_*`) become thin wrappers that consult reservations + settled spend from a consistent snapshot.
- Rate limit: switch to `(client_id, user_id)` buckets. Global bucket remains as a separate circuit breaker. Redis-backed if `redis_service.available()`; otherwise in-process `collections.deque` per key with documented single-process limitation.
- Concurrency caps: `max_in_flight_per_client` (default 8) + `max_in_flight_per_user` (default 16) enforced via Redis `INCR`/`DECR` (or in-process semaphore fallback). Exceeded → 429 with `Retry-After`.
- Idempotency interplay: if a call is a replay (§S3 `IdempotentExecution.status=succeeded`), skip reservation entirely — it was already settled.

**Acceptance:**
- 10 concurrent refunds of $1.20 each against a $10 cap → exactly 8 succeed, 2 rejected with "budget exceeded". No over-spend.
- Reservation timeout: a held reservation from a crashed request is released within 90 s and does not permanently block the budget.
- Two clients under one user: client A hammering does not starve client B beyond per-client bucket.

---

### S6 — Test harness & observability scaffolding — status: `MERGED (session-6/test-harness-obs-scaffold, 34a8b93..f1da53b)`

**Branch:** `session-6/test-harness-obs-scaffold`
**Owns:**
- `backend/tests/conftest.py` (extend — shared fixtures)
- `backend/tests/harness/` (new dir: `adversarial.py`, `load.py`, `failure_injection.py`, `fixtures.py`)
- `backend/tests/test_phase2_smoke.py` (new — cross-cutting smoke that depends on S1–S5 being merged, runs last)
- `backend/observability/` (new dir: `__init__.py`, `models.py` for AgentTrace/ReasoningSpan, `capture.py` stub)
- `backend/tests/test_observability_models.py` (new)
- `src/pages/RunExplorerPage.tsx` — reserve a "Trace" tab (placeholder)

**Must NOT touch:** any of S1–S5's owned files. S6 builds the scaffolding; capture points are wired in by a follow-up after Phase 2 passes.

**Deliverables:**
- Test harness:
  - `fixtures.py`: factories for `make_user`, `make_mcp_client_with_token`, `make_tool_grant`, `fake_adapter`, `failing_adapter`, `slow_adapter`.
  - `adversarial.py`: parametrized helpers — SSRF URL list, oversized payload generator, malformed JSON-RPC batch generator, token-reuse helper, race-condition helper (asyncio.gather on the same idempotency key).
  - `load.py`: simple sustained-load driver using `httpx.AsyncClient` + configurable RPS, records p50/p95/p99 and error rate to `backend/tests/.loadreport.json`.
  - `failure_injection.py`: context managers that patch DB/Redis/adapter to simulate outages — `with db_down(): …`, `with redis_down(): …`, `with adapter_timeout(seconds): …`.
- Observability data model (NOT wired into pipeline yet — Phase 3):
  - `AgentTrace` (cols: `id`, `user_id`, `client_id`, `trace_id` uuid, `parent_trace_id` nullable, `intent_summary` varchar(500), `workflow_step` varchar(100), `retention_until`, `redaction_status` enum(`redacted`/`raw`/`pending`), `created_at`).
  - `ReasoningSpan` (cols: `id`, `trace_id` FK, `stage` enum(`pre_validate`/`post_policy`/`pre_adapter`/`post_execute`/`post_audit`), `tool_name`, `ledger_entry_id` nullable, `audit_log_id` nullable, `reasoning_json`, `latency_ms`, `snapshot_ref` nullable, `created_at`).
  - `capture.py`: async no-op functions matching the signatures capture points will eventually call. Safe to merge without changing pipeline behavior.
- Unit tests for the models (CRUD, retention filter, redaction_status transitions).

**Acceptance:**
- `pytest backend/tests/harness -x` green on an empty DB.
- `python -m backend.tests.harness.load --rps 50 --duration 10` runs against a local server and produces a report.
- Observability tables created; no runtime behavior change to the pipeline.

---

## 4. Phase structure and when each session transitions

- **Phase 1 (now → week 1):** S1–S5 land their hardening. S6 lands the harness + obs scaffolding in parallel.
- **Phase 2 (week 2):** Each session writes its adversarial + failure-injection tests against its own track using S6's harness. S6 writes cross-cutting `test_phase2_smoke.py` that drives a full happy-path + escalation + concurrency run.
- **Phase 3 (week 3, single session):** Wire observability capture points into `pipeline.py` using the stubs from S6. This is one session's work because it touches pipeline.py again — coordinate.
- **Phase 4 (week 3–4):** Combined end-to-end validation. Use S6's load driver for the concurrency flow. Investigation-usefulness test: seed a bad-decision scenario, confirm the trace answers "why did the agent do X?" through ReasoningSpan rows.

Do not start Phase 3 until every Phase 2 suite is green on `main`.

---

## 5. Shared-file coordination protocol

A handful of files are shared across sessions. Protocol:

### `backend/models.py`
Each session appends its new table classes at the **end of the file**, wrapped in a marker comment:
```python
# ── [SESSION-N: <track-name>] ──────────────────────────────────────────
class MCPClientToken(Base):
    ...
# ── [/SESSION-N] ───────────────────────────────────────────────────────
```
No session touches another session's block. Edits to existing tables (e.g., adding `previous_hash` to `AccountabilityLedger`) are owned by exactly one session as listed in §3 — do not add columns to a table owned by another session.

### `backend/main.py`
Router registration only. Each session appends `app.include_router(...)` for its new routes in its own marker block at the bottom of the include section. Do not reorder existing includes.

### `backend/database.py`
Schema initialization. Each session adds its migration step inside `init_db` in a marker block. The coordinator runs migrations in merge order (§6).

### `src/api/types.ts` and `src/api/client.ts`
Append-only. New TypeScript types + new `api.*` methods go at the end of the file in marker blocks. Do not modify existing types (rename = breaking change; handshake with coordinator first).

### `CLAUDE.md`
Read-only for sessions. Only the coordinator updates it.

### Merge-conflict resolution rule
If two sessions hit the same file outside marker blocks, the **later-merged session resolves** by rebasing onto the earlier one's branch. The coordinator arbitrates.

---

## 6. Merge order (coordinator only)

Merge in this order so dependencies are satisfied:

1. **S6** first — test harness + observability scaffolding is dependency-free and gives everyone else fixtures.
2. **S1** — unblocks any other session that needs a real token model in fixtures.
3. **S2** — ledger hash chain before anything that writes heavier to the ledger.
4. **S4** — validation + redaction before S3/S5 increase write volume, so bad data doesn't get immortalized.
5. **S3** — idempotency + escalation replay. Depends on S1 (tokens in fixtures) and S2 (audit isolation).
6. **S5** — budgets + rate limit. Depends on S3 (idempotency interplay).

After each merge: run the full test suite on `main`. If red, revert and fix in a follow-up branch.

---

## 7. Definition of Done (per track)

A track is only `MERGED` when all of the following hold. Self-check before flipping status to `READY FOR REVIEW`:

- [ ] All new tables have migration logic in `database.py` and the app boots on a fresh DB.
- [ ] All new endpoints respond correctly in the empty-state case (`CLAUDE.md` §2). Paste the curl output in the PR description.
- [ ] Frontend callers match backend paths + methods exactly (`CLAUDE.md` §1). List the verified pairs in the PR description.
- [ ] `pytest backend/tests -x` green.
- [ ] `pnpm run typecheck` green (or whatever the project uses — check `package.json`).
- [ ] No plaintext secrets, no arbitrary URLs, no uncontrolled JSON sizes in any new code path.
- [ ] Track-specific acceptance criteria in §3 all met and demonstrated with a curl or test snippet in the PR description.

---

## 8. Open questions for the coordinator

Sessions: if you can answer these from code, edit this section and remove the question. If you can't, leave it for the coordinator.

1. ~~**Is Redis actually reachable in prod?**~~ Answered 2026-04-19 by S5: `backend/redis_service.py` uses Upstash REST (`upstash_redis.Redis`) keyed on env `UPSTASH_REDIS_URL` + `UPSTASH_REDIS_TOKEN`. The client is created lazily on first call, caches the instance, and silently returns `None` if either env var is unset or the import/connect fails. Prod *may* have it configured (caller-dependent); dev/CI never do. **Design consequence for S5:** rate limiter + budget reservations must degrade gracefully to an in-process fallback with a documented single-process limitation, and must never hard-fail when Redis is unavailable.
2. **Is there an Alembic or similar migration framework?** Current read: no — `database.py` does hand-rolled init. Confirm before S2's back-fill.
3. ~~**Does `Escalation.execution_state` currently get replayed through `pipeline.run`?**~~ **ANSWERED (S3, 2026-04-19):** No — the approve handler only flipped status + POSTed a webhook; the adapter was never re-invoked. S3 rewired it to reload the spec from `execution_state` and re-enter `pipeline.run` with a server-set `resuming_from_escalation` marker. Client-supplied markers are scrubbed in `mcp_server._dispatch` before the CallContext is built.
4. ~~**Which tools are classified "non-idempotent / write"?**~~ **ANSWERED (S3, 2026-04-19):** Every registered tool with `ToolDef.side_effects != "readonly"`. Current registry: `payments.create_refund`, `comms.send_slack_message`, `comms.send_email`, `crm.create_contact`, `workflow.zapier_action`, `workflow.n8n_trigger`, `workflow.make_scenario`. The field defaults to `"write"` so omission fails closed.
5. ~~**Argon2id parameters:**~~ **ANSWERED (S1, 2026-04-19):** `time_cost=2`, `memory_cost=19456` KiB (~19 MB), `parallelism=1`. These match the OWASP 2024 recommendation for interactive auth with aggressive memory use. No existing argon2 hasher in the repo — `auth.py` uses SHA-256 for API keys (indexed lookup) and Firebase for user tokens. S1 introduces `argon2-cffi==23.1.0` in `backend/requirements.txt`. The values are locked in a regression test: `test_mcp_token_security.py::test_argon2_parameters_match_agreed_defaults`. If we ever want to tune (e.g. memory_cost=32768 on Postgres-backed deployments), bump the test and document the migration of existing hashes in this question.

---

## 9. Change log

Append one line per session status change. Keep newest at top.

- 2026-04-19 · coordinator · merged S3 (Idempotency & Escalation Replay) → `main`. Conflicts resolved in `backend/models.py` (appended S3 marker block after S5's), `backend/database.py` (S3 block inside sqlite-conditional, after S5), `backend/mcp/pipeline.py` (merged docstring describing both the S4 validator + S3 idempotency-claim flow), and `.claude/STRYDA_HARDENING.md` (Q3/Q4 ANSWERED; merged §9 change log).
- 2026-04-19 · coordinator · merged S5 (Budgets + Rate Limit) → `main`. Conflicts resolved in `backend/database.py` (S5 block inside sqlite-conditional, after S1, before the outside-sqlite S2 back-fill), `backend/models.py` (appended S5 marker block after S4's), and `.claude/STRYDA_HARDENING.md` (merged Q1 answer + change log across branches).
- 2026-04-19 · coordinator · S3 (Idempotency & Escalation Replay) → BLOCKED (no commits as of merge window; S5 merged without the replay hook). Superseded later same day when S3 landed its commits.
- 2026-04-19 · coordinator · merged S4 (Callbacks + Schema Validation + Redaction) → `main`. Conflict resolved in `backend/models.py` (appended S4 marker block after S1's).
- 2026-04-19 · coordinator · merged S2 (Ledger & Audit Durability) → `main`. Conflict resolved in `backend/database.py` (kept S1's in-sqlite migration block *and* S2's post-sqlite hash-chain back-fill).
- 2026-04-19 · coordinator · merged S1 (Token & Auth) → `main`. Conflicts resolved in `backend/models.py` (appended S1 marker block after S6's) and `.claude/STRYDA_HARDENING.md` (reconciled status lines + Q5 answer + change log).
- 2026-04-19 · coordinator · merged S6 (Test Harness & Obs Scaffolding) → `main` first per §6.
- 2026-04-19 · session 6 (claude-s6) · S6 scaffolding ready for review on
  `session-6/test-harness-obs-scaffold` (34a8b93..b847c0e). Acceptance:
  `pytest backend/tests/harness -x` = 36 passed; full suite `pytest
  backend/tests` = 107 passed + 6 phase-2 skips; load driver hit
  500/500 OK at 50 rps × 10s against `/api/health`
  (p50=4.9ms, p95=5.6ms, p99=6.5ms); fresh-DB init creates
  `agent_traces` and `reasoning_spans` alongside the 75 other tables.
- 2026-04-19 · session 6 (claude-s6) · claimed S6, status → `IN PROGRESS`.
- 2026-04-19 · session 5 · S5 → READY FOR REVIEW. BudgetReservation table + reserve/settle/release primitives landed in budget_service.py (with per-user asyncio.Lock serializing the SELECT→INSERT window and SQLite BEGIN IMMEDIATE at the conn layer). Rate limiter split into per-tenant buckets + concurrency caps (Redis-preferred, in-process fallback). UI surfaces held vs settled. 18 new tests pass (9 reservation, 9 rate-limit) plus 3 new budget_service tests; full backend suite green at 83 passed.
- 2026-04-19 · session 5 · claimed S5 (Budgets + Rate Limit); answered §8 Q1 (Redis is best-effort, must degrade to in-process).
- 2026-04-19 · session 4 · claimed S4 (callbacks + validation + redaction); will hold `backend/mcp/pipeline.py` for `_basic_validate` swap + audit-boundary redaction hook (S3, please coordinate).
- 2026-04-19 · session-3 · ⚠️ **latent init_db bug surfaced (not S3's to fix)**: `backend/database.py:init_db` runs every migration step inside a single `async with engine.begin()` block. Any SQL error from one of the backfill statements (e.g. `no such table: budgets` on a truly empty DB) triggers aiosqlite's connection-level rollback even though the Python exception is caught — so `create_all` + all following migrations are rolled back. Reproducible on `main` with a fresh `DATABASE_URL=sqlite:///...`. Production DBs survive because they are long-lived and already have every table. S3 verified this does not block its own work: `create_all` alone against a fresh DB creates `idempotent_executions` correctly (covered by `conftest.py` fixtures), and the in-memory smoke (`python -c` snippet in PR) validates the full claim/replay/conflict paths. Suggest a dedicated session splits `init_db` into per-step transactions so new tables land even when a backfill fails.
- 2026-04-19 · session-3 · §8 Q4 answered: canonical write-tool list is every registered tool with `side_effects != "readonly"`. In the current registry that is `payments.create_refund`, `comms.send_slack_message`, `comms.send_email`, `crm.create_contact`, `workflow.zapier_action`, `workflow.n8n_trigger`, `workflow.make_scenario`. The new `ToolDef.side_effects` field defaults to `"write"` so omission fails closed.
- 2026-04-19 · session-3 · §8 Q3 answered: `routes_escalations.py:approve_escalation` does NOT re-enter `pipeline.run`; it only flips status and optionally POSTs a callback. The adapter is never re-invoked after approval. S3 rewrites this to reload the spec from `execution_state` and drive `pipeline.run` with an internal `resuming_from_escalation` marker.
- 2026-04-19 · session-3 · claimed S3; holding `backend/mcp/pipeline.py` (§5 handshake — S4 is the other pipeline.py editor). Answering §8 Q3/Q4 below.
- 2026-04-19 · session-2 (s2-opus47) · S2 claimed, status IN PROGRESS on branch session-2/ledger-audit.
- 2026-04-19 · session 1 · S1 (Token & Auth) → READY FOR REVIEW. Commits 467d051..15fdce5 on `session-1/token-auth`. Full backend suite green (81 passed, 19 new in S1). `npm run typecheck` green. Empty-state curls captured in `.claude/SESSION1_CURL_OUTPUT.md`. Answered §8 Q5 (argon2 params).
- 2026-04-19 · session 1 · S1 (Token & Auth) claimed → IN PROGRESS on branch `session-1/token-auth`.
- 2026-04-18 · coordinator · doc created, 6 sessions defined, all tracks `AVAILABLE`.
