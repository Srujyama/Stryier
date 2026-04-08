import { useState } from 'react';
import { Copy, Check, Code2, Globe, Terminal, Webhook, Clock, Key } from 'lucide-react';

const BASE = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';

function CopyBlock({ code, lang = 'bash' }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="relative group">
      <pre className="bg-zinc-950 border border-zinc-800 rounded-lg p-3 text-xs text-zinc-300 overflow-x-auto font-mono leading-relaxed whitespace-pre-wrap break-all">
        <code>{code}</code>
      </pre>
      <button
        onClick={handleCopy}
        className="absolute top-2 right-2 p-1.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-zinc-200 transition-colors opacity-0 group-hover:opacity-100"
      >
        {copied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
      </button>
    </div>
  );
}

// ── Workflow Deploy Panel ──
export function WorkflowDeployPanel({ workflowId, workflowName }: { workflowId: string; workflowName: string }) {
  const [tab, setTab] = useState<'api' | 'webhook' | 'curl' | 'js' | 'python'>('api');

  const tabs = [
    { key: 'api' as const, label: 'REST API', icon: Globe },
    { key: 'curl' as const, label: 'cURL', icon: Terminal },
    { key: 'js' as const, label: 'JavaScript', icon: Code2 },
    { key: 'python' as const, label: 'Python', icon: Code2 },
    { key: 'webhook' as const, label: 'Webhook', icon: Webhook },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-xs">
        <Key size={12} className="text-zinc-500" />
        <span className="text-zinc-500">API key required. Get one in</span>
        <a href="/settings?tab=apikeys" className="text-violet-400 hover:underline">Settings &gt; API Keys</a>
      </div>

      <div className="flex gap-1 border-b border-zinc-800 pb-0">
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg transition-colors ${
              tab === t.key ? 'bg-zinc-800/60 text-zinc-200 border-b-2 border-violet-500' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <t.icon size={12} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'api' && (
        <div className="space-y-3">
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">Endpoint</p>
            <CopyBlock code={`POST ${BASE}/api/v1/workflows/${workflowId}/run`} />
          </div>
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">Headers</p>
            <CopyBlock code={`x-api-key: YOUR_API_KEY\nContent-Type: application/json`} />
          </div>
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">Body (optional)</p>
            <CopyBlock lang="json" code={`{\n  "input_data": {\n    "prompt": "Your input here"\n  }\n}`} />
          </div>
        </div>
      )}

      {tab === 'curl' && (
        <CopyBlock code={`curl -X POST ${BASE}/api/v1/workflows/${workflowId}/run \\\n  -H "x-api-key: YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"input_data": {"prompt": "Your input here"}}'`} />
      )}

      {tab === 'js' && (
        <CopyBlock lang="javascript" code={`const response = await fetch(
  "${BASE}/api/v1/workflows/${workflowId}/run",
  {
    method: "POST",
    headers: {
      "x-api-key": process.env.STRYDA_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      input_data: { prompt: "Your input here" },
    }),
  }
);

const run = await response.json();
console.log("Run ID:", run.id);
console.log("Status:", run.status);`} />
      )}

      {tab === 'python' && (
        <CopyBlock lang="python" code={`import requests

response = requests.post(
    "${BASE}/api/v1/workflows/${workflowId}/run",
    headers={
        "x-api-key": os.environ["STRYDA_API_KEY"],
        "Content-Type": "application/json",
    },
    json={
        "input_data": {"prompt": "Your input here"},
    },
)

run = response.json()
print(f"Run ID: {run['id']}")
print(f"Status: {run['status']}")`} />
      )}

      {tab === 'webhook' && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400">
            Create a webhook endpoint in <a href="/connections" className="text-violet-400 hover:underline">Connections</a>, then link it to this workflow. External services can POST JSON to your webhook URL to trigger this workflow automatically.
          </p>
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">Webhook URL format</p>
            <CopyBlock code={`POST ${BASE}/hooks/YOUR_WEBHOOK_SLUG`} />
          </div>
          <p className="text-xs text-zinc-500">The JSON payload is passed as <code className="text-zinc-300">input_data</code> to the workflow.</p>
        </div>
      )}
    </div>
  );
}

