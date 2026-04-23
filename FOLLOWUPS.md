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
