import { useState } from 'react';
import { Link } from 'react-router-dom';
import { docsPath } from '../../lib/docsHost';
import {
  ArrowRight,
  ArrowLeft,
  MessageSquare,
  Mail,
  Webhook,
  Globe,
  Settings,
  CheckCircle2,
  KeyRound,
  ShieldCheck,
  Link2,
  FileSpreadsheet,
  GitBranch,
  Users,
  BookOpen,
  AlertTriangle,
  RefreshCw,
  Zap,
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

const categories = [
  { name: 'AI & Machine Learning', count: 15, examples: 'OpenAI, Anthropic, Google Gemini, Hugging Face, Stability AI' },
  { name: 'Communication', count: 22, examples: 'Slack, Discord, Microsoft Teams, Twilio, SendGrid' },
  { name: 'CRM & Sales', count: 18, examples: 'Salesforce, HubSpot, Pipedrive, Close, Freshsales' },
  { name: 'Databases', count: 12, examples: 'PostgreSQL, MySQL, MongoDB, Redis, Supabase' },
  { name: 'Cloud & DevOps', count: 16, examples: 'AWS, Google Cloud, Azure, Vercel, Cloudflare' },
  { name: 'Project Management', count: 14, examples: 'Jira, Linear, Asana, Trello, Monday.com' },
  { name: 'Marketing', count: 12, examples: 'Mailchimp, ConvertKit, Brevo, ActiveCampaign' },
  { name: 'E-commerce', count: 10, examples: 'Shopify, Stripe, WooCommerce, Square' },
  { name: 'Document & Storage', count: 15, examples: 'Google Drive, Dropbox, S3, Notion, Airtable' },
  { name: 'Analytics', count: 8, examples: 'Google Analytics, Mixpanel, Segment, PostHog' },
  { name: 'Social Media', count: 10, examples: 'Twitter/X, LinkedIn, Facebook, Instagram' },
  { name: 'Development', count: 14, examples: 'GitHub, GitLab, Bitbucket, npm, Docker Hub' },
];

const integrations = [
  { name: 'Slack', icon: MessageSquare, color: 'bg-zinc-500/10 text-muted-foreground', status: 'Available', description: 'Send messages to channels, receive approval notifications, and trigger workflows from Slack commands.' },
  { name: 'Email (SMTP / Resend)', icon: Mail, color: 'bg-zinc-500/10 text-muted-foreground', status: 'Available', description: 'Send transactional emails via Resend (primary) or SMTP (fallback). Supports custom templates.' },
  { name: 'Webhooks', icon: Webhook, color: 'bg-zinc-500/10 text-muted-foreground', status: 'Available', description: 'Inbound webhooks to trigger workflows. Each endpoint gets a unique slug URL with optional HMAC verification.' },
  { name: 'HTTP Requests', icon: Globe, color: 'bg-zinc-500/10 text-muted-foreground', status: 'Available', description: 'Make outbound HTTP requests to any REST API. Full control over method, headers, body, and auth.' },
];

export default function Integrations() {
  return (
    <div className="space-y-12">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-foreground tracking-tight">Integrations</h1>
        <p className="mt-3 text-lg text-muted-foreground leading-relaxed max-w-2xl">
          5 live integrations (Slack, Gmail, Discord, Google Sheets, Outlook) with 220+ more coming soon
          across 28 categories. Use built-in connectors or make HTTP requests to any API.
        </p>
      </div>

      {/* Connection Methods */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Connection Methods</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda supports three ways to connect external apps. The method depends on what the
          target service supports.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* OAuth2 */}
          <div className="border border-border rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-zinc-500/10 flex items-center justify-center">
                <ShieldCheck size={20} className="text-muted-foreground" />
              </div>
              <h3 className="text-base font-semibold text-foreground">OAuth2</h3>
            </div>
            <p className="text-sm text-muted-foreground">
              Used by Slack, Google, GitHub, and most SaaS apps. Click <strong>Connect</strong> in
              Settings, authorize in the popup window, and Stryda securely stores the
              refresh token. Tokens are automatically refreshed before they expire.
            </p>
            <div className="text-xs text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">Supported services</p>
              <p>Slack, Gmail, Google Sheets, GitHub, HubSpot, Notion, Salesforce, and more</p>
            </div>
          </div>
          {/* API Key */}
          <div className="border border-border rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-zinc-500/10 flex items-center justify-center">
                <KeyRound size={20} className="text-muted-foreground" />
              </div>
              <h3 className="text-base font-semibold text-foreground">API Key</h3>
            </div>
            <p className="text-sm text-muted-foreground">
              Used by Anthropic, OpenAI, and custom APIs. Paste your key into the connection
              form and it is saved encrypted in the secrets vault. Keys are injected into
              requests at runtime and never logged.
            </p>
            <div className="text-xs text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">Supported services</p>
              <p>Anthropic, OpenAI, SendGrid, Twilio, Stripe, and any REST API</p>
            </div>
          </div>
          {/* Webhook */}
          <div className="border border-border rounded-xl p-5 space-y-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-zinc-500/10 flex items-center justify-center">
                <Link2 size={20} className="text-muted-foreground" />
              </div>
              <h3 className="text-base font-semibold text-foreground">Webhook</h3>
            </div>
            <p className="text-sm text-muted-foreground">
              Works with any app that can send HTTP requests. Copy the unique webhook URL
              from your workflow, paste it into the external app's webhook settings, and
              incoming payloads trigger your workflow automatically.
            </p>
            <div className="text-xs text-muted-foreground space-y-1">
              <p className="font-medium text-foreground">Supported services</p>
              <p>Any app with outgoing webhooks -- Shopify, Jira, Linear, custom backends</p>
            </div>
          </div>
        </div>
      </section>

      {/* Categories */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Integration Categories</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {categories.map(cat => (
            <div key={cat.name} className="border border-border rounded-xl p-4">
              <div className="flex items-center justify-between mb-1">
                <h3 className="text-sm font-semibold text-foreground">{cat.name}</h3>
                <span className="text-xs text-muted-foreground">{cat.count}</span>
              </div>
              <p className="text-xs text-muted-foreground">{cat.examples}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Core integrations */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Core Integrations</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {integrations.map((integration) => (
            <div
              key={integration.name}
              className="border border-border rounded-xl p-5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-lg flex items-center justify-center ${integration.color}`}
                  >
                    <integration.icon size={20} />
                  </div>
                  <h3 className="text-base font-semibold text-foreground">
                    {integration.name}
                  </h3>
                </div>
                <span className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                  <CheckCircle2 size={12} />
                  {integration.status}
                </span>
              </div>
              <p className="text-sm text-muted-foreground">{integration.description}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Slack */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
            <MessageSquare size={18} className="text-muted-foreground" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Slack</h2>
        </div>

        <h3 className="text-lg font-semibold text-foreground">Setup</h3>
        <ol className="space-y-2 text-sm text-muted-foreground">
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">1</span>
            <span>Go to <strong>Settings &gt; Integrations &gt; Slack</strong> and click <strong>Connect</strong>.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">2</span>
            <span>Authorize the Stryda Slack app in your workspace. It requests <code className="px-1 py-0.5 bg-white/[0.06] rounded text-xs font-mono">chat:write</code>, <code className="px-1 py-0.5 bg-white/[0.06] rounded text-xs font-mono">incoming-webhook</code>, and <code className="px-1 py-0.5 bg-white/[0.06] rounded text-xs font-mono">commands</code> scopes.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">3</span>
            <span>Select a default channel for notifications. You can override this per-workflow.</span>
          </li>
        </ol>

        <h3 className="text-lg font-semibold text-foreground mt-6">Sending Messages</h3>
        <p className="text-muted-foreground leading-relaxed">
          Use the Output node or Webhook node to post messages to Slack. The message body
          supports Slack's{' '}
          <code className="px-1.5 py-0.5 bg-white/[0.06] text-foreground rounded text-xs font-mono">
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

        <h3 className="text-lg font-semibold text-foreground mt-6">Approval Notifications</h3>
        <p className="text-muted-foreground leading-relaxed">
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
          "url": "https://app.stryda.ai/approvals/exec_m4k8n2p1",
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
          <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
            <Mail size={18} className="text-muted-foreground" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Email</h2>
        </div>

        <p className="text-muted-foreground leading-relaxed">
          Stryda supports two email delivery methods: custom SMTP and Resend (recommended). Configure
          your provider under <strong>Settings &gt; Integrations &gt; Email</strong>.
        </p>

        <h3 className="text-lg font-semibold text-foreground">Configuration</h3>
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

// Resend configuration
{
  "provider": "resend",
  "api_key": "re_xxxxxxxxxxxx",
  "from_name": "Stryda Workflows",
  "from_email": "workflows@company.com"
}`}
        />

        <h3 className="text-lg font-semibold text-foreground mt-6">Sending Emails from Workflows</h3>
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
          <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
            <Webhook size={18} className="text-muted-foreground" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Webhooks (Inbound)</h2>
        </div>

        <p className="text-muted-foreground leading-relaxed">
          Every workflow with a webhook trigger gets a unique URL. External systems can
          POST JSON payloads to this URL to start a workflow execution.
        </p>

        <CodeBlock
          language="bash"
          code={`# Trigger a workflow via webhook
curl -X POST https://hooks.stryda.ai/wf_q8k2m1n4 \\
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

        <h3 className="text-lg font-semibold text-foreground mt-6">Webhook Security</h3>
        <p className="text-muted-foreground leading-relaxed">
          Stryda signs every webhook request with an HMAC-SHA256 signature using your
          webhook secret. You can also restrict incoming webhooks by IP address or require
          a shared secret in a custom header.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left py-3 pr-4 font-semibold text-foreground">Option</th>
                <th className="text-left py-3 font-semibold text-foreground">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">HMAC signature</td>
                <td className="py-3 text-muted-foreground">
                  Verify the <code className="px-1 py-0.5 bg-white/[0.06] rounded text-xs font-mono">X-Stryda-Signature</code> header against your webhook secret.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">IP allowlist</td>
                <td className="py-3 text-muted-foreground">
                  Restrict inbound webhooks to specific IP ranges (e.g. your infrastructure's egress IPs).
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground">Shared secret header</td>
                <td className="py-3 text-muted-foreground">
                  Require a custom header (e.g. <code className="px-1 py-0.5 bg-white/[0.06] rounded text-xs font-mono">X-Webhook-Secret: mysecret</code>) on all incoming requests.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* HTTP Requests */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
            <Globe size={18} className="text-muted-foreground" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">HTTP Requests (Outbound)</h2>
        </div>

        <p className="text-muted-foreground leading-relaxed">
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

        <h3 className="text-lg font-semibold text-foreground mt-6">Response Handling</h3>
        <p className="text-muted-foreground leading-relaxed">
          The response from an outbound HTTP request is parsed as JSON and made available
          to downstream nodes. If the response is not valid JSON, the raw text is stored
          under{' '}
          <code className="px-1.5 py-0.5 bg-white/[0.06] text-foreground rounded text-xs font-mono">
            {'{{node_id.output.raw_body}}'}
          </code>
          . Non-2xx status codes are treated as errors and can be caught with a Condition
          node.
        </p>
      </section>

      {/* Secrets */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-white/[0.06] flex items-center justify-center">
            <Settings size={18} className="text-muted-foreground" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Secrets Management</h2>
        </div>

        <p className="text-muted-foreground leading-relaxed">
          Store API keys, tokens, and passwords securely using Stryda's secrets vault.
          Secrets are encrypted at rest and referenced in node configurations via the{' '}
          <code className="px-1.5 py-0.5 bg-white/[0.06] text-foreground rounded text-xs font-mono">
            {'{{$secrets.SECRET_NAME}}'}
          </code>{' '}
          syntax. Secrets are never exposed in logs, execution outputs, or API responses.
        </p>

        <CodeBlock
          language="bash"
          code={`# Create a secret via API
curl -X POST https://api.stryda.ai/v1/secrets \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "CRM_API_KEY",
    "value": "your-crm-api-key-here"
  }'

# Response
{
  "name": "CRM_API_KEY",
  "created_at": "2025-01-15T14:00:00Z",
  "updated_at": "2025-01-15T14:00:00Z"
}`}
        />
      </section>

      {/* Popular Integrations */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-foreground">Popular Integrations</h2>
        <p className="text-muted-foreground leading-relaxed">
          The most commonly used integrations and what they can do inside Stryda workflows.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <div className="border border-border rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
                <MessageSquare size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">Slack</h3>
            </div>
            <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
              <li>Send messages to channels and users</li>
              <li>Create channels programmatically</li>
              <li>Receive notifications and approval prompts</li>
            </ul>
          </div>
          <div className="border border-border rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
                <Mail size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">Gmail</h3>
            </div>
            <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
              <li>Send emails with dynamic templates</li>
              <li>Read inbox messages and attachments</li>
              <li>Trigger workflows on new email</li>
            </ul>
          </div>
          <div className="border border-border rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
                <FileSpreadsheet size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">Google Sheets</h3>
            </div>
            <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
              <li>Read and write rows to spreadsheets</li>
              <li>Create new spreadsheets from workflows</li>
              <li>Use sheet data as workflow input</li>
            </ul>
          </div>
          <div className="border border-border rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
                <GitBranch size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">GitHub</h3>
            </div>
            <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
              <li>Create issues and pull requests</li>
              <li>Trigger workflows on PR events</li>
              <li>Read repository files and metadata</li>
            </ul>
          </div>
          <div className="border border-border rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
                <Users size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">HubSpot</h3>
            </div>
            <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
              <li>Create and update contacts</li>
              <li>Manage deals and pipeline stages</li>
              <li>Trigger workflows on CRM events</li>
            </ul>
          </div>
          <div className="border border-border rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
                <BookOpen size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">Notion</h3>
            </div>
            <ul className="text-xs text-muted-foreground space-y-1 list-disc list-inside">
              <li>Create and update pages</li>
              <li>Query and modify databases</li>
              <li>Sync workflow outputs to Notion</li>
            </ul>
          </div>
        </div>
      </section>

      {/* Using Integrations in Workflows */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
            <Zap size={18} className="text-muted-foreground" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Using Integrations in Workflows</h2>
        </div>
        <p className="text-muted-foreground leading-relaxed">
          Once a connection is set up, you reference it inside workflow nodes. Each node that
          interacts with an external service has a <strong>Connection</strong> dropdown where you
          select the account you authenticated.
        </p>

        <h3 className="text-lg font-semibold text-foreground">Step-by-step</h3>
        <ol className="space-y-2 text-sm text-muted-foreground">
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">1</span>
            <span>Add a node to your workflow (e.g., <strong>Send Email</strong>, <strong>Send Slack Message</strong>, or <strong>Create GitHub Issue</strong>).</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">2</span>
            <span>Open the node settings and select your connection from the <strong>Connection</strong> dropdown. If you have multiple accounts (e.g., two Gmail accounts), choose the one you want.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">3</span>
            <span>Configure the node fields. Use template expressions like <code className="px-1 py-0.5 bg-white/[0.06] rounded text-xs font-mono">{'{{trigger.output.email}}'}</code> to pass data from upstream nodes.</span>
          </li>
          <li className="flex gap-3">
            <span className="w-6 h-6 shrink-0 rounded-full bg-zinc-500/15 text-muted-foreground flex items-center justify-center text-xs font-bold">4</span>
            <span>Test the node with sample data. Stryda makes a real API call so you can verify the result before going live.</span>
          </li>
        </ol>

        <CodeBlock
          language="json"
          code={`// Example: Send Email node using a Gmail connection
{
  "type": "send_email",
  "connection": "gmail_main",
  "config": {
    "to": ["{{trigger.output.customer_email}}"],
    "subject": "Your order has shipped",
    "body_html": "<p>Hi {{trigger.output.name}},</p><p>Your order #{{trigger.output.order_id}} is on its way.</p>"
  }
}

// Example: Create GitHub Issue node
{
  "type": "create_github_issue",
  "connection": "github_org",
  "config": {
    "repo": "acme/backend",
    "title": "Bug: {{classify.output.title}}",
    "body": "{{summarize.output}}",
    "labels": ["bug", "auto-triaged"]
  }
}`}
        />
      </section>

      {/* Troubleshooting Connections */}
      <section className="space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
            <AlertTriangle size={18} className="text-muted-foreground" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Troubleshooting Connections</h2>
        </div>
        <p className="text-muted-foreground leading-relaxed">
          Common connection issues and how to resolve them.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border">
                <th className="text-left py-3 pr-4 font-semibold text-foreground">Error</th>
                <th className="text-left py-3 pr-4 font-semibold text-foreground">Cause</th>
                <th className="text-left py-3 font-semibold text-foreground">Fix</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <RefreshCw size={14} className="text-muted-foreground" />
                    Connection expired
                  </div>
                </td>
                <td className="py-3 pr-4 text-muted-foreground">
                  The OAuth2 refresh token was revoked or has expired after a long period of inactivity.
                </td>
                <td className="py-3 text-muted-foreground">
                  Go to <strong>Settings &gt; Integrations</strong>, find the connection, and click <strong>Reconnect</strong> to re-authorize via OAuth.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <KeyRound size={14} className="text-muted-foreground" />
                    API key invalid
                  </div>
                </td>
                <td className="py-3 pr-4 text-muted-foreground">
                  The API key was rotated, deleted, or had its permissions changed in the provider's dashboard.
                </td>
                <td className="py-3 text-muted-foreground">
                  Generate a new key in the provider's dashboard (e.g., OpenAI, Anthropic) and update the secret in <strong>Settings &gt; Secrets</strong>.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <AlertTriangle size={14} className="text-muted-foreground" />
                    Rate limited
                  </div>
                </td>
                <td className="py-3 pr-4 text-muted-foreground">
                  The external API returned a 429 status because too many requests were sent in a short period.
                </td>
                <td className="py-3 text-muted-foreground">
                  Reduce workflow trigger frequency, add delays between nodes, or upgrade your API plan with the provider for higher rate limits.
                </td>
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-foreground whitespace-nowrap">
                  <div className="flex items-center gap-2">
                    <Globe size={14} className="text-muted-foreground" />
                    Webhook not received
                  </div>
                </td>
                <td className="py-3 pr-4 text-muted-foreground">
                  The external app is not sending to the correct URL, or a firewall is blocking outbound requests.
                </td>
                <td className="py-3 text-muted-foreground">
                  Verify the webhook URL in the external app matches the one shown in your workflow trigger. Check that the external app's firewall allows outbound HTTPS requests.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* Navigation */}
      <div className="border-t border-border pt-6 flex justify-between items-center">
        <Link
          to={docsPath('/docs/api')}
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft size={14} />
          API Reference
        </Link>
        <Link
          to={docsPath('/docs/templates')}
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-muted-foreground transition-colors"
        >
          Next: Templates
          <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
