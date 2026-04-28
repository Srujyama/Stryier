/**
 * FrameworkSetupGuide — per-framework SDK setup, in-line on /developers.
 *
 * Mirrors ClientSetupGuide for the SDK side. Tabs for each supported
 * agent framework: install command, full working code snippet, the
 * common gotcha for that framework. Aimed at letting a buyer get from
 * "I've got an SDK key" to "my LangChain agent is governed" without
 * leaving the page.
 */

import { useState } from 'react';
import type { ReactNode } from 'react';
import { Terminal, CheckCircle2, AlertTriangle, ChevronRight, ExternalLink } from 'lucide-react';

export type Framework =
  | 'python_sync' | 'python_async' | 'typescript'
  | 'langchain' | 'langgraph' | 'crewai' | 'openai_agents'
  | 'vercel_ai' | 'mastra' | 'autogen' | 'pydantic_ai' | 'llamaindex';

interface FrameworkGuide {
  label: string;
  language: 'Python' | 'TypeScript';
  install: string;
  snippet: string;
  steps: ReactNode[];
  troubleshoot: { symptom: string; fix: ReactNode }[];
  /** Optional pointer to the package or example file. */
  source?: { name: string; href: string };
}

export const FRAMEWORK_GUIDES: Record<Framework, FrameworkGuide> = {
  python_sync: {
    label: 'Python',
    language: 'Python',
    install: 'pip install stryda-sdk',
    snippet: `import os
from stryda_sdk import StrydaClient, governed, DeniedError

# Reads STRYDA_API_KEY from the environment.
stryda = StrydaClient()

with governed(
    stryda,
    tool="payments.refund",
    action_type="payments.refund",
    args={"charge_id": "ch_abc", "amount_cents": 4200},
    cost_estimate=42.00,
) as decision:
    # If the policy denies, governed() raises DeniedError before we get here.
    refund = stripe.Refund.create(charge="ch_abc", amount=4200)
    decision.record_outcome(
        status="succeeded",
        cost_usd=42.00,
        provider_ref=refund.id,
    )`,
    steps: [
      <>Set <code className="font-mono">STRYDA_API_KEY=stryda_live_…</code> in your environment so the SDK reads it automatically. Generate a key in the API Keys section above.</>,
      <>Wrap the body of any tool call in a <code className="font-mono">with governed(...)</code> block. The decision object is yielded; record_outcome inside the block.</>,
      <>If the decision is <code>deny</code>, the context manager raises <code className="font-mono">DeniedError</code>. If <code>escalate</code>, it raises <code className="font-mono">PendingApprovalError</code>. Catch them at whatever level makes sense for your agent.</>,
    ],
    troubleshoot: [
      {
        symptom: '401 "Invalid API key" on every call.',
        fix: <>Either <code className="font-mono">STRYDA_API_KEY</code> is unset, points at a wrong/revoked key, or the key was minted as a stryda_live_* key but you're sending it as Bearer. The Python SDK uses x-api-key header automatically — just set the env var.</>,
      },
      {
        symptom: 'governed() raises DeniedError but I expected allow.',
        fix: <>Open the Decisions tab on the Dashboard. Filter by your agent_id. The latest row will show which scope or policy rule denied, and why. Either widen the rule or use a different action_type.</>,
      },
    ],
    source: { name: 'stryda-sdk-python', href: 'https://docs.stryda.ai/' },
  },

  python_async: {
    label: 'Python (async)',
    language: 'Python',
    install: 'pip install stryda-sdk',
    snippet: `import asyncio
from stryda_sdk import AsyncStrydaClient, agoverned

async def main():
    async with AsyncStrydaClient() as stryda:
        async with agoverned(
            stryda,
            tool="payments.refund",
            action_type="payments.refund",
            args={"charge_id": "ch_abc", "amount_cents": 4200},
            cost_estimate=42.00,
        ) as decision:
            refund = await stripe_async.refunds.create_async(
                charge="ch_abc", amount=4200,
            )
            await decision.record_outcome(
                status="succeeded",
                cost_usd=42.00,
                provider_ref=refund["id"],
            )

asyncio.run(main())`,
    steps: [
      <>Use <code className="font-mono">AsyncStrydaClient</code> + <code className="font-mono">agoverned</code> instead of the sync versions when your codebase is asyncio-native.</>,
      <>The HTTP transport is <code>httpx.AsyncClient</code> internally; concurrent governed() calls share the connection pool — safe to use across many tasks.</>,
      <>Don't share an <code className="font-mono">AsyncStrydaClient</code> across event loops. Construct one per app and reuse.</>,
    ],
    troubleshoot: [
      {
        symptom: '"Event loop is closed" errors on shutdown.',
        fix: <>You constructed the client outside <code>asyncio.run()</code> or didn't <code>await client.close()</code>. Use <code>async with AsyncStrydaClient()</code> as shown.</>,
      },
    ],
  },

  typescript: {
    label: 'TypeScript',
    language: 'TypeScript',
    install: 'npm install stryda-sdk',
    snippet: `import { StrydaClient, governed, DeniedError } from "stryda-sdk";
import Stripe from "stripe";

// Reads STRYDA_API_KEY from process.env.
const stryda = new StrydaClient();
const stripe = new Stripe(process.env.STRIPE_KEY!);

await governed(
  stryda,
  {
    tool: "payments.refund",
    actionType: "payments.refund",
    args: { charge_id: "ch_abc", amount_cents: 4200 },
    costEstimate: 42.00,
  },
  async () => {
    const refund = await stripe.refunds.create({
      charge: "ch_abc",
      amount: 4200,
    });
    return { id: refund.id };
  },
);`,
    steps: [
      <>Set <code className="font-mono">STRYDA_API_KEY</code> in your environment.</>,
      <>Pass the tool execution as a callback to <code className="font-mono">governed()</code>. The callback only runs if the decision is allow.</>,
      <>The return value of your callback is captured automatically and sent as the <code className="font-mono">provider_ref</code> in record_outcome.</>,
    ],
    troubleshoot: [
      {
        symptom: 'Type errors from `governed()` arguments.',
        fix: <>Check that you're using camelCase keys (<code>actionType</code>, <code>costEstimate</code>) — TypeScript SDK uses camelCase to match TS conventions; the Python SDK uses snake_case.</>,
      },
    ],
  },

  langchain: {
    label: 'LangChain',
    language: 'Python',
    install: 'pip install stryda-langchain',
    snippet: `import os
from langchain_core.tools import tool
from stryda_sdk import StrydaClient
from stryda_langchain import StrydaToolWrapper

stryda = StrydaClient()

@tool
def refund_charge(charge_id: str, amount_cents: int) -> dict:
    """Refund a Stripe charge."""
    return stripe.Refund.create(charge=charge_id, amount=amount_cents)

# Wrap once. The agent sees an identical tool — same name, description,
# args_schema. The call now flows through Stryda first.
governed_refund = StrydaToolWrapper(
    tool=refund_charge,
    action_type="payments.refund",
    stryda_client=stryda,
)

# Drop into your AgentExecutor in place of the raw tool.
agent = create_openai_tools_agent(llm, [governed_refund], prompt)`,
    steps: [
      <>Wrap any LangChain <code className="font-mono">BaseTool</code> with <code className="font-mono">StrydaToolWrapper</code>. The wrapper preserves the tool's name, description, and args_schema — the LLM sees the same surface.</>,
      <>On deny/escalate, the tool returns a readable string the LLM can react to (e.g. "denied: budget cap exceeded") — the agent course-corrects without crashing.</>,
      <>For agents you don't want to refactor, attach a <code className="font-mono">StrydaCallbackHandler</code> to your AgentExecutor instead — same effect, different integration point.</>,
    ],
    troubleshoot: [
      {
        symptom: 'Wrapping breaks tool schema introspection.',
        fix: <>StrydaToolWrapper subclasses BaseTool and re-exposes name/description/args_schema. If your introspection breaks, it's hitting the wrapped instance directly — pass <code>governed_refund</code> to the agent, not <code>refund_charge</code>.</>,
      },
    ],
    source: { name: 'docs.stryda.ai/integrations/langchain', href: 'https://docs.stryda.ai/integrations/langchain' },
  },

  langgraph: {
    label: 'LangGraph',
    language: 'Python',
    install: 'pip install stryda-langgraph',
    snippet: `import os
from langgraph.graph import StateGraph, MessagesState
from langgraph.prebuilt import ToolNode
from stryda_sdk import StrydaClient
from stryda_langgraph import stryda_policy_node

stryda = StrydaClient()

graph = StateGraph(MessagesState)
graph.add_node("agent", agent_llm_node)
graph.add_node(
    "policy_check",
    stryda_policy_node(
        stryda_client=stryda,
        action_type_map={
            "refund":     "payments.refund",
            "send_email": "comms.email_send",
        },
    ),
)
graph.add_node("tool_executor", ToolNode(tools))

graph.add_edge("agent", "policy_check")
graph.add_edge("policy_check", "tool_executor")
graph.add_edge("tool_executor", "agent")`,
    steps: [
      <>Add <code className="font-mono">stryda_policy_node</code> as a node in your state graph. Position it between the agent's LLM node and the tool-execution node.</>,
      <>The <code className="font-mono">action_type_map</code> arg routes each tool name to a Stryda action_type. Missing entries fall back to the tool name itself.</>,
      <>Parallel tool calls in a single turn aggregate into one allow/deny decision — no row-explosion in the ledger.</>,
    ],
    troubleshoot: [],
    source: { name: 'docs.stryda.ai/integrations/langgraph', href: 'https://docs.stryda.ai/integrations/langgraph' },
  },

  crewai: {
    label: 'CrewAI',
    language: 'Python',
    install: 'pip install stryda-crewai',
    snippet: `from pydantic import BaseModel, Field
from crewai import Agent, Task, Crew
from crewai.tools import BaseTool
from stryda_sdk import StrydaClient
from stryda_crewai import StrydaCrewToolWrapper

stryda = StrydaClient()

class RefundArgs(BaseModel):
    charge_id: str = Field(..., description="Stripe charge")
    amount_cents: int = Field(..., description="Refund amount cents")

class RefundTool(BaseTool):
    name: str = "issue_refund"
    description: str = "Refund a Stripe charge."
    args_schema: type[BaseModel] = RefundArgs
    def _run(self, charge_id: str, amount_cents: int) -> dict:
        return stripe.Refund.create(charge=charge_id, amount=amount_cents)

governed_refund = StrydaCrewToolWrapper(
    tool=RefundTool(),
    action_type="payments.refund",
    stryda_client=stryda,
)

finance_agent = Agent(
    role="Finance ops",
    goal="Process customer refunds within policy.",
    tools=[governed_refund],
)`,
    steps: [
      <>Wrap any CrewAI <code className="font-mono">BaseTool</code> with <code className="font-mono">StrydaCrewToolWrapper</code>.</>,
      <>The crew sees the same tool — wrapper preserves name, description, args_schema.</>,
    ],
    troubleshoot: [
      {
        symptom: 'pip install warns about pydantic version.',
        fix: <>CrewAI 1.14.3 pins <code>pydantic~=2.11.9</code>. Install succeeds; the wrapper works on either pydantic version. Pin <code>pydantic&gt;=2.11,&lt;2.12</code> in your project to silence the warning.</>,
      },
    ],
    source: { name: 'docs.stryda.ai/integrations/crewai', href: 'https://docs.stryda.ai/integrations/crewai' },
  },

  openai_agents: {
    label: 'OpenAI Agents SDK',
    language: 'Python',
    install: 'pip install stryda-openai-agents',
    snippet: `from agents import Agent, FunctionTool
from stryda_sdk import StrydaClient
from stryda_openai_agents import wrap_function_tool

stryda = StrydaClient()

def refund_charge(charge_id: str, amount_cents: int) -> dict:
    return stripe.Refund.create(charge=charge_id, amount=amount_cents)

raw = FunctionTool(
    name="refund_charge",
    description="Refund a Stripe charge.",
    on_invoke_tool=refund_charge,
    failure_error_function=None,  # see below
)

governed = wrap_function_tool(
    raw, action_type="payments.refund", stryda_client=stryda,
)
agent = Agent(name="Finance ops", tools=[governed])`,
    steps: [
      <>Wrap the FunctionTool with <code className="font-mono">wrap_function_tool</code>. Returns a new FunctionTool with same name/description/schema.</>,
      <>Set <code className="font-mono">failure_error_function=None</code> on the original tool so the OpenAI SDK doesn't swallow Stryda's deny errors — the agent needs to see them to course-correct.</>,
    ],
    troubleshoot: [
      {
        symptom: 'Agent gets a generic "tool failed" message instead of the policy reason.',
        fix: <>You forgot <code className="font-mono">failure_error_function=None</code> on the FunctionTool. The OpenAI SDK swallows tool exceptions by default; setting this to None makes them propagate.</>,
      },
    ],
    source: { name: 'docs.stryda.ai/integrations/openai-agents', href: 'https://docs.stryda.ai/integrations/openai-agents' },
  },

  vercel_ai: {
    label: 'Vercel AI SDK',
    language: 'TypeScript',
    install: 'npm install stryda-sdk',
    snippet: `import { tool } from "ai";
import { z } from "zod";
import { StrydaClient, governed, PolicyDenied } from "stryda-sdk";

const stryda = new StrydaClient();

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
          tool: "payments.refund",
          actionType: "payments.refund",
          args,
          costEstimate: args.amountCents / 100,
        },
        async () => {
          // Real Stripe call here.
          return { id: "re_abc" };
        },
      );
    } catch (e) {
      if (e instanceof PolicyDenied) return { error: "denied", reason: e.reason };
      throw e;
    }
  },
});`,
    steps: [
      <>Wrap your tool's <code className="font-mono">execute</code> body in <code className="font-mono">governed(...)</code>.</>,
      <>Catch <code className="font-mono">PolicyDenied</code> and return a structured error so the LLM sees the deny reason and adapts.</>,
    ],
    troubleshoot: [],
    source: { name: 'docs.stryda.ai/integrations/vercel-ai', href: 'https://docs.stryda.ai/integrations/vercel-ai' },
  },

  mastra: {
    label: 'Mastra',
    language: 'TypeScript',
    install: 'npm install stryda-sdk',
    snippet: `import { createTool } from "@mastra/core/tools";
import { z } from "zod";
import { StrydaClient, governed } from "stryda-sdk";

const stryda = new StrydaClient();

export const refundTool = createTool({
  id: "refund_charge",
  description: "Refund a Stripe charge.",
  inputSchema: z.object({
    chargeId: z.string(),
    amountCents: z.number().int().positive(),
  }),
  execute: async ({ context }) => {
    return await governed(
      stryda,
      {
        tool: "payments.refund",
        actionType: "payments.refund",
        args: context,
        costEstimate: context.amountCents / 100,
      },
      async () => ({ id: "re_abc" }),
    );
  },
});`,
    steps: [<>Same pattern as Vercel AI — wrap the execute body in <code className="font-mono">governed()</code>.</>],
    troubleshoot: [],
    source: { name: 'docs.stryda.ai/integrations/mastra', href: 'https://docs.stryda.ai/integrations/mastra' },
  },

  autogen: {
    label: 'AutoGen',
    language: 'Python',
    install: 'pip install stryda-sdk pyautogen',
    snippet: `from autogen import ConversableAgent
from stryda_sdk import StrydaClient, governed, DeniedError

stryda = StrydaClient()

def stryda_govern(fn, *, tool, action_type):
    def wrapped(**kwargs):
        try:
            with governed(
                stryda, tool=tool, action_type=action_type,
                args=kwargs, cost_estimate=kwargs.get("amount_cents", 0) / 100,
            ):
                return fn(**kwargs)
        except DeniedError as e:
            return {"error": "denied", "reason": e.reason}
    wrapped.__name__ = fn.__name__
    wrapped.__doc__ = fn.__doc__
    return wrapped

def refund_charge(charge_id, amount_cents):
    """Refund a Stripe charge."""
    return {"id": "re_abc"}

agent = ConversableAgent(name="finance", llm_config={"model": "gpt-4o"})
agent.register_for_execution(name="refund_charge")(
    stryda_govern(refund_charge, tool="stripe.refund", action_type="payments.refund")
)`,
    steps: [<>Wrap the executor-side function with the small <code className="font-mono">stryda_govern</code> helper. Works on both sides of a ConversableAgent pair.</>],
    troubleshoot: [],
    source: { name: 'docs.stryda.ai/integrations/autogen', href: 'https://docs.stryda.ai/integrations/autogen' },
  },

  pydantic_ai: {
    label: 'Pydantic AI',
    language: 'Python',
    install: 'pip install stryda-sdk pydantic-ai',
    snippet: `from pydantic_ai import Agent
from stryda_sdk import StrydaClient, governed, DeniedError

stryda = StrydaClient()
agent = Agent("openai:gpt-4o", system_prompt="You handle refunds.")

@agent.tool_plain
def refund_charge(charge_id: str, amount_cents: int) -> str:
    """Refund a Stripe charge.

    Returns the refund id, or the deny reason as a plain string so the
    LLM can read it and react.
    """
    try:
        with governed(
            stryda,
            tool="stripe.refund",
            action_type="payments.refund",
            args={"charge_id": charge_id, "amount_cents": amount_cents},
            cost_estimate=amount_cents / 100,
        ):
            return "re_abc"
    except DeniedError as e:
        return f"denied: {e.reason}"`,
    steps: [
      <>Use <code className="font-mono">@agent.tool_plain</code> (or <code className="font-mono">@agent.tool</code> with RunContext) and put the body inside <code className="font-mono">governed()</code>.</>,
      <>Return the deny reason as a string — Pydantic AI passes return values directly to the LLM, so the agent sees the reason and can course-correct.</>,
    ],
    troubleshoot: [],
    source: { name: 'docs.stryda.ai/integrations/pydantic-ai', href: 'https://docs.stryda.ai/integrations/pydantic-ai' },
  },

  llamaindex: {
    label: 'LlamaIndex',
    language: 'Python',
    install: 'pip install stryda-sdk llama-index llama-index-llms-openai',
    snippet: `from llama_index.core.tools import FunctionTool
from llama_index.core.agent import ReActAgent
from llama_index.llms.openai import OpenAI
from stryda_sdk import StrydaClient, governed, DeniedError

stryda = StrydaClient()

def issue_refund(charge_id: str, amount_cents: int) -> str:
    """Refund a Stripe charge."""
    try:
        with governed(
            stryda, tool="stripe.refund", action_type="payments.refund",
            args={"charge_id": charge_id, "amount_cents": amount_cents},
            cost_estimate=amount_cents / 100,
        ):
            return "re_abc"
    except DeniedError as e:
        return f"denied: {e.reason}"

governed_tool = FunctionTool.from_defaults(fn=issue_refund)
agent = ReActAgent.from_tools([governed_tool], llm=OpenAI(model="gpt-4o"))`,
    steps: [<>Use <code className="font-mono">FunctionTool.from_defaults</code> on a function whose body sits inside <code className="font-mono">governed()</code>.</>],
    troubleshoot: [],
    source: { name: 'docs.stryda.ai/integrations/llamaindex', href: 'https://docs.stryda.ai/integrations/llamaindex' },
  },
};

