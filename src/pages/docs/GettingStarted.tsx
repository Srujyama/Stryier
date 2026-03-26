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
  Clock,
  Sparkles,
} from 'lucide-react';

const quickLinks = [
  {
    to: '/docs/workflow-builder',
    icon: Blocks,
    title: 'Workflow Builder',
    description: 'Drag-and-drop visual editor with 8 node types',
  },
  {
    to: '/docs/human-in-the-loop',
    icon: UserCheck,
    title: 'Human-in-the-Loop',
    description: 'Add approval gates to any node in your workflow',
  },
  {
    to: '/docs/cost-control',
    icon: DollarSign,
    title: 'Cost Control',
    description: 'Real-time tracking, budgets, and spending alerts',
  },
  {
    to: '/docs/api',
    icon: Code2,
    title: 'API Reference',
    description: 'REST API for workflows, executions, and templates',
  },
  {
    to: '/docs/integrations',
    icon: Plug,
    title: 'Integrations',
    description: 'Slack, email, webhooks, and HTTP requests',
  },
  {
    to: '/docs/templates',
    icon: LayoutTemplate,
    title: 'Templates',
    description: 'Pre-built workflows to get started fast',
  },
];

export default function GettingStarted() {
  return (
    <div className="space-y-12">
      {/* Hero */}
      <div>
        <div className="flex items-center gap-2 mb-3">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium bg-violet-50 text-violet-700 rounded-full">
            <Sparkles size={12} />
            v2.4 Released
          </span>
        </div>
        <h1 className="text-4xl font-bold text-slate-900 tracking-tight">
          Stryda Documentation
        </h1>
        <p className="mt-3 text-lg text-slate-500 leading-relaxed max-w-2xl">
          Build, deploy, and manage AI agent workflows with a visual editor.
          Stryda connects LLM-powered actions into reliable, auditable pipelines
          with human oversight and cost control built in.
        </p>
      </div>

      {/* What is Stryda */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-slate-900">What is Stryda?</h2>
        <p className="text-slate-600 leading-relaxed">
          Stryda is a workflow automation platform purpose-built for AI agents. Instead of
          writing brittle glue code between LLM calls, you compose workflows visually using
          a drag-and-drop canvas. Each node in your workflow can call Claude, GPT-4, or
          GPT-3.5, apply conditional logic, transform data, or wait for human approval
          before continuing.
        </p>
        <p className="text-slate-600 leading-relaxed">
          Unlike general-purpose automation tools, Stryda is designed around the unique
          challenges of AI workflows: unpredictable costs, hallucination risk, and the need
          for human judgment at critical decision points.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6">
          {[
            { icon: Zap, title: 'Fast to build', desc: 'Visual editor with 8 node types' },
            { icon: UserCheck, title: 'Safe to run', desc: 'Approval gates on any node' },
            { icon: Clock, title: 'Easy to scale', desc: 'Scheduling, cron, and webhooks' },
          ].map((item) => (
            <div
              key={item.title}
              className="border border-slate-200 rounded-xl p-4 space-y-2"
            >
              <div className="w-9 h-9 rounded-lg bg-violet-50 flex items-center justify-center">
                <item.icon size={18} className="text-violet-600" />
              </div>
              <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
              <p className="text-sm text-slate-500">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Quick start */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-slate-900">Quick Start</h2>
        <p className="text-slate-600 leading-relaxed">
          Get your first workflow running in under five minutes.
        </p>

        <ol className="space-y-4">
          {[
            {
              step: '1',
              title: 'Create an account',
              desc: 'Sign up at stryda.io or click "Try Demo" on the landing page for an instant sandbox environment.',
            },
            {
              step: '2',
              title: 'Create a new workflow',
              desc: 'From the dashboard, click "New Workflow" or choose a template from the library. Each workflow starts with a trigger node.',
            },
            {
              step: '3',
              title: 'Add nodes to the canvas',
              desc: 'Drag nodes from the toolbar onto the canvas: AI Action for LLM calls, Condition for branching, Output for results. Connect them by dragging edges between ports.',
            },
            {
              step: '4',
              title: 'Configure your AI model',
              desc: 'Select each AI node to configure the model (Claude 3.5 Sonnet, GPT-4o, GPT-3.5 Turbo), system prompt, temperature, and max tokens.',
            },
            {
              step: '5',
              title: 'Enable HITL if needed',
              desc: 'Toggle the "Require Approval" switch on any node. When the workflow reaches that node, it pauses and notifies you via Slack or email.',
            },
            {
              step: '6',
              title: 'Set a budget',
              desc: 'Go to Cost Control and set a daily or per-run budget. Stryda will halt execution if spending exceeds the cap.',
            },
            {
              step: '7',
              title: 'Deploy and run',
              desc: 'Click "Deploy" in the editor. Your workflow is now live and can be triggered manually, via API, on a schedule, or through a webhook.',
            },
          ].map((item) => (
            <li key={item.step} className="flex gap-4">
              <div className="w-8 h-8 shrink-0 rounded-full bg-violet-600 text-white flex items-center justify-center text-sm font-bold">
                {item.step}
              </div>
              <div>
                <h3 className="text-sm font-semibold text-slate-900">{item.title}</h3>
                <p className="text-sm text-slate-500 mt-0.5">{item.desc}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      {/* Navigation cards */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-slate-900">Explore the Docs</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {quickLinks.map((link) => (
            <Link
              key={link.to}
              to={link.to}
              className="group border border-slate-200 rounded-xl p-5 hover:border-violet-300 hover:shadow-sm transition-all duration-200"
            >
              <div className="flex items-start justify-between">
                <div className="w-10 h-10 rounded-lg bg-slate-50 group-hover:bg-violet-50 flex items-center justify-center transition-colors">
                  <link.icon
                    size={20}
                    className="text-slate-400 group-hover:text-violet-600 transition-colors"
                  />
                </div>
                <ArrowRight
                  size={16}
                  className="text-slate-300 group-hover:text-violet-500 group-hover:translate-x-0.5 transition-all"
                />
              </div>
              <h3 className="mt-3 text-sm font-semibold text-slate-900">{link.title}</h3>
              <p className="mt-1 text-sm text-slate-500">{link.description}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* Key concepts */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-slate-900">Key Concepts</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="text-left py-3 pr-4 font-semibold text-slate-900">Concept</th>
                <th className="text-left py-3 font-semibold text-slate-900">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">Workflow</td>
                <td className="py-3 text-slate-600">
                  A directed graph of nodes and edges that defines an automation pipeline. Each workflow has a single trigger and one or more output nodes.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">Node</td>
                <td className="py-3 text-slate-600">
                  A single step in a workflow. Stryda supports 8 node types: Trigger, AI Action, AI Decision, AI Transform, Condition, Output, Webhook, and Delay.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">Edge</td>
                <td className="py-3 text-slate-600">
                  A connection between two nodes that defines data flow. Edges carry the output of one node as input to the next.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">Execution</td>
                <td className="py-3 text-slate-600">
                  A single run of a workflow. Each execution has a unique ID, status, cost breakdown, and full audit log.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">Approval Gate</td>
                <td className="py-3 text-slate-600">
                  A human-in-the-loop checkpoint. When enabled on a node, execution pauses until a reviewer approves or rejects.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">Budget Cap</td>
                <td className="py-3 text-slate-600">
                  A spending limit (per-run or daily) that automatically halts workflow execution when exceeded.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
