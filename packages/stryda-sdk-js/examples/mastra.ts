/**
 * Stryda × Mastra
 *
 * Govern a Mastra `createTool` definition by wrapping its `execute` in
 * Stryda's check_action → record_outcome pipeline. Mastra's tool shape
 * is similar enough to the Vercel AI SDK that the pattern is identical.
 *
 * Install:
 *   npm install @mastra/core zod stryda-sdk
 *
 * Run:
 *   STRYDA_API_KEY=stryda_live_... tsx examples/mastra.ts
 */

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
          idempotencyKey: `refund:${context.chargeId}:${context.amountCents}`,
        },
        async () => {
          // Pretend Stripe call.
          return {
            id: `re_${context.chargeId.slice(-3)}`,
            amount_cents: context.amountCents,
          };
        },
      );
    } catch (e) {
      if (e instanceof PolicyDenied) return { error: "denied", reason: e.reason };
      if (e instanceof PendingApproval) {
        return { error: "pending_approval", escalation_id: e.escalationId };
      }
      throw e;
    }
  },
});

// To wire this into a Mastra Agent:
//
//   import { Agent } from "@mastra/core/agent";
//   import { openai } from "@ai-sdk/openai";
//
//   const billingAgent = new Agent({
//     name: "billing",
//     instructions: "Resolve refund requests within policy.",
//     model: openai("gpt-4o"),
//     tools: { refund: refundTool },
//   });
