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
          Connect any platform to Stryda with a single webhook URL. No API keys, no OAuth, no developer accounts.
          Every agent action is governed, logged, and retained forever.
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
          Your platform calls Stryda. Not the other way around. No API keys. No OAuth. No developer accounts.
          Just a webhook URL.
        </p>
        <div className="border border-border rounded-lg p-4 bg-muted/30">
          <h3 className="text-sm font-semibold mb-2">The webhook is the integration</h3>
          <p className="text-xs text-muted-foreground leading-relaxed">
            Your Zap or workflow runs. Before it takes any action, it sends a POST request to your
            Stryda webhook URL. Stryda receives it, checks it against your authorization scopes, and
            returns <strong>AUTHORIZED</strong>, <strong>ESCALATED</strong>, or <strong>DENIED</strong> in
            under 100ms. Your workflow reads the response and either continues or stops.
          </p>
          <p className="text-xs text-muted-foreground leading-relaxed mt-2">
            Think of it like a bouncer at a door. The bouncer doesn't have a key to your house.
            People come to the bouncer, the bouncer checks their name against the list, and either
            lets them through or turns them away. The bouncer never goes anywhere.
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="border border-primary/20 rounded-lg p-4 bg-primary/5">
            <h3 className="text-sm font-semibold mb-2">Webhook governance (the core product)</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Go to <strong>Platforms</strong>, pick your platform, get your webhook URL. Paste it into
              a webhook step in your automation tool. That single URL is the entire integration.
              Works with Zapier, n8n, Make, Gumloop, and ElevenLabs. No API key needed.
            </p>
          </div>
          <div className="border border-border rounded-lg p-4">
            <h3 className="text-sm font-semibold mb-2">API sync (optional bonus)</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Optionally add an API key to let Stryda auto-discover your agents and workflows.
              This saves you from manually tracking which automations exist. Without it, you just
              add the webhook step to each workflow yourself. Same governance, same enforcement.
            </p>
          </div>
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
            No API key needed — just your webhook URL.
          </p>
          <ol className="text-sm text-muted-foreground space-y-2 list-decimal list-inside">
            <li>Go to <Link to="/connections/setup" className="text-primary hover:underline">Platforms</Link>, select Zapier, and copy your webhook URL.</li>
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
          <h3 className="text-base font-semibold">Optional: Auto-discover Zaps via API</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Optionally add your Zapier API key during setup to let Stryda auto-discover your Zaps.
            Stryda calls <code className="bg-muted px-1 rounded">api.zapier.com/v2/zaps</code> to
            find all your Zaps and their status. This is a convenience feature — without it you simply
            add the webhook step to each Zap manually. Same governance either way.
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
            <li>Go to <Link to="/connections/setup" className="text-primary hover:underline">Platforms</Link>, select n8n, and copy your webhook URL. No API key needed.</li>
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
          <h3 className="text-base font-semibold">Optional: Auto-discover workflows via API</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Optionally add your n8n API key and instance URL to let Stryda auto-discover your workflows.
            Stryda calls <code className="bg-muted px-1 rounded">/api/v1/workflows</code> to
            find all workflows with node counts and status. Without it, just add the HTTP Request node
            to each workflow manually.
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
            <li>Go to <Link to="/connections/setup" className="text-primary hover:underline">Platforms</Link>, select Make, choose your region, and copy your webhook URL. No API key needed.</li>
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
          <h3 className="text-base font-semibold">Optional: Auto-discover scenarios via API</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Optionally add your Make API token to let Stryda auto-discover your scenarios.
            Stryda calls <code className="bg-muted px-1 rounded">{'<zone>.make.com/api/v2/scenarios'}</code> to find them.
            Without it, just add the HTTP module to each scenario manually.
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
            <li>Go to <Link to="/connections/setup" className="text-primary hover:underline">Platforms</Link>, select ElevenLabs, and copy your webhook URL. No API key needed.</li>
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
          <h3 className="text-base font-semibold">Optional: Auto-discover with API key</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Optionally add your xi-api-key to let Stryda auto-discover your ElevenLabs resources:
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
            <li>Go to <Link to="/connections/setup" className="text-primary hover:underline">Platforms</Link>, select Gumloop, and copy your webhook URL. No API key needed.</li>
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
          <h3 className="text-base font-semibold">Optional: Auto-discover flows via API</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">
            Optionally add your Gumloop API key to let Stryda auto-discover your flows.
            Without it, just add the HTTP Request node to each flow manually.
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
