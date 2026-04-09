import { Link } from 'react-router-dom';
import { ArrowRight, ArrowLeft, Lock, Key } from 'lucide-react';

function CodeBlock({ code, language = 'bash' }: { code: string; language?: string }) {
  return (
    <div className="relative rounded-xl border border-white/[0.06] bg-white/[0.03] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06] bg-white/[0.04]">
        <span className="text-xs font-medium text-zinc-500 uppercase">{language}</span>
      </div>
      <pre className="p-4 overflow-x-auto text-sm leading-relaxed text-zinc-300">
        <code>{code}</code>
      </pre>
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
}: {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  description: string;
  requestBody?: string;
  responseBody: string;
  curlExample?: string;
}) {
  const methodColors: Record<string, string> = {
    GET: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    POST: 'bg-blue-500/10 text-blue-400 border-blue-500/20',
    PATCH: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
    DELETE: 'bg-red-500/10 text-red-400 border-red-500/20',
  };

  return (
    <div className="border border-white/10 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-white/[0.06]">
        <div className="flex items-center gap-3">
          <span className={`inline-flex px-2.5 py-1 text-xs font-bold rounded-md border ${methodColors[method]}`}>
            {method}
          </span>
          <code className="text-sm font-mono text-zinc-200">{path}</code>
        </div>
        <p className="mt-2 text-sm text-zinc-400">{description}</p>
      </div>

      {curlExample && (
        <div className="border-b border-white/[0.06]">
          <div className="px-5 py-2 bg-white/[0.03] border-b border-white/[0.06]">
            <span className="text-xs font-semibold text-zinc-500 uppercase">Example Request</span>
          </div>
          <pre className="px-5 py-3 overflow-x-auto text-xs leading-relaxed text-zinc-300 bg-zinc-900/70">
            <code>{curlExample}</code>
          </pre>
        </div>
      )}

      {requestBody && (
        <div className="border-b border-white/[0.06]">
          <div className="px-5 py-2 bg-white/[0.03] border-b border-white/[0.06]">
            <span className="text-xs font-semibold text-zinc-500 uppercase">Request Body</span>
          </div>
          <pre className="px-5 py-3 overflow-x-auto text-xs leading-relaxed text-zinc-300 bg-zinc-900/70">
            <code>{requestBody}</code>
          </pre>
        </div>
      )}

      <div>
        <div className="px-5 py-2 bg-white/[0.03] border-b border-white/[0.06]">
          <span className="text-xs font-semibold text-zinc-500 uppercase">Response</span>
        </div>
        <pre className="px-5 py-3 overflow-x-auto text-xs leading-relaxed text-zinc-300 bg-zinc-900/70">
          <code>{responseBody}</code>
        </pre>
      </div>
    </div>
  );
}

const BASE = 'https://stryda.fly.dev';

