import { useState } from 'react';
import { Link } from 'react-router-dom';
import { docsPath } from '../../lib/docsHost';
import {
  ArrowRight,
  ArrowLeft,
  DollarSign,
  TrendingUp,
  AlertTriangle,
  BarChart3,
  Shield,
  Pause,
  Lightbulb,
  Zap,
  Users,
  Calculator,
  Settings,
  Bell,
  Activity,
  Key,
} from 'lucide-react';

function CodeBlock({ code, language = 'json' }: { code: string; language?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => { navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 2000); };
  return (
    <div className="relative rounded-xl border border-border overflow-hidden bg-zinc-950 dark:bg-zinc-950">
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06] bg-white/[0.03]">
        <span className="text-xs font-medium text-zinc-500 uppercase tracking-wide">{language}</span>
        <button onClick={handleCopy} className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors px-2 py-0.5 rounded hover:bg-white/[0.06]">
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-sm leading-relaxed text-zinc-300">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function Callout({ type = 'info', title, children }: { type?: 'info' | 'warning' | 'tip'; title: string; children: React.ReactNode }) {
  const config = {
    info: { icon: Lightbulb, bg: 'bg-blue-500/5', border: 'border-blue-500/20', iconColor: 'text-blue-500' },
    warning: { icon: AlertTriangle, bg: 'bg-amber-500/5', border: 'border-amber-500/20', iconColor: 'text-amber-500' },
    tip: { icon: Zap, bg: 'bg-emerald-500/5', border: 'border-emerald-500/20', iconColor: 'text-emerald-500' },
  };
  const c = config[type];
  return (
    <div className={`rounded-xl border ${c.border} ${c.bg} p-4`}>
      <div className="flex items-center gap-2 mb-2">
        <c.icon size={16} className={c.iconColor} />
        <h4 className="text-sm font-semibold text-foreground">{title}</h4>
      </div>
      <div className="text-sm text-muted-foreground leading-relaxed">{children}</div>
    </div>
  );
}

