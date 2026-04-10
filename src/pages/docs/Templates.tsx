import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Headphones,
  FileSearch,
  Shield,
  PenTool,
  TrendingUp,
  Globe,
  Brain,
  Users,
  Clock,
  Zap,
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

const templates = [
  {
    id: 'support-triage',
    name: 'Customer Support Triage',
    icon: Headphones,
    color: 'bg-zinc-500/10 text-muted-foreground',
    category: 'Support',
    nodes: 5,
    costPerRun: '$0.003',
    description:
      'Automatically classify incoming support tickets by priority and category, then route them to the right team. Uses GPT-3.5 for classification (cheap, fast) and an optional AI Action node with Claude for drafting a response.',
    nodeList: ['Trigger (webhook)', 'AI Action (classify)', 'Condition (priority check)', 'AI Action (draft reply)', 'Output (Slack + email)'],
    hitl: 'Approval gate on the draft reply node before sending to the customer.',
  },
  {
    id: 'content-moderation',
    name: 'Content Moderation Pipeline',
    icon: Shield,
    color: 'bg-zinc-500/10 text-muted-foreground',
    category: 'Moderation',
    nodes: 7,
    costPerRun: '$0.012',
    description:
      'Review user-generated content for policy violations. Flags content in multiple categories (spam, hate speech, NSFW, PII) and routes flagged items for human review.',
    nodeList: ['Trigger (webhook)', 'AI Transform (extract text)', 'AI Decision (flag categories)', 'Condition (severity threshold)', 'AI Action (explain violation)', 'Output (approved)', 'Output (flagged for review)'],
    hitl: 'Approval gate on flagged content before removal. Auto-approve clean content after 5 minutes.',
  },
  {
    id: 'lead-scoring',
    name: 'Lead Scoring & Routing',
    icon: TrendingUp,
    color: 'bg-zinc-500/10 text-muted-foreground',
    category: 'Sales',
    nodes: 6,
    costPerRun: '$0.008',
    description:
      'Score inbound leads based on company data, intent signals, and message content. Routes high-score leads to sales instantly, queues medium-score leads for nurturing.',
    nodeList: ['Trigger (webhook from form)', 'Webhook (enrich via Clearbit)', 'AI Transform (score lead)', 'Condition (score threshold)', 'Output (route to sales)', 'Output (add to nurture sequence)'],
    hitl: 'Optional approval on leads scored above 90 to verify before fast-tracking.',
  },
  {
    id: 'document-summarizer',
    name: 'Document Summarizer',
    icon: FileSearch,
    color: 'bg-zinc-500/10 text-muted-foreground',
    category: 'Productivity',
    nodes: 4,
    costPerRun: '$0.015',
    description:
      'Summarize long documents (PDFs, reports, meeting transcripts) into structured key points, action items, and a one-paragraph executive summary.',
    nodeList: ['Trigger (manual or API)', 'AI Transform (extract key points)', 'AI Action (generate executive summary)', 'Output (structured JSON + Slack)'],
    hitl: 'None by default. Enable on the executive summary node for sensitive documents.',
  },
  {
    id: 'blog-writer',
    name: 'Blog Post Generator',
    icon: PenTool,
    color: 'bg-zinc-500/10 text-muted-foreground',
    category: 'Content',
    nodes: 6,
    costPerRun: '$0.045',
    description:
      'Generate SEO-optimized blog posts from a topic and target keywords. Produces an outline, first draft, and final polished version with meta description.',
    nodeList: ['Trigger (manual)', 'AI Action (research & outline)', 'AI Action (write first draft)', 'AI Transform (SEO optimization)', 'AI Action (final polish)', 'Output (markdown + meta)'],
    hitl: 'Approval gate after the outline stage and after the final polish.',
  },
  {
    id: 'translation',
    name: 'Multi-Language Translation',
    icon: Globe,
    color: 'bg-zinc-500/10 text-muted-foreground',
    category: 'Localization',
    nodes: 5,
    costPerRun: '$0.020',
    description:
      'Translate content into multiple languages simultaneously. Includes a quality check step that compares back-translations to detect meaning drift.',
    nodeList: ['Trigger (API)', 'AI Transform (translate to target languages)', 'AI Transform (back-translate for QA)', 'AI Decision (quality pass/fail)', 'Output (translations JSON)'],
    hitl: 'Approval gate on translations that fail the back-translation quality check.',
  },
];