// ── Chatbot Deploy Panel ──
export function ChatbotDeployPanel({ chatbotId, embedId }: { chatbotId: string; embedId: string }) {
  const [tab, setTab] = useState<'embed' | 'iframe' | 'api' | 'link'>('embed');

  const tabs = [
    { key: 'embed' as const, label: 'Script Tag', icon: Code2 },
    { key: 'iframe' as const, label: 'iFrame', icon: Globe },
    { key: 'api' as const, label: 'REST API', icon: Terminal },
    { key: 'link' as const, label: 'Direct Link', icon: Globe },
  ];

  const publicPageUrl = `${BASE}/api/embed/${embedId}/page`;

  return (
    <div className="space-y-4">
      <div className="flex gap-1 border-b border-zinc-800 pb-0">
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg transition-colors ${
              tab === t.key ? 'bg-zinc-800/60 text-zinc-200 border-b-2 border-violet-500' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <t.icon size={12} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'embed' && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400">Add this script tag to any website. The chatbot widget appears in the bottom corner.</p>
          <CopyBlock lang="html" code={`<script\n  src="${window.location.origin}/embed.js"\n  data-chatbot-id="${embedId}"\n  async\n></script>`} />
        </div>
      )}

      {tab === 'iframe' && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400">Embed the chatbot as a full-page iframe in your app.</p>
          <CopyBlock lang="html" code={`<iframe\n  src="${publicPageUrl}"\n  width="100%"\n  height="600"\n  style="border: none; border-radius: 12px;"\n  allow="clipboard-write"\n></iframe>`} />
        </div>
      )}

      {tab === 'api' && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400">Send messages programmatically. No authentication needed for public chatbots.</p>
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">Send a message</p>
            <CopyBlock code={`curl -X POST ${BASE}/api/embed/${embedId}/chat \\\n  -H "Content-Type: application/json" \\\n  -d '{"message": "Hello!", "session_id": "user-123"}'`} />
          </div>
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">JavaScript</p>
            <CopyBlock lang="javascript" code={`const response = await fetch(
  "${BASE}/api/embed/${embedId}/chat",
  {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      message: "Hello!",
      session_id: "user-123",
    }),
  }
);

const data = await response.json();
console.log("Reply:", data.response);`} />
          </div>
        </div>
      )}

      {tab === 'link' && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400">Share this link to let anyone chat with your bot in a standalone page.</p>
          <CopyBlock code={publicPageUrl} />
        </div>
      )}
    </div>
  );
}

