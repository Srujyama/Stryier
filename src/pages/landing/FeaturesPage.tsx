import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import {
  Shield, DollarSign, ArrowRight,
  Check, Pause, Power, ScrollText, ShieldCheck, Eye, AlertTriangle,
  Layers, FileSearch, Scale, Lock, Activity, Users,
} from 'lucide-react';
import LandingNav from './LandingNav';
import Footer from '../../components/common/Footer';

function useReveal(t = 0.1) {
  const ref = useRef<HTMLDivElement>(null);
  const [v, setV] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setV(true); o.disconnect(); } }, { threshold: t });
    o.observe(el); return () => o.disconnect();
  }, [t]);
  return { ref, v };
}
function R({ children, d = 0, className = '' }: { children: React.ReactNode; d?: number; className?: string }) {
  const { ref, v } = useReveal();
  return <div ref={ref} className={className} style={{ opacity: v ? 1 : 0, transform: v ? 'none' : 'translateY(8px)', transition: `opacity 0.4s ease ${d}ms, transform 0.4s ease ${d}ms` }}>{children}</div>;
}

const FEATURES = [
  {
    icon: Pause, title: 'Mid-Execution Approval Gates',
    desc: 'Pause any AI workflow mid-run for human review. The engine serializes state, notifies reviewers, and waits. Resume exactly where it left off.',
    bullets: ['Pause at any step — not just deployment, but during execution', 'Full execution context shown to reviewer', 'Notify via Slack, email, or in-app', 'Configurable timeout: auto-approve, auto-reject, or escalate', 'A capability most governance tools lack'],
  },
  {
    icon: Power, title: 'Kill Switches',
    desc: 'Stop rogue AI agents in real-time. Instant termination with complete audit trail of every action taken before shutdown.',
    bullets: ['One-click emergency stop for any agent or workflow', 'Automatic kill on policy violation', 'Full state capture at termination', 'Post-mortem audit trail automatically generated', 'Configurable auto-kill triggers (cost, time, content)'],
  },
  {
    icon: DollarSign, title: 'Cost Governance',
    desc: 'Three layers: per-run, per-agent, and per-team budget caps. Hit any limit and execution pauses for human review.',
    bullets: ['Per-run budget caps that auto-pause mid-execution', 'Daily, monthly, and per-team spending limits', 'Real-time cost tracking across all AI systems', 'Cost alerts before budgets are exceeded', 'Prevent AI from spending more than employees'],
  },
  {
    icon: ScrollText, title: 'Policy Engine',
    desc: 'Define governance rules that auto-enforce. Version policies, track changes, and ensure consistent enforcement across your organization.',
    bullets: ['Visual policy builder — no code required', 'Policy types: approval, cost, data privacy, content, compliance', 'Enforcement modes: block, pause, alert, log', 'Policy versioning with change history', 'Bulk apply policies across AI systems'],
  },
  {
    icon: ShieldCheck, title: 'Compliance Frameworks',
    desc: 'Pre-built templates for EU AI Act, NIST AI RMF, ISO 42001, and more. Map your policies to regulatory requirements automatically.',
    bullets: ['EU AI Act ready — risk classification, documentation, human oversight', 'NIST AI RMF control mapping with evidence tracking', 'ISO 42001 gap analysis and remediation', 'One-click audit-ready compliance reports', 'Deadline tracking for regulatory enforcement dates'],
  },
];

const CAPS = [
  { icon: Layers, t: 'AI System Registry', d: 'Catalog every AI system. Risk classification. Owner assignment.' },
  { icon: AlertTriangle, t: 'Risk Assessment', d: 'Score systems on bias, privacy, operational, regulatory risk.' },
  { icon: FileSearch, t: 'Audit Trail', d: 'Tamper-evident logs of every AI decision, approval, and action.' },
  { icon: Scale, t: 'Compliance Reports', d: 'Generate audit-ready reports for any regulatory framework.' },
  { icon: Eye, t: 'Runtime Monitoring', d: 'See what every agent is doing. PII detection. Content filtering.' },
  { icon: Lock, t: 'Sandbox Mode', d: 'Test governance policies safely before enforcing in production.' },
  { icon: Activity, t: 'Guardrails', d: 'PII redaction, toxicity filtering, output validation per agent.' },
  { icon: Users, t: 'Role-Based Access', d: 'Different approval flows for different risk levels and teams.' },
  { icon: Shield, t: 'BYOK Security', d: 'Your API keys, encrypted at rest. Data never leaves your control.' },
];

