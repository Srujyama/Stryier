import { useState, useEffect, useRef } from 'react';
import { Check, X, ArrowRight, ChevronDown, Shield, ShieldCheck, BarChart3, Users, Layers, ScrollText } from 'lucide-react';
import { Link } from 'react-router-dom';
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

const PLANS = [
  { name: 'Starter', price: '$0', unit: '/mo', desc: 'For teams exploring AI governance.', features: ['5 AI systems in registry', '3 governance policies', 'Basic compliance dashboard', 'Audit trail (30 days)', '1 regulatory framework', 'Community support'], highlight: false },
  { name: 'Professional', price: '$299', unit: '/mo', desc: 'For teams scaling AI with governance.', features: ['50 AI systems in registry', 'Unlimited policies', 'Full compliance dashboard', 'Audit trail (1 year)', 'All regulatory frameworks', 'Runtime enforcement', 'Kill switches & sandbox', 'Cost governance', 'Priority support'], highlight: true },
  { name: 'Enterprise', price: 'Custom', unit: '', desc: 'For regulated industries with strict requirements.', features: ['Unlimited AI systems', 'Unlimited policies', 'Custom compliance frameworks', 'Unlimited audit retention', 'SSO / SAML', 'Self-hosted deployment', 'Dedicated support', 'SLA guarantee', 'HIPAA / SOC 2 ready', 'White-label option'], highlight: false },
];

const COMPARE = [
  { cap: 'Runtime enforcement', credo: false, holistic: false, stryda: true },
  { cap: 'Mid-execution approvals', credo: false, holistic: false, stryda: true },
  { cap: 'Cost governance', credo: false, holistic: false, stryda: true },
  { cap: 'Kill switches', credo: false, holistic: false, stryda: true },
  { cap: 'Compliance frameworks', credo: true, holistic: true, stryda: true },
  { cap: 'Bias & fairness testing', credo: false, holistic: true, stryda: true },
  { cap: 'AI system registry', credo: true, holistic: true, stryda: true },
  { cap: 'Audit trail', credo: true, holistic: true, stryda: true },
  { cap: 'Under $10K/year', credo: false, holistic: false, stryda: true },
];

const ADDONS = [
  { name: 'Advanced Compliance', price: '$99/mo', desc: 'Custom framework templates. Automated evidence collection.', icon: ShieldCheck },
  { name: 'Advanced Analytics', price: '$49/mo', desc: 'Cost analytics by model, team, and department. Custom dashboards.', icon: BarChart3 },
  { name: 'Team Governance', price: '$49/mo', desc: 'Up to 50 team members. Role-based governance. Department scoping.', icon: Users },
  { name: 'AI Registry Pro', price: '$79/mo', desc: 'Shadow AI discovery. Automated risk classification. Model cards.', icon: Layers },
  { name: 'Policy Intelligence', price: '$59/mo', desc: 'AI-powered policy recommendations. Regulatory change alerts.', icon: ScrollText },
  { name: 'Managed Governance', price: '$199/mo', desc: 'Dedicated governance advisor. Quarterly compliance reviews.', icon: Shield },
];

const FAQ = [
  { q: 'How is Stryda different from Credo AI or Holistic AI?', a: 'Compliance platforms document what policies you need. Stryda enforces them at runtime — mid-execution approval gates, kill switches, cost controls. We govern AI while it runs, not just before deployment.' },
  { q: 'What regulatory frameworks do you support?', a: 'EU AI Act, NIST AI RMF, ISO 42001, Colorado SB24-205, NYC LL 144, SOC 2, HIPAA, GDPR. Enterprise customers can create custom frameworks.' },
  { q: 'Can I self-host Stryda?', a: 'Yes. Enterprise plan includes Docker deployment on your infrastructure. Your data never leaves your control.' },
  { q: 'How does cost governance work?', a: 'Set per-run, per-agent, and per-team budgets. When an AI agent approaches a limit, execution pauses for human approval. No other governance platform offers this.' },
  { q: 'Is there a free tier?', a: 'Yes. Starter plan includes 5 AI systems, 3 policies, and basic compliance. No credit card required.' },
  { q: 'How quickly can I get started?', a: 'Most teams are governance-ready in under a day. Import your AI systems, apply pre-built policy templates, and start enforcing.' },
];

