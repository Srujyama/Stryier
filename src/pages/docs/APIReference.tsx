import { Link } from 'react-router-dom';
import { docsPath } from '../../lib/docsHost';
import { useState } from 'react';
import {
  ArrowRight,
  ArrowLeft,
  Lock,
  Key,
  Shield,
  Info,
  Lightbulb,
  AlertTriangle,
  Blocks,
  Bot,
  MessageSquare,
  Database,
  Table2,
  FileText,
  Plug,
  LayoutTemplate,
  UserCheck,
  DollarSign,
  Globe,
  Zap,
  Terminal,
  Copy,
  CheckCircle2,
} from 'lucide-react';

/* ── Shared components ── */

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
        <button onClick={handleCopy} className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors px-2 py-0.5 rounded hover:bg-white/[0.06]">
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-sm leading-relaxed text-zinc-300"><code>{code}</code></pre>
    </div>
  );
}

function Callout({ type = 'info', title, children }: { type?: 'info' | 'tip' | 'warning'; title?: string; children: React.ReactNode }) {
  const s = {
    info: { border: 'border-blue-500/20', bg: 'bg-blue-500/5', icon: <Info size={16} className="text-blue-400 shrink-0 mt-0.5" />, tc: 'text-blue-400' },
    tip: { border: 'border-emerald-500/20', bg: 'bg-emerald-500/5', icon: <Lightbulb size={16} className="text-emerald-400 shrink-0 mt-0.5" />, tc: 'text-emerald-400' },
    warning: { border: 'border-amber-500/20', bg: 'bg-amber-500/5', icon: <AlertTriangle size={16} className="text-amber-400 shrink-0 mt-0.5" />, tc: 'text-amber-400' },
  }[type];
  return (
    <div className={`rounded-xl border ${s.border} ${s.bg} p-4 flex gap-3`}>
      {s.icon}
      <div className="min-w-0">
        {title && <p className={`text-sm font-semibold ${s.tc} mb-1`}>{title}</p>}
        <div className="text-sm text-muted-foreground leading-relaxed">{children}</div>
      </div>
    </div>
  );
}

function Endpoint({
  method,
  path,
  description,
  requestBody,
  responseBody,
  curlExample,
  auth = true,
}: {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  description: string;
  requestBody?: string;
  responseBody: string;
  curlExample?: string;
  auth?: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const methodColors: Record<string, string> = {
    GET: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
    POST: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
    PATCH: 'bg-amber-500/15 text-amber-400 border-amber-500/30',
    DELETE: 'bg-red-500/15 text-red-400 border-red-500/30',
  };
  const borderAccent: Record<string, string> = {
    GET: 'border-emerald-500/20',
    POST: 'border-blue-500/20',
    PATCH: 'border-amber-500/20',
    DELETE: 'border-red-500/20',
  };

  const handleCopyPath = () => {
    navigator.clipboard.writeText(path).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={`border ${borderAccent[method]} rounded-xl overflow-hidden`}>
      <div className="px-5 py-4 border-b border-border bg-muted/10">
        <div className="flex items-center gap-3 flex-wrap">
          <span className={`inline-flex px-2.5 py-1 text-xs font-bold rounded-md border ${methodColors[method]}`}>
            {method}
          </span>
          <code className="text-sm font-mono text-foreground">{path}</code>
          <button onClick={handleCopyPath} className="text-muted-foreground/50 hover:text-muted-foreground transition-colors" title="Copy path">
            {copied ? <CheckCircle2 size={14} /> : <Copy size={14} />}
          </button>
          {!auth && (
            <span className="text-xs font-medium text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-500/20">
              Public
            </span>
          )}
        </div>
        <p className="mt-2 text-sm text-muted-foreground">{description}</p>
      </div>

      {curlExample && (
        <div className="border-b border-border">
          <CodeBlock code={curlExample} language="bash" title="Example Request" />
        </div>
      )}

      {requestBody && (
        <div className="border-b border-border">
          <CodeBlock code={requestBody} language="json" title="Request Body" />
        </div>
      )}

      <CodeBlock code={responseBody} language="json" title="Response" />
    </div>
  );
}

function SectionNav({ items }: { items: { id: string; label: string; icon: React.ComponentType<{ size?: number; className?: string }> }[] }) {
  return (
    <div className="rounded-xl border border-border p-4">
      <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-widest mb-3">On this page</h3>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {items.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground hover:text-foreground hover:bg-muted/50 rounded-lg transition-colors"
          >
            <item.icon size={14} className="shrink-0" />
            {item.label}
          </a>
        ))}
      </div>
    </div>
  );
}

/* ── Data ── */

const BASE = 'https://stryda.ai';