export default function FeaturesPage() {
  useEffect(() => {
    document.title = 'Features — Stryda AI Agent Governance';
    // Scroll to hash after content loads
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (window.location.hash) {
      timer = setTimeout(() => {
        const el = document.querySelector(window.location.hash);
        if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 300);
    }
    return () => {
      if (timer) clearTimeout(timer);
      document.title = 'Stryda — AI Agent Accountability Platform';
    };
  }, []);
  return (
    <div className="lp" role="main">
      <style>{CSS}</style>
      <LandingNav />

      {/* Hero */}
      <section className="fp-hero">
        <R><p className="h-tag">Features</p></R>
        <R d={40}><h1 className="sec-h" style={{ marginBottom: '0.5rem' }}>AI governance that actually governs</h1></R>
        <R d={80}><p className="fp-sub">Runtime enforcement, not just compliance documentation. Five core governance systems purpose-built for no-code AI stacks.</p></R>
      </section>

      {/* Feature rows */}
      <section className="fp-rows">
        {FEATURES.map((f, i) => (
          <R key={f.title} d={i * 40}>
            <div className="fp-row" id={f.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}>
              <div className="fp-row-icon"><f.icon size={18} aria-hidden="true" /></div>
              <div className="fp-row-body">
                <h3 className="fp-row-t">{f.title}</h3>
                <p className="fp-row-d">{f.desc}</p>
                <ul className="fp-bullets">
                  {f.bullets.map(b => (
                    <li key={b}><Check size={10} className="fp-ck" aria-hidden="true" /><span>{b}</span></li>
                  ))}
                </ul>
              </div>
            </div>
          </R>
        ))}
      </section>

      {/* Platform capabilities */}
      <section className="fp-caps" id="platform-capabilities">
        <R><h2 className="sec-h">Platform capabilities</h2></R>
        <div className="fp-caps-grid">
          {CAPS.map((c, i) => (
            <R key={c.t} d={i * 25}>
              <div className="fp-cap" id={c.t.toLowerCase().replace(/[^a-z0-9]+/g, '-')}>
                <c.icon size={15} className="fp-cap-icon" aria-hidden="true" />
                <div className="fp-cap-t">{c.t}</div>
                <div className="fp-cap-d">{c.d}</div>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="cta">
        <R>
          <h2 className="sec-h">Runtime enforcement for every AI system.</h2>
          <div className="h-c" style={{ marginTop: '1.5rem' }}>
            <Link to="/login" className="btn-p" aria-label="Start governing your AI">Start Governing <ArrowRight size={14} aria-hidden="true" /></Link>
          </div>
        </R>
      </section>

      <Footer />
    </div>
  );
}

const CSS = `
.lp{
  --lp-bg:#FAFAF8;--lp-card-bg:#FFFFFF;--lp-heading:#0C0B09;--lp-text:#3A3832;--lp-subtle:#6B6960;--lp-border:#DDDBD2;--lp-btn-primary-bg:#0C0B09;--lp-btn-primary-text:#FAFAF8;
  background:var(--lp-bg);color:var(--lp-text);font-family:'DM Sans',system-ui,sans-serif}

/* Buttons */
.btn-p{display:inline-flex;align-items:center;gap:6px;background:var(--lp-btn-primary-bg);color:var(--lp-btn-primary-text);font-weight:500;font-size:13px;padding:10px 22px;border-radius:8px;border:none;cursor:pointer;font-family:inherit;transition:all 0.2s;box-shadow:0 1px 2px rgba(0,0,0,0.06);text-decoration:none}
.btn-p:hover{opacity:0.92;transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,0.1)}

.h-tag{font-size:11px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-subtle);font-weight:500;margin-bottom:1.2rem}
.sec-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.4rem,2.5vw,1.8rem);font-weight:400;line-height:1.2;letter-spacing:-0.015em;color:var(--lp-heading);text-align:center;margin-bottom:1.5rem}
.h-c{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.cta{padding:4rem 2rem;text-align:center;border-top:1px solid var(--lp-border)}

/* Hero */
.fp-hero{max-width:680px;margin:0 auto;padding:9rem 2rem 2.5rem;text-align:center}
.fp-sub{font-size:15px;line-height:1.6;color:var(--lp-text);max-width:520px;margin:0 auto}

/* Feature rows */
.fp-rows{max-width:1080px;margin:0 auto;padding:2rem 2rem 3rem;display:flex;flex-direction:column;gap:12px}
.fp-row{display:flex;gap:14px;padding:20px;border:1px solid var(--lp-border);border-radius:10px;background:var(--lp-card-bg);transition:background 0.15s}
.fp-row:hover{background:var(--lp-bg)}
.fp-row-icon{width:34px;height:34px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:rgba(59,130,246,0.07);color:var(--lp-heading);flex-shrink:0;margin-top:2px}
.fp-row-body{flex:1;min-width:0}
.fp-row-t{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:3px}
.fp-row-d{font-size:12px;color:var(--lp-text);line-height:1.55;margin-bottom:8px}
.fp-bullets{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:4px}
.fp-bullets li{display:flex;align-items:flex-start;gap:7px;font-size:11px;color:var(--lp-text);line-height:1.45}
.fp-ck{color:#22c55e;margin-top:2px;flex-shrink:0}

/* Platform caps */
.fp-caps{max-width:1080px;margin:0 auto;padding:3rem 2rem}
.fp-caps-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;background:none}
.fp-caps-grid>div{display:flex}
@media(max-width:600px){.fp-caps-grid{grid-template-columns:1fr 1fr}}
@media(max-width:400px){.fp-caps-grid{grid-template-columns:1fr}}
.fp-cap{background:var(--lp-card-bg);padding:16px 14px;transition:all 0.15s;border-radius:10px;border:1px solid var(--lp-border);width:100%;display:flex;flex-direction:column}
.fp-cap:hover{border-color:var(--lp-subtle);box-shadow:0 2px 8px rgba(0,0,0,0.04)}
.fp-cap-icon{color:var(--lp-subtle);margin-bottom:6px}
.fp-cap-t{font-size:12px;font-weight:600;color:var(--lp-heading);margin-bottom:2px}
.fp-cap-d{font-size:11px;color:var(--lp-text);line-height:1.45}
`;
