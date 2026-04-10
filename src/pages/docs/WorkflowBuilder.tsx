import { Link } from 'react-router-dom';
import { useState } from 'react';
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
  ArrowLeft,
  UserCheck,
  DollarSign,
  Database,
  Info,
  Lightbulb,
  AlertTriangle,
  Settings,
  Play,
  Eye,
  Layers,
  Sparkles,
  CheckCircle2,
} from 'lucide-react';

/* ── Shared components ── */

function CodeBlock({ code, language = 'json', title }: { code: string; language?: string; title?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative rounded-xl border border-border overflow-hidden bg-zinc-950 dark:bg-zinc-950">
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06] bg-white/[0.03]">
        <span className="text-xs font-medium text-zinc-500 uppercase tracking-wide">{title || language}</span>
        <button
          onClick={handleCopy}
          className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors px-2 py-0.5 rounded hover:bg-white/[0.06]"
        >
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-sm leading-relaxed text-zinc-300">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function Callout({ type = 'info', title, children }: { type?: 'info' | 'tip' | 'warning'; title?: string; children: React.ReactNode }) {
  const styles = {
    info: {
      border: 'border-blue-500/20',
      bg: 'bg-blue-500/5',
      icon: <Info size={16} className="text-blue-400 shrink-0 mt-0.5" />,
      titleColor: 'text-blue-400',
    },
    tip: {
      border: 'border-emerald-500/20',
      bg: 'bg-emerald-500/5',
      icon: <Lightbulb size={16} className="text-emerald-400 shrink-0 mt-0.5" />,
      titleColor: 'text-emerald-400',
    },
    warning: {
      border: 'border-amber-500/20',
      bg: 'bg-amber-500/5',
      icon: <AlertTriangle size={16} className="text-amber-400 shrink-0 mt-0.5" />,
      titleColor: 'text-amber-400',
    },
  };
  const s = styles[type];
  return (
    <div className={`rounded-xl border ${s.border} ${s.bg} p-4 flex gap-3`}>
      {s.icon}
      <div className="min-w-0">
        {title && <p className={`text-sm font-semibold ${s.titleColor} mb-1`}>{title}</p>}
        <div className="text-sm text-muted-foreground leading-relaxed">{children}</div>
      </div>
    </div>
  );
}

/* ── Data ── */

