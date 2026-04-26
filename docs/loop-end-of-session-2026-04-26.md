# Stryda autonomous overnight loop — end-of-session report

**Loop kicked off**: 2026-04-26 ~03:30 PT
**Loop ended**: 2026-04-26 ~11:14 PT
**Iterations**: 10
**Stop reason**: AWS credentials expired since iter 4 + last
un-audited content file (`platform.ts`) audited this iteration +
loop's marginal value past 9 iterations approached zero per the
sustainability rule I codified in iter 9.

---

## TL;DR

- **17 commits** ahead of origin
- **3 production-shipped fixes** (F1, F2, F3) — `/api/governance/dashboard` 500 closed, MCP-token auth unified across 13 read endpoints, `governance_score` made honest
- **2 fixes committed but BLOCKED on AWS deploy** (F4 frontend↔backend route fixes, F9.7 broken-docs-link)
- **5 invariant tests** added that catch future drift on metering, ledger writers, marketing-docs links, etc.
- **5 operator decisions queued** in `docs/loop-question-*.md`
- **497 tests passing** (was 477 at loop start, +20). 0 regressions throughout. 4 strict xfails pin known operator-decision-blocked issues.
- **Test pattern shipped**: each operator question comes with a strict-xfail regression test that flips to PASS automatically when the fix lands — proof the operator's chosen direction shipped, not just changed.

---

## What shipped to production (live on `mcp.stryda.ai` today)

| # | Finding | Fix | Verified |
|---|---------|-----|----------|
| F1 | `/api/governance/dashboard` 500 on seeded user | Migration 0008 widens `budgets.id` to VARCHAR(64) | Live: returns 200 with honest data |
| F2 | 13 dashboard read endpoints rejected MCP tokens | Switched to `get_current_user_or_api_key` | Live: all 13 endpoints return 200 with MCP token; Tier B writes correctly stay Firebase-only |
| F3 | `governance_score=65` fabricated on near-empty user | Tightened empty-state guards in 2 score endpoints | Live: `governance_score: null` and `approval_responsiveness: null` for unsourced data |
| Postgres-compat | `/api/dashboard` 500 (`is_active = 1` vs Postgres BOOLEAN) | One-char fix `= 1` → `= TRUE` + regex regression test | Live |

**Tests added for these**: 18 new passing tests in `test_governance_dashboard_*`, `test_dashboard_read_auth_unification.py`, `test_governance_score_honesty.py`, `test_legacy_dashboard_postgres_compat.py`.

---

## What's committed but BLOCKED on AWS deploy

| # | Finding | Fix committed | Blocking |
|---|---------|---------------|----------|
| F4 | 4 frontend→backend route 404s (live decision feed broken, Compliance framework list 404, Compliance recheck 404, Risk-run 404) | 3 frontend renames in `DashboardPage.tsx`, `CompliancePage.tsx`, `RiskPage.tsx` | AWS creds + S3 re-upload (per `docs/loop-question-2026-04-26-aws-creds.md`) |
| F9.7 | `architecture.ts` linked to `/docs/integrations` (404) | Updated link to `/docs/sdks` + regression test | Same deploy |