const TAB_GROUPS: { label: string; frameworks: Framework[] }[] = [
  { label: 'Direct SDK',         frameworks: ['python_sync', 'python_async', 'typescript'] },
  { label: 'Python frameworks',  frameworks: ['langchain', 'langgraph', 'crewai', 'openai_agents', 'autogen', 'pydantic_ai', 'llamaindex'] },
  { label: 'TypeScript frameworks', frameworks: ['vercel_ai', 'mastra'] },
];

export function FrameworkSetupGuide() {
  const [active, setActive] = useState<Framework>('python_sync');
  const guide = FRAMEWORK_GUIDES[active];

  return (
    <div className="space-y-4">
      {/* Tab strip — grouped */}
      <div className="border-b border-border">
        {TAB_GROUPS.map((group) => (
          <div key={group.label} className="flex items-center gap-1 py-2 overflow-x-auto">
            <span className="text-[10px] font-mono uppercase text-muted-foreground tracking-wider mr-2 shrink-0">
              {group.label}
            </span>
            {group.frameworks.map((fw) => (
              <button
                key={fw}
                onClick={() => setActive(fw)}
                className={`text-xs px-2.5 py-1 rounded transition-colors whitespace-nowrap ${
                  active === fw
                    ? 'bg-foreground text-background'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted'
                }`}
              >
                {FRAMEWORK_GUIDES[fw].label}
              </button>
            ))}
          </div>
        ))}
      </div>

      {/* Active framework body */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
        {/* Left column: code snippet */}
        <div className="lg:col-span-3 min-w-0 space-y-3">
          <div>
            <p className="text-[10px] font-mono uppercase text-muted-foreground mb-1">Install</p>
            <code className="block text-xs font-mono bg-muted border border-border rounded px-3 py-2">
              {guide.install}
            </code>
          </div>
          <div>
            <p className="text-[10px] font-mono uppercase text-muted-foreground mb-1">{guide.language}</p>
            <pre className="text-xs bg-muted border border-border rounded-md p-3 overflow-x-auto whitespace-pre">
              <code>{guide.snippet}</code>
            </pre>
          </div>
        </div>

        {/* Right column: steps + troubleshoot */}
        <div className="lg:col-span-2 min-w-0 space-y-4">
          <div>
            <p className="text-[10px] font-mono uppercase text-muted-foreground mb-2 flex items-center gap-1.5">
              <Terminal size={11} aria-hidden="true" /> Steps
            </p>
            <ol className="space-y-2 text-sm">
              {guide.steps.map((step, i) => (
                <li key={i} className="flex items-start gap-2">
                  <span className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border border-border text-[9px] font-mono">
                    {i + 1}
                  </span>
                  <div className="flex-1 leading-relaxed">{step}</div>
                </li>
              ))}
            </ol>
          </div>

          {guide.troubleshoot.length > 0 && (
            <div>
              <p className="text-[10px] font-mono uppercase text-muted-foreground mb-2 flex items-center gap-1.5">
                <AlertTriangle size={11} aria-hidden="true" /> Common issues
              </p>
              <ul className="space-y-2">
                {guide.troubleshoot.map((t, i) => (
                  <li key={i} className="rounded border border-border bg-muted/20 p-2.5">
                    <p className="text-xs font-medium mb-1 flex items-start gap-1.5">
                      <ChevronRight size={11} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span>{t.symptom}</span>
                    </p>
                    <div className="text-xs leading-relaxed text-muted-foreground pl-4">{t.fix}</div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {guide.source && (
            <a
              href={guide.source.href}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              {guide.source.name} <ExternalLink size={11} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    </div>
  );
}