// ── Agent Deploy Panel ──
export function AgentDeployPanel({ agentId }: { agentId: string }) {
  const [tab, setTab] = useState<'api' | 'curl' | 'js' | 'python' | 'schedule'>('api');

  const tabs = [
    { key: 'api' as const, label: 'REST API', icon: Globe },
    { key: 'curl' as const, label: 'cURL', icon: Terminal },
    { key: 'js' as const, label: 'JavaScript', icon: Code2 },
    { key: 'python' as const, label: 'Python', icon: Code2 },
    { key: 'schedule' as const, label: 'Schedule', icon: Clock },
  ];

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 text-xs">
        <Key size={12} className="text-zinc-500" />
        <span className="text-zinc-500">API key required. Get one in</span>
        <a href="/settings?tab=apikeys" className="text-violet-400 hover:underline">Settings &gt; API Keys</a>
      </div>

      <div className="flex gap-1 border-b border-zinc-800 pb-0">
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg transition-colors ${
              tab === t.key ? 'bg-zinc-800/60 text-zinc-200 border-b-2 border-violet-500' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <t.icon size={12} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'api' && (
        <div className="space-y-3">
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">Run agent</p>
            <CopyBlock code={`POST ${BASE}/api/v1/agents/${agentId}/run`} />
          </div>
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">Headers</p>
            <CopyBlock code={`x-api-key: YOUR_API_KEY\nContent-Type: application/json`} />
          </div>
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">Body</p>
            <CopyBlock lang="json" code={`{\n  "input_data": {\n    "task": "Research the latest AI trends and summarize findings"\n  }\n}`} />
          </div>
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">Check run status</p>
            <CopyBlock code={`GET ${BASE}/api/agents/${agentId}/runs/{run_id}`} />
          </div>
        </div>
      )}

      {tab === 'curl' && (
        <CopyBlock code={`curl -X POST ${BASE}/api/v1/agents/${agentId}/run \\\n  -H "x-api-key: YOUR_API_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{"input_data": {"task": "Research the latest AI trends"}}'`} />
      )}

      {tab === 'js' && (
        <CopyBlock lang="javascript" code={`const response = await fetch(
  "${BASE}/api/v1/agents/${agentId}/run",
  {
    method: "POST",
    headers: {
      "x-api-key": process.env.STRYDA_API_KEY,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      input_data: {
        task: "Research the latest AI trends",
      },
    }),
  }
);

const run = await response.json();
console.log("Run ID:", run.id);
console.log("Status:", run.status);

// Poll for completion
const checkStatus = async (runId) => {
  const res = await fetch(
    \`${BASE}/api/agents/${agentId}/runs/\${runId}\`,
    { headers: { "x-api-key": process.env.STRYDA_API_KEY } }
  );
  return res.json();
};`} />
      )}

      {tab === 'python' && (
        <CopyBlock lang="python" code={`import requests
import time

# Start the agent
response = requests.post(
    "${BASE}/api/v1/agents/${agentId}/run",
    headers={
        "x-api-key": os.environ["STRYDA_API_KEY"],
        "Content-Type": "application/json",
    },
    json={
        "input_data": {
            "task": "Research the latest AI trends",
        },
    },
)

run = response.json()
print(f"Run started: {run['id']}")

# Poll for completion
while run["status"] in ("pending", "running"):
    time.sleep(2)
    res = requests.get(
        f"${BASE}/api/agents/${agentId}/runs/{run['id']}",
        headers={"x-api-key": os.environ["STRYDA_API_KEY"]},
    )
    run = res.json()

print(f"Final status: {run['status']}")`} />
      )}

      {tab === 'schedule' && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400">
            Run this agent on a schedule using cron. Set the cron expression in the agent settings, or trigger via API from your own scheduler (GitHub Actions, cron, Vercel Cron, etc).
          </p>
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">GitHub Actions example</p>
            <CopyBlock lang="yaml" code={`name: Run Stryda Agent
on:
  schedule:
    - cron: '0 9 * * 1-5'  # Weekdays at 9am UTC

jobs:
  run-agent:
    runs-on: ubuntu-latest
    steps:
      - run: |
          curl -X POST ${BASE}/api/v1/agents/${agentId}/run \\
            -H "x-api-key: \${{ secrets.STRYDA_API_KEY }}" \\
            -H "Content-Type: application/json" \\
            -d '{"input_data": {"task": "Daily report"}}'`} />
          </div>
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">Vercel Cron</p>
            <CopyBlock lang="javascript" code={`// api/cron/agent.ts
export const config = { schedule: "0 9 * * 1-5" };

export default async function handler() {
  const res = await fetch(
    "${BASE}/api/v1/agents/${agentId}/run",
    {
      method: "POST",
      headers: {
        "x-api-key": process.env.STRYDA_API_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        input_data: { task: "Daily report" },
      }),
    }
  );
  return Response.json(await res.json());
}`} />
          </div>
        </div>
      )}
    </div>
  );
}

// ── Form Deploy Panel ──
export function FormDeployPanel({ formSlug }: { formSlug: string }) {
  const [tab, setTab] = useState<'link' | 'embed' | 'api'>('link');
  const publicUrl = `${BASE}/api/f/${formSlug}`;

  const tabs = [
    { key: 'link' as const, label: 'Public Link', icon: Globe },
    { key: 'embed' as const, label: 'Embed', icon: Code2 },
    { key: 'api' as const, label: 'API Submit', icon: Terminal },
  ];

  return (
    <div className="space-y-4">
      <div className="flex gap-1 border-b border-zinc-800 pb-0">
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg transition-colors ${
              tab === t.key ? 'bg-zinc-800/60 text-zinc-200 border-b-2 border-violet-500' : 'text-zinc-500 hover:text-zinc-300'
            }`}
          >
            <t.icon size={12} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'link' && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400">Share this link with anyone. No login required.</p>
          <CopyBlock code={publicUrl} />
        </div>
      )}

      {tab === 'embed' && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400">Embed the form on any website using an iframe.</p>
          <CopyBlock lang="html" code={`<iframe\n  src="${publicUrl}"\n  width="100%"\n  height="500"\n  style="border: none; border-radius: 12px;"\n></iframe>`} />
        </div>
      )}

      {tab === 'api' && (
        <div className="space-y-3">
          <p className="text-xs text-zinc-400">Submit form data programmatically from any application.</p>
          <CopyBlock code={`curl -X POST ${publicUrl}/submit \\\n  -H "Content-Type: application/json" \\\n  -d '{"fields": {"name": "John", "email": "john@example.com"}}'`} />
          <div>
            <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1.5">JavaScript</p>
            <CopyBlock lang="javascript" code={`await fetch("${publicUrl}/submit", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    fields: { name: "John", email: "john@example.com" },
  }),
});`} />
          </div>
        </div>
      )}
    </div>
  );
}