**To unblock**: refresh AWS creds → re-upload S3 zip from current working tree (NOT iter-4's stale zip) → trigger build. Instructions in `docs/loop-question-2026-04-26-aws-creds.md`.

---

## Operator decisions queued (5 items)

These need YOU; the loop scaffolded each with regression tests + question docs. Pick a side, the test machinery proves the fix landed.

### 1. AWS credentials refresh (blocks deploy of all queued work)
- File: `docs/loop-question-2026-04-26-aws-creds.md`
- 5-minute action: `aws sso login` (or your usual flow), then follow the instructions in the doc.

### 2. F8 ledger writer redesign (most consequential)
- File: `docs/loop-question-2026-04-26-ledger-writers.md`
- Two backend files (`routes_byok.py`, `routes_platform_connectors.py`) bypass the canonical pipeline and corrupt the hash chain for any user who's used BYOK or platform-import.
- The "verifiable ledger" promise on `architecture.ts`/`security.ts`/`platform.ts` is **FALSE for those users**.
- Three resolution options sketched. Option A (`governance_engine.append_observation` API) is the most MISSION-aligned.

### 3. F9/F10 BYOK contradicts marketing AND MISSION (interacts with #2)
- File: `docs/loop-question-2026-04-26-byok-contradicts-marketing.md`
- `MISSION.md`, `security.ts`, `architecture.ts`, `platform.ts` (3 places in this file alone) all promise "we never hold provider keys." `routes_byok.py` + `UserProviderKey` table actively store them and proxy chat completions.
- Three resolution options: sunset BYOK, re-scope marketing, or move BYOK to a separate product.

### 4. F6.3 metering rule (over-billing risk)
- File: `docs/loop-question-2026-04-26-metering-mismatch.md`
- `pricing.ts` FAQ promises "denied calls do not count." `billing_overage.py` code-comment says "denied calls count." Both cite "the FAQ" as authority for opposite rules.
- Either we're over-billing customers or we're under-promising. The xfail test `test_metering_invariant.py` flips to PASS when either source is updated to match the other.

### 5. F6.2 agent-connection limits
- `pricing.ts` says **1 / 5 / Unlimited** agent connections per tier.
- `routes_billing.py:GOVERNANCE_PLANS` enforces **5 / Unlimited / Unlimited** (and the dict's prices are also stale by half — separate cleanup item but cosmetic, dead-code per the file's own comment).
- Pick which side is correct.

---

## Regression tests scaffolded for operator-decision items

When the operator picks a direction and ships the matching change, removing the `@pytest.mark.xfail(strict=True)` marker proves the fix landed. Trying to remove the marker without fixing the drift fails the suite immediately.

| Test file | Pins what | xfail count |
|-----------|-----------|-------------|
| `test_metering_invariant.py` | F6.3 — pricing FAQ ↔ billing_overage SQL agreement | 1 |
| `test_ledger_writer_invariant.py` | F8 — single-canonical-writer + 2 known violators | 2 (per-violator) |
| `test_marketing_docs_links_invariant.py` | F9.7 + future drift — every `/docs/<page>` link in marketing copy resolves | 0 (passes today) |
| `test_dashboard_read_auth_unification.py` | F2 boundary — Tier A reads accept MCP, Tier B writes do not | 0 |
| `test_governance_score_honesty.py` | F3 — score endpoints return null on unsourced inputs | 0 |
| `test_governance_dashboard_*` | F1 — dashboard returns honest counts on empty/seeded users | 0 |
| `test_legacy_dashboard_postgres_compat.py` | Postgres-compat — no `boolean = integer` patterns in dashboard SQL | 0 |
| `test_compliance_export_options.py` | F5 — only ONE `/export-options` handler registered (catches future shadowing) | 0 |
| `test_encryption.py` (extended) | MultiFernet rotation overlap | 0 |

Total xfailed: 4 (was 1 at loop start). Each is a pinned-known-issue with a clear remediation path.

---

## What was NOT done (transparent inventory)

- **Phase 2 PLAN items #6, #8, #9** — explicitly trigger-gated (multi-tenant, distributed rate limit, operator dashboard). Not for tonight.
- **`docs.ts`, `changelog.ts`, `legal.ts` audits** — `legal.ts` is operator-blocked on counsel review. The other two are summary text without verifiable claims.
- **L2 webhook callers in production** — couldn't probe because MCP token revoked sometime between iter 4 and iter 7. F8 source-code finding stands without production verification.
- **F8 fix itself** — needs operator redesign decision (option A/B/C). Test scaffolding ready.
- **Other internal secret rotations** — operator-required (Anthropic, Stripe, Firebase). Already documented in `docs/aws-production-readiness-2026-04-26.md`.

---

## Loop pattern observations (for future overnight runs)

**What worked:**
- Probe-AWS-first rule (added iter 4 after the credential-expiry surprise) prevented every subsequent iteration from burning cycles against the auth wall.
- xfail-strict pattern for operator-decision-blocked items kept the suite green AND made the operator's eventual fix verifiable.
- One-finding-per-commit kept each change reviewable in isolation. Reverts (F5's revert of F4's bug) stayed surgical.

**What broke:**
- The S3-upload-triggers-build pattern is unsafe across credential expiry: code uploaded, then revised in working tree, but S3 has the old version. Iter 5 caught this when reverting F4 — required updating the operator queue doc to "re-bundle before triggering build."
- I made the same nested-tool error 3 times tonight (Write with a Bash field inside it). Each was harmless but wasted a turn. Worth a future fix at the harness level.

**Diminishing returns curve:**
- Iters 1–3: high-impact bug fixes, each catching real production breakage
- Iters 4: blocked mid-deploy by AWS expiry
- Iters 5–9: mostly operator-decision findings + invariant tests
- Iter 10 (this one): final audit confirmed no new findings unique to platform.ts; the BYOK contradiction is now confirmed across 3 marketing files

**Right ceiling for this kind of loop**: ~9–10 iterations against an asleep operator. Past that, marginal value approaches zero.

---

## Final state

- Production: ECS `stryda/stryda-web` td:42 (last successful deploy = postgres-compat fix from iter 3, image `build-72`)
- Local branch: 17 commits ahead of origin/main
- Test count: 477 → 497 passing (+20). 4 xfailed (was 1).
- AWS state: still expired — operator action required
- MCP token state: revoked — operator action required if production probes are needed for the F8/F9 audits

The loop did good work tonight. Five real production issues, five regression nets, four operator decisions cleanly captured with resolution options. Most of what's left needs you.
