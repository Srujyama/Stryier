import { useState, useEffect, useRef } from 'react';
import { Check, Minus, ArrowRight, ChevronDown } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import LandingNav from './LandingNav';
import Footer from '../../components/common/Footer';

// Stash the post-login destination so PostLoginRedirect (App.tsx) lands the
// user on /billing after they finish signup — instead of the default
// /onboarding or /dashboard.
function startBillingSignup(navigate: (to: string) => void) {
  try { sessionStorage.setItem('stryda_post_login_intent', '/billing'); } catch { /* ignore */ }
  navigate('/signup');
}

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
  {
    name: 'Starter',
    monthlyPrice: 49,
    annualPrice: 39,
    desc: 'For agencies and startups connecting their first agents.',
    cta: 'Start free trial',
    ctaNote: '14-day free trial. No credit card required.',
    highlight: false,
    features: [
      '5 connected agents',
      'Authorization scopes — define what each agent can and cannot do',
      '30-day audit log',
      'Email escalations — pause agent, notify reviewer, resume on decision',
      'Per-run and daily cost caps',
      'CSV export of action log',
      '1 team member',
    ],
  },
  {
    name: 'Governance',
    monthlyPrice: 199,
    annualPrice: 159,
    desc: 'For teams closing enterprise deals and managing active client deployments.',
    cta: 'Get started',
    ctaNote: '',
    highlight: true,
    features: [
      'Unlimited connected agents',
      'Authorization scopes with full version history',
      '1-year audit log retention',
      'PDF compliance report — one-click export, integrity hash included',
      'Slack + email escalations with severity routing',
      'Three-layer cost caps — per run, per day, per month',
      'Bring your own API key — Anthropic and OpenAI',
      'Authorization scope certificates',
      'Up to 10 team members with role-based access',
      'Run Explorer — visualize every step of a single agent run',
    ],
  },
  {
    name: 'Compliance',
    monthlyPrice: 499,
    annualPrice: 399,
    desc: 'For regulated industries and teams with legal deadlines. Healthcare, financial services, legal, insurance.',
    cta: 'Get started',
    ctaNote: '',
    highlight: false,
    features: [
      'Everything in Governance',
      'SOC 2-aligned audit export format',
      'Agent identity registry — permanent governance record per agent',
      '3-year audit log retention',
      'Multi-approver escalations — require sign-off from multiple reviewers before agent proceeds',
      'Unlimited team members',
      'Priority support — 4-hour response SLA',
      'Early access to insurance infrastructure tier',
      'Custom scope templates per industry',
      'Destructive actions can be enabled with mandatory approval',
    ],
  },
];

const COMPARE_ROWS: { feature: string; starter: string; governance: string; compliance: string }[] = [
  { feature: 'Connected agents', starter: '5', governance: 'Unlimited', compliance: 'Unlimited' },
  { feature: 'Authorization scopes', starter: '✓', governance: '✓', compliance: '✓' },
  { feature: 'Audit log retention', starter: '30 days', governance: '1 year', compliance: '3 years' },
  { feature: 'PDF compliance export', starter: '—', governance: '✓', compliance: '✓' },
  { feature: 'Slack escalations', starter: '—', governance: '✓', compliance: '✓' },
  { feature: 'Email escalations', starter: '✓', governance: '✓', compliance: '✓' },
  { feature: 'Cost caps', starter: 'Basic', governance: 'Full', compliance: 'Full' },
  { feature: 'Bring your own API key', starter: '—', governance: '✓', compliance: '✓' },
  { feature: 'Scope certificates', starter: '—', governance: '✓', compliance: '✓' },
  { feature: 'Team members', starter: '1', governance: '10', compliance: 'Unlimited' },
  { feature: 'SOC 2-aligned export', starter: '—', governance: '—', compliance: '✓' },
  { feature: 'Agent identity registry', starter: '—', governance: '—', compliance: '✓' },
  { feature: 'Multi-approver escalations', starter: '—', governance: '—', compliance: '✓' },
  { feature: 'Priority support', starter: '—', governance: '—', compliance: '✓' },
];

