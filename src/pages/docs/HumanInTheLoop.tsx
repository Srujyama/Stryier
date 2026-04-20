import { useState } from 'react';
import { Link } from 'react-router-dom';
import { docsPath } from '../../lib/docsHost';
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
  AlertTriangle,
  Zap,
  Eye,
  GitBranch,
  BarChart3,
  Settings,
  Lightbulb,
  FileText,
  Database,
  CreditCard,
  Workflow,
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
              <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center">
                <item.icon size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Approval Lifecycle Flow Diagram */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Approval Lifecycle</h2>
        <p className="text-muted-foreground leading-relaxed">
          The following diagram shows the complete lifecycle of an approval request,
          from the moment an AI node triggers a gate to the final resolution.
        </p>

        <div className="border border-border rounded-xl p-6 bg-muted/30">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
            {[
              { icon: Zap, label: 'AI Node Executes', desc: 'Output generated', color: 'bg-primary/10 text-primary' },
              { icon: Shield, label: 'Gate Triggered', desc: 'Execution paused', color: 'bg-amber-500/10 text-amber-500' },
              { icon: Bell, label: 'Notification Sent', desc: 'Slack / Email', color: 'bg-blue-500/10 text-blue-500' },
              { icon: Eye, label: 'Human Reviews', desc: 'Inspect output', color: 'bg-violet-500/10 text-violet-500' },
              { icon: GitBranch, label: 'Decision Made', desc: 'Approve / Reject / Edit', color: 'bg-emerald-500/10 text-emerald-500' },
            ].map((step, i, arr) => (
              <div key={step.label} className="flex items-center gap-3">
                <div className="flex flex-col items-center text-center min-w-[100px]">
                  <div className={`w-12 h-12 rounded-xl flex items-center justify-center mb-2 ${step.color.split(' ')[0]}`}>
                    <step.icon size={20} className={step.color.split(' ')[1]} />
                  </div>
                  <p className="text-xs font-semibold text-foreground">{step.label}</p>
                  <p className="text-[10px] text-muted-foreground">{step.desc}</p>
                </div>
                {i < arr.length - 1 && (
                  <ArrowRight size={16} className="text-muted-foreground hidden sm:block shrink-0" />
                )}
              </div>
            ))}
          </div>

          {/* Branch outcomes */}
          <div className="mt-6 pt-4 border-t border-border">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="flex items-start gap-3 p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/10">
                <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-foreground">Approved</p>
                  <p className="text-[10px] text-muted-foreground">Workflow resumes with original or edited output</p>
                </div>
              </div>
              <div className="flex items-start gap-3 p-3 rounded-lg bg-red-500/5 border border-red-500/10">
                <XCircle size={16} className="text-red-500 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-foreground">Rejected</p>
                  <p className="text-[10px] text-muted-foreground">Workflow stops or takes fallback branch</p>
                </div>
              </div>
              <div className="flex items-start gap-3 p-3 rounded-lg bg-amber-500/5 border border-amber-500/10">
                <Clock size={16} className="text-amber-500 shrink-0 mt-0.5" />
                <div>
                  <p className="text-xs font-semibold text-foreground">Timeout</p>
                  <p className="text-[10px] text-muted-foreground">Auto-action triggers (approve, reject, or skip)</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Quick Start */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Quick Start: Add an Approval Gate in 60 Seconds</h2>
        <ol className="space-y-3">
          {[
            { step: '1', text: 'Open any workflow in the editor and click an AI Action node.' },
            { step: '2', text: 'In the right config panel, scroll to "Requires Approval" and toggle it on.' },
            { step: '3', text: 'Set the notification channel — Slack or email — so reviewers get pinged.' },
            { step: '4', text: 'Run the workflow. When execution hits the gate, it pauses and a notification is sent.' },
            { step: '5', text: 'Go to the Approvals page, review the AI output, then click Approve or Reject.' },
          ].map(s => (
            <li key={s.step} className="flex gap-3 items-start">
              <div className="w-7 h-7 shrink-0 rounded-full bg-violet-500/15 text-violet-400 flex items-center justify-center text-xs font-bold">{s.step}</div>
              <p className="text-sm text-muted-foreground pt-1">{s.text}</p>
            </li>
          ))}
        </ol>

        <CodeBlock language="bash" code={`# Approve a pending request via API
curl -X POST https://stryda.ai/api/approvals/APPROVAL_ID \\
  -H "x-api-key: YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"action": "approve"}'`} />
      </section>

      {/* Enabling HITL */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Enabling Approval Gates</h2>
        <p className="text-muted-foreground leading-relaxed">
          Any node in your workflow can have an approval gate. To enable one:
        </p>
        <ol className="space-y-3 text-sm text-muted-foreground">
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-muted text-muted-foreground flex items-center justify-center text-xs font-bold">1</span>
            <span>Click a node on the canvas to open its configuration panel.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-muted text-muted-foreground flex items-center justify-center text-xs font-bold">2</span>
            <span>Scroll to the <strong>Approval</strong> section and toggle <strong>Require Human Approval</strong> on.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-muted text-muted-foreground flex items-center justify-center text-xs font-bold">3</span>
            <span>Choose who can approve: <strong>Any team member</strong>, <strong>Specific users</strong>, or <strong>Roles</strong> (admin, reviewer).</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-muted text-muted-foreground flex items-center justify-center text-xs font-bold">4</span>
            <span>Optionally set a <strong>timeout</strong> with an auto-action (approve, reject, or skip).</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-muted text-muted-foreground flex items-center justify-center text-xs font-bold">5</span>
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
              title: 'Workflow pauses and saves state',
              desc: 'The workflow enters a "waiting_for_approval" state. All context -- inputs, outputs, and execution metadata -- is persisted to the database so nothing is lost, even if the reviewer takes hours to respond.',
            },
            {
              icon: Bell,
              title: 'Notification sent via Slack or email',
              desc: 'Configured reviewers receive a notification via Slack, email, or both with a direct link to the approval page. Slack notifications include an inline preview of the AI output.',
            },
            {
              icon: Eye,
              title: 'Appears in Approvals dashboard',
              desc: 'The pending approval is listed in the Approvals dashboard (accessible from the left sidebar). Reviewers can filter by workflow, priority, and age to triage approvals efficiently.',
            },
            {
              icon: MessageSquare,
              title: 'Reviewer sees full AI output and context',
              desc: 'The reviewer sees the node\'s input data, the AI-generated output, model name, token usage, and cost. They can also view the full execution history up to that point, including outputs from all upstream nodes.',
            },
            {
              icon: CheckCircle2,
              title: 'Approve -- workflow resumes from next node',
              desc: 'The reviewer accepts the output as-is (or edits it first). Execution resumes from the next downstream node with the approved output.',
            },
            {
              icon: XCircle,
              title: 'Reject -- workflow stops, logged in audit trail',
              desc: 'The reviewer rejects the output. Execution stops, and the workflow status becomes "rejected". The rejection reason and reviewer details are logged in the audit trail. You can optionally configure a fallback branch for rejected nodes.',
            },
            {
              icon: Clock,
              title: 'Timeout -- auto-reject after configured period',
              desc: 'If no reviewer acts within the configured timeout window, the approval is automatically rejected (or approved/skipped, depending on your timeout policy). This prevents workflows from stalling indefinitely.',
            },
          ].map((step, i) => (
            <div key={i} className="flex gap-4 items-start">
              <div className="w-8 h-8 shrink-0 rounded-lg bg-muted border border-border flex items-center justify-center">
                <step.icon size={16} className="text-muted-foreground" />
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
          needs minor corrections -- a common scenario with LLM-generated content.
        </p>
        <p className="text-muted-foreground leading-relaxed">
          Edited outputs are logged alongside the original, creating a diff that can be
          used for model evaluation and prompt refinement over time.
        </p>
        <Callout type="tip" title="Training data from edits">
          Every time a reviewer edits an AI output before approving, Stryda logs the original
          and edited versions. You can export these diffs to fine-tune prompts or build
          evaluation datasets for your AI models.
        </Callout>
      </section>

      {/* Real-World Examples */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Real-World Examples</h2>
        <p className="text-muted-foreground leading-relaxed">
          Here are concrete scenarios where HITL approval gates add critical safety:
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            {
              icon: CreditCard,
              title: 'Customer refund over $100',
              desc: 'An AI agent processes support tickets and initiates refunds. Any refund exceeding $100 triggers an approval gate. A finance team member reviews the refund amount, customer history, and reason before the payment API is called.',
            },
            {
              icon: FileText,
              title: 'Content publishing approval',
              desc: 'AI drafts blog posts or social media content from briefs. Before publishing to your CMS or social accounts, a content lead reviews tone, accuracy, and brand compliance via the approval gate.',
            },
            {
              icon: Database,
              title: 'Database migration approval',
              desc: 'An AI generates SQL migration scripts from schema change requests. A DBA reviews the generated SQL, checks for data loss risks, and approves before the migration runs against production.',
            },
            {
              icon: BarChart3,
              title: 'Financial report generation',
              desc: 'AI compiles quarterly financial reports from raw data. A CFO or controller reviews the AI-generated summaries, verifies key figures, and approves before the report is distributed to stakeholders.',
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

        {/* Detailed walkthrough */}
        <div className="mt-6 space-y-4">
          <h3 className="text-lg font-semibold text-foreground">Walkthrough: Customer Refund Over $100</h3>
          <p className="text-muted-foreground leading-relaxed">
            Here is the full end-to-end flow for the customer refund example, showing exactly
            how each component interacts:
          </p>
          <div className="border border-border rounded-xl p-5 space-y-4 bg-muted/20">
            <div className="space-y-3">
              {[
                {
                  step: '1',
                  text: 'A support ticket arrives via Zendesk integration. The AI Agent node reads the ticket, determines the customer is owed a $175 refund, and drafts a response email.',
                },
                {
                  step: '2',
                  text: 'The approval gate activates because the refund amount ($175) exceeds the $100 threshold. The workflow pauses and saves the AI-drafted email, refund amount, and customer context to the database.',
                },
                {
                  step: '3',
                  text: 'A Slack notification is sent to the #refund-approvals channel, tagging the finance manager. The notification includes the customer name, refund amount, and a link to the Approvals dashboard.',
                },
                {
                  step: '4',
                  text: 'The finance manager opens the approval in the dashboard (or clicks the Slack link). They see the full AI-drafted email, the customer\'s purchase history, and the reason for the refund.',
                },
                {
                  step: '5',
                  text: 'The manager approves the refund. The workflow resumes: the refund API is called, and the AI-drafted email is sent to the customer. The approval is logged in the audit trail with the manager\'s name and timestamp.',
                },
              ].map((item) => (
                <div key={item.step} className="flex gap-3 items-start">
                  <span className="w-6 h-6 shrink-0 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xs font-bold">{item.step}</span>
                  <p className="text-sm text-muted-foreground">{item.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Configuration Options */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Configuration Options</h2>
        <p className="text-muted-foreground leading-relaxed">
          Every approval gate supports the following configuration options. These can be set
          via the canvas UI or the REST API.
        </p>

        <div className="space-y-4 mt-4">
          {[
            {
              icon: Bell,
              title: 'Notification channels',
              desc: 'Choose how reviewers are alerted: Slack (channel or DM), email, or both. Slack notifications include an inline preview of the AI output and a direct link to the approval page.',
            },
            {
              icon: Clock,
              title: 'Timeout policy',
              desc: 'Set a deadline for reviewer response (e.g., auto-reject after 4 hours). Choose the auto-action: approve, reject, or skip. Prevents workflows from stalling when reviewers are unavailable.',
            },
            {
              icon: Users,
              title: 'Escalation rules',
              desc: 'Define escalation tiers that activate when the primary reviewer does not respond. For example: escalate to team lead after 30 minutes, then to director after 2 hours. Each tier can use different notification channels.',
            },
            {
              icon: CreditCard,
              title: 'Budget threshold triggers',
              desc: 'Automatically activate approval gates based on dynamic conditions like refund amounts, token costs, or transaction values. For example, require approval only when a refund exceeds $100 or when AI token cost exceeds $5.',
            },
            {
              icon: Settings,
              title: 'Reviewer assignment',
              desc: 'Assign reviewers by specific users, roles (admin, reviewer, compliance), or round-robin across a team. Role-based assignment ensures the right domain expert reviews each output.',
            },
            {
              icon: Workflow,
              title: 'Fallback branches',
              desc: 'Configure what happens on rejection: stop the workflow entirely, route to an alternative branch (e.g., manual processing), or retry the AI node with a different prompt.',
            },
          ].map((item) => (
            <div key={item.title} className="flex gap-4 items-start">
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

        <Callout type="tip" title="Conditional gates with budget thresholds">
          You don't need an approval gate on every transaction. Use the <strong>condition</strong> field
          to activate the gate only when a threshold is exceeded. For example, set{' '}
          <code className="px-1.5 py-0.5 bg-muted text-foreground rounded text-xs font-mono">
            {"\"condition\": \"output.refund_amount > 100\""}
          </code>{' '}
          to require approval only for refunds over $100. Lower-value refunds flow through automatically.
        </Callout>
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

      {/* Python SDK */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Python SDK Usage</h2>
        <p className="text-muted-foreground leading-relaxed">
          Use the Stryda Python SDK to configure approval gates and respond to approval requests programmatically:
        </p>

        <CodeBlock
          language="python"
          code={`from stryda import StrydaClient

client = StrydaClient(api_key="sk-...")

# Enable approval gate on a node
client.workflows.update_node(
    workflow_id="wf_abc123",
    node_id="ai_action_1",
    approval={
        "enabled": True,
        "reviewers": {"type": "roles", "roles": ["admin", "reviewer"]},
        "timeout": {"duration_minutes": 120, "auto_action": "reject"},
    },
)

# List pending approvals
pending = client.approvals.list(status="pending")
for approval in pending:
    print(f"{approval.id}: {approval.context_data['node_label']}")

# Approve with a comment
client.approvals.decide(
    approval_id="apr_xyz789",
    action="approve",
    comment="Verified figures match source data.",
)

# Approve with edited output
client.approvals.decide(
    approval_id="apr_xyz789",
    action="approve",
    edited_output="Corrected customer name from Jon to John.",
    comment="Fixed typo in customer name.",
)`}
        />
      </section>

      {/* Webhook Integration */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Webhook Integration</h2>
        <p className="text-muted-foreground leading-relaxed">
          Set up webhooks to receive real-time notifications when approval requests are created or resolved.
          This enables building custom approval UIs or integrating with external systems.
        </p>

        <CodeBlock
          language="json"
          code={`POST /api/v1/webhooks

{
  "url": "https://your-app.com/webhooks/stryda",
  "events": [
    "approval.created",
    "approval.decided",
    "approval.timeout"
  ],
  "secret": "whsec_your_signing_secret"
}

// Webhook payload for approval.created
{
  "event": "approval.created",
  "timestamp": "2026-01-15T14:30:00Z",
  "data": {
    "approval_id": "apr_xyz789",
    "execution_id": "exec_abc123",
    "workflow_name": "Customer Refunds",
    "node_label": "Process Refund",
    "reason": "review_required",
    "context": {
      "customer_id": "cust_456",
      "refund_amount": 250.00
    }
  }
}`}
        />

        <Callout type="info" title="Webhook security">
          All webhook payloads are signed with your webhook secret using HMAC-SHA256.
          Verify the <code className="px-1.5 py-0.5 bg-muted text-foreground rounded text-xs font-mono">X-Stryda-Signature</code> header
          to ensure the request came from Stryda.
        </Callout>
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
  "created_at": "2026-01-15T14:32:00Z"
}`}
        />
      </section>

      {/* Advanced Configuration */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Advanced Configuration</h2>

        <h3 className="text-lg font-semibold text-foreground mt-6">Multi-Step Approvals</h3>
        <p className="text-muted-foreground leading-relaxed">
          For high-stakes operations, you can chain multiple approval gates in sequence.
          Each gate must be approved before the next one activates. This is useful for
          processes that require sign-off from multiple departments.
        </p>

        <CodeBlock
          language="json"
          code={`{
  "approval_chain": [
    {
      "step": 1,
      "label": "Technical review",
      "reviewers": {"type": "roles", "roles": ["engineer"]},
      "timeout": {"duration_minutes": 240, "auto_action": "reject"}
    },
    {
      "step": 2,
      "label": "Manager approval",
      "reviewers": {"type": "specific_users", "user_ids": ["user_mgr1"]},
      "timeout": {"duration_minutes": 480, "auto_action": "reject"}
    },
    {
      "step": 3,
      "label": "Compliance sign-off",
      "reviewers": {"type": "roles", "roles": ["compliance"]},
      "timeout": {"duration_minutes": 1440, "auto_action": "reject"}
    }
  ]
}`}
        />

        <h3 className="text-lg font-semibold text-foreground mt-6">Escalation Policies</h3>
        <p className="text-muted-foreground leading-relaxed">
          Escalation policies automatically re-route approvals when the primary reviewer
          doesn't respond within a defined window. This prevents bottlenecks and ensures
          time-sensitive actions aren't blocked.
        </p>

        <CodeBlock
          language="json"
          code={`{
  "escalation": {
    "enabled": true,
    "rules": [
      {
        "after_minutes": 30,
        "escalate_to": {"type": "roles", "roles": ["team_lead"]},
        "notify": ["slack"]
      },
      {
        "after_minutes": 120,
        "escalate_to": {"type": "specific_users", "user_ids": ["user_director"]},
        "notify": ["slack", "email", "sms"]
      }
    ]
  }
}`}
        />

        <Callout type="warning" title="Escalation vs. timeout">
          Escalation re-routes the approval to a different reviewer. Timeouts take an
          automatic action (approve/reject/skip). You can use both together: escalate
          first, then timeout as a final fallback.
        </Callout>
      </section>

      {/* Metrics & Monitoring */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Metrics & Monitoring</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda tracks detailed metrics on your approval process to help you identify
          bottlenecks and optimize response times.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4">
          {[
            {
              icon: Clock,
              title: 'Approval latency',
              desc: 'Average, P50, P90, and P99 time from request creation to decision. Track this per workflow and per reviewer.',
            },
            {
              icon: BarChart3,
              title: 'Approval rate',
              desc: 'Percentage of requests approved vs. rejected. A low approval rate may indicate prompt quality issues.',
            },
            {
              icon: Users,
              title: 'Reviewer workload',
              desc: 'How many approvals each reviewer handles. Use this to rebalance assignment rules and avoid burnout.',
            },
            {
              icon: AlertTriangle,
              title: 'Timeout frequency',
              desc: 'How often approvals hit their timeout. Frequent timeouts suggest reviewers are overloaded or thresholds are too tight.',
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
          code={`GET /api/v1/approvals/metrics?period=30d

{
  "total_requests": 342,
  "approved": 298,
  "rejected": 31,
  "timed_out": 13,
  "approval_rate": 0.871,
  "avg_latency_minutes": 18.4,
  "p50_latency_minutes": 8.2,
  "p90_latency_minutes": 45.0,
  "p99_latency_minutes": 180.0,
  "by_workflow": [
    {
      "workflow_name": "Customer Refunds",
      "total": 125,
      "avg_latency_minutes": 12.1
    }
  ]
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
              desc: 'Don\'t gate every node -- focus on outputs that reach customers, modify databases, or trigger payments. Over-gating creates bottlenecks.',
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
              desc: 'Use role-based assignment for recurring workflows. The person closest to the domain should review -- not just the workflow creator.',
            },
            {
              title: 'Review the diff, not just the output',
              desc: 'When reviewing AI Transform nodes, compare the input and output to verify the transformation is correct, not just that the output looks plausible.',
            },
            {
              title: 'Monitor approval latency',
              desc: 'If average response times exceed 30 minutes, consider adding more reviewers, adjusting escalation policies, or lowering timeout thresholds.',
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
          to={docsPath('/docs/workflow-builder')}
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft size={14} />
          Workflow Builder
        </Link>
        <Link
          to={docsPath('/docs/cost-control')}
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          Next: Cost Control
          <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