export default function Templates() {
  return (
    <div className="space-y-12">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-foreground tracking-tight">Templates</h1>
        <p className="mt-3 text-lg text-muted-foreground leading-relaxed max-w-2xl">
          Start from a proven workflow instead of a blank canvas. Templates are
          fully-configured workflows that you can clone and customize. Each template
          includes recommended model selections, HITL configuration, and cost estimates.
        </p>
      </div>

      {/* How templates work */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">How Templates Work</h2>
        <p className="text-muted-foreground leading-relaxed">
          Templates are read-only workflow blueprints maintained by the Stryda team and
          the community. When you instantiate a template, Stryda creates a new workflow in
          your account with all the nodes, edges, and configurations pre-filled. You own
          the resulting workflow entirely and can modify it however you like.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-4">
          {[
            { icon: Zap, title: 'One-click deploy', desc: 'Clone a template and deploy in under a minute.' },
            { icon: Brain, title: 'Optimized prompts', desc: 'Each template includes tested, production-grade prompts.' },
            { icon: Users, title: 'Community-driven', desc: 'Browse templates shared by other Stryda users.' },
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

      {/* Using templates via API */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Instantiate via API</h2>
        <p className="text-muted-foreground leading-relaxed">
          Use the{' '}
          <code className="px-1.5 py-0.5 bg-white/[0.06] text-foreground rounded text-xs font-mono">
            POST /templates/:id/instantiate
          </code>{' '}
          endpoint to create a workflow from a template programmatically. You can override
          any node configuration during instantiation.
        </p>

        <CodeBlock
          language="bash"
          code={`curl -X POST https://api.stryda.io/v1/templates/tpl_support_triage/instantiate \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "My Custom Support Triage",
    "overrides": {
      "nodes": {
        "draft_reply": {
          "config": {
            "model": "claude-3.5-sonnet",
            "temperature": 0.7
          },
          "approval": {
            "enabled": true,
            "timeout": { "duration_minutes": 30, "auto_action": "reject" }
          }
        }
      },
      "budget": {
        "per_run_cap": 0.25,
        "daily_cap": 15.00
      }
    }
  }'`}
        />
      </section>

      {/* Template catalog */}
      <section className="space-y-6">
        <h2 className="text-2xl font-semibold text-foreground">Template Catalog</h2>

        {templates.map((template) => (
          <div
            key={template.id}
            className="border border-border rounded-xl overflow-hidden"
          >
            <div className="px-6 py-5 space-y-3">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-lg flex items-center justify-center ${template.color}`}
                >
                  <template.icon size={20} />
                </div>
                <div>
                  <h3 className="text-base font-semibold text-foreground">
                    {template.name}
                  </h3>
                  <div className="flex items-center gap-3 mt-0.5">
                    <span className="text-xs font-medium text-muted-foreground">
                      {template.category}
                    </span>
                    <span className="text-xs text-muted-foreground/50">|</span>
                    <span className="text-xs text-muted-foreground">
                      {template.nodes} nodes
                    </span>
                    <span className="text-xs text-muted-foreground/50">|</span>
                    <span className="text-xs text-muted-foreground">
                      ~{template.costPerRun}/run
                    </span>
                  </div>
                </div>
              </div>

              <p className="text-sm text-muted-foreground leading-relaxed">
                {template.description}
              </p>

              <div className="mt-4">
                <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">
                  Node Pipeline
                </h4>
                <div className="flex flex-wrap items-center gap-1.5">
                  {template.nodeList.map((node, i) => (
                    <span key={i} className="flex items-center gap-1">
                      <span className="inline-flex px-2.5 py-1 text-xs font-medium bg-white/[0.06] text-foreground rounded-md">
                        {node}
                      </span>
                      {i < template.nodeList.length - 1 && (
                        <span className="text-muted-foreground/50 text-xs">&rarr;</span>
                      )}
                    </span>
                  ))}
                </div>
              </div>

              <div className="flex items-start gap-2 mt-3 p-3 bg-muted/30 border border-border rounded-lg">
                <Clock size={14} className="text-muted-foreground mt-0.5 shrink-0" />
                <div>
                  <span className="text-xs font-semibold text-muted-foreground">HITL Configuration: </span>
                  <span className="text-xs text-muted-foreground">{template.hitl}</span>
                </div>
              </div>
            </div>
          </div>
        ))}
      </section>

      {/* Creating your own templates */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Creating Your Own Templates</h2>
        <p className="text-muted-foreground leading-relaxed">
          Any workflow can be published as a template. This is useful for standardizing
          patterns across your team or sharing with the community.
        </p>

        <ol className="space-y-2 text-sm text-muted-foreground">
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">1</span>
            <span>Open the workflow you want to template in the editor.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">2</span>
            <span>Click <strong>Settings &gt; Publish as Template</strong>.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">3</span>
            <span>Add a name, description, category, and estimated cost per run.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">4</span>
            <span>Choose visibility: <strong>Private</strong> (your team only) or <strong>Public</strong> (community catalog).</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">5</span>
            <span>Click <strong>Publish</strong>. Your template is now available for instantiation.</span>
          </li>
        </ol>

        <CodeBlock
          language="json"
          code={`// Publish a template via API
POST /api/v1/templates

{
  "workflow_id": "wf_q8k2m1n4",
  "name": "Customer Support Triage",
  "description": "Classify and route support tickets automatically",
  "category": "support",
  "visibility": "public",
  "estimated_cost_per_run": 0.003
}

// Response
{
  "id": "tpl_support_triage",
  "name": "Customer Support Triage",
  "visibility": "public",
  "created_at": "2025-01-15T14:00:00Z"
}`}
        />
      </section>

      {/* Navigation */}
      <div className="border-t border-border pt-6 flex justify-between items-center">
        <Link
          to="/docs/integrations"
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft size={14} />
          Integrations
        </Link>
        <Link
          to="/docs"
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-muted-foreground transition-colors"
        >
          Back to Introduction
        </Link>
      </div>
    </div>
  );
}