const nodeTypes = [
  {
    name: 'Trigger',
    icon: Zap,
    color: 'text-yellow-400',
    bgColor: 'bg-yellow-500/10',
    borderColor: 'border-yellow-500/20',
    description: 'The entry point of every workflow. Defines how and when the workflow is invoked.',
    details: 'Supports four trigger modes: Manual (one-click from dashboard), API call (POST to a unique endpoint), Cron schedule (standard cron syntax), and Webhook (listens on a public URL for incoming JSON payloads).',
    example: `// Trigger node configuration
{
  "type": "trigger",
  "mode": "webhook",
  "config": {
    "path": "/wf_q8k2m1n4",
    "hmac_secret": "{{$secrets.WEBHOOK_SECRET}}",
    "allowed_ips": ["0.0.0.0/0"]
  }
}`,
  },
  {
    name: 'AI Action',
    icon: Brain,
    color: 'text-violet-400',
    bgColor: 'bg-violet-500/10',
    borderColor: 'border-violet-500/20',
    description: 'Sends a prompt to an LLM and returns the raw response text.',
    details: 'Configure the model (Claude Opus 4, Sonnet 4.5, GPT-4.1, Gemini 2.5 Pro, and 16 more), system prompt, temperature (0.0-2.0), and max tokens. The prompt can reference outputs from upstream nodes via {{node_id.output}} template syntax.',
    example: `// AI Action node configuration
{
  "type": "ai_action",
  "config": {
    "model": "claude-sonnet-4-5",
    "system_prompt": "You are a customer support agent.",
    "prompt": "Draft a reply to: {{trigger.output.message}}",
    "temperature": 0.7,
    "max_tokens": 500
  }
}`,
  },
  {
    name: 'AI Decision',
    icon: GitBranch,
    color: 'text-emerald-400',
    bgColor: 'bg-emerald-500/10',
    borderColor: 'border-emerald-500/20',
    description: 'Uses an LLM to choose between two or more branches based on input data.',
    details: 'Write a decision prompt like "Should this support ticket be escalated?" and define labeled output branches (e.g. "escalate", "auto-reply"). The model returns a structured JSON choice, and execution continues down the matching branch.',
    example: `// AI Decision node configuration
{
  "type": "ai_decision",
  "config": {
    "model": "gpt-4o-mini",
    "prompt": "Classify this ticket: {{trigger.output}}",
    "branches": [
      { "label": "urgent", "description": "Needs immediate human attention" },
      { "label": "normal", "description": "Can be auto-replied" },
      { "label": "spam", "description": "Junk or irrelevant" }
    ]
  }
}`,
  },
  {
    name: 'AI Transform',
    icon: ArrowRightLeft,
    color: 'text-blue-400',
    bgColor: 'bg-blue-500/10',
    borderColor: 'border-blue-500/20',
    description: 'Transforms input data using an LLM -- summarize, extract, translate, or reformat.',
    details: 'Unlike AI Action, AI Transform enforces a JSON schema on the output. Define the expected shape and Stryda validates the LLM response automatically, retrying on schema violations up to 3 times.',
    example: `// AI Transform node configuration
{
  "type": "ai_transform",
  "config": {
    "model": "claude-sonnet-4-5",
    "prompt": "Extract key data from: {{trigger.output}}",
    "output_schema": {
      "summary": "string",
      "sentiment": "positive | negative | neutral",
      "priority": "number (1-5)",
      "action_items": "string[]"
    }
  }
}`,
  },
  {
    name: 'Condition',
    icon: Filter,
    color: 'text-orange-400',
    bgColor: 'bg-orange-500/10',
    borderColor: 'border-orange-500/20',
    description: 'Deterministic if/else branching without calling an LLM. Zero cost.',
    details: 'Evaluate expressions against upstream data. Supports operators: equals, not equals, contains, greater than, less than, regex match, is empty, and is not empty. Conditions are free -- they do not consume any AI tokens.',
    example: `// Condition node configuration
{
  "type": "condition",
  "config": {
    "rules": [
      {
        "field": "{{classify.output.priority}}",
        "operator": "greater_than",
        "value": 3
      }
    ],
    "true_branch": "escalate_node",
    "false_branch": "auto_reply_node"
  }
}`,
  },
  {
    name: 'Output',
    icon: Send,
    color: 'text-rose-400',
    bgColor: 'bg-rose-500/10',
    borderColor: 'border-rose-500/20',
    description: 'The terminal node that defines what the workflow returns.',
    details: 'Map any upstream node outputs to the final result shape. Output nodes also control delivery: return via API response, send to a webhook, post to Slack, send an email, or store in the execution log.',
    example: `// Output node with Slack delivery
{
  "type": "output",
  "config": {
    "delivery": {
      "type": "slack",
      "channel": "#customer-alerts",
      "message": "*New ticket*\\nPriority: {{classify.output.priority}}\\nSummary: {{summarize.output}}"
    },
    "return_data": {
      "summary": "{{summarize.output}}",
      "priority": "{{classify.output.priority}}"
    }
  }
}`,
  },
  {
    name: 'Webhook',
    icon: Webhook,
    color: 'text-cyan-400',
    bgColor: 'bg-cyan-500/10',
    borderColor: 'border-cyan-500/20',
    description: 'Makes an HTTP request to an external service mid-workflow.',
    details: 'Configure method (GET, POST, PUT, PATCH, DELETE), URL, headers, and body. The body supports template syntax to inject upstream data. Responses are parsed as JSON and made available to downstream nodes.',
    example: `// Webhook node for CRM update
{
  "type": "webhook",
  "config": {
    "method": "POST",
    "url": "https://api.hubspot.com/contacts",
    "headers": {
      "Authorization": "Bearer {{$secrets.HUBSPOT_KEY}}"
    },
    "body": {
      "email": "{{trigger.output.email}}",
      "lead_score": "{{score.output.value}}"
    },
    "retry": { "max_attempts": 3, "backoff": "exponential" }
  }
}`,
  },
  {
    name: 'Delay',
    icon: Clock,
    color: 'text-gray-400',
    bgColor: 'bg-gray-500/10',
    borderColor: 'border-gray-500/20',
    description: 'Pauses execution for a fixed duration or until a specific time.',
    details: 'Set a delay in seconds, minutes, hours, or days -- or specify an absolute timestamp. Useful for rate-limiting API calls, scheduling follow-up actions, or implementing retry patterns with exponential backoff.',
    example: `// Delay node configuration
{
  "type": "delay",
  "config": {
    "duration": 300,
    "unit": "seconds"
  }
}`,
  },
];

