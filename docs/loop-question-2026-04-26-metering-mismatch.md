# Loop pause + ask — pricing.ts FAQ contradicts billing_overage.py

**When**: 2026-04-26 iteration 6, F6 (seed-honesty audit).

## The contradiction

**`marketing/src/content/pricing.ts:189`** (live on production today):
> Only successful action checks are metered. Denied calls, replays,
> and read-only checks are free.

**`backend/billing_overage.py:138-141`** (live on production today):
> Every stryda.check_action decision writes a ledger row; denied +
> escalated + authorized all count toward the meter per the pricing
> FAQ ("denied calls count — you paid to know").

Both files cite "the FAQ" — they cite OPPOSITE FAQ entries. Someone
edited one without the other.

The same FAQ section in pricing.ts:144-147 also says:
> One action is one decision Stryda is asked to make about one tool
> call your agent wants to run. **Only successful action checks are
> metered** — denied calls, replays, and read-only checks do not count.

So pricing.ts agrees with itself: denied = free.
Backend disagrees: denied = counted.

## Production impact

Right now, every Starter customer who hits the 50K cap is being
metered for denials too. If marketing is correct, we're over-billing
by some unknown fraction (could be 0% if no one denies; could be
30%+ for a customer with restrictive scopes).

If backend is correct, we should never have shipped the marketing
copy. The marketing site is misleading every prospect to believe
they get a more generous meter than they actually do.

## Why I can't pick autonomously

This is a **business decision**, not a refactor:

- **If "denied = free" is correct**: change `billing_overage.py` to
  filter `WHERE authorization_result = 'authorized'`. ~3-line code
  change. May lower overage revenue by an unknown amount.
- **If "denied = counted" is correct**: change `pricing.ts` (FAQ +
  metering note + any other site copy) to match. Customer-visible
  pricing change.

Both fixes are easy. Picking which one is correct requires the
operator's pricing intent.

## What I did this iteration

Captured the finding. Did NOT touch either file. Rest of F6 audit
continues against whichever side the operator picks.

## What you (the operator) need to decide

1. Which side is the source of truth?
2. If marketing wins (denied = free): I'll ship the
   `billing_overage.py` filter + a regression test that asserts
   denied/escalated/replay rows are excluded from `compute_overage_units`.
3. If backend wins (denied = counted): I'll ship a `pricing.ts`
   copy update + a regression test that pins the new FAQ text.

Either way, I'd add a test that asserts the two files agree (a
copy of the metering rule lives in `tests/test_metering_invariant.py`
and any future drift trips the test). That's the long-term fix.
