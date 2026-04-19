# Session Prompts — Stryda Hardening

Copy the block for your session into a fresh Claude Code window. Each prompt is self-contained.

Before you run any of these, make sure `.claude/STRYDA_HARDENING.md` exists on `main` and has been pulled into every worktree — it's the source of truth for every session.

---

## Session 1 — Token & Auth

```
You are one of 6 parallel sessions hardening Stryda. Read .claude/STRYDA_HARDENING.md end-to-end before touching anything — it is the authoritative plan and file-ownership map.

You own SESSION 1 (Token & Auth). Tracks: 1 (Token Security) + 11 (Per-User Tool Grants).

Setup:
1. git worktree add ../stryda-s1 -b session-1/token-auth
2. cd ../stryda-s1
3. Open .claude/STRYDA_HARDENING.md and update §3 S1 status to "IN PROGRESS (session 1, <your id>, <utc date>)".

Scope (from §3 S1):
- New table MCPClientToken (argon2id hash, prefix index, rotation, revocation, expiry).
- New table UserToolGrant (allow / require_approval / deny per tool per user).
- Rewrite backend/mcp_server.py:_resolve_bearer to use prefix lookup + argon2 verify. Delete the plaintext webhook_secret match.
- MCP client endpoints: show token once on create, never return plaintext after. Add rotate + revoke endpoints with a 5-minute overlap window on rotation.
- tools/list: hide "deny" tools, flag "require_approval" ones. tools/call: re-check grant server-side.
- Tests in backend/tests/test_mcp_token_security.py and backend/tests/test_tool_grants.py covering: issue+verify, rotate, revoke, wrong-hash reject, deleted-token reuse, grant deny, grant require_approval forces escalation.
- Frontend: update the onboarding / connections page that shows the MCP token so the plaintext only appears at create time.

Files you own: backend/mcp_server.py (auth path only), backend/routes_mcp_clients.py, new backend/mcp_auth.py, new backend/tool_grants.py, the two test files above, src/pages/ConnectionsPage.tsx (or whichever page shows the token).

Files you MUST NOT touch: backend/mcp/pipeline.py, backend/mcp/policy.py, existing tables in backend/models.py. Append new tables at the end of models.py inside a "# ── [SESSION-1] ──" marker block (see §5 of the coordination doc).

Follow CLAUDE.md guardrails without shortcuts:
- Grep the frontend for every backend route you rename. Paths AND methods must match exactly.
- After the backend changes, boot the server and curl each new endpoint in the empty-state case (no rows). Paste responses into your PR description.
- For argon2id parameters, pick sane defaults (time_cost=2, memory_cost=19456, parallelism=1) and document the choice in §8 Q5 of the coordination doc.

Definition of Done is §7 of the coordination doc — all boxes must be checked before you flip status to READY FOR REVIEW. The coordinator merges; you do not merge to main yourself.

Work in small commits on session-1/token-auth. When blocked on something cross-cutting (e.g. §8 open questions), update the doc instead of guessing.
```

---

## Session 2 — Ledger & Audit Durability

