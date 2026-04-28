# Stryda × Mastra

Reference example — `packages/stryda-sdk-js/examples/mastra.ts`.

Mastra's `createTool` shape is similar to the Vercel AI SDK; the pattern is identical.

## Install

> **Pre-launch:** install `stryda-sdk` from the monorepo — see [SDK quickstart §0](../sdk-quickstart.md#0-install-the-sdk).

```bash
npm install @mastra/core zod stryda-sdk
export STRYDA_API_KEY=stryda_live_...
```

## Wrap a Mastra tool

```ts
import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { StrydaClient, governed, PolicyDenied, PendingApproval } from "stryda-sdk";

const stryda = new StrydaClient();

export const refundTool = createTool({
  id: "refund_charge",
  description: "Refund a Stripe charge.",
  inputSchema: z.object({
    chargeId: z.string(),
    amountCents: z.number().int().positive(),
  }),
  execute: async ({ context }) => {
    try {
      return await governed(
        stryda,
        {
          tool: "stripe.create_refund",
          actionType: "payments.refund",
          args: { charge_id: context.chargeId, amount_cents: context.amountCents },
          costEstimate: context.amountCents / 100,
          agentId: "mastra-billing",
        },
        async () => {
          // Your real Stripe call.
          return { id: `re_${context.chargeId.slice(-3)}` };
        },
      );
    } catch (e) {
      if (e instanceof PolicyDenied) return { error: "denied", reason: e.reason };
      if (e instanceof PendingApproval) return { error: "pending_approval", escalation_id: e.escalationId };
      throw e;
    }
  },
});
```

Wire `refundTool` into a Mastra `Agent` exactly as you would an ungoverned one.

## See also

- [Quickstart](../sdk-quickstart.md)
- [Vercel AI SDK example](./vercel-ai.md)