export default function CostControl() {
  return (
    <div className="space-y-12">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-foreground tracking-tight">Cost Control</h1>
        <p className="mt-3 text-lg text-muted-foreground leading-relaxed max-w-2xl">
          Track, budget, and cap AI spending in real time. Stryda calculates the cost of
          every LLM call as it happens and enforces limits before runaway workflows drain
          your budget.
        </p>
      </div>

      {/* How cost tracking works */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">How Cost Tracking Works</h2>
        <p className="text-muted-foreground leading-relaxed">
          Every AI node in a workflow generates a cost based on the model used, the number
          of input tokens (your prompt), and the number of output tokens (the model's
          response). Stryda tracks these costs at three levels:
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
          {[
            {
              icon: BarChart3,
              title: 'Per-node',
              desc: 'Each AI node reports its own token usage and cost after execution.',
            },
            {
              icon: TrendingUp,
              title: 'Per-execution',
              desc: 'The total cost of a single workflow run, summed across all AI nodes that fired.',
            },
            {
              icon: DollarSign,
              title: 'Per-workflow',
              desc: 'Aggregate spending for a workflow over any time window (day, week, month, all time).',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="border border-border rounded-xl p-4 space-y-2"
            >
              <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center">
                <item.icon size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* How Costs Are Calculated */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">How Costs Are Calculated</h2>
        <p className="text-muted-foreground leading-relaxed">
          Each AI call in a workflow tracks two values: <strong>input tokens</strong> (your
          prompt, system instructions, and any context sent to the model) and{' '}
          <strong>output tokens</strong> (the model's response). The cost of a single call
          is calculated using the model's per-token pricing:
        </p>

        <div className="border border-border rounded-xl p-5 bg-muted/30 space-y-3">
          <div className="flex items-center gap-2">
            <Calculator size={16} className="text-muted-foreground" />
            <h3 className="text-sm font-semibold text-foreground">Cost Formula</h3>
          </div>
          <code className="block text-sm font-mono text-foreground bg-zinc-900 dark:bg-zinc-950 rounded-lg px-4 py-3">
            cost = (input_tokens x model_input_price / 1,000,000) + (output_tokens x model_output_price / 1,000,000)
          </code>
        </div>

        <Callout type="info" title="Worked example">
          <strong>Claude Sonnet 4</strong> charges $3.00 per 1M input tokens and $15.00 per 1M
          output tokens. A call with 500 input tokens and 200 output tokens costs:
          <br />
          <code className="text-xs font-mono mt-1 inline-block">
            (500 x $3.00 / 1,000,000) + (200 x $15.00 / 1,000,000) = $0.0015 + $0.0030 = $0.0045
          </code>
        </Callout>
      </section>

      {/* Visual Cost Breakdown */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Cost Breakdown Diagram</h2>
        <p className="text-muted-foreground leading-relaxed">
          Here is how costs flow through a typical workflow execution:
        </p>

        <div className="border border-border rounded-xl p-6 bg-muted/30">
          <div className="flex flex-col gap-4">
            {/* Workflow bar */}
            <div className="flex items-center gap-3">
              <div className="w-28 text-xs font-medium text-muted-foreground text-right shrink-0">Workflow Total</div>
              <div className="flex-1 h-6 bg-muted rounded-full overflow-hidden flex">
                <div className="bg-blue-500 h-full" style={{ width: '10%' }} />
                <div className="bg-violet-500 h-full" style={{ width: '55%' }} />
                <div className="bg-emerald-500 h-full" style={{ width: '25%' }} />
                <div className="bg-amber-500 h-full" style={{ width: '10%' }} />
              </div>
              <span className="text-xs font-mono text-muted-foreground w-14 text-right">$0.085</span>
            </div>
            <div className="flex items-center gap-4 ml-32 text-[10px] flex-wrap">
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-blue-500" /> Classify ($0.001)</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-violet-500" /> Analyze ($0.061)</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500" /> Summarize ($0.015)</span>
              <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> Format ($0.008)</span>
            </div>
          </div>
        </div>
      </section>

      {/* Cost breakdown example */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Cost Breakdown Example</h2>
        <p className="text-muted-foreground leading-relaxed">
          Here's what a typical execution cost breakdown looks like in the API response:
        </p>

        <CodeBlock
          language="json"
          code={`{
  "execution_id": "exec_abc123",
  "total_cost": 0.0847,
  "total_input_tokens": 12450,
  "total_output_tokens": 3200,
  "nodes": [
    {
      "node_id": "classify",
      "model": "gpt-4o-mini",
      "input_tokens": 850,
      "output_tokens": 120,
      "cost": 0.0002
    },
    {
      "node_id": "analyze",
      "model": "claude-sonnet-4",
      "input_tokens": 8200,
      "output_tokens": 2400,
      "cost": 0.0606
    },
    {
      "node_id": "summarize",
      "model": "gpt-4o",
      "input_tokens": 3400,
      "output_tokens": 680,
      "cost": 0.0153
    }
  ]
}`}
        />
      </section>

      {/* Model Pricing Reference */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Model Pricing Reference</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda supports all major LLM providers. Costs are calculated using the following per-token rates:
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left py-3 pr-4 font-semibold text-foreground">Model</th>
                <th className="text-left py-3 pr-4 font-semibold text-foreground">Input (per 1M tokens)</th>
                <th className="text-left py-3 pr-4 font-semibold text-foreground">Output (per 1M tokens)</th>
                <th className="text-left py-3 font-semibold text-foreground">Best For</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">Claude Sonnet 4</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$3.00</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$15.00</td>
                <td className="py-3 text-muted-foreground">Complex analysis, code</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">Claude Haiku</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$1.00</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$5.00</td>
                <td className="py-3 text-muted-foreground">Routing, extraction, high volume</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">GPT-4o</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$2.50</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$10.00</td>
                <td className="py-3 text-muted-foreground">General purpose, reasoning</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">GPT-4o mini</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$0.15</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$0.60</td>
                <td className="py-3 text-muted-foreground">Fast tasks, classification</td>
              </tr>
            </tbody>
          </table>
        </div>

        <Callout type="info" title="Pricing updates">
          Model pricing can change as providers update their rates. Stryda automatically
          syncs the latest pricing so your cost calculations are always accurate.
        </Callout>
      </section>

      {/* Budget caps */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Budget Caps</h2>
        <p className="text-muted-foreground leading-relaxed">
          Budget caps are hard limits that Stryda enforces automatically. When a cap is
          reached, execution is halted immediately -- the current node completes, but no
          further nodes will fire.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left py-3 pr-4 font-semibold text-foreground">Cap Type</th>
                <th className="text-left py-3 pr-4 font-semibold text-foreground">Scope</th>
                <th className="text-left py-3 font-semibold text-foreground">Behavior When Hit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">Per-run cap</td>
                <td className="py-3 pr-4 text-muted-foreground">Single execution</td>
                <td className="py-3 text-muted-foreground">
                  Execution stops with status <code className="px-1.5 py-0.5 bg-muted text-foreground rounded text-xs font-mono">budget_exceeded</code>. Completed node outputs are preserved.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">Daily cap</td>
                <td className="py-3 pr-4 text-muted-foreground">All executions in a 24h window (UTC)</td>
                <td className="py-3 text-muted-foreground">
                  New executions are blocked until the next day. Running executions complete but no new AI calls are made.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">Monthly cap</td>
                <td className="py-3 pr-4 text-muted-foreground">All executions in a calendar month</td>
                <td className="py-3 text-muted-foreground">
                  Same as daily cap, but resets on the 1st of each month. Useful for aligning with billing cycles.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Budget Configuration */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Budget Configuration</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda provides four budget controls that work together to prevent unexpected
          spending. Configure them per-workflow or globally across your account.
        </p>

        <div className="space-y-3">
          {[
            {
              icon: Zap,
              title: 'Per-run budget',
              desc: 'Caps the maximum cost of a single workflow execution. Useful for catching runaway prompts or unexpectedly large inputs. Example: set to $0.50 so no single run can exceed that amount.',
            },
            {
              icon: Activity,
              title: 'Daily budget',
              desc: 'Limits the total AI spend across all runs in a 24-hour window (UTC). Prevents high-frequency triggers from accumulating costs unchecked. Example: $10/day for a support classification workflow.',
            },
            {
              icon: DollarSign,
              title: 'Monthly budget',
              desc: 'Sets an overall monthly spending cap that resets on the 1st of each month. Ideal for aligning AI costs with your billing cycle. Example: $200/month for a department.',
            },
            {
              icon: Bell,
              title: 'Alert threshold',
              desc: 'Sends a notification when spending reaches a configured percentage of any budget cap. Set thresholds at multiple levels (e.g. 80% warning, 95% critical) to give your team time to react.',
            },
          ].map((item, i) => (
            <div key={i} className="flex gap-4 items-start">
              <div className="w-8 h-8 shrink-0 rounded-lg bg-muted border border-border flex items-center justify-center">
                <item.icon size={16} className="text-muted-foreground" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                <p className="text-sm text-muted-foreground mt-0.5">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>

        <Callout type="warning" title="What happens when a budget is exceeded">
          When any budget cap is reached, the current AI node finishes processing but the
          run is immediately <strong>paused</strong>. No further AI calls are made, and the
          execution receives a <code className="px-1.5 py-0.5 bg-muted text-foreground rounded text-xs font-mono">budget_exceeded</code> status.
          A notification is sent to all configured alert channels (email, Slack, webhook)
          with details of the workflow, current spend, and cap that was hit. You can
          increase the budget and resume the run manually, or let it remain paused.
        </Callout>
      </section>

      {/* Setting budgets */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Setting Budgets</h2>
        <p className="text-muted-foreground leading-relaxed">
          Budgets can be configured per-workflow in the UI or via the API.
        </p>

        <h3 className="text-lg font-semibold text-foreground mt-6">Via the UI</h3>
        <ol className="space-y-2 text-sm text-muted-foreground">
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-muted text-muted-foreground flex items-center justify-center text-xs font-bold">1</span>
            <span>Navigate to <strong>Cost Control</strong> in the sidebar or open a workflow's settings.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-muted text-muted-foreground flex items-center justify-center text-xs font-bold">2</span>
            <span>Set the <strong>Per-run budget</strong> (e.g. $0.50) and/or <strong>Daily budget</strong> (e.g. $10.00).</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-muted text-muted-foreground flex items-center justify-center text-xs font-bold">3</span>
            <span>Optionally enable <strong>spending alerts</strong> at custom thresholds (e.g. notify at 80%).</span>
          </li>
        </ol>

        <h3 className="text-lg font-semibold text-foreground mt-6">Via the API</h3>
        <CodeBlock
          language="json"
          code={`PATCH /api/v1/workflows/:id/budget

{
  "per_run_cap": 0.50,
  "daily_cap": 10.00,
  "monthly_cap": 200.00,
  "alerts": [
    {
      "threshold_percent": 80,
      "channels": ["slack", "email"]
    },
    {
      "threshold_percent": 95,
      "channels": ["slack", "email"]
    }
  ]
}`}
        />

        <h3 className="text-lg font-semibold text-foreground mt-6">Via the Python SDK</h3>
        <CodeBlock
          language="python"
          code={`from stryda import StrydaClient

client = StrydaClient(api_key="sk-...")

# Set budget for a workflow
client.workflows.set_budget(
    workflow_id="wf_abc123",
    per_run_cap=0.50,
    daily_cap=10.00,
    monthly_cap=200.00,
    alerts=[
        {"threshold_percent": 80, "channels": ["slack"]},
        {"threshold_percent": 95, "channels": ["slack", "email"]},
    ],
)

# Get current spend summary
spend = client.budget.spend()
print(f"Month: {spend.total_month_spend} / {spend.budget_limit}")
print(f"Utilization: {spend.utilization_pct:.0f}%")

# Update global budget
client.budget.update(
    global_monthly_budget=500.00,
    alert_threshold_pct=75,
)`}
        />
      </section>

      {/* Cost Estimation */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Cost Estimation</h2>
        <p className="text-muted-foreground leading-relaxed">
          Before running a workflow at scale, use the cost estimation API to predict what
          a single execution will cost based on your prompt templates and expected input sizes.
        </p>

        <CodeBlock
          language="json"
          code={`POST /api/v1/workflows/:id/estimate

{
  "sample_input": {
    "customer_message": "I'd like a refund for order #12345...",
    "order_data": { "amount": 150.00, "items": 3 }
  }
}

// Response
{
  "estimated_cost": 0.042,
  "breakdown": [
    {"node": "classify", "model": "gpt-4o-mini", "est_tokens": 500, "est_cost": 0.001},
    {"node": "analyze", "model": "claude-sonnet-4", "est_tokens": 6000, "est_cost": 0.033},
    {"node": "respond", "model": "gpt-4o", "est_tokens": 1200, "est_cost": 0.008}
  ],
  "confidence": "medium",
  "note": "Actual costs may vary based on model response length."
}`}
        />

        <Callout type="tip" title="Estimate before scaling">
          Always run a cost estimation before enabling a trigger that could fire hundreds
          of times per day. A $0.04 per-run workflow running 1,000 times costs $40/day.
        </Callout>
      </section>

      {/* Alerts */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Spending Alerts</h2>
        <p className="text-muted-foreground leading-relaxed">
          Alerts notify you when spending approaches a budget cap, giving you time to
          intervene before execution is halted.
        </p>

        <div className="space-y-3">
          {[
            {
              icon: AlertTriangle,
              title: 'Warning threshold (configurable, default 80%)',
              desc: 'Sends a notification to configured channels. Execution continues normally.',
            },
            {
              icon: Pause,
              title: 'Critical threshold (configurable, default 95%)',
              desc: 'Sends an urgent notification. Execution still continues but you should review.',
            },
            {
              icon: Shield,
              title: 'Cap reached (100%)',
              desc: 'Execution is halted automatically. No further AI calls are made. A final notification is sent with the execution details.',
            },
          ].map((item, i) => (
            <div key={i} className="flex gap-4 items-start">
              <div className="w-8 h-8 shrink-0 rounded-lg bg-muted border border-border flex items-center justify-center">
                <item.icon size={16} className="text-muted-foreground" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                <p className="text-sm text-muted-foreground mt-0.5">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>

        <h3 className="text-lg font-semibold text-foreground mt-6">Webhook Alerts</h3>
        <p className="text-muted-foreground leading-relaxed">
          Receive budget alerts via webhooks for custom integrations:
        </p>

        <CodeBlock
          language="json"
          code={`// Webhook payload for budget.warning
{
  "event": "budget.warning",
  "timestamp": "2026-04-13T10:00:00Z",
  "data": {
    "workflow_id": "wf_abc123",
    "workflow_name": "Customer Support",
    "threshold_percent": 80,
    "current_spend": 160.00,
    "budget_limit": 200.00,
    "utilization_pct": 80.0
  }
}`}
        />
      </section>

      {/* Multi-Tenant Cost Tracking */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Multi-Tenant Cost Tracking</h2>
        <p className="text-muted-foreground leading-relaxed">
          For teams and organizations, Stryda supports tracking costs at the team, project,
          and individual user level. This enables chargebacks, departmental budgets, and
          per-client cost allocation.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            {
              icon: Users,
              title: 'Team budgets',
              desc: 'Assign budgets per team. Each team has its own monthly cap and alert thresholds.',
            },
            {
              icon: Activity,
              title: 'Cost allocation tags',
              desc: 'Tag workflows with cost centers (e.g. "engineering", "support") for reporting.',
            },
            {
              icon: BarChart3,
              title: 'Usage reports',
              desc: 'Export monthly usage reports by team, user, or cost center for billing reconciliation.',
            },
          ].map(item => (
            <div key={item.title} className="border border-border rounded-xl p-4 space-y-2">
              <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center">
                <item.icon size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.desc}</p>
            </div>
          ))}
        </div>

        <CodeBlock
          language="json"
          code={`GET /api/v1/budget/spend?group_by=team&period=2026-04

{
  "period": "2026-04",
  "total_spend": 847.32,
  "by_team": [
    {"team": "Engineering", "spend": 412.50, "budget": 500.00},
    {"team": "Customer Support", "spend": 234.82, "budget": 300.00},
    {"team": "Marketing", "spend": 200.00, "budget": 250.00}
  ]
}`}
        />
      </section>

      {/* Cost optimization tips */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Cost Optimization Tips</h2>
        <div className="space-y-3">
          {[
            {
              title: 'Use cheaper models for simple tasks',
              desc: 'GPT-4o mini costs 17x less than GPT-4o per token. Use it for classification, extraction, and routing -- save premium models for complex reasoning.',
            },
            {
              title: 'Minimize prompt length',
              desc: 'Input tokens are cheaper than output tokens, but they still add up. Keep system prompts concise and avoid including unnecessary context.',
            },
            {
              title: 'Set max_tokens on every AI node',
              desc: 'Without a limit, models can generate thousands of tokens. Set max_tokens to the minimum needed for your use case.',
            },
            {
              title: 'Use Condition nodes instead of AI Decision where possible',
              desc: 'If you can branch on a simple rule (e.g. "if amount > 1000"), use a free Condition node instead of an AI Decision node.',
            },
            {
              title: 'Review execution logs for waste',
              desc: 'The cost breakdown shows exactly which nodes are most expensive. Look for nodes with high token counts and optimize their prompts.',
            },
            {
              title: 'Cache repeated prompts',
              desc: 'If the same prompt is sent frequently with identical inputs, enable response caching to avoid redundant API calls.',
            },
          ].map((item, i) => (
            <div key={i} className="flex gap-3 items-start">
              <div className="w-1.5 h-1.5 rounded-full bg-muted-foreground mt-2 shrink-0" />
              <div>
                <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                <p className="text-sm text-muted-foreground mt-0.5">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>

        <Callout type="tip" title="Quick savings">
          The single biggest cost reduction you can make is switching classification and
          routing nodes from GPT-4o to GPT-4o mini. Most teams see 70-80% cost reduction
          with no quality loss on simple tasks.
        </Callout>
      </section>

      {/* Model Pricing Reference */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Model Pricing Reference</h2>
        <p className="text-muted-foreground leading-relaxed">
          Quick reference for commonly used models. Prices are per 1 million tokens (provider list prices, approximate).
        </p>

        <div className="overflow-hidden rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/20">
                <th className="text-left px-4 py-3 font-semibold text-foreground">Model</th>
                <th className="text-right px-4 py-3 font-semibold text-foreground">Input / 1M</th>
                <th className="text-right px-4 py-3 font-semibold text-foreground">Output / 1M</th>
                <th className="text-left px-4 py-3 font-semibold text-foreground">Best For</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {[
                { model: 'Claude Sonnet 4', input: '$3.00', output: '$15.00', use: 'General reasoning, complex tasks' },
                { model: 'Claude Haiku 4.5', input: '$1.00', output: '$5.00', use: 'Classification, routing, simple tasks' },
                { model: 'GPT-4.1', input: '$2.00', output: '$8.00', use: 'Versatile, good cost/quality ratio' },
                { model: 'GPT-4o mini', input: '$0.15', output: '$0.60', use: 'High-volume, low-cost tasks' },
                { model: 'Gemini 2.5 Pro', input: '$1.25', output: '$10.00', use: 'Long context, multimodal' },
                { model: 'Gemini 2.5 Flash', input: '$0.15', output: '$0.60', use: 'Fastest, cheapest option' },
              ].map(m => (
                <tr key={m.model}>
                  <td className="px-4 py-2.5 font-medium text-foreground">{m.model}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-muted-foreground">{m.input}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-muted-foreground">{m.output}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{m.use}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <Callout type="info" title="Prices may vary">
          These are approximate list prices. Check your provider dashboard for actual rates, which may differ with volume discounts or enterprise agreements.
        </Callout>
      </section>

      {/* BYOK Cost Savings */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">BYOK Cost Savings</h2>
        <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Key size={18} className="text-emerald-500" />
            <h3 className="text-base font-semibold text-foreground">Bring Your Own Key (BYOK)</h3>
          </div>
          <p className="text-sm text-muted-foreground leading-relaxed">
            With BYOK, you connect your own API keys from OpenAI, Anthropic, or other
            providers. AI calls are billed directly to your provider account at their
            published list price with <strong>no markup from Stryda</strong>. This gives
            you full control over billing, lets you take advantage of any volume discounts
            or committed-use agreements you have with your provider, and eliminates the
            per-token margin that managed-key plans include.
          </p>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Stryda still tracks token usage and enforces all budget caps regardless of
            whether you use managed keys or BYOK -- you get the same cost visibility
            and protection either way.
          </p>
          <p className="text-sm text-muted-foreground">
            Configure BYOK in <strong>Settings &rarr; API Keys</strong>. Add your Anthropic, OpenAI, or Google API key — each key is encrypted at rest and tested before saving.
          </p>
        </div>
      </section>

      {/* Navigation */}
      <div className="border-t border-border pt-6 flex justify-between items-center">
        <Link
          to={docsPath('/docs/human-in-the-loop')}
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft size={14} />
          Human-in-the-Loop
        </Link>
        <Link
          to={docsPath('/docs/memory')}
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          Next: Memory
          <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