export default function PricingPage() {
  const [openFaq, setOpenFaq] = useState<number | null>(null);

  return (
    <div className="lp" role="main">
      <style>{CSS}</style>
      <LandingNav />

      {/* Hero */}
      <section className="pp-hero">
        <R><p className="h-tag">Pricing</p></R>
        <R d={40}><h1 className="sec-h" style={{ marginBottom: '0.5rem' }}>Governance for every stage</h1></R>
        <R d={80}><p className="pp-sub">Start free. Scale as your AI footprint grows.</p></R>
      </section>

      {/* Plans */}
      <section className="pp-plans">
        <div className="pp-grid">
          {PLANS.map((p, i) => (
            <R key={p.name} d={i * 40}>
              <div className={`pp-card ${p.highlight ? 'pp-hl' : ''}`}>
                <div className="pp-name">{p.name}</div>
                <div className="pp-price">{p.price}<span className="pp-unit">{p.unit}</span></div>
                <p className="pp-desc">{p.desc}</p>
                {p.name === 'Enterprise'
                  ? <a href="mailto:info@stryda.ai?subject=Enterprise%20Governance" className="btn-g pp-cta-btn">Contact us</a>
                  : <Link to="/login" className={p.highlight ? 'btn-p pp-cta-btn' : 'btn-g pp-cta-btn'}>{p.name === 'Starter' ? 'Start free' : 'Get started'}</Link>
                }
                <ul className="pp-feat">
                  {p.features.map(f => (
                    <li key={f}><Check size={10} className="pp-ck" /><span>{f}</span></li>
                  ))}
                </ul>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* Comparison */}
      <section className="c-s">
        <R><h2 className="sec-h">Stryda vs. governance platforms</h2></R>
        <R d={60}>
          <div className="c-wrap">
            <table className="c-tbl" role="table" aria-label="Feature comparison">
              <thead><tr><th scope="col" className="c-th" style={{width:'40%'}}>Capability</th><th scope="col" className="c-th c-thc">Credo AI</th><th scope="col" className="c-th c-thc">Holistic AI</th><th scope="col" className="c-th c-thc c-ths">Stryda</th></tr></thead>
              <tbody>
                {COMPARE.map(r => (
                  <tr key={r.cap} className="c-tr">
                    <th scope="row" className="c-td">{r.cap}</th>
                    <td className="c-td c-tdc">{r.credo ? <><Check size={14} className="c-ck-m" aria-hidden="true" /><span className="sr-only">Yes</span></> : <><X size={14} className="c-x" aria-hidden="true" /><span className="sr-only">No</span></>}</td>
                    <td className="c-td c-tdc">{r.holistic ? <><Check size={14} className="c-ck-m" aria-hidden="true" /><span className="sr-only">Yes</span></> : <><X size={14} className="c-x" aria-hidden="true" /><span className="sr-only">No</span></>}</td>
                    <td className="c-td c-tdc c-tds"><Check size={14} className="c-ck" aria-hidden="true" /><span className="sr-only">Yes</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </R>
      </section>

      {/* Add-ons */}
      <section className="pp-addons">
        <R><h2 className="sec-h">Add-ons</h2></R>
        <div className="pp-ao-grid">
          {ADDONS.map((a, i) => (
            <R key={a.name} d={i * 25}>
              <div className="pp-ao">
                <div className="pp-ao-top">
                  <a.icon size={14} className="pp-ao-icon" />
                  <span className="pp-ao-name">{a.name}</span>
                  <span className="pp-ao-price">{a.price}</span>
                </div>
                <p className="pp-ao-desc">{a.desc}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* FAQ */}
      <section className="pp-faq">
        <R><h2 className="sec-h">FAQ</h2></R>
        <div className="pp-faq-list">
          {FAQ.map((f, i) => (
            <R key={f.q} d={i * 30}>
              <div className={`pp-fq ${openFaq === i ? 'pp-fq-open' : ''}`}>
                <button
                  className="pp-fq-q"
                  onClick={() => setOpenFaq(openFaq === i ? null : i)}
                  aria-expanded={openFaq === i}
                  aria-controls={`faq-answer-${i}`}
                  style={{ background: 'none', border: 'none', width: '100%', cursor: 'pointer', textAlign: 'left', padding: 'inherit', font: 'inherit', color: 'inherit', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <span>{f.q}</span>
                  <ChevronDown size={14} className={`pp-fq-chev ${openFaq === i ? 'pp-fq-chev-open' : ''}`} aria-hidden="true" />
                </button>
                <div id={`faq-answer-${i}`} role="region" className={`pp-fq-a ${openFaq === i ? 'pp-fq-a-open' : ''}`}>
                  <p>{f.a}</p>
                </div>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="cta">
        <R>
          <h2 className="sec-h">EU AI Act enforces August 2, 2026. Start governing today.</h2>
          <div className="h-c" style={{ marginTop: '1.5rem' }}>
            <Link to="/login" className="btn-p">Get Started <ArrowRight size={14} /></Link>
          </div>
        </R>
      </section>

      <Footer />
    </div>
  );
}

const CSS = `
.lp{background:var(--lp-bg);color:var(--lp-text);font-family:'DM Sans',system-ui,sans-serif}

.btn-p{display:inline-flex;align-items:center;gap:6px;background:var(--lp-btn-primary-bg);color:var(--lp-btn-primary-text);font-weight:500;font-size:13px;padding:10px 22px;border-radius:8px;border:none;cursor:pointer;font-family:inherit;transition:all 0.2s;box-shadow:0 1px 2px rgba(0,0,0,0.06);text-decoration:none}
.btn-p:hover{opacity:0.92;transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,0.1)}
.btn-g{font-size:13px;color:var(--lp-text);text-decoration:none;padding:10px 18px;border-radius:8px;border:1px solid var(--lp-border);transition:all 0.2s;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;background:transparent;font-family:inherit}
.btn-g:hover{border-color:var(--lp-heading);color:var(--lp-heading);background:var(--lp-card-bg)}

.h-tag{font-size:11px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-subtle);font-weight:500;margin-bottom:1.2rem}
.sec-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.4rem,2.5vw,1.8rem);font-weight:400;line-height:1.2;letter-spacing:-0.015em;color:var(--lp-heading);text-align:center;margin-bottom:1.5rem}
.h-c{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.cta{padding:4rem 1.5rem;text-align:center;border-top:1px solid var(--lp-border)}

/* Hero */
.pp-hero{max-width:620px;margin:0 auto;padding:9rem 1.5rem 2rem;text-align:center}
.pp-sub{font-size:15px;color:var(--lp-text);max-width:400px;margin:0 auto}

/* Plans grid */
.pp-plans{max-width:900px;margin:0 auto;padding:2rem 1.5rem 3rem}
.pp-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px}
@media(max-width:700px){.pp-grid{grid-template-columns:1fr}}

.pp-card{border:1px solid var(--lp-border);border-radius:10px;padding:20px 16px;background:var(--lp-card-bg);transition:transform 0.2s,box-shadow 0.2s}
.pp-card:hover{transform:translateY(-2px);box-shadow:0 8px 20px rgba(0,0,0,0.06)}
.pp-hl{border-color:rgba(59,130,246,0.3);background:rgba(59,130,246,0.03)}

.pp-name{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:4px}
.pp-price{font-size:28px;font-weight:700;color:var(--lp-heading);letter-spacing:-0.03em;margin-bottom:2px}
.pp-unit{font-size:13px;font-weight:400;color:var(--lp-text);margin-left:2px}
.pp-desc{font-size:11px;color:var(--lp-subtle);margin-bottom:12px;line-height:1.4}
.pp-cta-btn{display:block;width:100%;text-align:center;margin-bottom:14px;font-size:12px;padding:8px 14px}

.pp-feat{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:4px}
.pp-feat li{display:flex;align-items:flex-start;gap:6px;font-size:11px;color:var(--lp-text);line-height:1.4}
.pp-ck{color:#22c55e;margin-top:2px;flex-shrink:0}

/* Comparison table */
.c-s{max-width:600px;margin:0 auto;padding:3rem 1.5rem}
.c-wrap{border:1px solid var(--lp-border);border-radius:10px;overflow:hidden;background:var(--lp-card-bg);margin-top:1rem}
.c-tbl{width:100%;border-collapse:collapse;font-size:13px}
.c-th{padding:10px 14px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:var(--lp-subtle);border-bottom:1px solid var(--lp-border);text-align:left}
.c-thc{text-align:center;width:18%}
.c-ths{color:var(--lp-heading);background:rgba(59,130,246,0.04)}
.c-tr{transition:background 0.1s}.c-tr:hover{background:rgba(59,130,246,0.02)}
.c-td{padding:9px 14px;border-bottom:1px solid var(--lp-border);color:var(--lp-heading);font-size:12px}
.c-tdc{text-align:center}
.c-tds{background:rgba(59,130,246,0.03)}
.c-tr:last-child .c-td{border-bottom:none}
.c-x{color:var(--lp-subtle);opacity:0.25}
.c-ck{color:#3b82f6}
.c-ck-m{color:var(--lp-subtle);opacity:0.5}

/* Add-ons */
.pp-addons{max-width:680px;margin:0 auto;padding:3rem 1.5rem}
.pp-ao-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--lp-border);border-radius:10px;overflow:hidden}
@media(max-width:600px){.pp-ao-grid{grid-template-columns:1fr 1fr}}
@media(max-width:400px){.pp-ao-grid{grid-template-columns:1fr}}
.pp-ao{background:var(--lp-card-bg);padding:14px 12px;transition:background 0.15s}
.pp-ao:hover{background:var(--lp-bg)}
.pp-ao-top{display:flex;align-items:center;gap:6px;margin-bottom:4px;flex-wrap:wrap}
.pp-ao-icon{color:var(--lp-subtle);flex-shrink:0}
.pp-ao-name{font-size:12px;font-weight:600;color:var(--lp-heading);flex:1;min-width:0}
.pp-ao-price{font-size:10px;color:var(--lp-subtle);font-family:monospace}
.pp-ao-desc{font-size:11px;color:var(--lp-text);line-height:1.45}

/* FAQ */
.pp-faq{max-width:560px;margin:0 auto;padding:3rem 1.5rem}
.pp-faq-list{display:flex;flex-direction:column;gap:6px}
.pp-fq{border:1px solid var(--lp-border);border-radius:8px;padding:12px 14px;cursor:pointer;transition:border-color 0.2s}
.pp-fq:hover{border-color:var(--lp-heading)}
.pp-fq-open{border-color:rgba(59,130,246,0.3)}
.pp-fq-q{display:flex;align-items:center;justify-content:space-between;gap:12px;font-size:13px;font-weight:500;color:var(--lp-heading)}
.pp-fq-chev{color:var(--lp-subtle);flex-shrink:0;transition:transform 0.25s}
.pp-fq-chev-open{transform:rotate(180deg);color:#3b82f6}
.pp-fq-a{max-height:0;overflow:hidden;transition:max-height 0.3s ease,opacity 0.2s;opacity:0}
.pp-fq-a-open{max-height:200px;opacity:1;margin-top:8px}
.pp-fq-a p{font-size:12px;color:var(--lp-text);line-height:1.6;padding-top:8px;border-top:1px solid var(--lp-border)}
`;
