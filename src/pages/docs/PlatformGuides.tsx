import { Link } from 'react-router-dom';

function CodeBlock({ code, title }: { code: string; title: string }) {
  return (
    <div className="rounded-xl border border-border overflow-hidden bg-zinc-950">
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06] bg-white/[0.03]">
        <span className="text-xs font-medium text-zinc-500 uppercase tracking-wide">{title}</span>
      </div>
      <pre className="p-4 overflow-x-auto text-sm leading-relaxed text-zinc-300">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function PlatformSection({ id, name, color, children }: { id: string; name: string; color: string; children: React.ReactNode }) {
  return (
    <section id={id} className="space-y-4 scroll-mt-20">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl flex items-center justify-center text-white font-bold text-sm" style={{ background: color }}>
          {name[0]}
        </div>
        <h2 className="text-xl font-semibold">{name}</h2>
      </div>
      {children}
    </section>
  );
}

export default function PlatformGuides() {
  return (
    <div className="space-y-12">
      <div>
        <h1 className="text-3xl font-bold tracking-tight mb-3">Platform Integration Guides</h1>
        <p className="text-muted-foreground leading-relaxed">
          How to connect Zapier, n8n, Make, ElevenLabs, and Gumloop to Stryda so every agent action
          is governed, logged, and retained forever.
        </p>
      </div>

      {/* TOC */}
      <nav className="border border-border rounded-xl p-4 space-y-1">
        <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">On this page</p>
        {['How it works', 'Zapier', 'n8n', 'Make', 'ElevenLabs', 'Gumloop'].map(s => (
          <a key={s} href={`#${s.toLowerCase().replace(/\s/g, '-')}`} className="block text-sm text-muted-foreground hover:text-foreground transition-colors py-0.5">
            {s}
          </a>
        ))}
      </nav>

      {/* How it works */}
      <section id="how-it-works" className="space-y-4 scroll-mt-20">
        <h2 className="text-xl font-semibold">How it works</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Stryda integrates with external platforms in two ways:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="border border-border rounded-lg p-4">
            <h3 className="text-sm font-semibold mb-2">1. Webhook governance (real-time)</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Your workflow calls Stryda's webhook before executing an action. Stryda evaluates
              the action against your scopes and policies, and returns <strong>AUTHORIZED</strong>,
              <strong> ESCALATED</strong>, or <strong>DENIED</strong> in under 100ms. Your workflow
              only proceeds if authorized.
            </p>
          </div>
          <div className="border border-border rounded-lg p-4">
            <h3 className="text-sm font-semibold mb-2">2. API sync (discovery + history)</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Stryda calls your platform's API to discover agents/workflows and pull run history.
              This requires an API key. Discovered agents appear in your Data Explorer and can be
              assigned governance scopes.
            </p>
          </div>
        </div>
        <div className="border border-border rounded-lg p-4 bg-muted/30">
          <p className="text-xs text-muted-foreground leading-relaxed">
            <strong className="text-foreground">Both work together.</strong> Webhook governance gives
            you real-time enforcement. API sync gives you visibility into what exists on the platform
            and what happened historically. You can use one or both.
          </p>
        </div>
      </section>

      {/* ── Zapier ── */}
      <PlatformSection id="zapier" name="Zapier" color="#FF4A00">
        <p className="text-sm text-muted-foreground leading-relaxed">
          Zapier has two products: <strong>Zaps</strong> (linear trigger-action workflows) and
          <strong> Zapier Agents</strong> (autonomous AI agents). Stryda governs both.
        </p>

        <div className="space-y-3">
          <h3 className="text-base font-semibold">Governing Zaps</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Add a "Webhooks by Zapier" action step before any consequential action in your Zap.
            This step calls Stryda, gets a governance decision, and the next step only runs if authorized.
          </p>
          <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>Go to <Link to="/connections/setup" className="text-primary hover:underline">Platforms</Link> and connect Zapier. Copy your webhook URL.</li>
            <li>In your Zap, add a <strong>Webhooks by Zapier &gt; POST</strong> action before the step you want to govern.</li>
            <li>Set the URL to your Stryda webhook URL.</li>
            <li>Set Payload Type to JSON. Map these fields:</li>
          </ol>
          <CodeBlock title="Zapier webhook payload" code={`{
  "agent_id": "{{zap_id}}",
  "action_type": "email_send",
  "action_detail": {
    "to": "{{email}}",
    "subject": "{{subject}}"
  },
  "cost_estimate": 0.01,
  "source_platform": "zapier"
}`} />
          <ol start={5} className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>Add a <strong>Filter</strong> step after the webhook. Condition: <code className="bg-muted px-1 rounded">result</code> exactly matches <code className="bg-muted px-1 rounded">authorized</code>.</li>
            <li>Your consequential action goes after the filter. It only runs if Stryda approved it.</li>
          </ol>
        </div>

        <div className="space-y-3">
          <h3 className="text-base font-semibold">Governing Zapier Agents</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Zapier Agents are autonomous -- they reason and act dynamically. Integration is different:
            you add Stryda as a <strong>tool</strong> the agent calls before taking consequential actions.
            The agent sends what it wants to do, Stryda returns a decision, and the agent respects it.
          </p>
        </div>

        <div className="space-y-3">
          <h3 className="text-base font-semibold">Discovering Zaps via API</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Add your Zapier API key during connection setup. Stryda calls <code className="bg-muted px-1 rounded">api.zapier.com/v2/zaps</code> to
            discover all your Zaps and their status. Each discovered Zap can be assigned a governance scope.
          </p>
        </div>
      </PlatformSection>

      {/* ── n8n ── */}
      <PlatformSection id="n8n" name="n8n" color="#EA4B71">
        <p className="text-sm text-muted-foreground leading-relaxed">
          n8n is the deepest integration. The HTTP Request node supports full governance checks
          with pause-and-resume escalation callbacks.
        </p>

        <div className="space-y-3">
          <h3 className="text-base font-semibold">Setup</h3>
          <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>Go to <Link to="/connections/setup" className="text-primary hover:underline">Platforms</Link>, connect n8n. Enter your <strong>n8n API key</strong> and <strong>instance URL</strong> (e.g. <code className="bg-muted px-1 rounded">https://your-n8n.example.com</code>).</li>
            <li>Copy your webhook URL.</li>
            <li>In your n8n workflow, add an <strong>HTTP Request</strong> node before any AI action node.</li>
            <li>Set Method: POST, URL: your Stryda webhook URL.</li>
            <li>Body Content Type: JSON. Body:</li>
          </ol>
          <CodeBlock title="n8n HTTP Request body" code={`{
  "agent_id": "={{ $workflow.id }}",
  "action_type": "api_call",
  "action_detail": {
    "workflow_name": "={{ $workflow.name }}",
    "node_name": "={{ $node.name }}",
    "operation": "={{ $json.operation }}"
  },
  "cost_estimate": 0.01,
  "source_platform": "n8n"
}`} />
          <ol start={6} className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>Add an <strong>IF</strong> node after the HTTP Request. Condition: <code className="bg-muted px-1 rounded">{'{{ $json.result }}'}</code> equals <code className="bg-muted px-1 rounded">authorized</code>.</li>
            <li>True branch: your AI action. False branch: notification or stop.</li>
          </ol>
        </div>

        <div className="space-y-3">
          <h3 className="text-base font-semibold">Alternative: Function node</h3>
          <CodeBlock title="n8n Function node" code={`const response = await $http.request({
  method: 'POST',
  url: 'YOUR_WEBHOOK_URL',
  headers: { 'X-Webhook-Secret': 'YOUR_SECRET' },
  body: {
    agent_id: $workflow.id,
    action_type: 'api_call',
    action_detail: { node: $node.name },
    cost_estimate: 0.01,
    source_platform: 'n8n'
  }
});

if (response.result !== 'authorized') {
  throw new Error(\`Blocked by Stryda: \${response.reason}\`);
}
return [{ json: response }];`} />
        </div>

        <div className="space-y-3">
          <h3 className="text-base font-semibold">Discovering workflows via API</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            With your API key and instance URL configured, Stryda calls <code className="bg-muted px-1 rounded">/api/v1/workflows</code> to
            discover all workflows with node counts and status. Execution history is pulled
            via <code className="bg-muted px-1 rounded">/api/v1/executions</code>.
          </p>
        </div>
      </PlatformSection>

      {/* ── Make ── */}
      <PlatformSection id="make" name="Make" color="#6D00CC">
        <p className="text-sm text-muted-foreground leading-relaxed">
          Add an HTTP module to your Make scenario that calls Stryda before any AI action.
          Use the Router module to branch based on the governance decision.
        </p>

        <div className="space-y-3">
          <h3 className="text-base font-semibold">Setup</h3>
          <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>Go to <Link to="/connections/setup" className="text-primary hover:underline">Platforms</Link>, connect Make. Select your zone (US or EU). Enter your Make API token (found in Profile &gt; API).</li>
            <li>Copy your webhook URL.</li>
            <li>In your scenario, add an <strong>HTTP &gt; Make a request</strong> module before your AI action module.</li>
            <li>URL: your Stryda webhook URL. Method: POST. Body type: Raw, Content type: JSON.</li>
          </ol>
          <CodeBlock title="Make HTTP module body" code={`{
  "agent_id": "{{scenario_id}}",
  "action_type": "api_call",
  "action_detail": {
    "module": "{{module_name}}",
    "operation": "{{operation}}",
    "target": "{{target_app}}"
  },
  "cost_estimate": 0.01,
  "source_platform": "make"
}`} />
          <ol start={5} className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>Add a <strong>Router</strong> module after the HTTP module.</li>
            <li>Route 1 (authorized): Filter where <code className="bg-muted px-1 rounded">{'{{3.data.result}}'}</code> equals <code className="bg-muted px-1 rounded">authorized</code>. Connect to your AI action.</li>
            <li>Route 2 (blocked): Filter where result does not equal authorized. Connect to a notification or stop module.</li>
          </ol>
        </div>

        <div className="space-y-3">
          <h3 className="text-base font-semibold">Discovering scenarios via API</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Stryda calls <code className="bg-muted px-1 rounded">{'<zone>.make.com/api/v2/scenarios'}</code> to discover your scenarios.
            Execution logs are pulled via <code className="bg-muted px-1 rounded">/api/v2/scenarios/{'{id}'}/logs</code> with
            operations count, duration, and error details.
          </p>
        </div>
      </PlatformSection>

      {/* ── ElevenLabs ── */}
      <PlatformSection id="elevenlabs" name="ElevenLabs" color="#000000">
        <p className="text-sm text-muted-foreground leading-relaxed">
          Govern voice synthesis and conversational AI agents from ElevenLabs.
          Every text-to-speech generation and agent conversation is logged with character counts and cost.
        </p>

        <div className="space-y-3">
          <h3 className="text-base font-semibold">Setup</h3>
          <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>Go to <Link to="/connections/setup" className="text-primary hover:underline">Platforms</Link>, connect ElevenLabs. Enter your <strong>xi-api-key</strong> (found in Profile Settings).</li>
            <li>Copy your webhook URL.</li>
            <li>In your application code, call Stryda's webhook before each ElevenLabs API call:</li>
          </ol>
          <CodeBlock title="ElevenLabs pre-check (Python)" code={`import requests

# Before calling ElevenLabs TTS
gov = requests.post("YOUR_WEBHOOK_URL", json={
    "agent_id": "my-voice-agent",
    "action_type": "voice_synthesis",
    "action_detail": {
        "voice_id": "21m00Tcm4TlvDq8ikWAM",
        "voice_name": "Rachel",
        "text_length": len(text),
        "model_id": "eleven_multilingual_v2"
    },
    "cost_estimate": len(text) * 0.0003,  # ~$0.30 per 1K chars
    "source_platform": "elevenlabs"
}).json()

if gov["result"] != "authorized":
    raise Exception(f"Blocked: {gov['reason']}")

# Proceed with ElevenLabs call
audio = elevenlabs.generate(text=text, voice="Rachel")`} />
        </div>

        <div className="space-y-3">
          <h3 className="text-base font-semibold">What Stryda discovers</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            With your API key, Stryda discovers:
          </p>
          <ul className="text-sm text-muted-foreground space-y-1 list-disc list-inside">
            <li><strong>Conversational AI agents</strong> via <code className="bg-muted px-1 rounded">/v1/convai/agents</code> -- name, language, voice config</li>
            <li><strong>Voices</strong> via <code className="bg-muted px-1 rounded">/v1/voices</code> -- voice ID, category, labels</li>
            <li><strong>Usage history</strong> via <code className="bg-muted px-1 rounded">/v1/history</code> -- character counts, voice used, model, timestamps</li>
          </ul>
        </div>
      </PlatformSection>

      {/* ── Gumloop ── */}
      <PlatformSection id="gumloop" name="Gumloop" color="#3B82F6">
        <p className="text-sm text-muted-foreground leading-relaxed">
          Govern your Gumloop AI automation flows. Add an HTTP Request node before any
          AI action to check governance.
        </p>

        <div className="space-y-3">
          <h3 className="text-base font-semibold">Setup</h3>
          <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>Go to <Link to="/connections/setup" className="text-primary hover:underline">Platforms</Link>, connect Gumloop. Enter your API key.</li>
            <li>Copy your webhook URL.</li>
            <li>In your Gumloop flow, add an <strong>HTTP Request</strong> node before any AI action node.</li>
            <li>Method: POST. URL: your Stryda webhook URL. Body (JSON):</li>
          </ol>
          <CodeBlock title="Gumloop HTTP Request body" code={`{
  "agent_id": "{{flow_id}}",
  "action_type": "api_call",
  "action_detail": {
    "flow_name": "{{flow_name}}",
    "node": "{{node_name}}",
    "operation": "{{operation}}"
  },
  "cost_estimate": 0.01,
  "source_platform": "gumloop"
}`} />
          <ol start={5} className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>Add a conditional node. Check if <code className="bg-muted px-1 rounded">result</code> equals <code className="bg-muted px-1 rounded">authorized</code>.</li>
            <li>Only proceed with the AI action on the authorized branch.</li>
          </ol>
        </div>

        <div className="space-y-3">
          <h3 className="text-base font-semibold">API discovery</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Stryda calls <code className="bg-muted px-1 rounded">/api/v1/flows</code> to discover your flows and
            <code className="bg-muted px-1 rounded"> /api/v1/flows/{'{id}'}/runs</code> for execution history.
            Gumloop's API is evolving -- if an endpoint isn't available yet, Stryda falls back gracefully.
          </p>
        </div>
      </PlatformSection>

      {/* What gets logged */}
      <section className="space-y-4">
        <h2 className="text-xl font-semibold">What gets logged</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Every webhook call from every platform generates the same governance record:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            { field: 'Authorization decision', desc: 'Authorized, denied, or escalated -- with the specific reason and scope rule that applied.' },
            { field: 'Action detail', desc: 'What the agent was trying to do: tool name, parameters, target resource.' },
            { field: 'Cost', desc: 'Estimated cost of the action. Used for budget enforcement.' },
            { field: 'Source platform', desc: 'Which platform the action came from (Zapier, n8n, Make, ElevenLabs, Gumloop).' },
            { field: 'Integrity hash', desc: 'SHA-256 hash of the ledger entry. Tamper-evident -- proves the record hasn\'t been modified.' },
            { field: 'Scope snapshot', desc: 'Copy of the authorization rules at the exact moment of evaluation. Immutable audit evidence.' },
          ].map(item => (
            <div key={item.field} className="border border-border rounded-lg p-3">
              <h3 className="text-sm font-semibold mb-1">{item.field}</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
        <p className="text-sm text-muted-foreground leading-relaxed">
          All data is retained forever and accessible in the <Link to="/data-explorer" className="text-primary hover:underline">Data Explorer</Link>.
          Export to CSV anytime.
        </p>
      </section>
    </div>
  );
}
