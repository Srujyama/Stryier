import { Link } from 'react-router-dom';
import {
  Zap,
  Brain,
  GitBranch,
  ArrowRightLeft,
  Filter,
  Send,
  Webhook,
  Clock,
  MousePointerClick,
  GripVertical,
  ArrowRight,
} from 'lucide-react';

const nodeTypes = [
  {
    name: 'Trigger',
    icon: Zap,
    color: 'bg-amber-50 text-amber-600',
    description:
      'The entry point of every workflow. A trigger defines how the workflow is invoked.',
    details:
      'Supports four trigger modes: manual (one-click from dashboard), API call (POST to a unique endpoint), cron schedule (standard cron syntax), and webhook (listens on a public URL for incoming payloads).',
  },
  {
    name: 'AI Action',
    icon: Brain,
    color: 'bg-violet-50 text-violet-600',
    description:
      'Sends a prompt to an LLM and returns the raw response text.',
    details:
      'Configure the model (Claude 3.5 Sonnet, Claude 3 Opus, GPT-4o, GPT-4 Turbo, GPT-3.5 Turbo), system prompt, temperature (0.0–2.0), and max tokens. The prompt can reference outputs from upstream nodes via {{node_id.output}} template syntax.',
  },
  {
    name: 'AI Decision',
    icon: GitBranch,
    color: 'bg-emerald-50 text-emerald-600',
    description:
      'Uses an LLM to choose between two or more branches based on input data.',
    details:
      'You write a decision prompt like "Should this support ticket be escalated?" and define labeled output branches (e.g. "escalate", "auto-reply"). The model returns a structured JSON choice, and execution continues down the matching branch.',
  },
  {
    name: 'AI Transform',
    icon: ArrowRightLeft,
    color: 'bg-blue-50 text-blue-600',
    description:
      'Transforms input data using an LLM — summarize, extract, translate, or reformat.',
    details:
      'Unlike AI Action, AI Transform enforces a JSON schema on the output. You define the expected shape (e.g. { "summary": "string", "sentiment": "positive|negative" }) and Stryda validates the LLM response automatically, retrying on schema violations.',
  },
  {
    name: 'Condition',
    icon: Filter,
    color: 'bg-orange-50 text-orange-600',
    description:
      'Deterministic if/else branching without calling an LLM.',
    details:
      'Evaluate expressions against upstream data. Supports operators: equals, not equals, contains, greater than, less than, regex match, is empty, and is not empty. Conditions are free — they don\'t consume any AI tokens.',
  },
  {
    name: 'Output',
    icon: Send,
    color: 'bg-pink-50 text-pink-600',
    description:
      'The terminal node that defines what the workflow returns.',
    details:
      'Map any upstream node outputs to the final result shape. Output nodes also control where results are delivered: return via API response, send to a webhook, post to Slack, or store in the execution log.',
  },
  {
    name: 'Webhook',
    icon: Webhook,
    color: 'bg-cyan-50 text-cyan-600',
    description:
      'Makes an HTTP request to an external service mid-workflow.',
    details:
      'Configure method (GET, POST, PUT, PATCH, DELETE), URL, headers, and body. The body supports template syntax to inject upstream data. Responses are parsed as JSON and made available to downstream nodes.',
  },
  {
    name: 'Delay',
    icon: Clock,
    color: 'bg-slate-100 text-slate-600',
    description:
      'Pauses execution for a fixed duration or until a specific time.',
    details:
      'Set a delay in seconds, minutes, hours, or days — or specify an absolute timestamp. Useful for rate-limiting API calls, scheduling follow-up actions, or implementing retry patterns with exponential backoff.',
  },
];

function CodeBlock({ code, language = 'json' }: { code: string; language?: string }) {
  return (
    <div className="relative rounded-xl border border-slate-200 bg-slate-50 overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-slate-200 bg-slate-100/50">
        <span className="text-xs font-medium text-slate-500 uppercase">{language}</span>
      </div>
      <pre className="p-4 overflow-x-auto text-sm leading-relaxed text-slate-700">
        <code>{code}</code>
      </pre>
    </div>
  );
}

