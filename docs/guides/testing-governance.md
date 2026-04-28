# Testing your governance setup

How to verify your policies actually do what you think they do, before any real money / customer / external system is on the line.

## Why this matters

Stryda is on the critical path of every governed action. A misconfigured policy can:

- Silently approve actions that should be blocked (the policy didn't match the action_type you thought it did).
- Block legitimate actions and break your agent (over-eager `*` matching).
- Escalate every call (forgot to set the threshold).

The fix is to test the same way you'd test any other authorization layer: with deliberate inputs, before production traffic.

## 1. Write a smoke test

The cheapest test is a one-shot script per policy. The pattern:

```python
import os
from stryda_sdk import StrydaClient

stryda = StrydaClient()  # reads STRYDA_API_KEY

# Test: refunds under $1000 are authorized.
small = stryda.check_action(
    tool="payments.refund",
    action_type="payments.refund",
    args={"charge_id": "ch_test_small", "amount_cents": 50000},
    cost_estimate=500.00,
    agent_id="policy-test",
    idempotency_key="test:small:1",
)
assert small["decision"] == "authorized", small

# Test: refunds over $1000 are escalated.
big = stryda.check_action(
    tool="payments.refund",
    action_type="payments.refund",
    args={"charge_id": "ch_test_big", "amount_cents": 500000},
    cost_estimate=5000.00,
    agent_id="policy-test",
    idempotency_key="test:big:1",
)
assert big["decision"] == "escalated", big
print("✓ Refund policy tests pass.")
```

Run this **before** your agent runs in production. It hits the real Stryda decision engine — the answers are real.

## 2. Use a separate test API key

Mint a key on `/developers` named `policy-test` or `staging`. Two reasons:

- The `agent_id` you use in the test won't pollute your real-agent ledger.
- You can revoke just the test key if it leaks.

The decisions are written to the same account, so you can see test rows on `/audit`. Use the `agent_id` filter on that page to isolate them.

## 3. Test the deny path

The most important thing to test is that **denies actually block**.

```python
denied = stryda.check_action(
    tool="payments.refund",
    action_type="payments.refund",
    args={"charge_id": "ch_test_blocked", "amount_cents": 99_999_999},
    cost_estimate=999_999.00,
    agent_id="policy-test",
)
assert denied["decision"] == "denied", denied
assert denied["reason"], "Expected a non-empty deny reason"
```

If this assertion fails, the policy isn't matching what you think it's matching. Two common causes:

- **Action_type drift.** Your policy matches `payments.refund` but the agent sends `payment_refund` or `Payment.Refund`. The string is exact and case-sensitive.
- **Status is `draft`.** Drafts don't enforce — flip to `active`.

## 4. Test the escalate-and-approve cycle

This is where idempotency_key matters.

```python
import time

idem = f"test:escalate:{int(time.time())}"

# 1. First call — escalated.
first = stryda.check_action(
    tool="payments.refund", action_type="payments.refund",
    args={"charge_id": "ch_test", "amount_cents": 200_000},
    cost_estimate=2000.00,
    agent_id="policy-test",
    idempotency_key=idem,
)
assert first["decision"] == "escalated"
escalation_id = first["escalation_id"]
print(f"Approve manually at /approvals (escalation {escalation_id}); then press Enter…")
input()

# 2. Same idempotency_key — replays the now-authorized decision.
second = stryda.check_action(
    tool="payments.refund", action_type="payments.refund",
    args={"charge_id": "ch_test", "amount_cents": 200_000},
    cost_estimate=2000.00,
    agent_id="policy-test",
    idempotency_key=idem,
)
assert second["decision"] == "authorized", second
```

Without the matching `idempotency_key`, the second call evaluates fresh and re-escalates.

## 5. Test what happens when Stryda is unreachable

Your agent should fail closed. Sanity-check this by pointing the SDK at a bad URL:

```python
import pytest
from stryda_sdk import StrydaClient, StrydaError

bad = StrydaClient(api_key="stryda_live_test", base_url="https://localhost:9999")
with pytest.raises(StrydaError):
    bad.check_action(tool="example.demo", action_type="example.demo")
```

If this somehow returns `authorized`, you have a bug in your wrapper that is silently allowing on transport failure. **This is a critical-severity issue** — fix it before production.

## 6. Test the full agent loop

Once individual policies behave, run an actual agent call end-to-end. The cheapest way:

```bash
# Assuming the SDK is installed and STRYDA_API_KEY is set:
stryda quickstart
```

This makes a real `check_action` + `record_outcome` round-trip against your account using the `example.demo` tool. You should see a row appear on `/audit` within seconds.

For framework integrations:

```bash
pytest packages/stryda-langchain/tests
pytest packages/stryda-crewai/tests
pytest packages/stryda-openai-agents/tests
```

These exercise allow / deny / escalate / transport-failure paths against a fake Stryda transport. Run them after any wrapper change.

## 7. Continuous verification

Once you're past launch, the policy you wrote on day one will eventually disagree with the action_type your agent code is producing. To catch drift:

- Periodically scan `/audit` for `denied` rows. Unexpected denies often mean an `action_type` migration broke a policy match.
- The decision API returns `duration_ms` — track p95 latency. Unusual spikes can indicate Stryda overload, network path changes, or a policy with a degenerate condition.
- Hash-chain verification: `GET /api/governance/ledger/verify` walks your account's hash chain and returns `first_bad_row_id` if anything's been tampered with. Run it monthly as a sanity check.

## See also

- [Your first policy](./first-policy.md)
- [Handling denials](./handling-denials.md)
- [Verify an attestation offline](./verify-attestation-offline.md)
