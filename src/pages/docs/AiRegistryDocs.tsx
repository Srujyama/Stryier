import { Link } from 'react-router-dom';

export default function AiRegistryDocs() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight mb-3">AI System Registry</h1>
        <p className="text-muted-foreground leading-relaxed">
          Catalog every AI system in your organization. Classify risk, assign owners, and maintain a single source of truth for regulators and auditors.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Why a Registry</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          The EU AI Act requires organizations to maintain an inventory of AI systems with risk classifications.
          Even without regulatory pressure, knowing what AI is running in your organization is step one of governance.
          Stryda's registry gives you visibility across agents, workflows, and LLM integrations.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">What Gets Registered</h2>
        <ul className="space-y-2 text-sm text-muted-foreground">
          <li className="flex gap-2"><span className="font-medium text-foreground w-28 shrink-0">Agents</span> Autonomous AI agents with their tools, models, and permission scopes.</li>
          <li className="flex gap-2"><span className="font-medium text-foreground w-28 shrink-0">Workflows</span> Automated sequences that include AI steps (Zapier Zaps, n8n flows, Make scenarios).</li>
          <li className="flex gap-2"><span className="font-medium text-foreground w-28 shrink-0">LLM Providers</span> Connected AI models (OpenAI, Anthropic, Google) with usage tracking.</li>
          <li className="flex gap-2"><span className="font-medium text-foreground w-28 shrink-0">Integrations</span> Third-party platforms your agents can access (CRM, email, payment systems).</li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Risk Classification</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Each registered system is classified as low, medium, high, or critical risk based on data sensitivity,
          autonomy level, and business impact. Risk levels determine which policies apply and what level of human
          oversight is required.
        </p>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Navigate to <Link to="/ai-registry" className="text-foreground underline underline-offset-2">AI Registry</Link> in
          your dashboard to view and manage your registered systems.
        </p>
      </section>
    </div>
  );
}