export default function WorkflowBuilder() {
  return (
    <div className="space-y-12">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-slate-900 tracking-tight">
          Workflow Builder
        </h1>
        <p className="mt-3 text-lg text-slate-500 leading-relaxed max-w-2xl">
          The visual drag-and-drop editor is the core of Stryda. Compose AI-powered
          workflows by placing nodes on a canvas and connecting them with edges.
        </p>
      </div>

      {/* Canvas overview */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-slate-900">Canvas Overview</h2>
        <p className="text-slate-600 leading-relaxed">
          The workflow editor is built on a node-graph canvas. You interact with it using
          standard gestures:
        </p>
        <ul className="space-y-2">
          {[
            { icon: MousePointerClick, text: 'Click a node to select it and open its configuration panel on the right.' },
            { icon: GripVertical, text: 'Drag a node to reposition it on the canvas. The layout auto-saves.' },
            { icon: ArrowRight, text: 'Drag from a node\'s output port to another node\'s input port to create an edge.' },
          ].map((item, i) => (
            <li key={i} className="flex items-start gap-3 text-sm text-slate-600">
              <item.icon size={16} className="text-slate-400 mt-0.5 shrink-0" />
              {item.text}
            </li>
          ))}
        </ul>
        <p className="text-slate-600 leading-relaxed">
          The canvas supports zoom (scroll wheel), pan (click-drag on background), and
          multi-select (shift-click or selection rectangle). All changes are saved in real
          time.
        </p>
      </section>

      {/* Node types */}
      <section className="space-y-6">
        <h2 className="text-2xl font-semibold text-slate-900">Node Types</h2>
        <p className="text-slate-600 leading-relaxed">
          Stryda provides 8 node types. Every workflow starts with a Trigger and ends with
          one or more Output nodes. The nodes in between define your logic.
        </p>

        <div className="space-y-4">
          {nodeTypes.map((node) => (
            <div
              key={node.name}
              className="border border-slate-200 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-center gap-3">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center ${node.color}`}
                >
                  <node.icon size={18} />
                </div>
                <h3 className="text-base font-semibold text-slate-900">{node.name}</h3>
              </div>
              <p className="text-sm text-slate-700 font-medium">{node.description}</p>
              <p className="text-sm text-slate-500 leading-relaxed">{node.details}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Model configuration */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-slate-900">Model Configuration</h2>
        <p className="text-slate-600 leading-relaxed">
          Each AI node (AI Action, AI Decision, AI Transform) can use a different model.
          This lets you optimize for cost and quality within a single workflow — use GPT-3.5
          Turbo for cheap classification and Claude 3.5 Sonnet for complex reasoning.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="text-left py-3 pr-4 font-semibold text-slate-900">Model</th>
                <th className="text-left py-3 pr-4 font-semibold text-slate-900">Provider</th>
                <th className="text-left py-3 pr-4 font-semibold text-slate-900">Input Cost</th>
                <th className="text-left py-3 pr-4 font-semibold text-slate-900">Output Cost</th>
                <th className="text-left py-3 font-semibold text-slate-900">Best For</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">Claude 3.5 Sonnet</td>
                <td className="py-3 pr-4 text-slate-600">Anthropic</td>
                <td className="py-3 pr-4 text-slate-600">$3.00 / 1M tokens</td>
                <td className="py-3 pr-4 text-slate-600">$15.00 / 1M tokens</td>
                <td className="py-3 text-slate-600">Complex reasoning, long-form content</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">Claude 3 Opus</td>
                <td className="py-3 pr-4 text-slate-600">Anthropic</td>
                <td className="py-3 pr-4 text-slate-600">$15.00 / 1M tokens</td>
                <td className="py-3 pr-4 text-slate-600">$75.00 / 1M tokens</td>
                <td className="py-3 text-slate-600">Highest accuracy tasks</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">GPT-4o</td>
                <td className="py-3 pr-4 text-slate-600">OpenAI</td>
                <td className="py-3 pr-4 text-slate-600">$2.50 / 1M tokens</td>
                <td className="py-3 pr-4 text-slate-600">$10.00 / 1M tokens</td>
                <td className="py-3 text-slate-600">General-purpose, multimodal</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">GPT-4 Turbo</td>
                <td className="py-3 pr-4 text-slate-600">OpenAI</td>
                <td className="py-3 pr-4 text-slate-600">$10.00 / 1M tokens</td>
                <td className="py-3 pr-4 text-slate-600">$30.00 / 1M tokens</td>
                <td className="py-3 text-slate-600">Complex code, detailed analysis</td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">GPT-3.5 Turbo</td>
                <td className="py-3 pr-4 text-slate-600">OpenAI</td>
                <td className="py-3 pr-4 text-slate-600">$0.50 / 1M tokens</td>
                <td className="py-3 pr-4 text-slate-600">$1.50 / 1M tokens</td>
                <td className="py-3 text-slate-600">Classification, simple extraction</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Template syntax */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-slate-900">Template Syntax</h2>
        <p className="text-slate-600 leading-relaxed">
          Node prompts and configurations support a template syntax for referencing data
          from upstream nodes. Use double curly braces to inject values:
        </p>

        <CodeBlock
          language="template"
          code={`# Reference a node's output by its ID
Summarize the following text: {{trigger.output}}

# Access nested fields in structured outputs
The customer's sentiment is {{analyze.output.sentiment}}.
Draft a {{analyze.output.sentiment}} response.

# Use the special \`$run\` variable for execution metadata
Run ID: {{$run.id}}
Started at: {{$run.started_at}}`}
        />

        <p className="text-slate-600 leading-relaxed">
          Templates are resolved at runtime just before a node executes. If a referenced
          node hasn't run yet (e.g. due to branching), the template resolves to{' '}
          <code className="px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-xs font-mono">
            null
          </code>
          .
        </p>
      </section>

      {/* Scheduling */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-slate-900">Scheduling & Cron Triggers</h2>
        <p className="text-slate-600 leading-relaxed">
          Set your workflow to run on a recurring schedule using standard cron syntax. Open
          the Trigger node configuration and select "Schedule" as the trigger type.
        </p>

        <CodeBlock
          language="cron"
          code={`# Every weekday at 9am UTC
0 9 * * 1-5

# Every 30 minutes
*/30 * * * *

# First day of each month at midnight
0 0 1 * *

# Every Sunday at 6pm
0 18 * * 0`}
        />

        <p className="text-slate-600 leading-relaxed">
          Scheduled workflows receive a trigger payload containing the scheduled time and
          run count. You can access these in downstream prompts via{' '}
          <code className="px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-xs font-mono">
            {'{{trigger.scheduled_at}}'}
          </code>{' '}
          and{' '}
          <code className="px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-xs font-mono">
            {'{{trigger.run_number}}'}
          </code>
          .
        </p>
      </section>

      {/* Next link */}
      <div className="border-t border-slate-200 pt-6 flex justify-between items-center">
        <div />
        <Link
          to="/docs/human-in-the-loop"
          className="flex items-center gap-2 text-sm font-medium text-violet-600 hover:text-violet-700 transition-colors"
        >
          Next: Human-in-the-Loop
          <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
