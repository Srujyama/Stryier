import { Link } from 'react-router-dom';
import {
  ArrowRight,
  ArrowLeft,
  MessageSquare,
  Mail,
  Webhook,
  Globe,
  Settings,
  CheckCircle2,
} from 'lucide-react';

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

const integrations = [
  {
    name: 'Slack',
    icon: MessageSquare,
    color: 'bg-purple-50 text-purple-600',
    status: 'Generally available',
    description:
      'Send messages to channels, receive approval notifications, and trigger workflows from Slack commands.',
  },
  {
    name: 'Email (SMTP / SendGrid)',
    icon: Mail,
    color: 'bg-blue-50 text-blue-600',
    status: 'Generally available',
    description:
      'Send transactional emails from workflow outputs. Supports custom SMTP or SendGrid as the delivery provider.',
  },
  {
    name: 'Webhooks (Inbound)',
    icon: Webhook,
    color: 'bg-emerald-50 text-emerald-600',
    status: 'Generally available',
    description:
      'Receive external events to trigger workflows. Each workflow with a webhook trigger gets a unique URL.',
  },
  {
    name: 'HTTP Requests (Outbound)',
    icon: Globe,
    color: 'bg-orange-50 text-orange-600',
    status: 'Generally available',
    description:
      'Make arbitrary HTTP requests to any REST API mid-workflow. Use the Webhook node for full control over method, headers, and body.',
  },
];

