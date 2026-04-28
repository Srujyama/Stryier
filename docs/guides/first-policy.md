# Your first policy

By default, Stryda allows everything and records the receipt. Policies are how you start enforcing — denying or escalating calls that violate your rules.

This guide walks through writing a single, useful policy: **escalate any payment refund over $1000 for a human to approve**.

## Prerequisites

- A working Stryda integration ([MCP](../mcp-setup-guide.md) or [SDK](../sdk-quickstart.md)) producing decision rows on `/audit`.
- An agent that calls `stryda.check_action` with a stable `action_type` (e.g. `payments.refund`) and a `cost_estimate`.

If your agent doesn't pass `cost_estimate`, it can still be governed by `action_type` alone — you just can't write cost-cap policies until you do.

## 1. Pick a stable action_type taxonomy

Before writing policies, decide on the names. A good taxonomy:

- Lower-case, dot-separated, hierarchical: `payments.refund`, `comms.send_email`, `crm.update_contact`.
- Verbs are concrete: `payments.refund` not `payments.modify`.
- Survives UI label changes: don't put display names in the action_type.

Pick the names once, hardcode them in your tool wrappers, and never change them again. Policies are matched against this string — if you rename `payments.refund` to `billing.refund`, every policy referring to the old name silently stops matching.

## 2. Write the policy

Open `/policies` in the dashboard and click **+ New policy**.

| Field | Value |
|-------|-------|
| Name | `Refunds over $1000 need approval` |
| Type | `approval` (this means: escalate, not block) |
| Action match | `payments.refund` |
| Condition | `cost_estimate > 1000` |
| Enforcement | `escalate` |
| Severity | `high` |
| Status | `active` |

Save it.

## 3. Watch it fire

Trigger a refund over the cap from your agent (or via curl in the [raw HTTP guide](../integrations/raw-http.md)). The `check_action` response now returns:

```json
{
  "decision": "escalated",
  "reason": "Refunds over $1000 need approval",
  "check_id": "chk_...",
  "escalation_id": "esc_...",
  "approval_poll_url": "https://mcp.stryda.ai/api/governance/escalations/esc_..."
}
```

The agent does NOT execute the refund — it raises `PendingApprovalError` (Python) / `PendingApproval` (TypeScript) and surfaces the `escalation_id` to whatever flow you've wired (Slack, email, your own UI).

## 4. Approve it

The escalation appears at `/approvals` in the dashboard. An admin clicks **Approve**. The next time your agent retries the same call (with the same `idempotency_key`), `check_action` returns `authorized` and the refund proceeds.

## Common policy patterns

**Block destructive actions over a threshold.**
- Type: `cost_limit`, Match: `payments.*`, Condition: `cost_estimate > 5000`, Enforcement: `block`.

**Deny actions outside business hours.**
- Type: `approval`, Match: `payments.*`, Condition: time-of-day window, Enforcement: `escalate`.

**Alert (don't block) on PII-touching actions.**
- Type: `pii_handling`, Match: `crm.export_*`, Enforcement: `alert`. The action runs; you get notified.

**Rate-limit a specific tool.**
- Type: `rate_limit`, Match: `comms.send_email`, Condition: `> 50 per hour per agent`, Enforcement: `block`.

## When policies misfire

The most common cause of "policy not matching" is action_type drift — your agent is sending `payments.Refund` (capitalized) and your policy matches `payments.refund`. The action_type regex is case-sensitive: `^[a-z][a-z0-9_.]{0,63}$`.

The second most common: your policy is in `draft` status. Drafts don't enforce. Flip to `active`.

## Where to next

- [What happens when Stryda denies your call](./handling-denials.md)
- [Verify an attestation offline](./verify-attestation-offline.md)
- [Testing your governance setup](./testing-governance.md)
