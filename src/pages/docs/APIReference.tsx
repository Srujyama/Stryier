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
          <span
            className={`inline-flex px-2.5 py-1 text-xs font-bold rounded-md border ${methodColors[method]}`}
          >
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

export default function APIReference() {
  return (
    <div className="space-y-12">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-white tracking-tight">API Reference</h1>
        <p className="mt-3 text-lg text-zinc-500 leading-relaxed max-w-2xl">
          The Stryda REST API gives you full programmatic access to workflows, executions,
          templates, and approvals. All endpoints return JSON and use standard HTTP status
          codes.
        </p>
      </div>

      {/* Base URL & Auth */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Base URL</h2>
        <CodeBlock
          language="text"
          code="https://api.stryda.io/v1"
        />

        <h2 className="text-2xl font-semibold text-white mt-8">Authentication</h2>
        <p className="text-zinc-400 leading-relaxed">
          All API requests require a bearer token in the{' '}
          <code className="px-1.5 py-0.5 bg-white/[0.06] text-zinc-300 rounded text-xs font-mono">
            Authorization
          </code>{' '}
          header. You can generate API keys from the dashboard under{' '}
          <strong>Settings &gt; API Keys</strong>.
        </p>

        <CodeBlock
          language="bash"
          code={`curl https://api.stryda.io/v1/workflows \\
  -H "Authorization: Bearer sk_live_abc123def456"`}
        />

        <div className="flex gap-4 mt-4">
          {[
            {
              icon: Key,
              title: 'Two key types',
              desc: 'Live keys (sk_live_) for production, test keys (sk_test_) for sandbox. Test keys use mock LLM responses and incur no cost.',
            },
            {
              icon: Lock,
              title: 'Rate limits',
              desc: '100 requests/second on the free plan, 1,000/second on Pro. Rate limit headers (X-RateLimit-*) are included in every response.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="flex-1 border border-white/10 rounded-xl p-4 space-y-2"
            >
              <div className="w-9 h-9 rounded-lg bg-violet-500/10 flex items-center justify-center">
                <item.icon size={18} className="text-violet-400" />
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
          path="/workflows"
          description="List all workflows for the authenticated user. Supports pagination and filtering."
          curlExample={`curl https://api.stryda.io/v1/workflows?status=active&limit=10 \\
  -H "Authorization: Bearer sk_live_abc123def456"`}
          responseBody={`{
  "data": [
    {
      "id": "wf_q8k2m1n4",
      "name": "Customer Support Triage",
      "status": "active",
      "node_count": 6,
      "created_at": "2025-01-10T09:00:00Z",
      "updated_at": "2025-01-14T16:30:00Z",
      "total_runs": 1247,
      "total_cost": 42.35
    }
  ],
  "pagination": {
    "total": 23,
    "limit": 10,
    "offset": 0,
    "has_more": true
  }
}`}
        />

        <Endpoint
          method="POST"
          path="/workflows"
          description="Create a new workflow. Returns the created workflow with a unique ID."
          requestBody={`{
  "name": "Lead Scoring Pipeline",
  "description": "Score inbound leads using AI analysis",
  "trigger": {
    "type": "webhook",
    "config": {}
  }
}`}
          responseBody={`{
  "id": "wf_x9p3r7t2",
  "name": "Lead Scoring Pipeline",
  "description": "Score inbound leads using AI analysis",
  "status": "draft",
  "trigger": {
    "type": "webhook",
    "url": "https://hooks.stryda.io/wf_x9p3r7t2"
  },
  "nodes": [],
  "edges": [],
  "created_at": "2025-01-15T12:00:00Z"
}`}
        />

        <Endpoint
          method="PATCH"
          path="/workflows/:id"
          description="Update a workflow's metadata, nodes, or edges. Supports partial updates."
          requestBody={`{
  "name": "Lead Scoring Pipeline v2",
  "nodes": [
    {
      "id": "classify",
      "type": "ai_action",
      "config": {
        "model": "gpt-3.5-turbo",
        "prompt": "Classify this lead: {{trigger.output}}",
        "temperature": 0.3,
        "max_tokens": 200
      },
      "position": { "x": 300, "y": 150 }
    }
  ]
}`}
          responseBody={`{
  "id": "wf_x9p3r7t2",
  "name": "Lead Scoring Pipeline v2",
  "status": "draft",
  "nodes": [
    {
      "id": "classify",
      "type": "ai_action",
      "config": {
        "model": "gpt-3.5-turbo",
        "prompt": "Classify this lead: {{trigger.output}}",
        "temperature": 0.3,
        "max_tokens": 200
      },
      "position": { "x": 300, "y": 150 }
    }
  ],
  "updated_at": "2025-01-15T12:05:00Z"
}`}
        />

        <Endpoint
          method="DELETE"
          path="/workflows/:id"
          description="Delete a workflow and all associated executions. This action is irreversible."
          curlExample={`curl -X DELETE https://api.stryda.io/v1/workflows/wf_x9p3r7t2 \\
  -H "Authorization: Bearer sk_live_abc123def456"`}
          responseBody={`{
  "deleted": true,
  "id": "wf_x9p3r7t2"
}`}
        />
      </section>

      {/* Executions */}
      <section className="space-y-6">
        <h2 className="text-2xl font-semibold text-white">Executions</h2>

        <Endpoint
          method="POST"
          path="/workflows/:id/execute"
          description="Trigger a workflow execution with an optional input payload."
          requestBody={`{
  "input": {
    "email": "lead@example.com",
    "company": "Acme Corp",
    "message": "Interested in enterprise plan"
  }
}`}
          responseBody={`{
  "execution_id": "exec_m4k8n2p1",
  "workflow_id": "wf_x9p3r7t2",
  "status": "running",
  "started_at": "2025-01-15T12:10:00Z",
  "input": {
    "email": "lead@example.com",
    "company": "Acme Corp",
    "message": "Interested in enterprise plan"
  }
}`}
        />

        <Endpoint
          method="GET"
          path="/executions/:id"
          description="Get the full details of a workflow execution, including node-level results and cost breakdown."
          responseBody={`{
  "id": "exec_m4k8n2p1",
  "workflow_id": "wf_x9p3r7t2",
  "status": "completed",
  "started_at": "2025-01-15T12:10:00Z",
  "completed_at": "2025-01-15T12:10:08Z",
  "duration_ms": 8240,
  "cost": {
    "total": 0.0034,
    "breakdown": [
      {
        "node_id": "classify",
        "model": "gpt-3.5-turbo",
        "input_tokens": 340,
        "output_tokens": 85,
        "cost": 0.0003
      }
    ]
  },
  "output": {
    "score": 87,
    "category": "high_intent",
    "recommended_action": "route_to_sales"
  }
}`}
        />
      </section>

      {/* Templates */}
      <section className="space-y-6">
        <h2 className="text-2xl font-semibold text-white">Templates</h2>

        <Endpoint
          method="GET"
          path="/templates"
          description="List all available workflow templates. Includes both Stryda-provided and community templates."
          responseBody={`{
  "data": [
    {
      "id": "tpl_support_triage",
      "name": "Customer Support Triage",
      "description": "Classify and route support tickets automatically",
      "category": "support",
      "node_count": 5,
      "estimated_cost_per_run": 0.003,
      "uses": 4821
    },
    {
      "id": "tpl_content_review",
      "name": "Content Moderation Pipeline",
      "description": "Review user-generated content for policy violations",
      "category": "moderation",
      "node_count": 7,
      "estimated_cost_per_run": 0.012,
      "uses": 2156
    }
  ]
}`}
        />

        <Endpoint
          method="POST"
          path="/templates/:id/instantiate"
          description="Create a new workflow from a template. Returns a fully configured workflow in draft status."
          requestBody={`{
  "name": "My Support Triage",
  "overrides": {
    "nodes": {
      "classify": {
        "config": {
          "model": "claude-3.5-sonnet"
        }
      }
    }
  }
}`}
          responseBody={`{
  "id": "wf_new789",
  "name": "My Support Triage",
  "status": "draft",
  "template_id": "tpl_support_triage",
  "node_count": 5,
  "created_at": "2025-01-15T14:00:00Z"
}`}
        />
      </section>

      {/* Error codes */}
      <section className="space-y-4">
        <h2 className="text-2xl font-semibold text-white">Error Codes</h2>
        <p className="text-zinc-400 leading-relaxed">
          All errors return a JSON object with{' '}
          <code className="px-1.5 py-0.5 bg-white/[0.06] text-zinc-300 rounded text-xs font-mono">error</code>,{' '}
          <code className="px-1.5 py-0.5 bg-white/[0.06] text-zinc-300 rounded text-xs font-mono">message</code>, and{' '}
          <code className="px-1.5 py-0.5 bg-white/[0.06] text-zinc-300 rounded text-xs font-mono">code</code> fields.
        </p>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/10">
                <th className="text-left py-3 pr-4 font-semibold text-white">HTTP Status</th>
                <th className="text-left py-3 pr-4 font-semibold text-white">Code</th>
                <th className="text-left py-3 font-semibold text-white">Description</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {[
                { status: '400', code: 'invalid_request', desc: 'The request body is malformed or missing required fields.' },
                { status: '401', code: 'unauthorized', desc: 'Missing or invalid API key.' },
                { status: '403', code: 'forbidden', desc: 'The API key doesn\'t have permission for this operation.' },
                { status: '404', code: 'not_found', desc: 'The requested resource doesn\'t exist.' },
                { status: '409', code: 'conflict', desc: 'The resource is in a state that conflicts with the request (e.g. deleting a running workflow).' },
                { status: '422', code: 'validation_error', desc: 'The request body failed schema validation. Details in the errors array.' },
                { status: '429', code: 'rate_limited', desc: 'Too many requests. Retry after the duration in the Retry-After header.' },
                { status: '500', code: 'internal_error', desc: 'An unexpected error occurred. Contact support with the request ID.' },
              ].map((row) => (
                <tr key={row.code}>
                  <td className="py-3 pr-4">
                    <span className="inline-flex px-2 py-0.5 text-xs font-mono font-medium bg-white/[0.06] text-zinc-300 rounded">
                      {row.status}
                    </span>
                  </td>
                  <td className="py-3 pr-4 font-mono text-sm text-zinc-300">{row.code}</td>
                  <td className="py-3 text-zinc-400">{row.desc}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <CodeBlock
          language="json"
          code={`{
  "error": "validation_error",
  "message": "Invalid node configuration",
  "code": 422,
  "details": [
    {
      "field": "nodes[0].config.model",
      "message": "Model 'gpt-5' is not supported. Supported models: gpt-4o, gpt-4-turbo, gpt-3.5-turbo, claude-3.5-sonnet, claude-3-opus"
    }
  ]
}`}
        />
      </section>

      {/* Navigation */}
      <div className="border-t border-white/10 pt-6 flex justify-between items-center">
        <Link
          to="/docs/cost-control"
          className="flex items-center gap-2 text-sm font-medium text-zinc-500 hover:text-zinc-300 transition-colors"
        >
          <ArrowLeft size={14} />
          Cost Control
        </Link>
        <Link
          to="/docs/integrations"
          className="flex items-center gap-2 text-sm font-medium text-violet-400 hover:text-violet-300 transition-colors"
        >
          Next: Integrations
          <ArrowRight size={14} />
        </Link>
      </div>
    </div>
  );
}