export default function Integrations() {
  return (
    <div className="space-y-12">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-slate-900 tracking-tight">Integrations</h1>
        <p className="mt-3 text-lg text-slate-500 leading-relaxed max-w-2xl">
          Connect your Stryda workflows to external services. Send results to Slack,
          deliver emails, receive webhooks, and call any HTTP API.
        </p>
      </div>

      {/* Overview grid */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-slate-900">Available Integrations</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {integrations.map((integration) => (
            <div
              key={integration.name}
              className="border border-slate-200 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center ${integration.color}`}
                  >
                    <integration.icon size={20} />
                  </div>
                  <h3 className="text-base font-semibold text-slate-900">
                    {integration.name}
                  </h3>
                </div>
                <span className="flex items-center gap-1 text-xs font-medium text-emerald-600">
                  <CheckCircle2 size={12} />
                  {integration.status}
                </span>
              </div>
              <p className="text-sm text-slate-500">{integration.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Slack */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-purple-50 flex items-center justify-center">
            <MessageSquare size={18} className="text-purple-600" />
          </div>
          <h2 className="text-2xl font-semibold text-slate-900">Slack</h2>
        </div>

        <h3 className="text-lg font-semibold text-slate-900">Setup</h3>
        <ol className="space-y-2 text-sm text-slate-600">
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-violet-100 text-violet-700 flex items-center justify-center text-xs font-bold">1</span>
            <span>Go to <strong>Settings &gt; Integrations &gt; Slack</strong> and click <strong>Connect</strong>.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-violet-100 text-violet-700 flex items-center justify-center text-xs font-bold">2</span>
            <span>Authorize the Stryda Slack app in your workspace. It requests <code className="px-1 py-0.5 bg-slate-100 rounded text-xs font-mono">chat:write</code>, <code className="px-1 py-0.5 bg-slate-100 rounded text-xs font-mono">incoming-webhook</code>, and <code className="px-1 py-0.5 bg-slate-100 rounded text-xs font-mono">commands</code> scopes.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-violet-100 text-violet-700 flex items-center justify-center text-xs font-bold">3</span>
            <span>Select a default channel for notifications. You can override this per-workflow.</span>
          </li>
        </ol>

        <h3 className="text-lg font-semibold text-slate-900 mt-6">Sending Messages</h3>
        <p className="text-slate-600 leading-relaxed">
          Use the Output node or Webhook node to post messages to Slack. The message body
          supports Slack's{' '}
          <code className="px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-xs font-mono">
            mrkdwn
          </code>{' '}
          formatting and can include data from upstream nodes.
        </p>

        <CodeBlock
          language="json"
          code={`// Output node configuration for Slack delivery
{
  "delivery": {
    "type": "slack",
    "channel": "#customer-alerts",
    "message": "*New high-priority ticket*\\nFrom: {{trigger.output.email}}\\nSummary: {{summarize.output}}\\nScore: {{classify.output.priority}}"
  }
}`}
        />

        <h3 className="text-lg font-semibold text-slate-900 mt-6">Approval Notifications</h3>
        <p className="text-slate-600 leading-relaxed">
          When a node with HITL is pending approval, Stryda posts an interactive message
          to the configured Slack channel. The message includes a summary of the node
          output and a link to the approval page.
        </p>

        <CodeBlock
          language="json"
          code={`// Approval notification payload (sent automatically)
{
  "channel": "#approvals",
  "blocks": [
    {
      "type": "section",
      "text": {
        "type": "mrkdwn",
        "text": ":rotating_light: *Approval Required*\\nWorkflow: Customer Support Triage\\nNode: draft_response\\nExecution: exec_m4k8n2p1"
      }
    },
    {
      "type": "actions",
      "elements": [
        {
          "type": "button",
          "text": { "type": "plain_text", "text": "Review & Approve" },
          "url": "https://app.stryda.io/approvals/exec_m4k8n2p1",
          "style": "primary"
        }
      ]
    }
  ]
}`}
        />
      </section>

      {/* Email */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-50 flex items-center justify-center">
            <Mail size={18} className="text-blue-600" />
          </div>
          <h2 className="text-2xl font-semibold text-slate-900">Email</h2>
        </div>

        <p className="text-slate-600 leading-relaxed">
          Stryda supports two email delivery methods: custom SMTP and SendGrid. Configure
          your provider under <strong>Settings &gt; Integrations &gt; Email</strong>.
        </p>

        <h3 className="text-lg font-semibold text-slate-900">Configuration</h3>
        <CodeBlock
          language="json"
          code={`// SMTP configuration
{
  "provider": "smtp",
  "host": "smtp.company.com",
  "port": 587,
  "username": "workflows@company.com",
  "password": "••••••••",
  "from_name": "Stryda Workflows",
  "from_email": "workflows@company.com"
}

// SendGrid configuration
{
  "provider": "sendgrid",
  "api_key": "SG.xxxxxxxxxxxx",
  "from_name": "Stryda Workflows",
  "from_email": "workflows@company.com"
}`}
        />

        <h3 className="text-lg font-semibold text-slate-900 mt-6">Sending Emails from Workflows</h3>
        <CodeBlock
          language="json"
          code={`// Output node configuration for email delivery
{
  "delivery": {
    "type": "email",
    "to": ["{{trigger.output.customer_email}}"],
    "subject": "Your support request has been resolved",
    "body_html": "<h2>Hi {{trigger.output.name}},</h2><p>{{draft_reply.output}}</p><p>Best regards,<br/>Support Team</p>"
  }
}`}
        />
      </section>

      {/* Webhooks */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-emerald-50 flex items-center justify-center">
            <Webhook size={18} className="text-emerald-600" />
          </div>
          <h2 className="text-2xl font-semibold text-slate-900">Webhooks (Inbound)</h2>
        </div>

        <p className="text-slate-600 leading-relaxed">
          Every workflow with a webhook trigger gets a unique URL. External systems can
          POST JSON payloads to this URL to start a workflow execution.
        </p>

        <CodeBlock
          language="bash"
          code={`# Trigger a workflow via webhook
curl -X POST https://hooks.stryda.io/wf_q8k2m1n4 \\
  -H "Content-Type: application/json" \\
  -d '{
    "ticket_id": "T-4521",
    "subject": "Cannot access dashboard",
    "body": "I have been unable to log in since yesterday...",
    "priority": "high"
  }'

# Response
{
  "execution_id": "exec_r7t2k4m1",
  "status": "running"
}`}
        />

        <h3 className="text-lg font-semibold text-slate-900 mt-6">Webhook Security</h3>
        <p className="text-slate-600 leading-relaxed">
          Stryda signs every webhook request with an HMAC-SHA256 signature using your
          webhook secret. You can also restrict incoming webhooks by IP address or require
          a shared secret in a custom header.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="text-left py-3 pr-4 font-semibold text-slate-900">Option</th>
                <th className="text-left py-3 font-semibold text-slate-900">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">HMAC signature</td>
                <td className="py-3 text-slate-600">
                  Verify the <code className="px-1 py-0.5 bg-slate-100 rounded text-xs font-mono">X-Stryda-Signature</code> header against your webhook secret.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">IP allowlist</td>
                <td className="py-3 text-slate-600">
                  Restrict inbound webhooks to specific IP ranges (e.g. your infrastructure's egress IPs).
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-slate-700">Shared secret header</td>
                <td className="py-3 text-slate-600">
                  Require a custom header (e.g. <code className="px-1 py-0.5 bg-slate-100 rounded text-xs font-mono">X-Webhook-Secret: mysecret</code>) on all incoming requests.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* HTTP Requests */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-orange-50 flex items-center justify-center">
            <Globe size={18} className="text-orange-600" />
          </div>
          <h2 className="text-2xl font-semibold text-slate-900">HTTP Requests (Outbound)</h2>
        </div>

        <p className="text-slate-600 leading-relaxed">
          The <strong>Webhook node</strong> lets you make arbitrary HTTP requests to any
          REST API mid-workflow. This is how you connect Stryda to services that don't have
          a first-party integration.
        </p>

        <CodeBlock
          language="json"
          code={`// Webhook node configuration
{
  "type": "webhook",
  "config": {
    "method": "POST",
    "url": "https://api.crm.com/v2/contacts",
    "headers": {
      "Authorization": "Bearer {{$secrets.CRM_API_KEY}}",
      "Content-Type": "application/json"
    },
    "body": {
      "email": "{{trigger.output.email}}",
      "lead_score": "{{score.output.value}}",
      "source": "stryda_workflow",
      "tags": ["auto-scored", "inbound"]
    },
    "retry": {
      "max_attempts": 3,
      "backoff": "exponential"
    },
    "timeout_ms": 10000
  }
}`}
        />

        <h3 className="text-lg font-semibold text-slate-900 mt-6">Response Handling</h3>
        <p className="text-slate-600 leading-relaxed">
          The response from an outbound HTTP request is parsed as JSON and made available
          to downstream nodes. If the response is not valid JSON, the raw text is stored
          under{' '}
          <code className="px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-xs font-mono">
            {'{{node_id.output.raw_body}}'}
          </code>
          . Non-2xx status codes are treated as errors and can be caught with a Condition
          node.
        </p>
      </section>

      {/* Secrets */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center">
            <Settings size={18} className="text-slate-600" />
          </div>
          <h2 className="text-2xl font-semibold text-slate-900">Secrets Management</h2>
        </div>

        <p className="text-slate-600 leading-relaxed">
          Store API keys, tokens, and passwords securely using Stryda's secrets vault.
          Secrets are encrypted at rest and referenced in node configurations via the{' '}
          <code className="px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded text-xs font-mono">
            {'{{$secrets.SECRET_NAME}}'}
          </code>{' '}
          syntax. Secrets are never exposed in logs, execution outputs, or API responses.
        </p>

        <CodeBlock
          language="bash"
          code={`# Create a secret via API
curl -X POST https://api.stryda.io/v1/secrets \\
  -H "Authorization: Bearer sk_live_abc123def456" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "CRM_API_KEY",
    "value": "crm_sk_live_xxxxxxxxxxxx"
  }'

# Response
{
  "name": "CRM_API_KEY",
  "created_at": "2025-01-15T14:00:00Z",
  "updated_at": "2025-01-15T14:00:00Z"
}`}
        />
      </section>

      {/* Navigation */}
      <div className="border-t border-slate-200 pt-6 flex justify-between items-center">
        <Link
          to="/docs/api"
          className="flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-slate-700 transition-colors"
        >
          <ArrowLeft size={14} />
          API Reference
        </Link>
        <Link
          to="/docs/templates"
          className="flex items-center gap-2 text-sm font-medium text-violet-600 hover:text-violet-700 transition-colors"
        >
          Next: Templates
          <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
