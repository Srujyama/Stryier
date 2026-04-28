# Stryda × Raw OpenAI function-calling

Reference example — `packages/stryda-sdk-js/examples/openai_function_calling.ts`.

For tool-calling loops you write yourself against the OpenAI Chat Completions API. No agent framework required.

## Install

> **Pre-launch:** install `stryda-sdk` from the monorepo — see [SDK quickstart §0](../sdk-quickstart.md#0-install-the-sdk).

```bash
npm install openai stryda-sdk
export OPENAI_API_KEY=sk-...
export STRYDA_API_KEY=stryda_live_...
```

## Wrap each tool implementation

```ts
import OpenAI from "openai";
import { StrydaClient, governed, PolicyDenied, PendingApproval } from "stryda-sdk";

const openai = new OpenAI();
const stryda = new StrydaClient();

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
      },
      async () => {
        // Your real Stripe call.
        return { id: `re_${args.charge_id.slice(-3)}` };
      },
    );
    return JSON.stringify(result);
  } catch (e) {
    if (e instanceof PolicyDenied) return JSON.stringify({ error: "denied", reason: e.reason });
    if (e instanceof PendingApproval) return JSON.stringify({ error: "pending_approval", escalation_id: e.escalationId });
    throw e;
  }
}
```

The full example shows the manual function-calling loop (model proposes tool calls → we execute the governed wrapper → append the result → repeat).

## When to use this

- You're already managing the tool-call loop yourself.
- You want minimum dependency surface (just `openai` + `stryda-sdk`).
- You're integrating into a non-agent codebase that occasionally calls the LLM.

## See also

- [Quickstart](../sdk-quickstart.md)
- [Vercel AI SDK example](./vercel-ai.md)
- [OpenAI Agents SDK adapter](./openai-agents.md) (Python, official package)