/* ── Page ── */

export default function WorkflowBuilder() {
  return (
    <div className="space-y-14">
      {/* ── Header ── */}
      <div>
        <div className="flex items-center gap-2.5 mb-4">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-violet-500/10 text-violet-400 rounded-full border border-violet-500/20">
            <Blocks size={12} />
            Core Product
          </span>
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold text-foreground tracking-tight">
          Workflow Builder
        </h1>
        <p className="mt-3 text-lg text-muted-foreground leading-relaxed max-w-2xl">
          The visual drag-and-drop editor is the core of Stryda. Compose AI-powered workflows by
          placing nodes on a canvas and connecting them with edges. No code required -- but fully
          controllable via API.
        </p>
      </div>

      {/* ── Canvas Overview ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Canvas Overview</h2>
        <p className="text-muted-foreground leading-relaxed">
          The workflow editor is built on a node-graph canvas. You interact with it using standard
          gestures:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { icon: MousePointerClick, title: 'Click to select', desc: 'Click a node to open its configuration panel on the right.' },
            { icon: GripVertical, title: 'Drag to move', desc: 'Drag nodes to reposition them. Layout auto-saves in real time.' },
            { icon: ArrowRight, title: 'Connect nodes', desc: 'Drag from an output port to an input port to create an edge.' },
          ].map((item) => (
            <div key={item.title} className="flex gap-3 p-4 rounded-xl border border-border">
              <item.icon size={18} className="text-muted-foreground shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                <p className="text-xs text-muted-foreground mt-0.5">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
        <Callout type="tip" title="Canvas shortcuts">
          Scroll wheel to zoom, click-drag on background to pan, Shift+click or selection rectangle
          for multi-select. Press <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">Ctrl+Z</code> to
          undo and <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">Ctrl+Shift+Z</code> to redo.
        </Callout>
      </section>

      {/* ── Node Types ── */}
      <section className="space-y-6">
        <h2 className="text-2xl font-semibold text-foreground">Node Types</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda provides 8 node types. Every workflow starts with a <strong className="text-foreground">Trigger</strong> and
          ends with one or more <strong className="text-foreground">Output</strong> nodes. The nodes in between define your logic.
        </p>

        <div className="space-y-5">
          {nodeTypes.map((node) => (
            <div
              key={node.name}
              className={`rounded-xl border ${node.borderColor} overflow-hidden`}
            >
              <div className="p-5 space-y-3">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-lg ${node.bgColor} flex items-center justify-center`}>
                    <node.icon size={20} className={node.color} />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-foreground">{node.name}</h3>
                    <p className="text-sm text-muted-foreground">{node.description}</p>
                  </div>
                </div>
                <p className="text-sm text-muted-foreground leading-relaxed">{node.details}</p>
              </div>
              <div className="border-t border-border">
                <CodeBlock code={node.example} language="json" title={`${node.name} Example`} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── Human-in-the-Loop ── */}
      <section className="space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-amber-500/10 flex items-center justify-center">
            <UserCheck size={20} className="text-amber-400" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Human-in-the-Loop in Workflows</h2>
        </div>
        <p className="text-muted-foreground leading-relaxed">
          Any AI node can have an approval gate. When enabled, execution pauses at that node until a
          human reviewer approves, rejects, or edits the output. This is critical for high-stakes
          outputs like customer-facing emails, financial decisions, or content publishing.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            { title: 'Enable on any node', desc: 'Toggle "Require Approval" in the node config panel.' },
            { title: 'Choose reviewers', desc: 'Assign specific users, roles, or allow any team member.' },
            { title: 'Set timeouts', desc: 'Auto-approve or auto-reject after a configurable deadline.' },
            { title: 'Edit before approve', desc: 'Reviewers can modify AI output before it flows downstream.' },
          ].map((item) => (
            <div key={item.title} className="flex gap-3 p-3 rounded-lg border border-border">
              <CheckCircle2 size={16} className="text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-sm font-semibold text-foreground">{item.title}</h4>
                <p className="text-xs text-muted-foreground">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>

        <Callout type="info">
          For full details on approval flows, notifications, and the approval API, see the{' '}
          <Link to="/docs/human-in-the-loop" className="text-blue-400 underline underline-offset-2 hover:text-blue-300">
            Human-in-the-Loop
          </Link>{' '}
          documentation.
        </Callout>
      </section>

      {/* ── Cost Tracking ── */}
      <section className="space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-500/10 flex items-center justify-center">
            <DollarSign size={20} className="text-emerald-400" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Cost Tracking & Budget Controls</h2>
        </div>
        <p className="text-muted-foreground leading-relaxed">
          Every AI node reports its token usage and cost after execution. Stryda aggregates costs at
          the node, execution, and workflow level. You can set per-run and monthly budget caps that
          automatically halt execution when reached.
        </p>

        <CodeBlock
          language="json"
          title="Cost breakdown in execution response"
          code={`{
  "execution_id": "exec_abc123",
  "total_cost": 0.0847,
  "nodes": [
    { "node_id": "classify", "model": "gpt-4o-mini", "cost": 0.0006 },
    { "node_id": "analyze", "model": "claude-sonnet-4-5", "cost": 0.0606 },
    { "node_id": "summarize", "model": "gpt-4o", "cost": 0.0153 }
  ]
}`}
        />

        <Callout type="tip" title="Cost optimization">
          Use cheaper models for simple tasks (GPT-4o Mini for classification) and reserve premium
          models (Claude Opus 4) for complex reasoning. A single workflow can mix models across nodes.
        </Callout>
      </section>

      {/* ── Memory Integration ── */}
      <section className="space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-cyan-500/10 flex items-center justify-center">
            <Database size={20} className="text-cyan-400" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Memory Integration</h2>
        </div>
        <p className="text-muted-foreground leading-relaxed">
          Workflows can read from and write to the shared Memory store. This enables context-aware AI
          calls that reference past interactions, user preferences, or domain knowledge.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-4 rounded-xl border border-border space-y-2">
            <h4 className="text-sm font-semibold text-foreground">Reading memories</h4>
            <p className="text-xs text-muted-foreground">
              Enable "Inject Memories" on any AI node. Stryda searches your memory store (keyword or
              semantic) and injects relevant context into the system prompt automatically.
            </p>
          </div>
          <div className="p-4 rounded-xl border border-border space-y-2">
            <h4 className="text-sm font-semibold text-foreground">Writing memories</h4>
            <p className="text-xs text-muted-foreground">
              Add a "Save to Memory" action on any node output. The result is persisted to the memory
              store with configurable tags for future retrieval.
            </p>
          </div>
        </div>
      </section>

      {/* ── Template Syntax ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Template Syntax</h2>
        <p className="text-muted-foreground leading-relaxed">
          Node prompts and configurations support a template syntax for referencing data from
          upstream nodes. Use double curly braces to inject values:
        </p>

        <CodeBlock
          language="handlebars"
          title="Template examples"
          code={`# Reference a node's output by its ID
Summarize the following text: {{trigger.output}}

# Access nested fields in structured outputs
The customer sentiment is {{analyze.output.sentiment}}.
Draft a {{analyze.output.sentiment}} response.

# Use the special $run variable for execution metadata
Run ID: {{$run.id}}
Started at: {{$run.started_at}}

# Reference secrets (never exposed in logs)
API Key: {{$secrets.HUBSPOT_KEY}}`}
        />

        <Callout type="warning" title="Unresolved templates">
          If a referenced node hasn't run yet (e.g., due to branching), the template resolves
          to <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">null</code>.
          Use Condition nodes to guard against null values in branched workflows.
        </Callout>
      </section>

      {/* ── Scheduling ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Scheduling & Cron Triggers</h2>
        <p className="text-muted-foreground leading-relaxed">
          Set your workflow to run on a recurring schedule using standard cron syntax. Open the
          Trigger node configuration and select "Schedule" as the trigger type.
        </p>

        <CodeBlock
          language="cron"
          title="Common cron patterns"
          code={`# Every weekday at 9am UTC
0 9 * * 1-5

# Every 30 minutes
*/30 * * * *

# First day of each month at midnight
0 0 1 * *

# Every Sunday at 6pm
0 18 * * 0`}
        />
      </section>

      {/* ── Example Workflows ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Example Workflows</h2>
        <p className="text-muted-foreground leading-relaxed">
          Here are common workflow patterns to get you started:
        </p>

        <div className="space-y-4">
          {[
            {
              title: 'Customer Support Triage',
              desc: 'Classify incoming tickets, draft a response with AI, and route to the right team.',
              nodes: ['Webhook Trigger', 'AI Decision (classify)', 'Condition (priority)', 'AI Action (draft reply)', 'HITL Gate', 'Output (Slack + email)'],
              cost: '~$0.003/run',
            },
            {
              title: 'Content Moderation Pipeline',
              desc: 'Review user-generated content for policy violations with multi-category flagging.',
              nodes: ['Webhook Trigger', 'AI Transform (extract)', 'AI Decision (flag)', 'Condition (severity)', 'AI Action (explain)', 'Output (approve/flag)'],
              cost: '~$0.012/run',
            },
            {
              title: 'Lead Scoring & Routing',
              desc: 'Score inbound leads and route high-value ones to sales instantly.',
              nodes: ['Form Trigger', 'Webhook (enrich)', 'AI Transform (score)', 'Condition (threshold)', 'Output (sales/nurture)'],
              cost: '~$0.008/run',
            },
          ].map((wf) => (
            <div key={wf.title} className="rounded-xl border border-border p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-foreground">{wf.title}</h3>
                <span className="text-xs font-medium text-muted-foreground bg-muted/50 px-2 py-0.5 rounded-full">
                  {wf.cost}
                </span>
              </div>
              <p className="text-sm text-muted-foreground">{wf.desc}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                {wf.nodes.map((node, i) => (
                  <span key={i} className="flex items-center gap-1">
                    <span className="inline-flex px-2.5 py-1 text-xs font-medium bg-muted/50 text-foreground rounded-md border border-border">
                      {node}
                    </span>
                    {i < wf.nodes.length - 1 && (
                      <ArrowRight size={12} className="text-muted-foreground/40" />
                    )}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── API Usage ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Managing Workflows via API</h2>
        <p className="text-muted-foreground leading-relaxed">
          Every workflow operation is available programmatically through the REST API.
        </p>

        <div className="space-y-4">
          <CodeBlock
            language="bash"
            title="List all workflows"
            code={`curl https://stryda.ai/api/v1/workflows \\
  -H "x-api-key: YOUR_API_KEY"`}
          />

          <CodeBlock
            language="bash"
            title="Create a new workflow"
            code={`curl -X POST https://stryda.ai/api/v1/workflows \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "Support Triage v2",
    "description": "Classify and route support tickets"
  }'`}
          />

          <CodeBlock
            language="bash"
            title="Trigger a workflow run"
            code={`curl -X POST https://stryda.ai/api/v1/workflows/wf_abc123/run \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "input_data": {
      "ticket_subject": "Cannot access dashboard",
      "ticket_body": "I have been unable to log in since yesterday..."
    }
  }'`}
          />
        </div>

        <Callout type="info">
          For the complete endpoint reference including CRUD operations, run status, and node
          configuration, see the{' '}
          <Link to="/docs/api" className="text-blue-400 underline underline-offset-2 hover:text-blue-300">
            API Reference
          </Link>.
        </Callout>
      </section>

      {/* ── Navigation ── */}
      <div className="border-t border-border pt-6 flex justify-between items-center">
        <Link
          to="/docs"
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft size={14} />
          Introduction
        </Link>
        <Link
          to="/docs/human-in-the-loop"
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors group"
        >
          Next: Human-in-the-Loop
          <ArrowRight size={14} className="group-hover:translate-x-0.5 transition-transform" />
        </Link>
      </div>
    </div>
  );
}