const FAQ = [
  {
    q: 'What counts as a connected agent?',
    a: 'A connected agent is any AI workflow you have registered in Stryda — a Zapier Zap, an n8n workflow, a Make scenario, or a custom webhook integration. Each unique workflow counts as one agent regardless of how many times it runs.',
  },
  {
    q: 'Do I need to rebuild my existing workflows?',
    a: 'No. You add a single webhook step to your existing Zapier, n8n, or Make workflow that calls Stryda before executing any action. Setup takes under 10 minutes per workflow and nothing else changes.',
  },
  {
    q: 'What happens when an agent hits its cost cap?',
    a: 'The agent pauses automatically and your designated reviewer gets notified via email or Slack. They can approve the run to continue or reject it to terminate. Nothing executes without a decision.',
  },
  {
    q: 'What is an authorization scope?',
    a: 'A scope is the rulebook for a specific agent. You define which actions it can take automatically, which require a human to approve first, and which are permanently blocked. If an agent tries to take an action outside its scope, Stryda blocks it before it executes and logs the attempt.',
  },
  {
    q: 'Can I export my audit log for a compliance review?',
    a: 'Yes. On Governance and Compliance plans you can generate a PDF compliance report for any date range and any set of agents with one click. The report includes an integrity hash so recipients can verify it has not been tampered with.',
  },
  {
    q: 'What is the difference between Governance and Compliance?',
    a: 'Governance is designed for agencies and startups who need audit trails and escalation workflows. Compliance is designed for regulated industries — healthcare, financial services, legal — that have specific retention requirements, need SOC 2-aligned documentation, and require multi-approver workflows for high-stakes actions.',
  },
  {
    q: 'Can I change plans later?',
    a: 'Yes. You can upgrade or downgrade at any time. Upgrades take effect immediately. Downgrades take effect at the next billing cycle.',
  },
];

