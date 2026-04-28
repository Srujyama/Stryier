# stryda-sdk-js

One-file TypeScript wrapper that puts a Stryda governance check in front of any tool call your agent makes, records the outcome afterwards, and hands you back a verifiable attestation.

This is Stryda's **Layer 3** enforcement path — for agents that cannot route through MCP (custom scripts, third-party frameworks you do not control, internal services). For MCP-native agents (Claude Desktop, Cursor, custom MCP clients), use `/api/mcp` directly — the pipeline at `backend/mcp/pipeline.py` already governs every call.

See `docs/system-architecture.md` for the full picture.

## Install

This package is not published to npm. Consume it from the repo:

```jsonc
// your-project/package.json
{
  "dependencies": {
    "stryda-sdk": "file:../zapier/packages/stryda-sdk-js"
  }
}
```

Build once: `cd packages/stryda-sdk-js && npm run build`.

## Quick start

```ts
import { StrydaClient, governed, PolicyDenied, PendingApproval } from "stryda-sdk";
import Stripe from "stripe";

// Reads STRYDA_API_KEY and STRYDA_BASE_URL from the environment.
// Pass apiKey/baseUrl explicitly if you don't want env-var fallback.
const stryda = new StrydaClient();

const stripe = new Stripe(process.env.STRIPE_KEY!);

async function refundCharge(chargeId: string, amountCents: number) {
  try {
    return await governed(
      stryda,
      {
        tool: "stripe.create_refund",
        actionType: "payment_refund",
        args: { chargeId, amountCents },
        costEstimate: amountCents / 100,
        agentId: "billing-agent",
        idempotencyKey: `refund:${chargeId}:${amountCents}`,
      },
      () => stripe.refunds.create({ charge: chargeId, amount: amountCents })
    );
  } catch (e) {
    if (e instanceof PolicyDenied) {
      console.warn(`Stryda denied refund: ${e.reason}`);
      return null;
    }
    if (e instanceof PendingApproval) {
      console.info(`Refund needs approval: ${e.escalationId}`);
      return null;
    }
    throw e;
  }
}
```

### Manual two-step flow

`governed()` is sugar over `checkAction` + `recordOutcome`. Call them directly when you need more control:

```ts
const check = await stryda.checkAction({
  tool: "internal.delete_customer",
  actionType: "hard_delete",
  args: { customerId },
});

if (check.decision !== "authorized") {
  // handle denied / escalated
  return;
}

const startedAt = Date.now();
try {
  await myApi.delete(customerId);
  await stryda.recordOutcome({
    tool: "internal.delete_customer",
    checkId: check.checkId,
    outcome: "success",
    latencyMs: Date.now() - startedAt,
  });
} catch (e) {
  await stryda.recordOutcome({
    tool: "internal.delete_customer",
    checkId: check.checkId,
    outcome: "error",
    latencyMs: Date.now() - startedAt,
    error: String((e as Error).message ?? e),
  });
  throw e;
}
```

## Verifying attestations offline

Every `recordOutcome` response includes an `attestation` — an EdDSA JWT signed by the Stryda deployment that processed the call. Verifiers fetch the JWKS once and can then verify any number of attestations with no further API calls.

```ts
import { fetchJwks, verifyAttestation } from "stryda-sdk";

const jwks = await fetchJwks("https://mcp.stryda.ai"); // cache this
const claims = await verifyAttestation(result.attestation, jwks, {
  audience: "mcp-governance",
});

// claims.audit_id, claims.tool, claims.decision, claims.sub (user_id), …
```

No Stryda-specific format: the JWT is a standard RFC 7515 / RFC 8032 (EdDSA) token. Any off-the-shelf JWT library that understands `Ed25519` will verify it against the JWKS at `https://mcp.stryda.ai/api/.well-known/jwks.json`.

## Error model

| Class | Meaning |
| --- | --- |
| `StrydaError` | Transport or HTTP error from the control plane. |
| `PolicyDenied` | `checkAction` returned `denied`. Do not execute the tool. |
| `PendingApproval` | `checkAction` returned `escalated`. Surface `escalationId` to the user / agent loop. |

`governed()` throws the first two for you. If `execute()` throws, `recordOutcome` is still called with `outcome: "error"` before the error propagates.

## What this SDK does *not* do

- It does not proxy your API calls. Your process still talks to Stripe / Twilio / OpenAI directly.
- It does not cache decisions. A `denied` policy at T0 might be `authorized` at T1 after policy edits.
- It does not retry on its own. If the network eats a `checkAction`, the caller sees a `StrydaError` — retry with the same `idempotencyKey`.

## Runtime requirements

- Node.js 20+ (needs WebCrypto with Ed25519; shipped native since 20).
- No other runtime dependencies.