```
You are one of 6 parallel sessions hardening Stryda. Read .claude/STRYDA_HARDENING.md end-to-end before touching anything — it is the authoritative plan and file-ownership map.

You own SESSION 2 (Ledger & Audit Durability). Tracks: 2 (hash-chained ledger) + 7 (audit durability isolation).

Setup:
1. git worktree add ../stryda-s2 -b session-2/ledger-audit
2. cd ../stryda-s2
3. Open .claude/STRYDA_HARDENING.md and update §3 S2 status to "IN PROGRESS (session 2, <your id>, <utc date>)".

Scope (from §3 S2):
- Add previous_hash column to AccountabilityLedger. Canonical hash over sorted-key JSON of (id, user_id, agent_id, run_id, action_type, action_detail, authorization_result, created_at_iso, previous_hash). Per-user chains starting from a genesis hash of "0" * 64.
- Back-fill existing rows at migration time: walk each user's rows in (created_at, id) order and recompute. Document the back-fill rule in the migration code.
- Insert path uses BEGIN IMMEDIATE to serialize within a user so previous_hash lookups don't race.
- Verify utility in backend/ledger_verify.py: walks a user's chain, returns {ok, first_bad_row_id, reason}. Expose at GET /api/ledger/verify (current user) and GET /api/admin/ledger/verify?user_id=… (admin only).
- Audit isolation in backend/mcp/audit.py: write using a dedicated AsyncSession, not the request's session. On commit failure, append to a bounded retry queue at backend/data/audit_retry.jsonl. Never propagate audit failure to the caller.
- Reconciliation script at backend/scripts/reconcile_audit.py — idempotent on row id, replays the retry queue.
- Frontend: add a "Verify chain" button on src/pages/AuditPage.tsx that calls the verify endpoint and renders the result.
- Tests in backend/tests/test_ledger_hashchain.py and backend/tests/test_audit_durability.py.

Files you own: backend/mcp/audit.py, backend/audit_helpers.py, backend/routes_audit.py, backend/routes_ledger.py, new backend/ledger_verify.py, new backend/scripts/reconcile_audit.py, the two test files, src/pages/AuditPage.tsx.

Files you MUST NOT touch: auth path, pipeline dispatch, budget service. The AccountabilityLedger class itself you DO own (adding the previous_hash column) but use the marker-block convention if you add new tables.

CLAUDE.md guardrails — follow them:
- After migration, boot the server and curl GET /api/ledger/verify for a user with 0 rows. It MUST return {ok: true}, not crash. This is the empty-state check §2 of CLAUDE.md calls out.
- Grep the frontend for every route you touch to make sure paths + methods match.
- Write a test that flips an integrity_hash in the DB and confirms verify returns ok=false with the right row id.
- Write a test that simulates a rollback on the request session and confirms the audit row still persists (via dedicated session or retry queue).

Definition of Done is §7 of the coordination doc. Coordinator merges; you don't.

Do not touch files owned by other sessions. Use marker blocks in shared files (§5). Small commits on session-2/ledger-audit.
```

---

## Session 3 — Idempotency & Escalation Replay

```
You are one of 6 parallel sessions hardening Stryda. Read .claude/STRYDA_HARDENING.md end-to-end before touching anything — it is the authoritative plan and file-ownership map.

You own SESSION 3 (Idempotency & Escalation Replay). Tracks: 3 + 4. These two MUST ship together — escalation replay depends on idempotency keys to be safe.

Setup:
1. git worktree add ../stryda-s3 -b session-3/idempotency-escalation
2. cd ../stryda-s3
3. Open .claude/STRYDA_HARDENING.md and update §3 S3 status to "IN PROGRESS (session 3, <your id>, <utc date>)".

Scope (from §3 S3):
- New table IdempotentExecution (id, user_id, client_id, idempotency_key, tool_name, args_hash, status [running|succeeded|failed|pending_approval], result_json, escalation_id nullable, timestamps; unique on (user_id, idempotency_key)).
- Pipeline contract in backend/mcp/pipeline.py: non-idempotent tools (side_effects != "readonly") require ctx.idempotency_key. Missing key → 400 with a clear message.
- Replay semantics:
  * same key + same args_hash + succeeded → return stored result with "replayed": true
  * same key + same args_hash + running → 409
  * same key + different args_hash → 409 "idempotency_key_conflict"
- Escalation flow: when pipeline escalates, create IdempotentExecution(status=pending_approval) BEFORE creating the Escalation row. Store the full original call spec on Escalation.execution_state: {tool_name, args, ctx_minus_secrets, idempotency_key}.
- Approval resume in backend/routes_approvals.py: reload spec from execution_state, re-enter pipeline.run with an internal marker ctx.resuming_from_escalation=escalation.id. The marker is trusted ONLY when set by the approval route (never client-settable — enforce this in pipeline).
- policy.py: when the marker is present and matches a valid approved escalation, auto-approve once. After execution, transition IdempotentExecution.status and Escalation.status atomically.
- Concurrency: approving the same escalation twice or retrying the same idempotency key during approval must resolve to a single execution. Wrap the pending_approval → running transition in BEGIN IMMEDIATE.
- Tests: extend backend/tests/test_approval_idempotence.py; add backend/tests/test_idempotent_execution.py and backend/tests/test_escalation_replay.py. Cover: duplicate refund returns first result, concurrent approvals produce one execution, args mismatch returns 409, missing key on write tool returns 400.
- Frontend: src/pages/ApprovalsPage.tsx — make sure the approve button is idempotent on the client side too (disable after first click, show the replay state).

Files you own: backend/mcp/pipeline.py, backend/mcp/policy.py, backend/routes_approvals.py, backend/routes_escalations.py, new backend/idempotency.py, the three test files, src/pages/ApprovalsPage.tsx.

Files you MUST NOT touch: audit internals (S2), token auth (S1), budgets (S5), callback hardening (S4).

Coordination hazards:
- S4 also edits backend/mcp/pipeline.py (validator + redaction). §5 of the coordination doc says coordinate via handshake. When you start, leave a comment in §9 (Change log) of the doc that you're holding pipeline.py. Merge order (§6) lands S4 before you anyway.
- Answer §8 Q3 (does approve currently go through pipeline.run or call adapters directly?) and Q4 (canonical write-tool list) in the doc as you discover.

CLAUDE.md guardrails:
- Empty-state curl check on the new idempotency endpoints and on approve-replay.
- Read server logs on any 500 — don't patch blindly.
- Write the race-condition test with asyncio.gather, not sleeps.

Definition of Done is §7. Coordinator merges; you don't. Small commits on session-3/idempotency-escalation.
```

