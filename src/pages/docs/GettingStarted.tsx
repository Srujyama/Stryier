import { Link } from 'react-router-dom';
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
} from 'lucide-react';

const quickLinks = [
  { to: '/docs/workflow-builder', icon: Blocks, title: 'Workflow Builder', description: 'Visual drag-and-drop editor with 8+ node types' },
  { to: '/docs/human-in-the-loop', icon: UserCheck, title: 'Human-in-the-Loop', description: 'Add approval gates to any step in your workflow' },
  { to: '/docs/cost-control', icon: DollarSign, title: 'Cost Control', description: 'Budgets, cost tracking, and spend alerts per workflow' },
  { to: '/docs/api', icon: Code2, title: 'API Reference', description: 'REST API and MCP tools for all 6 products' },
  { to: '/docs/integrations', icon: Plug, title: 'Integrations', description: '223 integrations across 27 categories' },
  { to: '/docs/templates', icon: LayoutTemplate, title: 'Templates', description: '29 pre-built workflows across 12 categories' },
];

export default function GettingStarted() {
  return (
    <div className="space-y-12">
      {/* Hero */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-violet-500/10 text-violet-400 rounded-full">
            <Zap size={12} />
            Platform v3.0
          </span>
        </div>
        <h1 className="text-4xl font-bold text-white tracking-tight">Stryda Documentation</h1>
        <p className="mt-3 text-lg text-zinc-500 leading-relaxed max-w-2xl">
          Build, deploy, and manage AI-powered automations with 6 products: Workflows, Chatbots,
          Agents, Tables, Forms, and AI Copilot. Connect 22 AI models from Anthropic, OpenAI, and
          Google with 223 integrations.
        </p>
      </div>

      {/* What is Stryda */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">What is Stryda?</h2>
        <p className="text-zinc-400 leading-relaxed">
          Stryda is a workflow automation platform purpose-built for AI. Instead of writing brittle
          glue code between LLM calls, you compose workflows visually, deploy chatbots with one
          script tag, run autonomous agents with tool access, and store structured data in tables
          and forms — all from a single platform with built-in cost control, human approval gates,
          and semantic memory.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6">
          {[
            { icon: Zap, title: '6 Products', desc: 'Workflows, Chatbots, Agents, Tables, Forms, Copilot' },
            { icon: Brain, title: '22 AI Models', desc: 'Claude Opus 4, Sonnet 4.5, GPT-4.1, Gemini 2.5 Pro' },
            { icon: Shield, title: 'Production-Ready', desc: 'HITL, budgets, audit trail, API keys, webhooks' },
          ].map((item) => (
            <div key={item.title} className="border border-white/10 rounded-xl p-4 space-y-2">
              <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
                <item.icon size={18} className="text-zinc-400" />
              </div>
              <h3 className="text-sm font-semibold text-white">{item.title}</h3>
              <p className="text-sm text-zinc-500">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Products overview */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Products</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            { icon: Blocks, name: 'Workflows', desc: 'Visual drag-and-drop automation builder. Trigger via API, webhook, or schedule. AI actions, conditions, HITL, PDF output.', to: '/workflows' },
            { icon: MessageSquare, name: 'Chatbots', desc: 'Deploy AI chatbots with one script tag. Knowledge base, custom styling, public page, REST API for programmatic chat.', to: '/chatbots' },
            { icon: Bot, name: 'Agents', desc: 'Autonomous AI agents with tool access. ReAct-style execution with configurable actions, approval gates, and cost limits.', to: '/agents' },
            { icon: Table2, name: 'Tables', desc: 'Structured data storage with inline editing. Connected to workflows and forms for automated data pipelines.', to: '/tables' },
            { icon: FileText, name: 'Forms', desc: 'Public forms with custom slugs, QR codes, and embed support. Submissions trigger workflows and populate tables.', to: '/forms' },
            { icon: Database, name: 'Memory', desc: 'Persistent memory across workflows and agents. Optional semantic search via Pinecone for context-aware AI responses.', to: '/memory' },
          ].map(p => (
            <Link key={p.name} to={p.to} className="border border-white/10 rounded-xl p-4 hover:border-zinc-500/30 transition-colors group">
              <div className="flex items-center gap-2 mb-1.5">
                <p.icon size={16} className="text-zinc-500" />
                <h3 className="text-sm font-semibold text-white">{p.name}</h3>
              </div>
              <p className="text-xs text-zinc-500">{p.desc}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Quick start */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Quick Start</h2>
        <p className="text-zinc-400 leading-relaxed">
          Get your first automation running in under five minutes.
        </p>

        <ol className="space-y-4">
          {[
            { step: '1', title: 'Create an account', desc: 'Sign up at stryda.ai or click "Try Demo" for an instant sandbox. Demo users can create and edit but not run workflows.' },
            { step: '2', title: 'Add your AI keys', desc: 'Go to Settings > API Keys and add your Anthropic, OpenAI, or Google Gemini key. Keys are encrypted at rest.' },
            { step: '3', title: 'Create a workflow', desc: 'Click "New Workflow" or start from a template. Drag AI Action, Condition, and Output nodes onto the canvas. Connect them by dragging edges between ports.' },
            { step: '4', title: 'Configure AI nodes', desc: 'Select each AI node to pick a model (Claude Opus 4, GPT-4.1, Gemini 2.5 Pro, etc.), write a prompt, and set temperature/tokens.' },
            { step: '5', title: 'Add approval gates', desc: 'Toggle "Require Approval" on any node. The workflow pauses at that step until you approve or reject.' },
            { step: '6', title: 'Set a budget', desc: 'Set per-run and monthly budget limits. Stryda halts execution if spending exceeds the cap.' },
            { step: '7', title: 'Publish and integrate', desc: 'Click "Publish" then "Integrate" to get API endpoints, cURL commands, JavaScript/Python code snippets, and webhook URLs.' },
          ].map((item) => (
            <li key={item.step} className="flex gap-4">
              <div className="w-8 h-8 shrink-0 rounded-full bg-violet-600 text-white flex items-center justify-center text-sm font-bold">
                {item.step}
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">{item.title}</h3>
                <p className="text-sm text-zinc-500 mt-0.5">{item.desc}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Navigation cards */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Explore the Docs</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {quickLinks.map((link) => (
            <Link key={link.to} to={link.to} className="group border border-white/10 rounded-xl p-5 hover:border-zinc-500/30 hover:shadow-sm transition-all duration-200">
              <div className="flex items-start justify-between">
                <div className="w-10 h-10 rounded-lg bg-white/[0.03] group-hover:bg-violet-500/10 flex items-center justify-center transition-colors">
                  <link.icon size={20} className="text-zinc-600 group-hover:text-violet-400 transition-colors" />
                </div>
                <ArrowRight size={16} className="text-zinc-700 group-hover:text-zinc-400 group-hover:translate-x-0.5 transition-all" />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-white">{link.title}</h3>
              <p className="mt-1 text-sm text-zinc-500">{link.description}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Key concepts */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Key Concepts</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/10">
                <th className="text-left py-3 pr-4 font-semibold text-white">Concept</th>
                <th className="text-left py-3 font-semibold text-white">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {[
                ['Workflow', 'A visual automation pipeline built from connected nodes. Triggered manually, via API, webhook, or schedule.'],
                ['Node', 'A single step: Trigger, AI Action, AI Decision, AI Transform, Condition, Output, Webhook, or Delay.'],
                ['Chatbot', 'An AI chat interface deployable via script tag, iframe, or REST API. Supports knowledge bases and custom styling.'],
                ['Agent', 'An autonomous AI that uses tools (integrations) to complete tasks. ReAct-style reasoning with configurable limits.'],
                ['Memory', 'Persistent context storage. Basic keyword search on all plans; semantic search (Pinecone) with Advanced Memory add-on.'],
                ['HITL Gate', 'Human-in-the-loop checkpoint. Execution pauses until a reviewer approves or rejects the pending step.'],
                ['Budget Cap', 'Per-run or monthly spending limit. Stryda auto-halts execution when the cap is reached.'],
                ['API Key', 'Authentication for the REST API. Create in Settings > API Keys. Use the x-api-key header.'],
                ['Webhook', 'Inbound HTTP endpoint that triggers a workflow when called. Supports HMAC signature verification.'],
                ['MCP Tools', 'Model Context Protocol tool definitions for AI coding assistants (Claude Code, Cursor, etc).'],
              ].map(([concept, desc]) => (
                <tr key={concept}>
                  <td className="py-3 pr-4 font-medium text-zinc-300 whitespace-nowrap">{concept}</td>
                  <td className="py-3 text-zinc-400">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* AI Models */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Supported AI Models</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { provider: 'Anthropic', models: ['Claude Opus 4', 'Claude Sonnet 4', 'Claude Sonnet 4.5', 'Claude Haiku 4.5'] },
            { provider: 'OpenAI', models: ['GPT-4.1', 'GPT-4.1 Mini', 'GPT-4o', 'GPT-4o Mini', 'o3', 'o4-mini'] },
            { provider: 'Google', models: ['Gemini 2.5 Pro', 'Gemini 2.5 Flash', 'Gemini 2.0 Flash'] },
          ].map(g => (
            <div key={g.provider} className="border border-white/10 rounded-xl p-4">
              <h3 className="text-sm font-semibold text-white mb-2">{g.provider}</h3>
              <ul className="space-y-1">
                {g.models.map(m => (
                  <li key={m} className="text-xs text-zinc-500">{m}</li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
