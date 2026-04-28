# Stryda × Vercel AI SDK

Reference example — `packages/stryda-sdk-js/examples/vercel_ai.ts`.

There is no separate Vercel-AI package; the JS SDK's `governed()` helper drops cleanly inside `tool({ ... }).execute`.

## Install

> **Pre-launch:** install `stryda-sdk` from the monorepo — see [SDK quickstart §0](../sdk-quickstart.md#0-install-the-sdk).

```bash
npm install ai zod stryda-sdk
export STRYDA_API_KEY=stryda_live_...
```

## Wrap a tool

```ts
import { tool } from "ai";
import { z } from "zod";
import { StrydaClient, governed, PolicyDenied, PendingApproval } from "stryda-sdk";

const stryda = new StrydaClient(); // reads STRYDA_API_KEY

const refundTool = tool({
  description: "Refund a Stripe charge.",
  parameters: z.object({
    chargeId: z.string(),
    amountCents: z.number().int().positive(),
  }),
  execute: async (args) => {
    try {
      return await governed(
        stryda,
        {
          tool: "stripe.create_refund",
          actionType: "payments.refund",
          args: { charge_id: args.chargeId, amount_cents: args.amountCents },
          costEstimate: args.amountCents / 100,
          agentId: "vercel-ai-billing",
          idempotencyKey: `refund:${args.chargeId}:${args.amountCents}`,
        },
        async () => {
          // Your real Stripe call.
          return { id: `re_${args.chargeId.slice(-3)}` };
        },
      );
    } catch (e) {
      if (e instanceof PolicyDenied) return `Stryda denied refund: ${e.reason}`;
      if (e instanceof PendingApproval) return `Refund pending approval (${e.escalationId})`;
      throw e;
    }
  },
});
```

The full example file ([vercel_ai.ts](https://github.com/Srujyama/Stryda/blob/main/packages/stryda-sdk-js/examples/vercel_ai.ts)) shows the same tool wired into `generateText({ ..., tools: { refund: refundTool } })`.

## See also

- [Quickstart](../sdk-quickstart.md)
- [Mastra example](./mastra.md) (similar shape)
