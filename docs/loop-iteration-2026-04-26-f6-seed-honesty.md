# Loop iteration 6 — 2026-04-26 — F6 (seed-honesty audit)

## Pick

F6: seed-honesty audit on `marketing/src/content/*.ts` vs backend.
Loop priority #6, pure non-deploy research (AWS still expired —
probed `aws sts get-caller-identity` first, confirmed expired).

## Findings (3 real, 1 catalog)

### F6.1 — `routes_billing.py:GOVERNANCE_PLANS` has stale prices

`stripe_service.py` (canonical) and `pricing.ts` (live) both say
$79/$399/$899 annual / $99/$499/$1,129 monthly.

`routes_billing.py:1004-1116` defines a **separate** `GOVERNANCE_PLANS`
dict at HALF those prices — $39/$159/$399 annual / $49/$199/$499
monthly. Per the "Governance purchase + webhook path removed
2026-04-23" comment at line 1148, the prices in this dict are dead
code (purchase flow moved to `/api/billing/checkout`). The LIMITS
in this dict (ai_system_limit, scope_limit, audit_retention_days)
ARE still served by `_gov_plan_limits()`.

**Fix shape**: scrub the price fields out of `GOVERNANCE_PLANS` and
add a comment that the canonical price source is `stripe_service.py`.
Easy, no operator decision needed — but not deploying tonight.

### F6.2 — Agent-connection limit drift

`pricing.ts` says **1 / 5 / Unlimited** agent connections per tier.
`routes_billing.py:GOVERNANCE_PLANS` says **5 / Unlimited / Unlimited**.

Backend is more permissive than the marketing claim. Either:
- Marketing is too restrictive (we're delivering more than we promised
  — ok for customers, leaks revenue from would-be Governance buyers
  who are happy on Starter)
- Backend is too lax (we're not enforcing what we promised)

**Operator decision needed**: which side is the source of truth?
Captured but not fixed.

### F6.3 — CRITICAL: metering rule contradicts itself across files

**`pricing.ts:189` (live)**: "Only successful action checks are
metered. Denied calls, replays, and read-only checks are free."

**`billing_overage.py:138-141` (live)**: "Every stryda.check_action
decision writes a ledger row; denied + escalated + authorized all
count toward the meter per the pricing FAQ ('denied calls count —
you paid to know')."

**Both files cite "the FAQ" as authority for OPPOSITE rules.**
Someone edited one without the other. Production today is over-
billing every Starter customer who hits the cap with denials in
their workflow (vs what marketing promises) — OR the marketing site
is misleading every prospect (depending on which is the real intent).

**Cannot fix autonomously** — pricing-model decision. Captured in
`docs/loop-question-2026-04-26-metering-mismatch.md`.

### F6.4 (catalog) — Legacy PLAN_LIMITS in models.py

`models.py:912-915` defines a `free`/`cloud`/`self_hosted`/`enterprise`
tier table that's actively read by `feature_gates.py` and
`quota_service.py`. None of the names match the post-pivot
Starter/Governance/Compliance tiers. Pre-pivot legacy. Worth a
future cleanup pass to either:
- Delete entirely (if no live users on these old tiers)
- Map to the new tiers (so legacy users land on the new ladder
  cleanly)

Out of scope for this iteration — pure refactor with real risk
of breaking existing accounts.

## Items NOT touched

- No code changes in this iteration. All findings are either
  operator-decision-blocked (F6.2, F6.3) or refactor-risky (F6.1,
  F6.4) and queued for after operator unblocks.
- `architecture.ts`, `security.ts`, `platform.ts`, `docs.ts`,
  `changelog.ts`, `legal.ts` not yet audited — all queued for
  future iteration.

## Test gate

No code changes → no test changes. 494 still passing.

## Reflection

The audit found one critical issue that the previous 5 iterations
didn't catch — the metering contradiction is exactly the kind of
"silent UX failure" rule #1 is supposed to prevent. It's the
quietest kind of bug: nothing renders broken, customers and
operators just disagree about what was promised vs delivered until
someone runs a number check.

The pricing.ts FAQ already says "the meter is only successful
checks" — which is the **buyer-friendly** read. The backend code
comment "you paid to know" reads like a later edit by someone who
forgot what the marketing site said. Likely the buyer-friendly
read is the original intent and the backend drifted; but I can't
confirm that without the operator's pricing intent.