---

## Session 4 — Callbacks, Schema Validation, Redaction

```
You are one of 6 parallel sessions hardening Stryda. Read .claude/STRYDA_HARDENING.md end-to-end before touching anything — it is the authoritative plan and file-ownership map.

You own SESSION 4 (Callbacks + Schema Validation + Redaction). Tracks: 5 + 8 + 9.

Setup:
1. git worktree add ../stryda-s4 -b session-4/callbacks-validation-redaction
2. cd ../stryda-s4
3. Open .claude/STRYDA_HARDENING.md and update §3 S4 status to "IN PROGRESS (session 4, <your id>, <utc date>)".

Scope (from §3 S4):

Schema validation:
- Replace backend/mcp/pipeline.py:_basic_validate with jsonschema.Draft202012Validator.
- Enforce additionalProperties: false on every registered tool schema.
- Startup check that boot fails if any registered tool schema is missing additionalProperties: false.
- Middleware: reject request bodies > 256 KB before parsing, reject JSON depth > 16.
- Annotate every tool schema in backend/mcp/tools/*.py with the constraint and with x-sensitive: true on sensitive fields.

Callback hardening:
- New table RegisteredCallback (id, user_id, url, secret_hash, secret_prefix, created_at, revoked_at, last_rotated_at). Arbitrary URLs no longer accepted.
- URL validation on registration AND before every send:
  * HTTPS only
  * reject 127.0.0.0/8, 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 169.254.0.0/16, ::1, fc00::/7, fe80::/10
  * reject localhost and any hostname whose DNS resolves to a private IP
  * re-resolve DNS at send time — a registration-time DNS answer is not trusted later (DNS rebinding defense)
- HMAC signing headers: X-Stryda-Timestamp, X-Stryda-Signature: t=<unix>,v1=<hex-hmac-sha256>. HMAC over f"{timestamp}.{body}". Reject skew > 5 min on receiver side (document the receiver contract).
- POST /api/callbacks/{id}/rotate issues new secret once; old accepted for 10-minute overlap.
- All outgoing callback sends go through new backend/callback_client.py.

Redaction:
- New backend/redaction.py. Walks payloads using the tool schema. Fields marked x-sensitive: true → "[REDACTED:<kind>]". Fallback regex pack for email, phone, SSN, api-key-looking strings.
- Recursive on nested objects and arrays.
- Applied at the audit/ledger boundary only. Adapter still gets raw args. Document this in a one-line comment in pipeline.py where redaction is applied.

Tests:
- backend/tests/test_callback_ssrf.py — SSRF URL list from harness (S6) if already merged, otherwise inline.
- backend/tests/test_schema_validation.py — additionalProperties rejection, oversized payload, malformed JSON, depth limit.
- backend/tests/test_redaction.py — nested PII, credential patterns, schema-driven vs fallback regex.

Files you own: backend/routes_webhook_governance.py, backend/routes_webhooks.py (outgoing callback parts only), backend/routes_platform_connectors.py (callback registration parts only), backend/validation_helpers.py, backend/mcp/pipeline.py (ONLY _basic_validate replacement + redaction hook — coordinate with S3 via §5/§9), backend/mcp/tools/*.py (schema annotations), new backend/callback_client.py, new backend/redaction.py, the three test files.

Files you MUST NOT touch: token auth (S1), ledger hashing (S2), idempotency flow in pipeline.py (S3), budget service (S5). If your pipeline.py edit collides with S3, rebase onto their branch — merge order (§6) lands you first but be ready to coordinate.

CLAUDE.md guardrails:
- Curl each validation boundary: {"foo": 1} on a locked-down tool → 400; a 300 KB body → 413 or 400 (clear message, not 500).
- SSRF curl: POST /api/callbacks with url="http://169.254.169.254/latest" → 400.
- Ledger spot-check: run a refund with a fake PAN, then SELECT from accountability_ledger — the PAN must be "[REDACTED:pan]".

Definition of Done is §7. Coordinator merges; you don't.

Leave a note in §9 (Change log) whenever you touch pipeline.py so S3 knows.
```