const sections = [
  { id: 'auth', label: 'Authentication', icon: Lock },
  { id: 'workflows', label: 'Workflows', icon: Blocks },
  { id: 'chatbots', label: 'Chatbots', icon: MessageSquare },
  { id: 'agents', label: 'Agents', icon: Bot },
  { id: 'tables', label: 'Tables', icon: Table2 },
  { id: 'forms', label: 'Forms', icon: FileText },
  { id: 'memory', label: 'Memory', icon: Database },
  { id: 'runs', label: 'Runs', icon: Zap },
  { id: 'approvals', label: 'Approvals', icon: UserCheck },
  { id: 'budget', label: 'Budget', icon: DollarSign },
  { id: 'integrations', label: 'Integrations', icon: Plug },
  { id: 'templates', label: 'Templates', icon: LayoutTemplate },
  { id: 'webhooks', label: 'Webhooks', icon: Globe },
  { id: 'mcp', label: 'MCP Tools', icon: Terminal },
];

/* ── Page ── */

export default function APIReference() {
  return (
    <div className="space-y-14">
      {/* ── Header ── */}
      <div>
        <div className="flex items-center gap-2.5 mb-4">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-blue-500/10 text-blue-400 rounded-full border border-blue-500/20">
            <Terminal size={12} />
            REST API
          </span>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-emerald-500/10 text-emerald-400 rounded-full border border-emerald-500/20">
            v1
          </span>
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold text-foreground tracking-tight">API Reference</h1>
        <p className="mt-3 text-lg text-muted-foreground leading-relaxed max-w-2xl">
          Programmatic access to all 6 Stryda products. All endpoints accept and return JSON.
          Base URL: <code className="px-1.5 py-0.5 bg-muted/50 rounded text-xs font-mono text-foreground">{BASE}/api/v1</code>
        </p>
      </div>

      {/* ── Quick nav ── */}
      <SectionNav items={sections} />

      {/* ── Authentication ── */}
      <section id="auth" className="space-y-5 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-violet-500/10 flex items-center justify-center"><Lock size={16} className="text-violet-400" /></div>
          Authentication
        </h2>
        <p className="text-muted-foreground leading-relaxed">
          All API requests require an API key passed in the{' '}
          <code className="px-1.5 py-0.5 bg-muted/50 text-foreground rounded text-xs font-mono">x-api-key</code>{' '}
          header. Generate keys in <strong className="text-foreground">Settings &gt; API Keys</strong>.
        </p>

        <CodeBlock language="bash" title="Authentication example" code={`curl ${BASE}/api/v1/workflows \\
  -H "x-api-key: sk_live_xxxxxxxxxxxxxxxx"`} />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            { icon: Key, title: 'API Keys', desc: 'Created in Settings > API Keys tab. Keys are scoped to your account and grant access to all resources owned by that account. The full key is shown once -- copy immediately. Keys are stored as SHA-256 hashes.' },
            { icon: Shield, title: 'Rate Limits', desc: 'API endpoints: 60 requests per minute per API key. Chatbot embed endpoints: 30 req/min per IP. All responses include X-RateLimit-* headers.' },
          ].map((item) => (
            <div key={item.title} className="border border-border rounded-xl p-4 space-y-2">
              <div className="w-9 h-9 rounded-lg bg-muted/50 flex items-center justify-center">
                <item.icon size={18} className="text-muted-foreground" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="text-sm text-muted-foreground">{item.desc}</p>
            </div>
          ))}
        </div>

        <Callout type="warning" title="Key security">
          Never commit API keys to version control. Use environment variables or a secrets manager.
          If a key is compromised, revoke it immediately in Settings &gt; API Keys.
        </Callout>

        <Endpoint
          method="GET"
          path="/api/auth/me"
          description="Get the currently authenticated user's profile and plan details."
          curlExample={`curl ${BASE}/api/auth/me \\
  -H "Authorization: Bearer YOUR_FIREBASE_TOKEN"`}
          responseBody={`{
  "id": "user_abc123",
  "email": "user@example.com",
  "name": "Jane Smith",
  "plan": "free",
  "has_ai_access": true
}`}
        />

        <Endpoint
          method="GET"
          path="/api/auth/validate-key"
          description="Validate an API key and return the associated user."
          curlExample={`curl ${BASE}/api/auth/validate-key \\
  -H "x-api-key: sk_live_xxxxxxxxxxxxxxxx"`}
          responseBody={`{
  "valid": true,
  "user_id": "user_abc123",
  "scopes": ["workflows", "chatbots", "agents", "tables", "forms", "memory"]
}`}
        />
      </section>

      {/* ── Workflows ── */}
      <section id="workflows" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-violet-500/10 flex items-center justify-center"><Blocks size={16} className="text-violet-400" /></div>
          Workflows
        </h2>

        <Endpoint
          method="GET"
          path="/api/v1/workflows"
          description="List all workflows for the authenticated user."
          curlExample={`curl ${BASE}/api/v1/workflows \\
  -H "x-api-key: YOUR_KEY"`}
          responseBody={`[
  {
    "id": "wf_abc123",
    "name": "Customer Support Triage",
    "status": "published",
    "node_count": 5,
    "created_at": "2026-01-10T09:00:00Z",
    "updated_at": "2026-01-14T15:30:00Z"
  }
]`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/workflows"
          description="Create a new workflow."
          requestBody={`{
  "name": "Lead Scoring Pipeline",
  "description": "Score and route inbound leads"
}`}
          responseBody={`{
  "id": "wf_def456",
  "name": "Lead Scoring Pipeline",
  "status": "draft",
  "created_at": "2026-01-15T12:00:00Z"
}`}
        />

        <Endpoint
          method="PATCH"
          path="/api/v1/workflows/{workflow_id}"
          description="Update a workflow's name, description, or status."
          requestBody={`{
  "name": "Lead Scoring v2",
  "status": "published"
}`}
          responseBody={`{
  "id": "wf_def456",
  "name": "Lead Scoring v2",
  "status": "published",
  "updated_at": "2026-01-15T14:00:00Z"
}`}
        />

        <Endpoint
          method="DELETE"
          path="/api/v1/workflows/{workflow_id}"
          description="Delete a workflow and all its execution history."
          curlExample={`curl -X DELETE ${BASE}/api/v1/workflows/wf_def456 \\
  -H "x-api-key: YOUR_KEY"`}
          responseBody={`{
  "deleted": true
}`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/workflows/{workflow_id}/run"
          description="Trigger a workflow run. Pass optional input data that the Trigger node receives."
          requestBody={`{
  "input_data": {
    "prompt": "Analyze this customer email and suggest a response"
  }
}`}
          curlExample={`curl -X POST ${BASE}/api/v1/workflows/wf_abc123/run \\
  -H "x-api-key: YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"input_data": {"prompt": "Analyze this email..."}}'`}
          responseBody={`{
  "run_id": "run_789",
  "workflow_id": "wf_abc123",
  "status": "running",
  "started_at": "2026-01-15T12:00:00Z"
}`}
        />
      </section>

      {/* ── Chatbots ── */}
      <section id="chatbots" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center"><MessageSquare size={16} className="text-blue-400" /></div>
          Chatbots
        </h2>

        <Endpoint
          method="GET"
          path="/api/v1/chatbots"
          description="List all chatbots."
          responseBody={`[
  {
    "id": "cb_abc123",
    "name": "Support Bot",
    "model": "claude-sonnet-4-20250514",
    "embed_id": "emb_xyz",
    "status": "deployed",
    "created_at": "2026-01-10T09:00:00Z"
  }
]`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/chatbots"
          description="Create a new chatbot."
          requestBody={`{
  "name": "Sales Assistant",
  "model": "gpt-4.1",
  "system_prompt": "You are a helpful sales assistant.",
  "knowledge_base": ["kb_doc1", "kb_doc2"]
}`}
          responseBody={`{
  "id": "cb_def456",
  "name": "Sales Assistant",
  "embed_id": "emb_abc",
  "status": "draft",
  "created_at": "2026-01-15T12:00:00Z"
}`}
        />

        <Endpoint
          method="POST"
          path="/api/embed/{embed_id}/chat"
          description="Send a message to a deployed chatbot. No API key required for public chatbots."
          auth={false}
          requestBody={`{
  "message": "How do I reset my password?",
  "session_id": "sess_user123"
}`}
          curlExample={`curl -X POST ${BASE}/api/embed/emb_xyz/chat \\
  -H "Content-Type: application/json" \\
  -d '{"message": "How do I reset my password?", "session_id": "sess_user123"}'`}
          responseBody={`{
  "response": "To reset your password, go to Settings > Security...",
  "session_id": "sess_user123",
  "tokens": 245,
  "cost": 0.0008
}`}
        />

        <div className="rounded-xl border border-border p-5 space-y-3">
          <h3 className="text-sm font-semibold text-foreground">Embed via Script Tag</h3>
          <p className="text-sm text-muted-foreground">Add this to any HTML page to show the chatbot widget:</p>
          <CodeBlock language="html" code={`<script
  src="${BASE}/embed.js"
  data-chatbot-id="YOUR_EMBED_ID"
  async
></script>`} />
        </div>
      </section>

      {/* ── Agents ── */}
      <section id="agents" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center"><Bot size={16} className="text-emerald-400" /></div>
          Agents
        </h2>

        <Endpoint
          method="GET"
          path="/api/v1/agents"
          description="List all agents."
          responseBody={`[
  {
    "id": "agent_abc123",
    "name": "Research Agent",
    "model": "claude-opus-4",
    "tools": ["web_search", "file_read", "slack_post"],
    "status": "active",
    "created_at": "2026-01-10T09:00:00Z"
  }
]`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/agents"
          description="Create a new agent with tool access."
          requestBody={`{
  "name": "Data Analyst",
  "model": "claude-sonnet-4-20250514",
  "system_prompt": "You are a data analyst with access to company databases.",
  "tools": ["sql_query", "chart_create", "slack_post"],
  "max_iterations": 10,
  "budget_per_run": 0.50
}`}
          responseBody={`{
  "id": "agent_def456",
  "name": "Data Analyst",
  "status": "active",
  "created_at": "2026-01-15T12:00:00Z"
}`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/agents/{agent_id}/run"
          description="Trigger an agent run. The agent executes autonomously using configured tools."
          requestBody={`{
  "input_data": {
    "task": "Analyze Q4 revenue trends and post a summary to #analytics"
  }
}`}
          curlExample={`curl -X POST ${BASE}/api/v1/agents/agent_abc123/run \\
  -H "x-api-key: YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"input_data": {"task": "Analyze Q4 revenue trends"}}'`}
          responseBody={`{
  "run_id": "run_012",
  "agent_id": "agent_abc123",
  "status": "running",
  "started_at": "2026-01-15T12:00:00Z"
}`}
        />

        <Endpoint
          method="DELETE"
          path="/api/v1/agents/{agent_id}"
          description="Delete an agent."
          responseBody={`{
  "deleted": true
}`}
        />
      </section>

      {/* ── Tables ── */}
      <section id="tables" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center"><Table2 size={16} className="text-amber-400" /></div>
          Tables
        </h2>

        <Endpoint
          method="GET"
          path="/api/v1/tables"
          description="List all tables."
          responseBody={`[
  {
    "id": "tbl_abc123",
    "name": "Customer Leads",
    "columns": ["name", "email", "score", "status"],
    "row_count": 1247,
    "created_at": "2026-01-10T09:00:00Z"
  }
]`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/tables"
          description="Create a new table with column definitions."
          requestBody={`{
  "name": "Product Feedback",
  "columns": [
    { "name": "customer", "type": "text" },
    { "name": "rating", "type": "number" },
    { "name": "feedback", "type": "text" },
    { "name": "category", "type": "select", "options": ["bug", "feature", "praise"] }
  ]
}`}
          responseBody={`{
  "id": "tbl_def456",
  "name": "Product Feedback",
  "columns": ["customer", "rating", "feedback", "category"],
  "row_count": 0,
  "created_at": "2026-01-15T12:00:00Z"
}`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/tables/{id}/rows"
          description="Add a row to a table."
          requestBody={`{
  "data": {
    "customer": "Jane Smith",
    "rating": 5,
    "feedback": "The workflow builder is incredibly intuitive",
    "category": "praise"
  }
}`}
          responseBody={`{
  "id": "row_789",
  "table_id": "tbl_def456",
  "data": {
    "customer": "Jane Smith",
    "rating": 5,
    "feedback": "The workflow builder is incredibly intuitive",
    "category": "praise"
  },
  "created_at": "2026-01-15T12:30:00Z"
}`}
        />

        <Endpoint
          method="GET"
          path="/api/v1/tables/{id}/rows"
          description="List all rows in a table. Supports pagination with limit and offset query parameters."
          curlExample={`curl "${BASE}/api/v1/tables/tbl_abc123/rows?limit=50&offset=0" \\
  -H "x-api-key: YOUR_KEY"`}
          responseBody={`{
  "rows": [
    { "id": "row_001", "data": { "name": "Acme Corp", "score": 85 } },
    { "id": "row_002", "data": { "name": "Globex", "score": 72 } }
  ],
  "total": 1247,
  "limit": 50,
  "offset": 0
}`}
        />

        <Endpoint
          method="DELETE"
          path="/api/v1/tables/{id}"
          description="Delete a table and all its rows."
          responseBody={`{
  "deleted": true
}`}
        />
      </section>

      {/* ── Forms ── */}
      <section id="forms" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-rose-500/10 flex items-center justify-center"><FileText size={16} className="text-rose-400" /></div>
          Forms
        </h2>

        <Endpoint
          method="GET"
          path="/api/v1/forms"
          description="List all forms."
          responseBody={`[
  {
    "id": "frm_abc123",
    "name": "Contact Form",
    "slug": "contact",
    "submission_count": 342,
    "linked_table": "tbl_abc123",
    "status": "published",
    "created_at": "2026-01-10T09:00:00Z"
  }
]`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/forms"
          description="Create a new form."
          requestBody={`{
  "name": "Bug Report",
  "slug": "bug-report",
  "fields": [
    { "name": "title", "type": "text", "required": true },
    { "name": "description", "type": "textarea", "required": true },
    { "name": "severity", "type": "select", "options": ["low", "medium", "high", "critical"] }
  ],
  "linked_table": "tbl_def456",
  "trigger_workflow": "wf_abc123"
}`}
          responseBody={`{
  "id": "frm_def456",
  "name": "Bug Report",
  "slug": "bug-report",
  "public_url": "${BASE}/f/bug-report",
  "created_at": "2026-01-15T12:00:00Z"
}`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/forms/{id}/submit"
          description="Submit a form entry. Triggers any linked workflow and populates the linked table."
          auth={false}
          requestBody={`{
  "data": {
    "title": "Dashboard loading slowly",
    "description": "The analytics dashboard takes 15 seconds to load",
    "severity": "medium"
  }
}`}
          responseBody={`{
  "id": "sub_789",
  "form_id": "frm_def456",
  "status": "received",
  "workflow_run_id": "run_012",
  "created_at": "2026-01-15T12:30:00Z"
}`}
        />
      </section>

      {/* ── Memory ── */}
      <section id="memory" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/10 flex items-center justify-center"><Database size={16} className="text-cyan-400" /></div>
          Memory
        </h2>

        <Endpoint
          method="GET"
          path="/api/v1/memory"
          description="List all memory entries."
          curlExample={`curl ${BASE}/api/v1/memory \\
  -H "x-api-key: YOUR_KEY"`}
          responseBody={`[
  {
    "id": "mem_abc123",
    "content": "User prefers concise responses",
    "type": "user",
    "tags": ["preferences"],
    "created_at": "2026-01-10T09:00:00Z"
  }
]`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/memory"
          description="Create a memory entry. Memories are injected into AI prompts for context-aware responses."
          requestBody={`{
  "content": "Customer Acme Corp renewed their enterprise contract for 3 years",
  "type": "business",
  "tags": ["customers", "contracts", "acme"]
}`}
          responseBody={`{
  "id": "mem_def456",
  "content": "Customer Acme Corp renewed their enterprise contract for 3 years",
  "type": "business",
  "tags": ["customers", "contracts", "acme"],
  "created_at": "2026-01-15T12:00:00Z"
}`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/memory/search"
          description="Semantic search across memories using Pinecone."
          requestBody={`{
  "query": "What is Acme Corp's contract status?",
  "top_k": 5
}`}
          responseBody={`{
  "results": [
    {
      "id": "mem_def456",
      "content": "Customer Acme Corp renewed their enterprise contract for 3 years",
      "score": 0.94,
      "tags": ["customers", "contracts", "acme"]
    }
  ]
}`}
        />

        <Endpoint
          method="DELETE"
          path="/api/v1/memory/{id}"
          description="Delete a memory entry."
          responseBody={`{
  "deleted": true
}`}
        />
      </section>

      {/* ── Runs ── */}
      <section id="runs" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-violet-500/10 flex items-center justify-center"><Zap size={16} className="text-violet-400" /></div>
          Runs
        </h2>

        <Endpoint
          method="GET"
          path="/api/v1/runs"
          description="List execution runs across all workflows and agents. Supports filtering by status and workflow_id."
          curlExample={`curl "${BASE}/api/v1/runs?status=completed&limit=10" \\
  -H "x-api-key: YOUR_KEY"`}
          responseBody={`[
  {
    "run_id": "run_789",
    "workflow_id": "wf_abc123",
    "status": "completed",
    "total_cost": 0.0847,
    "started_at": "2026-01-15T12:00:00Z",
    "completed_at": "2026-01-15T12:00:12Z"
  }
]`}
        />

        <Endpoint
          method="GET"
          path="/api/v1/workflows/{workflow_id}/runs/{run_id}"
          description="Get detailed information about a specific run, including per-node cost breakdown."
          responseBody={`{
  "run_id": "run_789",
  "workflow_id": "wf_abc123",
  "status": "completed",
  "total_cost": 0.0847,
  "total_tokens": 15650,
  "nodes": [
    { "node_id": "classify", "model": "gpt-4.1-mini", "status": "completed", "cost": 0.0006 },
    { "node_id": "analyze", "model": "claude-sonnet-4-20250514", "status": "completed", "cost": 0.0606 },
    { "node_id": "output", "status": "completed", "cost": 0 }
  ],
  "output": { "summary": "Customer reported login issue...", "priority": "high" },
  "started_at": "2026-01-15T12:00:00Z",
  "completed_at": "2026-01-15T12:00:12Z"
}`}
        />
      </section>

      {/* ── Approvals ── */}
      <section id="approvals" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center"><UserCheck size={16} className="text-amber-400" /></div>
          Approvals
        </h2>

        <Endpoint
          method="POST"
          path="/api/v1/approvals/{id}/approve"
          description="Approve a pending HITL gate. Optionally provide an edited output and comment."
          requestBody={`{
  "comment": "Looks good, approved for release.",
  "edited_output": null
}`}
          curlExample={`curl -X POST ${BASE}/api/v1/approvals/appr_abc123/approve \\
  -H "x-api-key: YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"comment": "Approved"}'`}
          responseBody={`{
  "id": "appr_abc123",
  "action": "approved",
  "reviewer": "user_abc123",
  "comment": "Looks good, approved for release.",
  "approved_at": "2026-01-15T14:32:00Z"
}`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/approvals/{id}/reject"
          description="Reject a pending HITL gate. Execution stops or follows the configured fallback branch."
          requestBody={`{
  "comment": "Output contains inaccurate pricing. Please revise.",
  "reason": "factual_error"
}`}
          responseBody={`{
  "id": "appr_abc123",
  "action": "rejected",
  "reviewer": "user_abc123",
  "comment": "Output contains inaccurate pricing. Please revise.",
  "rejected_at": "2026-01-15T14:32:00Z"
}`}
        />
      </section>

      {/* ── Budget ── */}
      <section id="budget" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-500/10 flex items-center justify-center"><DollarSign size={16} className="text-emerald-400" /></div>
          Budget
        </h2>

        <Endpoint
          method="GET"
          path="/api/v1/budget"
          description="Get overall budget status and spending summary."
          responseBody={`{
  "monthly_cap": 200.00,
  "monthly_spent": 47.23,
  "monthly_remaining": 152.77,
  "daily_spent": 3.12,
  "alerts": [
    { "threshold_percent": 80, "channels": ["slack", "email"], "triggered": false }
  ]
}`}
        />

        <Endpoint
          method="PATCH"
          path="/api/v1/budget"
          description="Update budget caps and alert thresholds."
          requestBody={`{
  "monthly_cap": 300.00,
  "per_run_cap": 1.00,
  "alerts": [
    { "threshold_percent": 75, "channels": ["slack"] },
    { "threshold_percent": 95, "channels": ["slack", "email"] }
  ]
}`}
          responseBody={`{
  "monthly_cap": 300.00,
  "per_run_cap": 1.00,
  "updated_at": "2026-01-15T14:00:00Z"
}`}
        />
      </section>

      {/* ── Integrations ── */}
      <section id="integrations" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-violet-500/10 flex items-center justify-center"><Plug size={16} className="text-violet-400" /></div>
          Integrations
        </h2>

        <Endpoint
          method="GET"
          path="/api/v1/integrations"
          description="List all available integrations and their connection status."
          curlExample={`curl ${BASE}/api/v1/integrations \\
  -H "x-api-key: YOUR_KEY"`}
          responseBody={`{
  "total": 228,
  "available": 5,
  "coming_soon": 223,
  "connected": 3,
  "integrations": [
    {
      "id": "int_slack",
      "name": "Slack",
      "category": "Communication",
      "connected": true,
      "connected_at": "2026-01-05T10:00:00Z"
    },
    {
      "id": "int_hubspot",
      "name": "HubSpot",
      "category": "CRM & Sales",
      "connected": false
    }
  ]
}`}
        />
      </section>

      {/* ── Templates ── */}
      <section id="templates" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-violet-500/10 flex items-center justify-center"><LayoutTemplate size={16} className="text-violet-400" /></div>
          Templates
        </h2>

        <Endpoint
          method="GET"
          path="/api/v1/templates"
          description="List all available workflow templates."
          responseBody={`[
  {
    "id": "tpl_support_triage",
    "name": "Customer Support Triage",
    "category": "support",
    "node_count": 5,
    "estimated_cost_per_run": 0.003,
    "installs": 1247
  }
]`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/templates/{id}/instantiate"
          description="Create a new workflow from a template. Override any node configuration during instantiation."
          requestBody={`{
  "name": "My Custom Triage",
  "overrides": {
    "nodes": {
      "draft_reply": {
        "config": { "model": "claude-sonnet-4-20250514", "temperature": 0.7 }
      }
    },
    "budget": { "per_run_cap": 0.25, "daily_cap": 15.00 }
  }
}`}
          curlExample={`curl -X POST ${BASE}/api/v1/templates/tpl_support_triage/instantiate \\
  -H "x-api-key: YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"name": "My Custom Triage"}'`}
          responseBody={`{
  "workflow_id": "wf_new789",
  "name": "My Custom Triage",
  "template_id": "tpl_support_triage",
  "status": "draft",
  "created_at": "2026-01-15T12:00:00Z"
}`}
        />
      </section>

      {/* ── Webhooks ── */}
      <section id="webhooks" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-cyan-500/10 flex items-center justify-center"><Globe size={16} className="text-cyan-400" /></div>
          Webhooks
        </h2>

        <Endpoint
          method="POST"
          path="/hooks/{slug}"
          description="Trigger a workflow via webhook. The JSON body is passed as input_data. Supports HMAC-SHA256 signature verification."
          auth={false}
          requestBody={`{
  "event": "new_order",
  "customer": "john@example.com",
  "total": 99.99
}`}
          curlExample={`curl -X POST ${BASE}/hooks/my-webhook-slug \\
  -H "Content-Type: application/json" \\
  -H "X-Stryda-Signature: sha256=abc123..." \\
  -d '{"event": "new_order", "customer": "john@example.com"}'`}
          responseBody={`{
  "status": "accepted",
  "run_id": "run_789"
}`}
        />

        <Callout type="info" title="Webhook security">
          Verify incoming webhooks by checking the <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">X-Stryda-Signature</code> header
          against your webhook secret using HMAC-SHA256. You can also restrict by IP allowlist or require a shared secret header.
        </Callout>
      </section>

      {/* ── MCP ── */}
      <section id="mcp" className="space-y-5 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-violet-500/10 flex items-center justify-center"><Terminal size={16} className="text-violet-400" /></div>
          MCP Tools
        </h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda exposes MCP (Model Context Protocol) tool definitions for AI coding assistants like
          Claude Code, Cursor, and GitHub Copilot.
        </p>

        <CodeBlock language="bash" title="Fetch MCP tool schema" code={`curl ${BASE}/api/v1/mcp/tools \\
  -H "x-api-key: YOUR_KEY"`} />

        <div className="rounded-xl border border-border overflow-hidden">
          <div className="px-5 py-3 border-b border-border bg-muted/10">
            <h3 className="text-sm font-semibold text-foreground">Available MCP Tools</h3>
          </div>
          <div className="divide-y divide-border">
            {[
              { name: 'comms.send_slack_message', desc: 'Post a message to a Slack channel or DM' },
              { name: 'comms.send_email',         desc: 'Send an email via the connected Gmail account' },
              { name: 'crm.create_contact',       desc: 'Create a HubSpot contact' },
              { name: 'payments.create_refund',   desc: 'Issue a Stripe refund (always requires human approval)' },
              { name: 'workflow.zapier_action',   desc: 'Trigger a Zap on a connected Zapier account' },
              { name: 'workflow.n8n_trigger',     desc: 'Trigger an n8n workflow' },
              { name: 'workflow.make_scenario',   desc: 'Run a Make scenario' },
            ].map((tool) => (
              <div key={tool.name} className="px-5 py-3 flex items-center gap-3">
                <code className="text-xs font-mono text-violet-400 bg-violet-500/10 px-2 py-0.5 rounded">{tool.name}</code>
                <span className="text-sm text-muted-foreground">{tool.desc}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── AI Chat ── */}
      <section className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground">AI Chat (Direct Model Access)</h2>

        <Endpoint
          method="POST"
          path="/api/v1/chat"
          description="Direct AI model access with automatic memory injection. Uses your configured API keys."
          requestBody={`{
  "message": "Summarize our Q4 results",
  "model": "claude-sonnet-4-20250514",
  "system_prompt": "You are a business analyst.",
  "inject_memories": true
}`}
          curlExample={`curl -X POST ${BASE}/api/v1/chat \\
  -H "x-api-key: YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"message": "Summarize Q4", "model": "claude-sonnet-4-20250514"}'`}
          responseBody={`{
  "response": "Based on the Q4 data and your stored context...",
  "model": "claude-sonnet-4-20250514",
  "tokens": { "input": 1245, "output": 342 },
  "cost": 0.0058
}`}
        />
      </section>

      {/* ── Error Handling ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Error Handling</h2>
        <p className="text-muted-foreground leading-relaxed">
          All error responses follow a consistent format with a machine-readable error code and
          a human-readable message.
        </p>

        <CodeBlock language="json" title="Error response format" code={`{
  "error": {
    "code": "budget_exceeded",
    "message": "Monthly budget cap of $200.00 has been reached",
    "details": {
      "monthly_spent": 200.12,
      "monthly_cap": 200.00
    }
  }
}`} />

        <div className="overflow-x-auto rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/30">
                <th className="text-left py-3 px-4 font-semibold text-foreground">Status</th>
                <th className="text-left py-3 px-4 font-semibold text-foreground">Code</th>
                <th className="text-left py-3 px-4 font-semibold text-foreground">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {[
                ['400', 'invalid_request', 'Missing or malformed request body'],
                ['401', 'unauthorized', 'Missing or invalid API key'],
                ['403', 'forbidden', 'Key does not have access to this resource'],
                ['404', 'not_found', 'Resource does not exist'],
                ['409', 'conflict', 'Resource already exists or state conflict'],
                ['422', 'validation_error', 'Request body failed schema validation'],
                ['429', 'rate_limited', 'Too many requests -- exceeds 60 req/min (API) or 30 req/min (embed)'],
                ['500', 'internal_error', 'Unexpected server error'],
                ['503', 'budget_exceeded', 'Budget cap reached, execution halted'],
              ].map(([status, code, desc]) => (
                <tr key={code} className="hover:bg-muted/20 transition-colors">
                  <td className="py-2.5 px-4 font-mono text-xs text-foreground">{status}</td>
                  <td className="py-2.5 px-4"><code className="text-xs font-mono text-violet-400">{code}</code></td>
                  <td className="py-2.5 px-4 text-muted-foreground">{desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* ── SDKs ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">SDK Examples</h2>
        <p className="text-muted-foreground leading-relaxed">
          While there is no official SDK yet, here are patterns for common languages:
        </p>

        <CodeBlock language="python" title="Python" code={`import requests

API_KEY = "sk_live_xxxxxxxxxxxxxxxx"
BASE = "https://stryda.ai/api/v1"

# Run a workflow
response = requests.post(
    f"{BASE}/workflows/wf_abc123/run",
    headers={"x-api-key": API_KEY, "Content-Type": "application/json"},
    json={"input_data": {"prompt": "Analyze this email..."}},
)

run = response.json()
print(f"Run {run['run_id']} is {run['status']}")`} />

        <CodeBlock language="javascript" title="JavaScript / TypeScript" code={`const API_KEY = process.env.STRYDA_API_KEY;
const BASE = 'https://stryda.ai/api/v1';

// Run a workflow
const run = await fetch(\`\${BASE}/workflows/wf_abc123/run\`, {
  method: 'POST',
  headers: {
    'x-api-key': API_KEY,
    'Content-Type': 'application/json',
  },
  body: JSON.stringify({
    input_data: { prompt: 'Analyze this email...' },
  }),
}).then(r => r.json());

console.log(\`Run \${run.run_id} is \${run.status}\`);`} />
      </section>

      {/* ── Error Responses ── */}
      <section id="errors" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-red-500/10 flex items-center justify-center"><AlertTriangle size={16} className="text-red-400" /></div>
          Error Responses
        </h2>
        <p className="text-muted-foreground leading-relaxed">
          All errors return a consistent JSON shape with a <code className="px-1.5 py-0.5 bg-muted/50 text-foreground rounded text-xs font-mono">detail</code> field.
          Use the HTTP status code to determine the error category.
        </p>

        <div className="overflow-hidden rounded-xl border border-border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-muted/20">
                <th className="text-left px-4 py-3 font-semibold text-foreground">Status</th>
                <th className="text-left px-4 py-3 font-semibold text-foreground">Meaning</th>
                <th className="text-left px-4 py-3 font-semibold text-foreground">Common Cause</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              <tr><td className="px-4 py-2.5 font-mono text-red-400">401</td><td className="px-4 py-2.5 text-muted-foreground">Unauthorized</td><td className="px-4 py-2.5 text-muted-foreground">Missing or invalid API key / token</td></tr>
              <tr><td className="px-4 py-2.5 font-mono text-red-400">403</td><td className="px-4 py-2.5 text-muted-foreground">Forbidden</td><td className="px-4 py-2.5 text-muted-foreground">Free plan without AI access, or key lacks required scope</td></tr>
              <tr><td className="px-4 py-2.5 font-mono text-amber-400">404</td><td className="px-4 py-2.5 text-muted-foreground">Not Found</td><td className="px-4 py-2.5 text-muted-foreground">Resource ID does not exist or belongs to another user</td></tr>
              <tr><td className="px-4 py-2.5 font-mono text-amber-400">422</td><td className="px-4 py-2.5 text-muted-foreground">Validation Error</td><td className="px-4 py-2.5 text-muted-foreground">Missing required fields or invalid field values</td></tr>
              <tr><td className="px-4 py-2.5 font-mono text-amber-400">429</td><td className="px-4 py-2.5 text-muted-foreground">Rate Limited</td><td className="px-4 py-2.5 text-muted-foreground">Too many requests — check X-RateLimit-* headers</td></tr>
              <tr><td className="px-4 py-2.5 font-mono text-red-400">500</td><td className="px-4 py-2.5 text-muted-foreground">Server Error</td><td className="px-4 py-2.5 text-muted-foreground">Internal error — retry with exponential backoff</td></tr>
            </tbody>
          </table>
        </div>

        <CodeBlock language="json" title="Example Error Response (422)" code={`{
  "detail": "Validation error: 'name' is required and must be a non-empty string."
}`} />
      </section>

      {/* ── Common Mistakes ── */}
      <section id="mistakes" className="space-y-6 scroll-mt-20">
        <h2 className="text-2xl font-semibold text-foreground flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center"><AlertTriangle size={16} className="text-amber-400" /></div>
          Common Mistakes
        </h2>

        <div className="space-y-4">
          <Callout type="warning" title="Missing Content-Type header">
            All POST/PATCH/PUT requests must include <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">Content-Type: application/json</code>.
            Without it, the server returns 422 or ignores the body entirely.
          </Callout>

          <Callout type="warning" title="Paginated vs array responses">
            Some list endpoints return paginated objects like <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">{`{ "items": [...], "total": 42 }`}</code> instead of
            plain arrays. Always check if the response has an <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">items</code> key before iterating.
          </Callout>

          <Callout type="tip" title="Use x-api-key, not Authorization">
            External API requests use the <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">x-api-key</code> header.
            The <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">Authorization: Bearer</code> header is only for
            the frontend&apos;s Firebase session tokens.
          </Callout>

          <Callout type="info" title="AI features require an API key">
            Free-plan users without a configured Anthropic or OpenAI key will receive a 403 when triggering
            AI-powered workflow or agent runs. Add your key in Settings &gt; API Keys before calling run endpoints.
          </Callout>
        </div>
      </section>

      {/* ── Navigation ── */}
      <div className="flex items-center justify-between pt-8 border-t border-border">
        <Link to={docsPath('/docs/memory')} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={14} /> Memory
        </Link>
        <Link to={docsPath('/docs/integrations')} className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground transition-colors group">
          Integrations <ArrowRight size={14} className="group-hover:translate-x-0.5 transition-transform" />
        </Link>
      </div>
    </div>
  );
}
