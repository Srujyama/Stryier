import { Link } from 'react-router-dom';

export default function ComplianceDocs() {
  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold tracking-tight mb-3">Compliance Frameworks</h1>
        <p className="text-muted-foreground leading-relaxed">
          Pre-built templates for major AI regulations. Map your policies to regulatory requirements and generate audit-ready reports.
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Supported Frameworks</h2>
        <div className="space-y-2">
          {[
            { name: 'EU AI Act', date: 'Enforces August 2, 2026', desc: 'Risk classification, documentation requirements, human oversight obligations, transparency rules. Stryda maps your agent configurations to the Act\'s risk categories and generates the required technical documentation.' },
            { name: 'Colorado SB24-205', date: 'Enforces June 30, 2026', desc: 'Algorithmic discrimination prevention, impact assessments, consumer notification requirements. Stryda tracks which agents make consequential decisions and maintains the audit trail Colorado requires.' },
            { name: 'NIST AI RMF', date: 'Voluntary framework', desc: 'Govern, Map, Measure, Manage. Stryda provides control mapping with evidence tracking across all four functions of the AI Risk Management Framework.' },
            { name: 'ISO 42001', date: 'International standard', desc: 'AI management system requirements. Stryda runs gap analysis against ISO 42001 clauses and tracks remediation progress.' },
          ].map(f => (
            <div key={f.name} className="border border-border rounded-lg p-4">
              <div className="flex items-center justify-between mb-1">
                <h3 className="text-sm font-semibold">{f.name}</h3>
                <span className="text-[10px] text-muted-foreground bg-muted px-2 py-0.5 rounded-full">{f.date}</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Compliance Reports</h2>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Generate one-click audit reports for any framework. Reports include policy coverage, violation history,
          approval response times, and evidence of human oversight. Export as PDF for external auditors.
        </p>
        <p className="text-sm text-muted-foreground leading-relaxed">
          Navigate to <Link to="/compliance" className="text-foreground underline underline-offset-2">Compliance</Link> in
          your dashboard to view your current compliance posture and generate reports.
        </p>
      </section>
    </div>
  );
}
