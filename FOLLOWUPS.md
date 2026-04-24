# FOLLOWUPS.md — queued outside the current /loop scope

Rules (from loop spec): anything that's off-scorecard, tangential, or
belongs to a parallel loop goes here — it does NOT get built inline. This
file is the compost heap for "while I was in there" impulses so they
don't sprawl the focused work.

## Flagged during scorecard #3 (live public demo)

- **Policy engine reports wrong `$amount` in deny reason.** Calling
  `/api/public/demo/check-action` with `amount=12400` produced the reason
  `"Action cost $10000.00 exceeds policy limit $5000.00"`. Decision is
  correct (deny) but the reported cost is clamped at $10,000 somewhere
  inside `backend/governance_engine.py` or the policy evaluation path.
  Customer-visible string. Low priority but looks sloppy on the homepage.

- **Concurrent demo calls produce 500s under SQLite write contention.**
  Running 17 parallel requests against `/api/public/demo/check-action` in
  dev (SQLite) yielded 4×200, 10×429, 3×500. The 500s are silent in the
  server log (no stack trace). Prod uses Postgres so this likely
  disappears, but the pipeline's error path is swallowing the exception
  — worth instrumenting. Not a demo-visitor issue (they're sequential).

- **Parallel /loop's migration `0004_escalation_channels_and_billing`
  creates tables without stamping alembic_version.** I hit this during
  backend boot — tables existed but alembic_version was at 0003, so the
  migration tried to re-create them. Not my loop to fix, but worth
  flagging to the Stripe-loop author.

- **Marketing `Comparison.astro` is competitor-facing, not dollar-impact.**
  It compares Stryda vs AGT / Cloudflare / Skills. Scorecard item #2
  wants a Without-Stryda / With-Stryda / Customer-controlled column set
  (concrete $ amounts: $4,000 duplicate refund, PII-in-email breach,
  SSRF). Queued — next up after this iteration.

- **`/security` page missing.** Scorecard item #4. A one-page,
  zero-JS Astro page at `marketing/src/pages/security.astro` that a
  security engineer can read in 3 min: what Stryda stores, encryption
  at rest, BYO-key stance, EU AI Act / SOC 2 / ISO 42001 posture,
  retention, pen-test status, incident response — each cited to
  `backend/` code. High-leverage and low-risk.

- **AgentDetailPage is a flat list, not a timeline.** Scorecard #5.
  Filter-by-decision + filter-by-time-range would unlock the Run Explorer
  story Governance-tier advertises.

- **No visual policy builder.** Scorecard #6. `/policies/new` is
  currently a raw form. Should be a wizard: tool → action_type → cost
  threshold → outcome → notification channel → preview.

- **Slack escalation end-to-end not verified this loop.** Scorecard #8.
  Requires Slack app credentials in env; kicked to a later iteration or
  the human running the loop overnight.

## Flagged earlier (not regressing — just queued)

- `backend/routes_audit.py:349` + `:573` use deprecated `regex=` on
  FastAPI Query parameters. Pydantic warning on every run. Rename to
  `pattern=`.

- `conftest.py` overrides `event_loop` fixture — pytest-asyncio
  deprecation warning. Migrate to scope-argument pattern.

## Flagged during billing go-live (2026-04-23)

- **Full addon-system extraction.** `UserAddon` model, `feature_gates.get_user_addons` + `require_addon` decorator, `ADDON_FEATURES` dict in models.py, addon grant/revoke in `routes_admin.py`, addon reads in `routes_budget.py`, and all `metadata.addon_key` branches in `routes_billing.py::_handle_*` webhook handlers. Previously used for $19/$29/$49 add-ons ("advanced memory," "audit compliance," etc.) that the pre-pivot pricing page sold. No live customers use them (no UI to buy), the Stripe products are archived. Extraction is a five-file tangle; not blocking and not today's job. Scope: ~600 lines across 8 files + an Alembic migration to drop `user_addons`.

- **Drop `governance_subscriptions` table + the remaining `gov_router` read paths.** Today's refactor left `GET /api/governance/billing/{subscription,usage,portal}` alive because `BillingPage.tsx` still calls them and because `channels/limits.py::resolve_user_plan` prefers `GovernanceSubscription.plan` over `User.plan`. Once the SPA switches to `/api/billing/subscription` for usage + `channels/limits.py` is simplified to just read `User.plan`, the whole `GovernanceSubscription` model can be Alembic-dropped. Scope: SPA touch + 30-line backend change + migration.

- **Cancel/migrate the legacy $29/mo active sub** (`sub_1TJ5tkPMNLSlcOe4NylqN2HU`, customer `srujan@strydapay.com`, product `prod_UHeZ2b2M98ucNE` "Stryda Starter" — archived 2026-04-23). Still active in Stripe; will keep billing $29/mo until canceled or migrated to the new ladder. Since the owning customer is internal, safe to let run or cancel at any time.

- **`marketing/src/content/landing.ts` pricing.ts mention.** Confirm the landing + pricing pages reflect the $99/$499/$1129 monthly (shown as "$79/$399/$899 billed annually") and that the "Starter 14-day free trial" callout matches the `trial_period_days=14` in `/api/billing/checkout` handling. Not verified in this session.

- **Root AWS account is running ops as `arn:aws:iam::744574782424:root`.** Create an IAM admin user + MFA and stop using root for deploys. Security follow-up, not blocking.

## Flagged during agent-tester run (2026-04-23)

- **claude_suite stress layer overpromotes a local SQLite timeout to "CRITICAL governance invariants violated."** Under the default 80-concurrent / 8-worker stress run against SQLite, one request hits the 15s client-side read timeout. The harness catches that as `uncaught_exception` severity `critical`, which flips the verdict to red. Either (a) the harness should classify client-side `ReadTimeout` as `warn` instead of `critical`, or (b) bump the timeout for stress requests, or (c) default stress concurrency down for SQLite backends. This is cosmetic — the real governance invariants all pass — but it makes the tester noisy for anyone running against local dev.

- **Harness uses `API_KEY_FILE = /Users/srujanyamali/Downloads/Stryda/API.txt`** (a hard-coded absolute path). Anyone else running this locally will fail the claude-key lookup. Worth moving to an env-var-only path.

## Real server bug surfaced by agent tester (2026-04-23)

- **Backend returns 42× HTTP 500 under the stress-layer's 80-concurrent / 8-worker load.** Found after fixing the harness's false-critical classification — with infra errors now correctly buckets as `status=0`, the stress run surfaces genuine server-side 5xx responses. Tracebacks are NOT appearing in the backend stdout log despite `--log-level info --access-log`, which means either (a) a middleware / dependency-level crash is happening before FastAPI's exception handlers, (b) uvicorn access log isn't wired to our log file, or (c) something is swallowing the traceback silently. Repro: boot backend locally with SQLite, run `python tests/claude_suite/run.py --skip layer1,layer3,layer4`, watch the status_distribution under 2a. Throughput.
  - Hypothesis: SQLite + WAL can't handle the concurrent write pattern — `database is locked` OperationalError in a way that doesn't bubble to the -32000 handler. Prod uses Postgres so this may disappear there, but the test environment is legitimately reproducing a non-5xx invariant violation.
  - Priority: real backend bug, deserves a separate session. The harness is now correctly reporting it rather than misclassifying a client timeout.
