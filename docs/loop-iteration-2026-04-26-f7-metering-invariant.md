# Loop iteration 7 — 2026-04-26 — F7 (metering-invariant test)

## Pick

F7: ship a regression test that catches the F6.3 drift between
`pricing.ts` and `billing_overage.py` — without picking which side
is correct.

## Why this iteration was deploy-free-friendly

AWS still expired (probed first per rule). Operator hasn't yet
answered F6.3 (which side is the metering source of truth).

But: a test that **enforces the two never drift apart again** is
useful EITHER WAY the operator decides. It's pure value-add that
doesn't presume the answer. Loop priority #5 ("new tests that close
real holes") fits perfectly.

## What I shipped

`backend/tests/test_metering_invariant.py` — two tests:

1. **`test_pricing_faq_and_overage_billing_agree_on_metering_rule`**:
   Reads BOTH `pricing.ts` (FAQ phrasing) and `billing_overage.py`
   (SQL count_q filter) and asserts they tell the same story.
   Marked `@pytest.mark.xfail(strict=True)` today since the drift is
   real and operator is still deciding. When operator picks a side
   and ships the matching change, removing the xfail proves the fix
   landed; trying to remove it without fixing the drift fails the
   suite immediately.

2. **`test_pricing_ts_has_the_metering_faq_entry`**: Pin the FAQ
   question's existence so the drift test can't pass for the wrong
   reason via FAQ deletion.

## Test gate

494 → 495 passed (+1 sanity test). xfailed 1 → 2 (the new strict
xfail joined the existing PLAN-1 kill-switch one). 0 regressions.

## What this enables

Once the operator answers F6.3, the fix is just:

**If denied = free** (matches pricing.ts FAQ today):
```python
# in backend/billing_overage.py around line 142
count_q = select(func.count(AccountabilityLedger.id)).where(
    AccountabilityLedger.user_id == sub.user_id,
    AccountabilityLedger.created_at >= period_start,
    AccountabilityLedger.created_at < period_end,
    AccountabilityLedger.authorization_result == "authorized",  # NEW
)
```
Then remove `@pytest.mark.xfail` from the F7 test → goes green.

**If denied = counted** (matches backend today):
```typescript
// in marketing/src/content/pricing.ts FAQ
{
  q: 'What counts as an action?',
  a: 'Every decision counts toward the meter — denied calls, escalations, and read-only checks all count, not just successful tool calls.',
},
```
And update `meteringNote` accordingly. Then remove `@pytest.mark.xfail`.

## Reflection

This is the loop pattern at its best — the iteration didn't try to
do the operator's job. It built scaffolding that makes the
operator's decision **safe to ship in either direction**. Removing
the xfail is now a one-line action the operator can take confidently
because the test's machinery will catch any inconsistency.
