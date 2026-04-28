/**
 * Stryda × raw OpenAI function-calling
 *
 * Govern a hand-rolled tool-calling loop against the OpenAI Chat
 * Completions API. No agent framework — just the OpenAI SDK and Stryda
 * wrapping each tool execution.
 *
 * Install:
 *   npm install openai stryda-sdk
 *
 * Run:
 *   STRYDA_API_KEY=stryda_live_... tsx examples/openai_function_calling.ts
 */

import OpenAI from "openai";
import { StrydaClient, governed, PolicyDenied, PendingApproval } from "stryda-sdk";

const openai = new OpenAI(); // reads OPENAI_API_KEY
const stryda = new StrydaClient(); // reads STRYDA_API_KEY

// Tool schema as the OpenAI Chat Completions API wants it.
const tools: OpenAI.Chat.Completions.ChatCompletionTool[] = [
  {
    type: "function",
    function: {
      name: "refund_charge",
      description: "Refund a Stripe charge.",
      parameters: {
        type: "object",
        properties: {
          charge_id: { type: "string", description: "Stripe charge to refund" },
          amount_cents: { type: "integer", description: "Refund amount in cents" },
        },
        required: ["charge_id", "amount_cents"],
        additionalProperties: false,
      },
      strict: true,
    },
  },
];

// Governed tool implementation. The function takes the LLM-provided
// args and runs the underlying refund through Stryda. Returns whatever
// string the LLM should see as the tool result.
async function refundCharge(args: { charge_id: string; amount_cents: number }): Promise<string> {
  try {
    const result = await governed(
      stryda,
      {
        tool: "stripe.create_refund",
        actionType: "payments.refund",
        args,
        costEstimate: args.amount_cents / 100,
        agentId: "openai-billing-bot",
        idempotencyKey: `refund:${args.charge_id}:${args.amount_cents}`,
      },
      async () => {
        // Pretend Stripe call.
        return { id: `re_${args.charge_id.slice(-3)}`, amount_cents: args.amount_cents };
      },
    );
    return JSON.stringify(result);
  } catch (e) {
    if (e instanceof PolicyDenied) return JSON.stringify({ error: "denied", reason: e.reason });
    if (e instanceof PendingApproval) {
      return JSON.stringify({ error: "pending_approval", escalation_id: e.escalationId });
    }
    throw e;
  }
}

async function main() {
  const messages: OpenAI.Chat.Completions.ChatCompletionMessageParam[] = [
    { role: "user", content: "Refund charge ch_abc123 for $42.00." },
  ];

  // Manual function-calling loop: model proposes tools, we execute, append, repeat.
  for (let step = 0; step < 5; step++) {
    const res = await openai.chat.completions.create({
      model: "gpt-4o",
      messages,
      tools,
    });
    const msg = res.choices[0].message;
    messages.push(msg);

    if (!msg.tool_calls || msg.tool_calls.length === 0) {
      console.log(msg.content);
      return;
    }

    for (const call of msg.tool_calls) {
      if (call.function.name !== "refund_charge") continue;
      const args = JSON.parse(call.function.arguments);
      const result = await refundCharge(args);
      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: result,
      });
    }
  }
  console.log("(loop limit hit)");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