export default function PricingPage() {
  useEffect(() => { document.title = 'Pricing — Stryda'; return () => { document.title = 'Stryda — AI Agent Accountability Platform'; }; }, []);
  const navigate = useNavigate();
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [annual, setAnnual] = useState(true);

  // On mobile, reorder: Governance first, then Starter, then Compliance
  const orderedPlans = [...PLANS];
  // We'll handle mobile reorder via CSS order property

  return (
    <div className="lp" role="main">
      <style>{CSS}</style>
      <LandingNav />

      {/* Hero */}
      <section className="pp-hero">
        <R><p className="h-tag">PRICING</p></R>
        <R d={40}><h1 className="sec-h" style={{ marginBottom: '0.5rem' }}>Governance for every stage</h1></R>
        <R d={80}><p className="pp-sub">Start simple. Scale when your agents do.</p></R>
      </section>

      {/* Annual / Monthly toggle */}
      <section className="pp-toggle-section">
        <R>
          <div className="pp-toggle" role="radiogroup" aria-label="Billing frequency">
            <button
              role="radio"
              aria-checked={!annual}
              onClick={() => setAnnual(false)}
              className={`pp-toggle-btn ${!annual ? 'pp-toggle-active' : ''}`}
            >
              Monthly
            </button>
            <button
              role="radio"
              aria-checked={annual}
              onClick={() => setAnnual(true)}
              className={`pp-toggle-btn ${annual ? 'pp-toggle-active' : ''}`}
            >
              Annual
              <span className="pp-save-badge">Save 20%</span>
            </button>
          </div>
        </R>
      </section>

      {/* Plans */}
      <section className="pp-plans">
        <div className="pp-grid">
          {orderedPlans.map((p, i) => (
            <R key={p.name} d={i * 40}>
              <div className={`pp-card ${p.highlight ? 'pp-hl' : ''} pp-card-${p.name.toLowerCase()}`}>
                {p.highlight && <div className="pp-popular-badge">Most Popular</div>}
                <div className="pp-name">{p.name}</div>
                <div className="pp-price">
                  ${annual ? p.annualPrice : p.monthlyPrice}
                  <span className="pp-unit">/mo</span>
                </div>
                {annual && <p className="pp-billed">billed annually</p>}
                <p className="pp-desc">{p.desc}</p>
                <button
                  type="button"
                  onClick={() => startBillingSignup(navigate)}
                  className={p.highlight ? 'btn-p pp-cta-btn' : 'btn-g pp-cta-btn'}
                >
                  {p.cta}
                </button>
                {p.ctaNote && <p className="pp-cta-note">{p.ctaNote}</p>}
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

      {/* Feature Comparison Table */}
      <section className="pp-compare">
        <R><h2 className="sec-h">Compare plans</h2></R>
        <R d={60}>
          <div className="pp-compare-wrap">
            <table className="pp-compare-tbl" role="table" aria-label="Feature comparison across plans">
              <thead>
                <tr>
                  <th scope="col" className="pp-cmp-th" style={{ width: '40%' }}>Feature</th>
                  <th scope="col" className="pp-cmp-th pp-cmp-thc">Starter</th>
                  <th scope="col" className="pp-cmp-th pp-cmp-thc pp-cmp-ths">Governance</th>
                  <th scope="col" className="pp-cmp-th pp-cmp-thc">Compliance</th>
                </tr>
              </thead>
              <tbody>
                {COMPARE_ROWS.map(r => (
                  <tr key={r.feature} className="pp-cmp-tr">
                    <th scope="row" className="pp-cmp-td">{r.feature}</th>
                    {[r.starter, r.governance, r.compliance].map((val, ci) => (
                      <td key={ci} className={`pp-cmp-td pp-cmp-tdc ${ci === 1 ? 'pp-cmp-tds' : ''}`}>
                        {val === '✓' ? (
                          <Check size={14} className={ci === 1 ? 'pp-cmp-ck-hl' : 'pp-cmp-ck'} aria-label="Included" />
                        ) : val === '—' ? (
                          <Minus size={14} className="pp-cmp-dash" aria-label="Not included" />
                        ) : (
                          <span>{val}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </R>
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
            <button type="button" onClick={() => startBillingSignup(navigate)} className="btn-p">
              Get Started <ArrowRight size={14} />
            </button>
          </div>
        </R>
      </section>

      <Footer />
    </div>
  );
}

const CSS = `
.lp{
  --lp-bg:#FAFAF8;
  --lp-card-bg:#FFFFFF;
  --lp-heading:#0C0B09;
  --lp-text:#3A3832;
  --lp-subtle:#6B6960;
  --lp-border:#DDDBD2;
  --lp-btn-primary-bg:#0C0B09;
  --lp-btn-primary-text:#FAFAF8;
  background:var(--lp-bg);color:var(--lp-text);font-family:'DM Sans',system-ui,sans-serif}

.btn-p{display:inline-flex;align-items:center;gap:6px;background:var(--lp-btn-primary-bg);color:var(--lp-btn-primary-text);font-weight:500;font-size:13px;padding:10px 22px;border-radius:8px;border:none;cursor:pointer;font-family:inherit;transition:all 0.2s;box-shadow:0 1px 2px rgba(0,0,0,0.06);text-decoration:none}
.btn-p:hover{opacity:0.92;transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,0.1)}
.btn-g{font-size:13px;color:var(--lp-text);text-decoration:none;padding:10px 18px;border-radius:8px;border:1px solid var(--lp-border);transition:all 0.2s;display:inline-flex;align-items:center;justify-content:center;gap:6px;cursor:pointer;background:transparent;font-family:inherit}
.btn-g:hover{border-color:var(--lp-heading);color:var(--lp-heading);background:var(--lp-card-bg)}

.h-tag{font-size:11px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-subtle);font-weight:500;margin-bottom:1.2rem}
.sec-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.4rem,2.5vw,1.8rem);font-weight:400;line-height:1.2;letter-spacing:-0.015em;color:var(--lp-heading);text-align:center;margin-bottom:1.5rem}
.h-c{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.cta{padding:4rem 2rem;text-align:center;border-top:1px solid var(--lp-border)}

/* Hero */
.pp-hero{max-width:680px;margin:0 auto;padding:9rem 2rem 2rem;text-align:center}
.pp-sub{font-size:15px;color:var(--lp-text);max-width:420px;margin:0 auto}

/* Toggle */
.pp-toggle-section{display:flex;justify-content:center;padding:0 2rem 2rem}
.pp-toggle{display:inline-flex;align-items:center;gap:2px;background:#F0EDE8;border:1px solid #D4D1CA;border-radius:10px;padding:3px;box-shadow:0 1px 2px rgba(0,0,0,0.04)}
.pp-toggle-btn{font-size:13px;font-weight:500;padding:8px 20px;border:none;border-radius:8px;cursor:pointer;background:transparent;color:var(--lp-text);font-family:inherit;transition:all 0.2s;display:inline-flex;align-items:center;gap:6px}
.pp-toggle-active{background:var(--lp-heading);color:var(--lp-bg);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,0.1)}
.pp-save-badge{font-size:9px;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;background:#22c55e;color:#fff;padding:2px 6px;border-radius:4px;line-height:1}

/* Plans grid */
.pp-plans{max-width:960px;margin:0 auto;padding:1rem 2rem 3rem}
.pp-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;align-items:start}
@media(max-width:700px){
  .pp-grid{grid-template-columns:1fr}
  .pp-card-governance{order:-1}
}

.pp-card{border:1px solid var(--lp-border);border-radius:10px;padding:20px 16px;background:var(--lp-card-bg);transition:transform 0.2s,box-shadow 0.2s;position:relative}
.pp-card:hover{transform:translateY(-2px);box-shadow:0 8px 20px rgba(0,0,0,0.06)}
.pp-hl{border-color:rgba(59,130,246,0.4);background:rgba(59,130,246,0.03);transform:scale(1.02);box-shadow:0 8px 24px rgba(59,130,246,0.08)}
.pp-hl:hover{transform:scale(1.02) translateY(-2px)}

.pp-popular-badge{position:absolute;top:-10px;left:50%;transform:translateX(-50%);font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.08em;background:#3b82f6;color:#fff;padding:3px 12px;border-radius:20px;white-space:nowrap}

.pp-name{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:4px}
.pp-price{font-size:28px;font-weight:700;color:var(--lp-heading);letter-spacing:-0.03em;margin-bottom:0}
.pp-unit{font-size:13px;font-weight:400;color:var(--lp-text);margin-left:2px}
.pp-billed{font-size:10px;color:var(--lp-subtle);margin:0 0 4px}
.pp-desc{font-size:11px;color:var(--lp-subtle);margin-bottom:12px;line-height:1.4}
.pp-cta-btn{display:block;width:100%;text-align:center;margin-bottom:6px;font-size:12px;padding:8px 14px}
.pp-cta-note{font-size:10px;color:var(--lp-subtle);text-align:center;margin-bottom:10px}

.pp-feat{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:4px}
.pp-feat li{display:flex;align-items:flex-start;gap:6px;font-size:11px;color:var(--lp-text);line-height:1.4}
.pp-ck{color:#22c55e;margin-top:2px;flex-shrink:0}

/* Comparison table */
.pp-compare{max-width:1080px;margin:0 auto;padding:3rem 2rem}
.pp-compare-wrap{border:1px solid var(--lp-border);border-radius:10px;overflow-x:auto;background:var(--lp-card-bg);margin-top:1rem;-webkit-overflow-scrolling:touch}
.pp-compare-tbl{width:100%;border-collapse:collapse;font-size:13px;min-width:560px}
.pp-cmp-th{padding:10px 14px;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:var(--lp-subtle);border-bottom:1px solid var(--lp-border);text-align:left}
.pp-cmp-thc{text-align:center;width:18%}
.pp-cmp-ths{color:var(--lp-heading);background:rgba(59,130,246,0.04)}
.pp-cmp-tr{transition:background 0.1s}.pp-cmp-tr:hover{background:rgba(59,130,246,0.02)}
.pp-cmp-td{padding:9px 14px;border-bottom:1px solid var(--lp-border);color:var(--lp-heading);font-size:12px}
.pp-cmp-tdc{text-align:center}
.pp-cmp-tds{background:rgba(59,130,246,0.03)}
.pp-cmp-tr:last-child .pp-cmp-td{border-bottom:none}
.pp-cmp-ck{color:#22c55e}
.pp-cmp-ck-hl{color:#3b82f6}
.pp-cmp-dash{color:var(--lp-subtle);opacity:0.3}

/* FAQ */
.pp-faq{max-width:1080px;margin:0 auto;padding:3rem 2rem}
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
