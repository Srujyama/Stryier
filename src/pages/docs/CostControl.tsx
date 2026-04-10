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
} from 'lucide-react';

function CodeBlock({ code, language = 'json' }: { code: string; language?: string }) {
  return (
    <div className="relative rounded-xl border border-border overflow-hidden bg-zinc-950 dark:bg-zinc-950">
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06] bg-white/[0.03]">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">{language}</span>
      </div>
      <pre className="p-4 overflow-x-auto text-sm leading-relaxed text-foreground">
        <code>{code}</code>
      </pre>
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
              <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
                <item.icon size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Cost breakdown */}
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

      {/* Budget caps */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Budget Caps</h2>
        <p className="text-muted-foreground leading-relaxed">
          Budget caps are hard limits that Stryda enforces automatically. When a cap is
          reached, execution is halted immediately — the current node completes, but no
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
            <tbody className="divide-y divide-white/[0.06]">
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">Per-run cap</td>
                <td className="py-3 pr-4 text-muted-foreground">Single execution</td>
                <td className="py-3 text-muted-foreground">
                  Execution stops with status <code className="px-1.5 py-0.5 bg-white/[0.06] text-foreground rounded text-xs font-mono">budget_exceeded</code>. Completed node outputs are preserved.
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
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">1</span>
            <span>Navigate to <strong>Cost Control</strong> in the sidebar or open a workflow's settings.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">2</span>
            <span>Set the <strong>Per-run budget</strong> (e.g. $0.50) and/or <strong>Daily budget</strong> (e.g. $10.00).</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">3</span>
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
              iconColor: 'text-muted-foreground',
              title: 'Warning threshold (configurable, default 80%)',
              desc: 'Sends a notification to configured channels. Execution continues normally.',
            },
            {
              icon: Pause,
              iconColor: 'text-muted-foreground',
              title: 'Critical threshold (configurable, default 95%)',
              desc: 'Sends an urgent notification. Execution still continues but you should review.',
            },
            {
              icon: Shield,
              iconColor: 'text-muted-foreground',
              title: 'Cap reached (100%)',
              desc: 'Execution is halted automatically. No further AI calls are made. A final notification is sent with the execution details.',
            },
          ].map((item, i) => (
            <div key={i} className="flex gap-4 items-start">
              <div className="w-8 h-8 shrink-0 rounded-lg bg-white/[0.04] border border-border flex items-center justify-center">
                <item.icon size={16} className={item.iconColor} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                <p className="text-sm text-muted-foreground mt-0.5">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Cost optimization tips */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Cost Optimization Tips</h2>
        <div className="space-y-3">
          {[
            {
              title: 'Use cheaper models for simple tasks',
              desc: 'GPT-3.5 Turbo costs 6x less than Claude 3.5 Sonnet per token. Use it for classification, extraction, and routing — save premium models for complex reasoning.',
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
          to="/docs/api"
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-muted-foreground transition-colors"
        >
          Next: API Reference
          <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
