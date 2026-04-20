import { Link } from 'react-router-dom';
import { docsPath } from '../../lib/docsHost';
import {
  Blocks,
  UserCheck,
  DollarSign,
  Code2,
  Plug,
  LayoutTemplate,
  ArrowRight,
  Zap,
  Shield,
  Brain,
  Bot,
  MessageSquare,
  Table2,
  FileText,
  Database,
  CheckCircle2,
  AlertTriangle,
  Info,
  Lightbulb,
  Terminal,
  Key,
  Layers,
  Workflow,
  Globe,
  Lock,
  Cpu,
  Sparkles,
  HelpCircle,
} from 'lucide-react';
import { useState } from 'react';

/* ── Reusable components ── */

function CodeBlock({ code, language = 'bash', title }: { code: string; language?: string; title?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code).catch(() => {});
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

const quickLinks = [
  { to: docsPath('/docs/workflow-builder'), icon: Blocks, title: 'Workflows & Policies', description: 'Visual workflow builder with governance policy enforcement at every step.' },
  { to: docsPath('/docs/human-in-the-loop'), icon: UserCheck, title: 'Approval Gates', description: 'Mid-execution human approval with configurable escalation and timeout policies.' },
  { to: docsPath('/docs/cost-control'), icon: DollarSign, title: 'Cost Governance', description: 'Per-run, per-agent, and per-team budget controls with automatic enforcement.' },
  { to: docsPath('/docs/api'), icon: Code2, title: 'API Reference', description: 'REST API for governance, policies, compliance, and runtime enforcement.' },
  { to: docsPath('/docs/integrations'), icon: Plug, title: 'Integrations', description: '5 live integrations (Slack, Gmail, Discord, Sheets, Outlook) with 220+ coming soon across 28 categories.' },
  { to: docsPath('/docs/templates'), icon: LayoutTemplate, title: 'Templates', description: 'Pre-built governance policy templates and workflow patterns.' },
];

const products = [
  {
    icon: Blocks,
    name: 'Workflows',
    desc: 'Visual drag-and-drop automation builder with 8 node types. Trigger via API, webhook, or schedule. AI actions, branching, HITL, and PDF output.',
    to: docsPath('/docs/workflow-builder'),
    color: 'text-violet-400',
    bgColor: 'bg-violet-500/10',
  },
  {
    icon: MessageSquare,
    name: 'Chatbots',
    desc: 'Deploy AI chatbots with a single script tag or iframe. Knowledge base support, custom styling, public page, and REST API for programmatic chat.',
    to: '/chatbots',
    color: 'text-blue-400',
    bgColor: 'bg-blue-500/10',
  },
  {
    icon: Bot,
    name: 'Agents',
    desc: 'Autonomous AI agents with tool access. ReAct-style execution with configurable actions, approval gates, cost limits, and memory integration.',
    to: '/agents',
    color: 'text-emerald-400',
    bgColor: 'bg-emerald-500/10',
  },
  {
    icon: Table2,
    name: 'Tables',
    desc: 'Structured data storage with inline editing, column types, and formulas. Connected to workflows and forms for automated data pipelines.',
    to: '/tables',
    color: 'text-amber-400',
    bgColor: 'bg-amber-500/10',
  },
  {
    icon: FileText,
    name: 'Forms',
    desc: 'Public forms with custom slugs, QR codes, and embed support. Submissions trigger workflows and populate tables automatically.',
    to: '/forms',
    color: 'text-rose-400',
    bgColor: 'bg-rose-500/10',
  },
  {
    icon: Database,
    name: 'Memory',
    desc: 'Persistent memory across workflows and agents. Basic keyword search on all plans; semantic search via Pinecone for context-aware AI responses.',
    to: '/memory',
    color: 'text-cyan-400',
    bgColor: 'bg-cyan-500/10',
  },
];

/* ── Page ── */

export default function GettingStarted() {
  return (
    <div className="space-y-14">
      {/* ── Hero ── */}
      <div>
        <div className="flex items-center gap-2.5 mb-4">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-violet-500/10 text-violet-400 rounded-full border border-violet-500/20">
            <Zap size={12} />
            Platform v3.0
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-emerald-500/10 text-emerald-400 rounded-full border border-emerald-500/20">
            <CheckCircle2 size={12} />
            Stable
          </span>
        </div>
        <h1 className="text-4xl sm:text-5xl font-bold text-foreground tracking-tight">
          Stryda Documentation
        </h1>
        <p className="mt-4 text-lg text-muted-foreground leading-relaxed max-w-2xl">
          AI governance with runtime enforcement. Define policies, enforce at execution, control costs,
          and maintain compliance across all your AI systems. This guide covers everything from
          governance setup to advanced API usage.
        </p>
      </div>

      {/* ── What is Stryda? ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">What is Stryda?</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda is an AI governance platform with runtime enforcement. Every agent action is
          evaluated against authorization scopes and governance policies before execution. Every
          decision is logged to a tamper-evident ledger and retained forever. Connect Zapier, n8n,
          Make, ElevenLabs, or Gumloop — Stryda discovers your agents, tracks their runs,
          and catches problems before they happen.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            {
              icon: Shield,
              title: 'Runtime Governance',
              desc: 'Every agent action checked against scopes, cost caps, and policies before execution. Anomaly detection halts stuck agents.',
              color: 'text-violet-400',
              bg: 'bg-violet-500/10',
            },
            {
              icon: Database,
              title: 'Forever Data Retention',
              desc: 'Every run, every step, every decision logged and kept forever. Browse it all in the Data Explorer. Export anytime.',
              color: 'text-blue-400',
              bg: 'bg-blue-500/10',
            },
            {
              icon: Plug,
              title: 'Platform Sync',
              desc: 'Connect Zapier, n8n, Make, ElevenLabs, Gumloop. Discover agents via API, pull run history, govern in real-time.',
              color: 'text-emerald-400',
              bg: 'bg-emerald-500/10',
            },
          ].map((item) => (
            <div key={item.title} className="border border-border rounded-xl p-5 space-y-3 hover:border-border/80 transition-colors">
              <div className={`w-10 h-10 rounded-lg ${item.bg} flex items-center justify-center`}>
                <item.icon size={20} className={item.color} />
              </div>
              <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── Prerequisites ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Prerequisites</h2>
        <p className="text-muted-foreground leading-relaxed">
          Before you begin, make sure you have the following:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            {
              icon: Globe,
              title: 'Stryda Account',
              desc: 'Sign up for free at stryda.ai to get started.',
            },
            {
              icon: Key,
              title: 'AI Provider API Key',
              desc: 'At least one key from Anthropic, OpenAI, or Google. Keys are encrypted at rest.',
            },
            {
              icon: Terminal,
              title: 'API Access (optional)',
              desc: 'Generate a Stryda API key in Settings > API Keys for programmatic access.',
            },
            {
              icon: Lock,
              title: 'Integrations (optional)',
              desc: 'Connect Slack, email, or webhooks for notifications and delivery.',
            },
          ].map((item) => (
            <div key={item.title} className="flex gap-3 p-4 rounded-xl border border-border">
              <div className="w-9 h-9 shrink-0 rounded-lg bg-muted/50 flex items-center justify-center">
                <item.icon size={16} className="text-muted-foreground" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                <p className="text-xs text-muted-foreground mt-0.5">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── Quick Start ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Quick Start</h2>
        <p className="text-muted-foreground leading-relaxed">
          Get your first automation running in under five minutes.
        </p>

        <Callout type="tip" title="Getting Started">
          Sign up for free at stryda.ai. You'll need at least one AI provider API key (Anthropic, OpenAI, or Google) to run workflows.
        </Callout>

        <ol className="space-y-5 mt-2">
          {[
            {
              step: '1',
              title: 'Create an account',
              desc: 'Go to stryda.ai and click "Sign Up". Enter your email and password, or use Google SSO. After signing in you will land on the dashboard with sample workflows, chatbots, and agents pre-loaded.',
            },
            {
              step: '2',
              title: 'Add your AI provider key',
              desc: 'Open Settings (gear icon, bottom-left) > API Keys. Click "Add Key", choose a provider (Anthropic, OpenAI, or Google), paste your key, and click Save. You need at least one key to run AI nodes. Keys are encrypted at rest.',
            },
            {
              step: '3',
              title: 'Create a workflow',
              desc: 'Click the "+ New Workflow" button on the Workflows page, or pick a template from the Templates gallery. The visual editor opens with a Trigger node on the canvas. Drag additional nodes (AI Action, Condition, Output, etc.) from the left toolbar.',
            },
            {
              step: '4',
              title: 'Configure AI nodes',
              desc: 'Click an AI Action node to open its settings panel. Select a model (e.g. Claude Sonnet 4), write your prompt, and optionally set temperature (0-1) and max tokens. Reference data from earlier nodes using {{node_id.output}} syntax.',
            },
            {
              step: '5',
              title: 'Test your workflow',
              desc: 'Click "Run" in the top-right to execute a test run. Watch each node light up as it completes. Check the Run History panel to inspect inputs, outputs, token usage, and cost for every step.',
            },
            {
              step: '6',
              title: 'Publish and integrate',
              desc: 'Click "Publish" to activate your workflow. Open the Integrate tab to copy API endpoints, cURL commands, JavaScript and Python snippets, or webhook URLs for triggering runs from external systems.',
            },
          ].map((item) => (
            <li key={item.step} className="flex gap-4">
              <div className="w-9 h-9 shrink-0 rounded-full bg-violet-600 text-white flex items-center justify-center text-sm font-bold shadow-lg shadow-violet-500/20">
                {item.step}
              </div>
              <div className="pt-1">
                <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                <p className="text-sm text-muted-foreground mt-1">{item.desc}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-4">
          <h3 className="text-sm font-semibold text-foreground mb-3">Run your first workflow via API</h3>
          <CodeBlock
            language="bash"
            code={`# Trigger a workflow run
curl -X POST https://stryda.ai/api/v1/workflows/YOUR_WORKFLOW_ID/run \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "input_data": {
      "prompt": "Summarize this customer email and classify priority"
    }
  }'`}
          />
        </div>

        <div className="mt-2">
          <CodeBlock
            language="javascript"
            title="Node.js"
            code={`const response = await fetch('https://stryda.ai/api/v1/workflows/YOUR_WORKFLOW_ID/run', {
  method: 'POST',
  headers: {
    'x-api-key': process.env.STRYDA_API_KEY,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    input_data: { prompt: 'Analyze this support ticket...' },
  }),
});

const run = await response.json();
console.log(run.run_id, run.status); // "run_abc123" "running"`}
          />
        </div>
      </section>

      {/* ── Common First Steps ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Common First Steps</h2>
        <p className="text-muted-foreground leading-relaxed">
          After signing up, here is the recommended path to get productive quickly:
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            {
              icon: Key,
              step: '1',
              title: 'Add your API key',
              desc: 'Go to Settings > API Keys and add at least one AI provider key (Anthropic, OpenAI, or Google). Without a key, AI nodes cannot execute.',
              color: 'text-violet-400',
              bg: 'bg-violet-500/10',
            },
            {
              icon: Workflow,
              step: '2',
              title: 'Create your first workflow',
              desc: 'Start from a template or build from scratch. Add a Trigger node, connect an AI Action node, and add an Output node to see results.',
              color: 'text-blue-400',
              bg: 'bg-blue-500/10',
            },
            {
              icon: Zap,
              step: '3',
              title: 'Run it',
              desc: 'Click "Run" to execute your workflow. Check the Run History panel to see the full execution trace, node outputs, and any errors.',
              color: 'text-emerald-400',
              bg: 'bg-emerald-500/10',
            },
            {
              icon: DollarSign,
              step: '4',
              title: 'Check your costs',
              desc: 'Open the Cost Control page to review per-run spend, set monthly budget caps, and configure spending alerts before going to production.',
              color: 'text-amber-400',
              bg: 'bg-amber-500/10',
            },
          ].map((item) => (
            <div key={item.step} className="flex gap-4 p-4 rounded-xl border border-border">
              <div className={`w-10 h-10 shrink-0 rounded-lg ${item.bg} flex items-center justify-center`}>
                <item.icon size={18} className={item.color} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-muted-foreground">Step {item.step}</span>
                </div>
                <h3 className="text-sm font-semibold text-foreground mt-0.5">{item.title}</h3>
                <p className="text-xs text-muted-foreground mt-1 leading-relaxed">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── Products ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Products</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda provides six products that work together as a unified platform.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {products.map((p) => (
            <Link
              key={p.name}
              to={p.to}
              className="group border border-border rounded-xl p-5 hover:border-violet-500/30 hover:shadow-lg hover:shadow-violet-500/5 transition-all duration-200"
            >
              <div className="flex items-center gap-3 mb-2">
                <div className={`w-9 h-9 rounded-lg ${p.bgColor} flex items-center justify-center`}>
                  <p.icon size={18} className={p.color} />
                </div>
                <h3 className="text-sm font-semibold text-foreground group-hover:text-violet-400 transition-colors">
                  {p.name}
                </h3>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{p.desc}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* ── Architecture Overview ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Architecture Overview</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda is built on a FastAPI backend with a React frontend. Here is how the pieces
          connect:
        </p>

        <div className="rounded-xl border border-border overflow-hidden">
          <div className="p-6 space-y-4">
            {[
              {
                icon: Layers,
                title: 'Frontend (React + Tailwind)',
                desc: 'Dashboard, workflow editor, chatbot builder, and docs. Communicates with the backend via REST API calls to /api/*.',
              },
              {
                icon: Cpu,
                title: 'Backend (FastAPI)',
                desc: 'Handles auth, CRUD for all 6 products, workflow execution, AI model routing, cost tracking, and HITL approval flow.',
              },
              {
                icon: Brain,
                title: 'AI Model Router',
                desc: 'Routes prompts to 25 models across Anthropic, OpenAI, and Google. Calculates token usage and cost per call in real time.',
              },
              {
                icon: Database,
                title: 'Data Layer',
                desc: 'PostgreSQL for structured data (workflows, tables, forms). Optional Pinecone integration for semantic memory search.',
              },
              {
                icon: Plug,
                title: 'Integrations Layer',
                desc: '5 live connectors (Slack, Gmail, Discord, Sheets, Outlook) with 220+ more planned. Webhook inbound/outbound, HTTP requests, and more.',
              },
              {
                icon: Shield,
                title: 'Safety & Governance',
                desc: 'HITL approval gates, per-run and monthly budget caps, spending alerts, API key management, and full audit logging.',
              },
            ].map((item, i) => (
              <div key={i} className="flex gap-4 items-start">
                <div className="w-10 h-10 shrink-0 rounded-lg bg-muted/50 border border-border flex items-center justify-center">
                  <item.icon size={18} className="text-muted-foreground" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                  <p className="text-sm text-muted-foreground mt-0.5">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <Callout type="info" title="API-First Design">
          Every action you can perform in the Stryda UI is available through the REST API. This
          means you can build custom dashboards, integrate with CI/CD pipelines, or automate
          Stryda management itself.
        </Callout>
      </section>

      {/* ── Explore the Docs ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Explore the Docs</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {quickLinks.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="group border border-border rounded-xl p-5 hover:border-violet-500/30 hover:shadow-lg hover:shadow-violet-500/5 transition-all duration-200"
            >
              <div className="flex items-start justify-between">
                <div className="w-10 h-10 rounded-lg bg-muted/50 group-hover:bg-violet-500/10 flex items-center justify-center transition-colors">
                  <link.icon size={20} className="text-muted-foreground group-hover:text-violet-400 transition-colors" />
                </div>
                <ArrowRight size={16} className="text-muted-foreground/30 group-hover:text-violet-400 group-hover:translate-x-0.5 transition-all" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-foreground group-hover:text-violet-400 transition-colors">
                {link.title}
              </h3>
              <p className="mt-1 text-sm text-muted-foreground">{link.description}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* ── Key Concepts ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Key Concepts</h2>
        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/30">
                <th className="text-left py-3 px-4 font-semibold text-foreground">Concept</th>
                <th className="text-left py-3 px-4 font-semibold text-foreground">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {[
                ['Workflow', 'A visual automation pipeline built from connected nodes. Triggered manually, via API, webhook, or schedule.'],
                ['Node', 'A single step in a workflow: Trigger, AI Action, AI Decision, AI Transform, Condition, Output, Webhook, or Delay.'],
                ['Chatbot', 'An AI chat interface deployable via script tag, iframe, or REST API. Supports knowledge bases and custom styling.'],
                ['Agent', 'An autonomous AI that uses tools (integrations) to complete tasks. ReAct-style reasoning with configurable limits.'],
                ['Memory', 'Persistent context storage with keyword and semantic search. All data retained forever.'],
                ['HITL Gate', 'Human-in-the-loop checkpoint. Execution pauses until a reviewer approves or rejects the pending step.'],
                ['Budget Cap', 'Per-run or monthly spending limit. Stryda auto-halts execution when the cap is reached.'],
                ['API Key', 'Authentication token for the REST API. Created in Settings > API Keys. Used via the x-api-key header.'],
                ['Webhook', 'Inbound HTTP endpoint that triggers a workflow. Supports HMAC-SHA256 signature verification.'],
                ['MCP Tools', 'Model Context Protocol tool definitions for AI coding assistants (Claude Code, Cursor, etc).'],
              ].map(([concept, desc]) => (
                <tr key={concept} className="hover:bg-muted/20 transition-colors">
                  <td className="py-3 px-4 font-medium text-foreground whitespace-nowrap">
                    <code className="px-1.5 py-0.5 bg-muted/50 rounded text-xs font-mono">{concept}</code>
                  </td>
                  <td className="py-3 px-4 text-muted-foreground">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── Supported AI Models ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Supported AI Models</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda routes prompts to 25 models across three providers. Choose the best model for
          each step based on quality, speed, and cost.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            {
              provider: 'Anthropic',
              color: 'text-orange-400',
              bgColor: 'bg-orange-500/10',
              borderColor: 'border-orange-500/20',
              models: ['Claude Opus 4', 'Claude Sonnet 4', 'Claude Sonnet 4.5', 'Claude Haiku 4.5'],
            },
            {
              provider: 'OpenAI',
              color: 'text-emerald-400',
              bgColor: 'bg-emerald-500/10',
              borderColor: 'border-emerald-500/20',
              models: ['GPT-4.1', 'GPT-4.1 Mini', 'GPT-4o', 'GPT-4o Mini', 'o3', 'o4-mini'],
            },
            {
              provider: 'Google',
              color: 'text-blue-400',
              bgColor: 'bg-blue-500/10',
              borderColor: 'border-blue-500/20',
              models: ['Gemini 2.5 Pro', 'Gemini 2.5 Flash', 'Gemini 2.0 Flash'],
            },
          ].map((g) => (
            <div key={g.provider} className={`rounded-xl border ${g.borderColor} p-5`}>
              <div className="flex items-center gap-2 mb-3">
                <Sparkles size={16} className={g.color} />
                <h3 className={`text-sm font-semibold ${g.color}`}>{g.provider}</h3>
              </div>
              <ul className="space-y-1.5">
                {g.models.map((m) => (
                  <li key={m} className="flex items-center gap-2 text-sm text-muted-foreground">
                    <div className={`w-1.5 h-1.5 rounded-full ${g.bgColor}`} />
                    {m}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      {/* ── Troubleshooting ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-2">
          <HelpCircle size={22} className="text-muted-foreground" />
          Troubleshooting
        </h2>
        <p className="text-muted-foreground leading-relaxed">
          Running into issues? Here are fixes for the most common problems new users encounter.
        </p>
        <div className="space-y-4">
          {[
            {
              problem: 'API key not working',
              solution: 'Go to Settings > API Keys and verify your key is saved and active. Make sure you are using the correct header: x-api-key (not Authorization). If using an AI provider key, confirm it has not expired or hit its rate limit on the provider\'s dashboard.',
              type: 'warning' as const,
            },
            {
              problem: 'Workflow won\'t run',
              solution: 'Check that you have added at least one AI provider API key in Settings. Free plan users without a BYOK (Bring Your Own Key) setup cannot execute AI nodes. Also verify the workflow is published -- draft workflows cannot be triggered via API or webhook.',
              type: 'warning' as const,
            },
            {
              problem: '"Failed to fetch" errors in the browser',
              solution: 'This usually means a stale browser cache. Hard-refresh your browser (Cmd+Shift+R on Mac, Ctrl+Shift+R on Windows/Linux) to clear the cache. If the error persists, check your network connection and try opening the app in an incognito window.',
              type: 'info' as const,
            },
            {
              problem: 'Workflow runs but produces empty output',
              solution: 'Open Run History and inspect each node\'s output. The most common cause is a missing or malformed prompt in the AI Action node. Make sure your prompt references upstream data correctly using {{node_id.output}} syntax.',
              type: 'info' as const,
            },
          ].map((item) => (
            <Callout key={item.problem} type={item.type} title={item.problem}>
              {item.solution}
            </Callout>
          ))}
        </div>
      </section>

      {/* ── Troubleshooting ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center"><HelpCircle size={16} className="text-amber-400" /></div>
          Troubleshooting
        </h2>
        <p className="text-muted-foreground leading-relaxed">
          Common issues beta testers encounter and how to fix them.
        </p>

        <div className="space-y-4">
          {[
            {
              q: '"Failed to fetch" on page load',
              a: 'This usually means Firebase authentication hasn\'t finished initializing when the page tries to call the API. Refresh the page — the auth token resolves within a second. If the issue persists, check your network connection or try logging out and back in.',
            },
            {
              q: 'AI features say "API key required"',
              a: 'Free-plan users need to add their own Anthropic, OpenAI, or Google API key in Settings > API Keys before using AI-powered workflow steps, agent runs, or chatbot creation. Stryda doesn\'t provide API keys — you bring your own (BYOK).',
            },
            {
              q: 'Workflow run shows "error" status',
              a: 'Click the run to expand its details. Common causes: invalid API key (check Settings > API Keys > Test), malformed prompt (check for unclosed template variables like {{input}}), or budget exceeded (increase the per-run budget in the workflow editor).',
            },
            {
              q: 'Pages show old content after an update',
              a: 'Your browser or Cloudflare may be serving a cached version. Hard-refresh with Ctrl+Shift+R (Windows) or Cmd+Shift+R (Mac). If using Cloudflare, cached assets expire within 2 hours.',
            },
            {
              q: 'Form submissions aren\'t appearing in the linked table',
              a: 'Make sure the form has a linked table configured in the form builder\'s Settings tab. Also verify that the form\'s field names match the table\'s column names exactly.',
            },
            {
              q: 'Chatbot embed script doesn\'t load',
              a: 'Verify the embed script uses the correct embed_id from the chatbot editor\'s Deploy tab. The chatbot must be in "deployed" status. Check the browser console for CORS errors if embedding on a different domain.',
            },
          ].map((faq) => (
            <div key={faq.q} className="border border-border rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 bg-muted/20">
                <h3 className="text-sm font-semibold text-foreground">{faq.q}</h3>
              </div>
              <div className="px-5 py-3.5">
                <p className="text-sm text-muted-foreground leading-relaxed">{faq.a}</p>
              </div>
            </div>
          ))}
        </div>

        <Callout type="info" title="Still stuck?">
          Join our community on <a href="https://www.reddit.com/r/StrydaAI/" target="_blank" rel="noreferrer" className="text-blue-400 hover:underline">Reddit</a> or
          email <a href="mailto:support@stryda.ai" className="text-blue-400 hover:underline">support@stryda.ai</a> for help.
          Include your browser console output (F12 &gt; Console) for faster debugging.
        </Callout>
      </section>

      {/* ── Next Steps ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Next Steps</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Link
            to={docsPath('/docs/workflow-builder')}
            className="group flex items-center gap-3 p-4 rounded-xl border border-border hover:border-violet-500/30 transition-all"
          >
            <div className="w-10 h-10 rounded-lg bg-violet-500/10 flex items-center justify-center">
              <Blocks size={18} className="text-violet-400" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-semibold text-foreground">Build your first workflow</h3>
              <p className="text-xs text-muted-foreground">Learn the visual editor and node types</p>
            </div>
            <ArrowRight size={16} className="text-muted-foreground/30 group-hover:text-violet-400 transition-colors" />
          </Link>
          <Link
            to={docsPath('/docs/api')}
            className="group flex items-center gap-3 p-4 rounded-xl border border-border hover:border-violet-500/30 transition-all"
          >
            <div className="w-10 h-10 rounded-lg bg-blue-500/10 flex items-center justify-center">
              <Code2 size={18} className="text-blue-400" />
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-sm font-semibold text-foreground">Explore the API</h3>
              <p className="text-xs text-muted-foreground">Programmatic access to all 6 products</p>
            </div>
            <ArrowRight size={16} className="text-muted-foreground/30 group-hover:text-violet-400 transition-colors" />
          </Link>
        </div>
      </section>
    </div>
  );
}