---

## Session 5 — Budgets & Rate Limit

```
You are one of 6 parallel sessions hardening Stryda. Read .claude/STRYDA_HARDENING.md end-to-end before touching anything — it is the authoritative plan and file-ownership map.

You own SESSION 5 (Budgets + Rate Limit). Tracks: 6 + 10.

Setup:
1. git worktree add ../stryda-s5 -b session-5/budgets-ratelimit
2. cd ../stryda-s5
3. Open .claude/STRYDA_HARDENING.md and update §3 S5 status to "IN PROGRESS (session 5, <your id>, <utc date>)".

First action: answer §8 Q1 (is Redis actually reachable in prod?) in the coordination doc. Your design depends on it.

Scope (from §3 S5):

Budgets (reservation-based):
- New table BudgetReservation (id, user_id, budget_id, amount_usd, status [held|settled|released|expired], idempotency_key nullable, created_at, expires_at default +60s, settled_amount_usd nullable, settled_at nullable).
- Flow:
  1. Before adapter call: reserve(budget_id, estimated_cost, idempotency_key). Wrap in BEGIN IMMEDIATE; compute SUM(held where status=held and not expired) + SUM(settled in period). If estimated pushes it over cap, fail fast. Return reservation id.
  2. On adapter success: settle(reservation_id, actual_cost).
  3. On adapter failure or request timeout: release(reservation_id).
  4. Sweeper expires stale held rows on read — no background job required.
- Rewrite backend/budget_service.py check_* helpers as thin wrappers over a consistent snapshot of reservations + settled spend.
- Idempotency interplay: if the call is a replay (S3 IdempotentExecution.status=succeeded), skip reservation entirely — it was already settled. Coordinate with S3 on the exact hook point.

Rate limit:
- backend/rate_limit.py: buckets keyed by (client_id, user_id). Global bucket remains as a separate circuit breaker, not the same bucket.
- Redis-backed if redis_service.available(); otherwise in-process fallback with documented single-process limitation.
- Concurrency caps: max_in_flight_per_client default 8, max_in_flight_per_user default 16. Redis INCR/DECR or in-process asyncio.Semaphore fallback. Exceeded → 429 with Retry-After header.

Tests:
- backend/tests/test_budget_reservations.py — concurrent reservations against a cap, timeout release, settle with actual cost different from estimate.
- backend/tests/test_rate_limit_tenant.py — per-client buckets don't starve each other, global circuit breaker trips independently, concurrency caps enforce.
- Extend backend/tests/test_budget_service.py with the new reservation-aware expectations.

Frontend: src/pages/CostControlPage.tsx — surface reservations (held vs settled) if not already shown.

Files you own: backend/budget_service.py, backend/rate_limit.py, backend/redis_service.py (extend only), backend/routes_budget.py, the test files, src/pages/CostControlPage.tsx.

Files you MUST NOT touch: auth (S1), ledger hashing (S2), pipeline dispatch (S3/S4), callback client (S4).

CLAUDE.md guardrails:
- The concurrency test is the one that matters most. Write it with asyncio.gather launching N concurrent requests against a tight cap and assert exactly floor(cap / cost) succeed.
- Empty-state: GET /api/budget on a user with zero budgets configured must not 500. Curl it.

Definition of Done is §7. Coordinator merges; you don't.

Per §6, you merge last — you depend on S3 being in. If you finish before S3 merges, leave status READY FOR REVIEW and rebase onto main whenever S3 lands.
```

---

## Session 6 — Test Harness & Observability Scaffolding