export default function APIReference() {
  return (
    <div className="space-y-12">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-white tracking-tight">API Reference</h1>
        <p className="mt-3 text-lg text-zinc-500 leading-relaxed max-w-2xl">
          The Stryda REST API gives you programmatic access to all 6 products: workflows, chatbots,
          agents, memory, AI chat, and integrations. All endpoints return JSON.
        </p>
      </div>

      {/* Base URL & Auth */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Base URL</h2>
        <CodeBlock language="text" code={`${BASE}/api/v1`} />

        <h2 className="text-2xl font-semibold text-white mt-8">Authentication</h2>
        <p className="text-zinc-400 leading-relaxed">
          All API requests require an API key in the{' '}
          <code className="px-1.5 py-0.5 bg-white/[0.06] text-zinc-300 rounded text-xs font-mono">x-api-key</code>{' '}
          header. Generate keys in <strong>Settings &gt; API Keys</strong>.
        </p>

        <CodeBlock language="bash" code={`curl ${BASE}/api/v1/workflows \\
  -H "x-api-key: stryda_abc123..."`} />

        <div className="flex gap-4 mt-4">
          {[
            { icon: Key, title: 'API Keys', desc: 'Create in Settings > API Keys. The full key is shown once — copy it immediately. Keys are stored as SHA-256 hashes.' },
            { icon: Lock, title: 'Rate Limits', desc: 'Chatbot embed endpoints are rate-limited to 30 requests per minute per IP. API endpoints have no hard limit.' },
          ].map((item) => (
            <div key={item.title} className="flex-1 border border-white/10 rounded-xl p-4 space-y-2">
              <div className="w-9 h-9 rounded-lg bg-zinc-500/10 flex items-center justify-center">
                <item.icon size={18} className="text-zinc-400" />
              </div>
              <h3 className="text-sm font-semibold text-white">{item.title}</h3>
              <p className="text-sm text-zinc-500">{item.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Workflows */}
      <section className="space-y-6">
        <h2 className="text-2xl font-semibold text-white">Workflows</h2>

        <Endpoint
          method="GET"
          path="/api/v1/workflows"
          description="List all workflows for the authenticated user."
          curlExample={`curl ${BASE}/api/v1/workflows \\
  -H "x-api-key: YOUR_KEY"`}
          responseBody={`[
  {
    "id": "abc-123",
    "name": "Customer Support Triage",
    "status": "published",
    "created_at": "2026-01-10T09:00:00Z"
  }
]`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/workflows/{id}/run"
          description="Trigger a workflow run. Optionally pass input data."
          requestBody={`{
  "input_data": {
    "prompt": "Analyze this customer email..."
  }
}`}
          curlExample={`curl -X POST ${BASE}/api/v1/workflows/abc-123/run \\
  -H "x-api-key: YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"input_data": {"prompt": "Analyze this..."}}'`}
          responseBody={`{
  "id": "run-456",
  "workflow_id": "abc-123",
  "status": "running",
  "started_at": "2026-01-15T12:00:00Z"
}`}
        />
      </section>

      {/* Agents */}
      <section className="space-y-6">
        <h2 className="text-2xl font-semibold text-white">Agents</h2>

        <Endpoint
          method="POST"
          path="/api/v1/agents/{id}/run"
          description="Trigger an agent run with input data. The agent executes autonomously using its configured tools."
          requestBody={`{
  "input_data": {
    "task": "Research the latest AI trends and summarize"
  }
}`}
          curlExample={`curl -X POST ${BASE}/api/v1/agents/agent-789/run \\
  -H "x-api-key: YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"input_data": {"task": "Research AI trends"}}'`}
          responseBody={`{
  "id": "run-012",
  "agent_id": "agent-789",
  "status": "running",
  "started_at": "2026-01-15T12:00:00Z"
}`}
        />
      </section>

      {/* Chatbots */}
      <section className="space-y-6">
        <h2 className="text-2xl font-semibold text-white">Chatbots</h2>
        <p className="text-zinc-400 text-sm">
          Chatbot embed endpoints are public (no API key required). Use the embed ID from the chatbot editor.
        </p>

        <Endpoint
          method="POST"
          path="/api/embed/{embed_id}/chat"
          description="Send a message to a chatbot. No authentication required for public chatbots."
          requestBody={`{
  "message": "Hello! How can I get started?",
  "session_id": "user-123"
}`}
          curlExample={`curl -X POST ${BASE}/api/embed/EMBED_ID/chat \\
  -H "Content-Type: application/json" \\
  -d '{"message": "Hello!", "session_id": "user-123"}'`}
          responseBody={`{
  "response": "Welcome! I can help you get started...",
  "session_id": "user-123"
}`}
        />

        <div className="border border-white/10 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold text-white">Embed via Script Tag</h3>
          <p className="text-sm text-zinc-400">Add this to any HTML page to show the chatbot widget:</p>
          <CodeBlock language="html" code={`<script
  src="https://stryda.ai/embed.js"
  data-chatbot-id="YOUR_EMBED_ID"
  async
></script>`} />
        </div>
      </section>

      {/* Memory */}
      <section className="space-y-6">
        <h2 className="text-2xl font-semibold text-white">Memory</h2>

        <Endpoint
          method="POST"
          path="/api/v1/memory"
          description="Create a memory entry. Memories are injected into AI prompts for context-aware responses."
          requestBody={`{
  "content": "User prefers concise responses",
  "type": "user",
  "tags": ["preferences"]
}`}
          responseBody={`{
  "id": "mem-345",
  "content": "User prefers concise responses",
  "type": "user",
  "tags": ["preferences"],
  "created_at": "2026-01-15T12:00:00Z"
}`}
        />

        <Endpoint
          method="POST"
          path="/api/v1/memory/search"
          description="Semantic search across memories using Pinecone. Requires the Advanced Memory add-on."
          requestBody={`{
  "query": "What does the user prefer?",
  "top_k": 5
}`}
          responseBody={`{
  "results": [
    {
      "id": "mem-345",
      "content": "User prefers concise responses",
      "score": 0.92
    }
  ]
}`}
        />
      </section>

      {/* AI Chat */}
      <section className="space-y-6">
        <h2 className="text-2xl font-semibold text-white">AI Chat</h2>

        <Endpoint
          method="POST"
          path="/api/v1/chat"
          description="Direct AI model access with automatic memory injection. Uses your configured API keys."
          requestBody={`{
  "message": "Summarize our Q4 results",
  "model": "claude-sonnet-4-5",
  "system_prompt": "You are a business analyst."
}`}
          curlExample={`curl -X POST ${BASE}/api/v1/chat \\
  -H "x-api-key: YOUR_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"message": "Summarize Q4", "model": "claude-sonnet-4-5"}'`}
          responseBody={`{
  "response": "Based on the Q4 data...",
  "model": "claude-sonnet-4-5",
  "tokens": 342,
  "cost": 0.0012
}`}
        />
      </section>

      {/* Webhooks */}
      <section className="space-y-6">
        <h2 className="text-2xl font-semibold text-white">Webhooks</h2>
        <p className="text-zinc-400 text-sm">
          Create webhook endpoints in the Connections page. Each webhook gets a unique slug URL that triggers the linked workflow.
        </p>

        <Endpoint
          method="POST"
          path="/hooks/{slug}"
          description="Trigger a workflow via webhook. The JSON body is passed as input_data. Supports optional HMAC-SHA256 signature verification."
          requestBody={`{
  "event": "new_order",
  "customer": "john@example.com",
  "total": 99.99
}`}
          curlExample={`curl -X POST ${BASE}/hooks/my-webhook-slug \\
  -H "Content-Type: application/json" \\
  -d '{"event": "new_order", "customer": "john@example.com"}'`}
          responseBody={`{
  "status": "accepted",
  "run_id": "run-789"
}`}
        />
      </section>

      {/* MCP */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">MCP Tools</h2>
        <p className="text-zinc-400 leading-relaxed">
          Stryda exposes MCP (Model Context Protocol) tool definitions for AI coding assistants like
          Claude Code, Cursor, and GitHub Copilot. Fetch the tool schema at:
        </p>
        <CodeBlock language="text" code={`GET ${BASE}/api/v1/mcp/tools`} />
        <p className="text-zinc-500 text-sm mt-2">
          Available tools: <code className="text-zinc-300">stryda_run_workflow</code>, <code className="text-zinc-300">stryda_search_memory</code>,{' '}
          <code className="text-zinc-300">stryda_create_memory</code>, <code className="text-zinc-300">stryda_ai_chat</code>,{' '}
          <code className="text-zinc-300">stryda_run_agent</code>, <code className="text-zinc-300">stryda_list_integrations</code>.
        </p>
      </section>

      {/* Navigation */}
      <div className="flex items-center justify-between pt-8 border-t border-white/[0.06]">
        <Link to="/docs/cost-control" className="flex items-center gap-2 text-sm text-zinc-500 hover:text-zinc-400 transition-colors">
          <ArrowLeft size={14} /> Cost Control
        </Link>
        <Link to="/docs/integrations" className="flex items-center gap-2 text-sm text-zinc-500 hover:text-zinc-400 transition-colors">
          Integrations <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
