import { Link } from 'react-router-dom';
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
} from 'lucide-react';

function CodeBlock({ code, language = 'json' }: { code: string; language?: string }) {
  return (
    <div className="relative rounded-xl border border-border overflow-hidden bg-zinc-900 dark:bg-zinc-950">
      <div className="flex items-center justify-between px-4 py-2 border-b border-border bg-muted/30">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{language}</span>
      </div>
      <pre className="p-4 overflow-x-auto text-sm leading-relaxed text-foreground">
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
      "model": "gpt-3.5-turbo",
      "input_tokens": 850,
      "output_tokens": 120,
      "cost": 0.0006
    },
    {
      "node_id": "analyze",
      "model": "claude-3.5-sonnet",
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
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">Claude 3.5 Sonnet</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$3.00</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$15.00</td>
                <td className="py-3 text-muted-foreground">Complex analysis, code</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">Claude 3.5 Haiku</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$0.80</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$4.00</td>
                <td className="py-3 text-muted-foreground">Routing, extraction</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">GPT-3.5 Turbo</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$0.50</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$1.50</td>
                <td className="py-3 text-muted-foreground">Simple tasks, high volume</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">Gemini 1.5 Pro</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$1.25</td>
                <td className="py-3 pr-4 font-mono text-muted-foreground">$5.00</td>
                <td className="py-3 text-muted-foreground">Long context, multimodal</td>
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
    {"node": "analyze", "model": "claude-3.5-sonnet", "est_tokens": 6000, "est_cost": 0.033},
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
  "timestamp": "2025-01-15T10:00:00Z",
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
          code={`GET /api/v1/budget/spend?group_by=team&period=2025-01

{
  "period": "2025-01",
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

      {/* Navigation */}
      <div className="border-t border-border pt-6 flex justify-between items-center">
        <Link
          to="/docs/human-in-the-loop"
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft size={14} />
          Human-in-the-Loop
        </Link>
        <Link
          to="/docs/memory"
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          Next: Memory
          <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