```
You are one of 6 parallel sessions hardening Stryda. Read .claude/STRYDA_HARDENING.md end-to-end before touching anything — it is the authoritative plan and file-ownership map.

You own SESSION 6 (Test Harness + Observability Scaffolding). This session is dependency-free and merges FIRST so the other sessions can use your fixtures.

Setup:
1. git worktree add ../stryda-s6 -b session-6/test-harness-obs-scaffold
2. cd ../stryda-s6
3. Open .claude/STRYDA_HARDENING.md and update §3 S6 status to "IN PROGRESS (session 6, <your id>, <utc date>)".

Scope (from §3 S6):

Test harness — new directory backend/tests/harness/:
- fixtures.py: async factories for make_user, make_mcp_client_with_token (returns (client, plaintext_token) tuple — even if the token model doesn't exist yet, stub it so S1 can drop in the real implementation), make_tool_grant (stub similarly), fake_adapter, failing_adapter (raises after N calls), slow_adapter (configurable sleep).
- adversarial.py: SSRF URL list (localhost, 169.254.169.254, 10.0.0.1, fc00::1, file://, DNS-rebind shape), oversized payload generator, malformed JSON-RPC batch generator, token-reuse helper, race helper wrapping asyncio.gather on a given coroutine factory.
- load.py: httpx.AsyncClient-based sustained-load driver. Args: --rps, --duration, --target. Records p50/p95/p99 and error rate to backend/tests/.loadreport.json. Runnable as python -m backend.tests.harness.load.
- failure_injection.py: async context managers db_down(), redis_down(), adapter_timeout(seconds). Patch via monkeypatch on the relevant singletons.

Observability data model — new directory backend/observability/:
- models.py — AgentTrace and ReasoningSpan as described in §3 S6 of the coordination doc. Place the classes in models.py and re-export for the main models module via append-to-end-of-backend/models.py inside a "# ── [SESSION-6] ──" marker block (see §5).
- capture.py: async no-op functions matching the signatures capture points will eventually call — capture_pre_validate(ctx, tool_name, args), capture_post_policy(ctx, decision), capture_pre_adapter(ctx, redacted_args), capture_post_execute(ctx, result, latency_ms), capture_post_audit(ctx, ledger_entry_id, audit_log_id). They do nothing yet. Safe to merge without changing pipeline behavior.
- __init__.py exposes the public API.

Tests:
- backend/tests/test_observability_models.py — model CRUD, retention filter, redaction_status transitions.
- backend/tests/test_phase2_smoke.py — write the skeleton only; it will fill in after S1–S5 merge. Mark with @pytest.mark.skip(reason="Phase 2 — unblocks after other sessions merge").
- Extend backend/tests/conftest.py with harness fixtures so other sessions can import them.

Frontend: src/pages/RunExplorerPage.tsx — add a "Trace" tab placeholder (no data wired yet).

Files you own: backend/tests/conftest.py (extend), backend/tests/harness/ (new), backend/tests/test_phase2_smoke.py (new), backend/tests/test_observability_models.py (new), backend/observability/ (new), src/pages/RunExplorerPage.tsx (Trace tab placeholder only).

Files you MUST NOT touch: any of S1–S5's owned files. You're building scaffolding; capture points get wired into pipeline.py in Phase 3 by a follow-up session, not you.

Acceptance (per §3 S6):
- pytest backend/tests/harness -x green on an empty DB.
- python -m backend.tests.harness.load --rps 50 --duration 10 runs against a local server and produces a report.
- Observability tables created by init_db; pipeline behavior unchanged (verify with the existing test suite still green).

CLAUDE.md guardrails:
- Boot the server after migrations and confirm no errors. The new tables must be created on a fresh DB without manual steps.
- Your fixtures should stub, not import, anything from S1 that doesn't exist yet. Leave TODO(s1) comments at the integration points so S1 can wire them in after they merge.

Definition of Done is §7. You merge FIRST (§6). Keep the PR small and boring — your job is to give every other session a solid floor to build on.
```

---

## Tips for whoever runs these

- Open all 6 sessions at once. Each one points at its own worktree so they don't collide on files.
- Have the coordinator (probably you) keep a 7th window open just to mediate — read §8 answers, resolve shared-file conflicts, merge in the order of §6.
- If a session tries to claim a track that's already `IN PROGRESS`, tell it to pick a different track or wait — the doc is the source of truth.
- Don't let any session skip the empty-state curl check or the frontend-route-sync check. That's where 500s come from in this repo.
