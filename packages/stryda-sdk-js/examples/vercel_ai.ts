/**
 * Stryda × Vercel AI SDK
 *
 * Govern any tool defined with `tool({...})` from the Vercel AI SDK by
 * wrapping its `execute` in Stryda's check_action → record_outcome
 * pipeline. The LLM still sees the same tool — Stryda gates each call.
 *
 * Install:
 *   npm install ai zod stryda-sdk
 *
 * Run:
 *   STRYDA_API_KEY=stryda_live_... tsx examples/vercel_ai.ts
 */

import { generateText, tool } from "ai";
import { openai } from "@ai-sdk/openai";
import { z } from "zod";
import { StrydaClient, governed, PolicyDenied, PendingApproval } from "stryda-sdk";

// Reads STRYDA_API_KEY + STRYDA_BASE_URL from process.env.
const stryda = new StrydaClient();

// The original (ungoverned) tool body — what would have been the
// `execute` for `tool({...})` if you weren't wrapping it.
async function _refundCharge(args: { chargeId: string; amountCents: number }) {
  // Pretend we're calling Stripe here. In real code:
  //   const r = await stripe.refunds.create({ charge: args.chargeId, amount: args.amountCents });
  return { id: `re_${args.chargeId.slice(-3)}`, amount_cents: args.amountCents };
}

// The governed tool. The Vercel AI SDK calls `execute(args)` for every
// tool invocation; we run it through `governed()` so Stryda gates the
// call and writes a ledger row + signed attestation.
const refundTool = tool({
  description: "Refund a Stripe charge.",
  parameters: z.object({
    chargeId: z.string().describe("Stripe charge to refund"),
    amountCents: z.number().int().positive().describe("Refund amount in cents"),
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
        () => _refundCharge(args),
      );
    } catch (e) {
      // Surface the policy outcome to the LLM as a string so it can
      // reason about the next step instead of hard-stopping the run.
      if (e instanceof PolicyDenied) return `Stryda denied refund: ${e.reason}`;
      if (e instanceof PendingApproval) return `Refund pending approval (${e.escalationId}): ${e.reason}`;
      throw e; // transport error or wrapped-tool failure → fail loud
    }
  },
});

// Demo run — invokes the agent loop with one tool available.
async function main() {
  const { text } = await generateText({
    model: openai("gpt-4o"),
    tools: { refund: refundTool },
    prompt: "Refund charge ch_abc123 for $42.00.",
    maxSteps: 3,
  });
  console.log(text);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
