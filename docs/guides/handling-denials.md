# What happens when Stryda denies your call

Three decisions matter: `authorized`, `denied`, `escalated`. This guide is everything you need to know about the second two.

## How they reach your code

### Python SDK (with `governed`)

```python
from stryda_sdk import StrydaClient, governed, DeniedError, PendingApprovalError

try:
    with governed(stryda, tool="payments.refund", ...) as decision:
        # Only runs on `authorized`. The wrapper raises before this
        # block on `denied` / `escalated`.
        ...
except DeniedError as e:
    # Stryda said no. Do not retry — the policy is intentional.
    log.warning("Refund blocked: %s", e.reason)
except PendingApprovalError as e:
    # Stryda said "ask a human first."
    notify_user(f"Approve {e.escalation_id} at {e.approval_poll_url}")
```

### TypeScript SDK (with `governed`)

```ts
import { governed, PolicyDenied, PendingApproval } from "stryda-sdk";

try {
  await governed(stryda, { tool: "payments.refund", ... }, async () => { ... });
} catch (e) {
  if (e instanceof PolicyDenied) {
    // Stryda said no.
    console.warn("Refund blocked:", e.reason);
  } else if (e instanceof PendingApproval) {
    // Awaiting human approval.
    notifyUser(`Approve ${e.escalationId}`);
  } else {
    throw e; // transport error / 5xx — fail loud
  }
}
```

### Framework adapters (LangChain, CrewAI, OpenAI Agents, etc.)

The adapters surface denials **as the tool's return value**, not as exceptions. The agent's LLM sees a string and reasons about it:

- `[stryda:denied] payments.refund was not run. Reason: Refunds over $1000 need approval.`
- `[stryda:pending_approval] payments.refund is awaiting human approval (escalation_id=esc_...).`

This is deliberate. Denying with an exception crashes the agent run; surfacing as a tool result lets the LLM say "OK, I'll ask the user instead" or "I'll try a smaller amount." Both are good outcomes.

If you want the framework to hard-fail instead, [the LangChain `StrydaCallback`](../integrations/langchain.md) raises rather than returns — pick the shape that matches your agent's loop.

## What you SHOULD do

**On `denied`:**
- **Stop.** The policy fired for a reason.
- Surface the reason to whoever is responsible (the user, an admin, a Slack channel).
- Do NOT retry with the same `idempotency_key`. The decision is sticky — Stryda will replay the same `denied`.
- Do not try a "creative" workaround (split a refund into two halves, etc.) — that's exactly what the policy is meant to catch.

**On `escalated`:**
- Surface the `escalation_id` and the `approval_poll_url`.
- Wait for resolution. The user clicks Approve / Deny at `/approvals` in the dashboard.
- After approval, retry `check_action` with the **same** `idempotency_key`. Stryda replays the now-authorized decision and the action proceeds.
- If you don't pass an `idempotency_key`, you'll get a fresh policy evaluation on retry — the approval is still recorded, but you're going through the policy engine from scratch, which may re-escalate.

## What you should NOT do

- **Catch and ignore.** A `denied` you swallow becomes a silent "tool didn't run, agent moved on as if it did" — the worst possible state for the user.
- **Retry on `denied`.** Same input → same decision. Wastes API calls, doesn't change the answer.
- **Treat `escalated` as `denied`.** Escalations represent "we don't know yet" — your code should not give up on them, just wait.
- **Bypass Stryda when it's denying things.** If the engineering team is angry that a policy is denying real work, that's a policy bug; fix the policy, don't bypass the engine. Stryda failing closed under transport errors (`StrydaError`) is by design — silently allowing during outages defeats the entire compliance argument.

## Debugging "why did it deny?"

Every `denied` carries a `reason` field with the human-readable name of the policy that matched. To dig further:

1. `/audit` shows every decision with the matching policy ID.
2. Click the row. The detail panel shows the exact policy condition that fired and the args at decision time.
3. If multiple policies match, the strictest one wins — `block` beats `escalate` beats `alert` beats `log`.

If `reason` is empty or generic, the call hit a default-deny path (no policy matched + a "deny by default" config). That's rare; typically only for accounts with the strict-mode setting on.

## See also

- [Your first policy](./first-policy.md)
- [Testing your governance setup](./testing-governance.md)
