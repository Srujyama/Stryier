import { Link } from 'react-router-dom';
import { docsPath } from '../../lib/docsHost';

export default function RiskDocs() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight mb-3">Risk Assessment</h1>
        <p className="text-muted-foreground leading-relaxed">
          Score your AI systems on bias, privacy, operational, and regulatory risk. Prioritize governance efforts where they matter most.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Risk Dimensions</h2>
        <div className="space-y-2">
          {[
            { name: 'Bias risk', desc: 'Does this system make decisions that could discriminate? Stryda flags agents that process protected attributes or make consequential decisions (hiring, lending, insurance).' },
            { name: 'Privacy risk', desc: 'What data does this system access? Agents touching PII, health data, or financial records are automatically flagged for higher oversight.' },
            { name: 'Operational risk', desc: 'What happens if this system fails or acts incorrectly? Systems with high autonomy, customer-facing output, or financial authority score higher.' },
            { name: 'Regulatory risk', desc: 'Does this system fall under specific regulations? Stryda cross-references your AI registry with applicable regulatory frameworks.' },
          ].map(d => (
            <div key={d.name} className="border border-border rounded-lg p-4">
              <h3 className="text-sm font-semibold mb-1 capitalize">{d.name}</h3>
              <p className="text-xs text-muted-foreground leading-relaxed">{d.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Risk Scoring</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Each AI system receives a composite risk score from 0-100 across all four dimensions.
          Systems scoring above your configured threshold are automatically flagged and can trigger
          additional governance requirements — more frequent audits, mandatory approval gates, or restricted scopes.
        </p>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Getting Started</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Risk assessments run automatically when you register a system in the <Link to={docsPath('/docs/ai-registry')} className="text-foreground underline underline-offset-2">AI Registry</Link>.
          You can also trigger manual assessments from the <Link to="/risk" className="text-foreground underline underline-offset-2">Risk Assessment</Link> dashboard.
        </p>
      </section>
    </div>
  );
}
