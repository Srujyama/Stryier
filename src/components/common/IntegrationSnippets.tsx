import { useState } from 'react';
import { Copy, Check, Code2, Globe, Terminal, Webhook, Clock, Key } from 'lucide-react';

const BASE = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

function CopyBlock({ code, lang = 'bash' }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  return (
    <div className="relative group">
      <pre className="bg-muted border border-border rounded-lg p-3 text-xs text-foreground/80 overflow-x-auto font-mono leading-relaxed whitespace-pre-wrap break-words">
        <code>{code}</code>
      </pre>
      <button
        onClick={handleCopy}
        className="absolute top-2 right-2 p-1.5 rounded-md bg-accent hover:bg-accent/80 text-muted-foreground hover:text-foreground transition-all opacity-0 group-hover:opacity-100"
        title="Copy to clipboard"
      >
        {copied ? <Check size={12} className="text-primary" /> : <Copy size={12} />}
      </button>
    </div>
  );
}

// -- Workflow Deploy Panel --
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
        <Key size={12} className="text-muted-foreground" />
        <span className="text-muted-foreground">API key required. Get one in</span>
        <a href="/settings?tab=apikeys" className="text-primary hover:underline transition-colors">Settings &gt; API Keys</a>
      </div>

      <div className="flex gap-1 border-b border-border pb-0">
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg transition-colors ${
              tab === t.key ? 'bg-accent text-foreground border-b-2 border-primary' : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
            }`}
          >
            <t.icon size={12} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'api' && (
        <div className="space-y-3">
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Endpoint</p>
            <CopyBlock code={`POST ${BASE}/api/v1/workflows/${workflowId}/run`} />
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Headers</p>
            <CopyBlock code={`x-api-key: YOUR_API_KEY\nContent-Type: application/json`} />
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Body (optional)</p>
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
          <p className="text-xs text-muted-foreground">
            Create a webhook endpoint in <a href="/connections" className="text-primary hover:underline transition-colors">Connections</a>, then link it to this workflow. External services can POST JSON to your webhook URL to trigger this workflow automatically.
          </p>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Webhook URL format</p>
            <CopyBlock code={`POST ${BASE}/hooks/YOUR_WEBHOOK_SLUG`} />
          </div>
          <p className="text-xs text-muted-foreground">The JSON payload is passed as <code className="text-foreground bg-muted px-1 py-0.5 rounded">input_data</code> to the workflow.</p>
        </div>
      )}
    </div>
  );
}

// -- Chatbot Deploy Panel --
export function ChatbotDeployPanel({ chatbotId, embedId }: { chatbotId: string; embedId: string }) {
  const [tab, setTab] = useState<'html' | 'react' | 'nextjs' | 'vue' | 'api' | 'link' | 'wordpress'>('html');

  const tabs = [
    { key: 'html' as const, label: 'HTML', icon: Code2 },
    { key: 'react' as const, label: 'React', icon: Code2 },
    { key: 'nextjs' as const, label: 'Next.js', icon: Code2 },
    { key: 'vue' as const, label: 'Vue', icon: Code2 },
    { key: 'api' as const, label: 'REST API', icon: Terminal },
    { key: 'wordpress' as const, label: 'WordPress', icon: Globe },
    { key: 'link' as const, label: 'Direct Link', icon: Globe },
  ];

  const publicPageUrl = `${BASE}/api/embed/${embedId}/page`;
  const embedSrc = `https://stryda.ai/embed.js`;

  return (
    <div className="space-y-4">
      <div className="flex gap-1 overflow-x-auto border-b border-border pb-0">
        {tabs.map(t => (
          <button key={t.key} onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg transition-colors shrink-0 ${tab === t.key ? 'bg-accent text-foreground border-b-2 border-primary' : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'}`}>
            <t.icon size={12} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'html' && (
        <div className="space-y-4">
          <div>
            <p className="text-xs text-muted-foreground mb-2">Drop-in widget — add before <code className="text-foreground bg-muted px-1 py-0.5 rounded">&lt;/body&gt;</code> on any HTML page.</p>
            <CopyBlock lang="html" code={`<!-- Stryda Chat Widget -->\n<script\n  src="${embedSrc}"\n  data-chatbot-id="${embedId}"\n  async\n></script>`} />
          </div>
          <div>
            <p className="text-xs text-muted-foreground mb-2">Or embed as an inline chat panel (no floating bubble).</p>
            <CopyBlock lang="html" code={`<!-- Inline chat panel -->\n<iframe\n  src="${publicPageUrl}"\n  width="100%"\n  height="600"\n  style="border: none; border-radius: 12px;"\n></iframe>`} />
          </div>
          <div>
            <p className="text-xs text-muted-foreground mb-2">Side panel (fixed right side, 400px wide).</p>
            <CopyBlock lang="html" code={`<!-- Side panel chat -->\n<div style="position:fixed;right:0;top:0;width:400px;height:100vh;z-index:9999;border-left:1px solid #e5e7eb">\n  <iframe src="${publicPageUrl}" width="100%" height="100%" style="border:none"></iframe>\n</div>`} />
          </div>
        </div>
      )}

      {tab === 'react' && (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">React component — works with Create React App, Vite, Remix.</p>
          <CopyBlock lang="tsx" code={`// components/StrydasChatbot.tsx
import { useEffect } from 'react';

export default function StrydaChatbot() {
  useEffect(() => {
    const script = document.createElement('script');
    script.src = '${embedSrc}';
    script.setAttribute('data-chatbot-id', '${embedId}');
    script.async = true;
    document.body.appendChild(script);
    return () => { script.remove(); };
  }, []);

  return null; // Widget renders itself
}

// Usage in App.tsx:
// <StrydaChatbot />`} />
          <div>
            <p className="text-xs text-muted-foreground mb-2">Or build a custom chat UI with the REST API:</p>
            <CopyBlock lang="tsx" code={`// hooks/useStrydaChat.ts
import { useState, useCallback } from 'react';

const CHATBOT_ID = '${embedId}';
const API = '${BASE}/api/embed/' + CHATBOT_ID;

export function useStrydaChat() {
  const [messages, setMessages] = useState<{role: string; content: string}[]>([]);
  const [loading, setLoading] = useState(false);
  const sessionId = useState(() => 'sess_' + Math.random().toString(36).slice(2))[0];

  const send = useCallback(async (message: string) => {
    setMessages(prev => [...prev, { role: 'user', content: message }]);
    setLoading(true);
    try {
      const res = await fetch(API + '/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, session_id: sessionId }),
      });
      const data = await res.json();
      setMessages(prev => [...prev, { role: 'assistant', content: data.response }]);
    } catch {
      setMessages(prev => [...prev, { role: 'assistant', content: 'Error. Please try again.' }]);
    } finally { setLoading(false); }
  }, [sessionId]);

  return { messages, send, loading };
}`} />
          </div>
        </div>
      )}

      {tab === 'nextjs' && (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">Next.js App Router component (client-side).</p>
          <CopyBlock lang="tsx" code={`// app/components/Chatbot.tsx
'use client';
import Script from 'next/script';

export default function Chatbot() {
  return (
    <Script
      src="${embedSrc}"
      data-chatbot-id="${embedId}"
      strategy="lazyOnload"
    />
  );
}

// Usage in app/layout.tsx:
// import Chatbot from './components/Chatbot';
// ...
// <body>{children}<Chatbot /></body>`} />
          <div>
            <p className="text-xs text-muted-foreground mb-2">API Route for server-side chat (useful for custom UI):</p>
            <CopyBlock lang="typescript" code={`// app/api/chat/route.ts
import { NextResponse } from 'next/server';

export async function POST(req: Request) {
  const { message, sessionId } = await req.json();
  const res = await fetch('${BASE}/api/embed/${embedId}/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, session_id: sessionId }),
  });
  const data = await res.json();
  return NextResponse.json(data);
}`} />
          </div>
        </div>
      )}

      {tab === 'vue' && (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">Vue 3 component (Composition API).</p>
          <CopyBlock lang="vue" code={`<!-- components/StrydaChatbot.vue -->
<script setup>
import { onMounted, onUnmounted, ref } from 'vue';

const scriptEl = ref(null);

onMounted(() => {
  const s = document.createElement('script');
  s.src = '${embedSrc}';
  s.setAttribute('data-chatbot-id', '${embedId}');
  s.async = true;
  document.body.appendChild(s);
  scriptEl.value = s;
});

onUnmounted(() => {
  scriptEl.value?.remove();
  document.getElementById('stryda-chat-widget')?.remove();
});
</script>

<template>
  <!-- Widget renders itself, no template needed -->
</template>

<!-- Usage: <StrydaChatbot /> -->`} />
        </div>
      )}

      {tab === 'api' && (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">Build a completely custom chat UI. No auth required for public chatbots.</p>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">cURL</p>
            <CopyBlock code={`curl -X POST ${BASE}/api/embed/${embedId}/chat \\\n  -H "Content-Type: application/json" \\\n  -d '{"message": "Hello!", "session_id": "user-123"}'`} />
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Python</p>
            <CopyBlock lang="python" code={`import requests

response = requests.post(
    "${BASE}/api/embed/${embedId}/chat",
    json={"message": "Hello!", "session_id": "user-123"},
)
print(response.json()["response"])`} />
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">JavaScript / Node.js</p>
            <CopyBlock lang="javascript" code={`const res = await fetch("${BASE}/api/embed/${embedId}/chat", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ message: "Hello!", session_id: "user-123" }),
});
const { response } = await res.json();
console.log(response);`} />
          </div>
        </div>
      )}

      {tab === 'wordpress' && (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">Add to any WordPress site. No plugin needed.</p>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Option 1: Theme footer (Appearance &gt; Theme Editor &gt; footer.php)</p>
            <CopyBlock lang="php" code={`<!-- Add before </body> in footer.php -->\n<script src="${embedSrc}" data-chatbot-id="${embedId}" async></script>`} />
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Option 2: WordPress hooks (functions.php)</p>
            <CopyBlock lang="php" code={`// Add to functions.php
add_action('wp_footer', function() {
    echo '<script src="${embedSrc}" data-chatbot-id="${embedId}" async></script>';
});`} />
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Option 3: Shortcode for specific pages</p>
            <CopyBlock lang="php" code={`// Add to functions.php
add_shortcode('stryda_chat', function() {
    return '<iframe src="${publicPageUrl}" width="100%" height="500" style="border:none;border-radius:12px"></iframe>';
});

// Then use [stryda_chat] in any page/post`} />
          </div>
        </div>
      )}

      {tab === 'link' && (
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">Share this link. Anyone can chat with the bot — no login required.</p>
          <CopyBlock code={publicPageUrl} />
          <p className="text-xs text-muted-foreground">Use this for: email signatures, QR codes, social media bios, support docs.</p>
        </div>
      )}
    </div>
  );
}

// -- Agent Deploy Panel --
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
        <Key size={12} className="text-muted-foreground" />
        <span className="text-muted-foreground">API key required. Get one in</span>
        <a href="/settings?tab=apikeys" className="text-primary hover:underline transition-colors">Settings &gt; API Keys</a>
      </div>

      <div className="flex gap-1 border-b border-border pb-0">
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg transition-colors ${
              tab === t.key ? 'bg-accent text-foreground border-b-2 border-primary' : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
            }`}
          >
            <t.icon size={12} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'api' && (
        <div className="space-y-3">
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Run agent</p>
            <CopyBlock code={`POST ${BASE}/api/v1/agents/${agentId}/run`} />
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Headers</p>
            <CopyBlock code={`x-api-key: YOUR_API_KEY\nContent-Type: application/json`} />
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Body</p>
            <CopyBlock lang="json" code={`{\n  "input_data": {\n    "task": "Research the latest AI trends and summarize findings"\n  }\n}`} />
          </div>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Check run status</p>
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
          <p className="text-xs text-muted-foreground">
            Run this agent on a schedule using cron. Set the cron expression in the agent settings, or trigger via API from your own scheduler (GitHub Actions, cron, Vercel Cron, etc).
          </p>
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">GitHub Actions example</p>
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
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">Vercel Cron</p>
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

// -- Form Deploy Panel --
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
      <div className="flex gap-1 border-b border-border pb-0">
        {tabs.map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-t-lg transition-colors ${
              tab === t.key ? 'bg-accent text-foreground border-b-2 border-primary' : 'text-muted-foreground hover:text-foreground hover:bg-accent/50'
            }`}
          >
            <t.icon size={12} /> {t.label}
          </button>
        ))}
      </div>

      {tab === 'link' && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Share this link with anyone. No login required.</p>
          <CopyBlock code={publicUrl} />
        </div>
      )}

      {tab === 'embed' && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Embed the form on any website using an iframe.</p>
          <CopyBlock lang="html" code={`<iframe\n  src="${publicUrl}"\n  width="100%"\n  height="500"\n  style="border: none; border-radius: 12px;"\n></iframe>`} />
        </div>
      )}

      {tab === 'api' && (
        <div className="space-y-3">
          <p className="text-xs text-muted-foreground">Submit form data programmatically from any application.</p>
          <CopyBlock code={`curl -X POST ${publicUrl}/submit \\\n  -H "Content-Type: application/json" \\\n  -d '{"fields": {"name": "John", "email": "john@example.com"}}'`} />
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-1.5">JavaScript</p>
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
