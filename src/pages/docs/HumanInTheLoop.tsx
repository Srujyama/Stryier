import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowLeft,
  Shield,
  Bell,
  Clock,
  CheckCircle2,
  XCircle,
  Users,
  MessageSquare,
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

export default function HumanInTheLoop() {
  return (
    <div className="space-y-12">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-foreground tracking-tight">
          Human-in-the-Loop
        </h1>
        <p className="mt-3 text-lg text-muted-foreground leading-relaxed max-w-2xl">
          Add approval gates to any node in your workflow. Execution pauses until a
          human reviewer approves, rejects, or modifies the output before it reaches
          downstream nodes.
        </p>
      </div>

      {/* Why HITL */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Why Human-in-the-Loop?</h2>
        <p className="text-muted-foreground leading-relaxed">
          AI models are powerful but imperfect. They can hallucinate facts, misinterpret
          context, or produce outputs that are technically correct but wrong for your
          business. Human-in-the-loop (HITL) lets you insert checkpoints where a person
          reviews AI-generated outputs before they have real-world consequences.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          {[
            {
              icon: Shield,
              title: 'Risk mitigation',
              desc: 'Catch errors before they reach customers, databases, or external APIs.',
            },
            {
              icon: Users,
              title: 'Compliance & audit',
              desc: 'Every approval is logged with reviewer ID, timestamp, and optional comments.',
            },
            {
              icon: MessageSquare,
              title: 'Feedback loop',
              desc: 'Reviewers can edit AI outputs, creating training data for future improvement.',
            },
            {
              icon: Clock,
              title: 'Graceful timeouts',
              desc: 'Configure auto-approve or auto-reject after a deadline to prevent stalled workflows.',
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

      {/* Enabling HITL */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Enabling Approval Gates</h2>
        <p className="text-muted-foreground leading-relaxed">
          Any node in your workflow can have an approval gate. To enable one:
        </p>
        <ol className="space-y-3 text-sm text-muted-foreground">
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">1</span>
            <span>Click a node on the canvas to open its configuration panel.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">2</span>
            <span>Scroll to the <strong>Approval</strong> section and toggle <strong>Require Approval</strong> on.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">3</span>
            <span>Choose who can approve: <strong>Any team member</strong>, <strong>Specific users</strong>, or <strong>Roles</strong> (admin, reviewer).</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">4</span>
            <span>Optionally set a <strong>timeout</strong> with an auto-action (approve, reject, or skip).</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">5</span>
            <span>Configure <strong>notifications</strong>: Slack channel, email recipients, or both.</span>
          </li>
        </ol>
      </section>

      {/* Approval flow */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Approval Flow</h2>
        <p className="text-muted-foreground leading-relaxed">
          When execution reaches a node with an approval gate, the following sequence
          occurs:
        </p>

        <div className="space-y-3">
          {[
            {
              icon: Clock,
              iconColor: 'text-muted-foreground',
              title: 'Execution pauses',
              desc: 'The workflow enters a "waiting_for_approval" state. All downstream nodes are held.',
            },
            {
              icon: Bell,
              iconColor: 'text-muted-foreground',
              title: 'Notification sent',
              desc: 'Configured reviewers receive a notification via Slack, email, or both with a direct link to the approval page.',
            },
            {
              icon: MessageSquare,
              iconColor: 'text-muted-foreground',
              title: 'Reviewer inspects',
              desc: 'The reviewer sees the node\'s input data, the AI-generated output, model name, token usage, and cost. They can also view the full execution history up to that point.',
            },
            {
              icon: CheckCircle2,
              iconColor: 'text-muted-foreground',
              title: 'Approve',
              desc: 'The reviewer accepts the output as-is. Execution resumes with the original output.',
            },
            {
              icon: XCircle,
              iconColor: 'text-muted-foreground',
              title: 'Reject',
              desc: 'The reviewer rejects the output. Execution stops, and the workflow status becomes "rejected". You can optionally configure a fallback branch for rejected nodes.',
            },
          ].map((step, i) => (
            <div key={i} className="flex gap-4 items-start">
              <div className="w-8 h-8 shrink-0 rounded-lg bg-white/[0.04] border border-border flex items-center justify-center">
                <step.icon size={16} className={step.iconColor} />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-foreground">{step.title}</h3>
                <p className="text-sm text-muted-foreground mt-0.5">{step.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Editing outputs */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Editing Outputs Before Approval</h2>
        <p className="text-muted-foreground leading-relaxed">
          Reviewers aren't limited to approve/reject. They can <strong>edit the AI output</strong>{' '}
          before approving. This is useful when the AI gets 90% of the answer right but
          needs minor corrections — a common scenario with LLM-generated content.
        </p>
        <p className="text-muted-foreground leading-relaxed">
          Edited outputs are logged alongside the original, creating a diff that can be
          used for model evaluation and prompt refinement over time.
        </p>
      </section>

      {/* Configuration via API */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Configuring HITL via API</h2>
        <p className="text-muted-foreground leading-relaxed">
          You can enable and configure approval gates programmatically through the REST API:
        </p>

        <CodeBlock
          language="json"
          code={`PATCH /api/v1/workflows/:id/nodes/:nodeId

{
  "approval": {
    "enabled": true,
    "reviewers": {
      "type": "specific_users",
      "user_ids": ["user_abc123", "user_def456"]
    },
    "timeout": {
      "duration_minutes": 60,
      "auto_action": "approve"
    },
    "notifications": {
      "slack": {
        "channel": "#approvals",
        "mention_reviewers": true
      },
      "email": {
        "recipients": ["lead@company.com"]
      }
    }
  }
}`}
        />
      </section>

      {/* Approval via API */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Approving via API</h2>
        <p className="text-muted-foreground leading-relaxed">
          Approvals can be submitted through the UI or programmatically. This is useful
          for building custom approval interfaces or integrating with existing tools.
        </p>

        <CodeBlock
          language="json"
          code={`POST /api/v1/executions/:executionId/approvals

{
  "node_id": "ai_action_1",
  "action": "approve",
  "comment": "Looks good, approved for release.",
  "edited_output": null
}

// Response
{
  "id": "approval_xyz789",
  "execution_id": "exec_abc123",
  "node_id": "ai_action_1",
  "action": "approve",
  "reviewer": {
    "id": "user_abc123",
    "name": "Sarah Chen",
    "email": "sarah@company.com"
  },
  "comment": "Looks good, approved for release.",
  "created_at": "2025-01-15T14:32:00Z"
}`}
        />
      </section>

      {/* Best practices */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Best Practices</h2>
        <div className="space-y-3">
          {[
            {
              title: 'Gate high-impact nodes only',
              desc: 'Don\'t gate every node — focus on outputs that reach customers, modify databases, or trigger payments. Over-gating creates bottlenecks.',
            },
            {
              title: 'Set reasonable timeouts',
              desc: 'A 24-hour timeout with auto-reject is safer than no timeout. Stalled workflows consume resources and block dependent processes.',
            },
            {
              title: 'Use Slack notifications',
              desc: 'Email notifications are easy to miss. Slack delivers real-time alerts and lets reviewers approve directly from the notification (via the linked approval page).',
            },
            {
              title: 'Route to the right reviewers',
              desc: 'Use role-based assignment for recurring workflows. The person closest to the domain should review — not just the workflow creator.',
            },
            {
              title: 'Review the diff, not just the output',
              desc: 'When reviewing AI Transform nodes, compare the input and output to verify the transformation is correct, not just that the output looks plausible.',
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
          to="/docs/workflow-builder"
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft size={14} />
          Workflow Builder
        </Link>
        <Link
          to="/docs/cost-control"
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-muted-foreground transition-colors"
        >
          Next: Cost Control
          <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
