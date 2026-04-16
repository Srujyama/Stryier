import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { ArrowRight, Check, X, Shield, DollarSign, Cpu, Zap, Lock, FileSearch, Activity, ShieldCheck, AlertTriangle, ScrollText, Eye, Pause, Power, Layers, Scale } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import LandingNav from './landing/LandingNav';
import Footer from '../components/common/Footer';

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

export default function LandingPage() {
  const { guestLogin, loading, error, user } = useAuthStore();
  const navigate = useNavigate();
  useEffect(() => { if (user?.isGuest) navigate('/dashboard'); }, [user, navigate]);

  return (
    <div className="lp" role="main">
      <style>{CSS}</style>
      <LandingNav />

      {/* Hero */}
      <section className="h">
        <R><p className="h-tag">AI Agent Accountability Platform</p></R>
        <R d={40}>
          <h1 className="h-t">Every AI action.<br/><span className="h-g">Authorized, audited, defensible.</span></h1>
        </R>
        <R d={80}>
          <p className="h-s">Your AI agents send emails, modify CRM records, and touch payment data.<br className="hide-m"/> Stryda ensures every action is within scope, every decision is logged, and every escalation reaches a human.</p>
        </R>
        <R d={100}>
          <div className="h-stats">
            <div className="h-stat"><span className="h-stat-n">Fast</span><span className="h-stat-l">authorization check</span></div>
            <div className="h-stat-div"/>
            <div className="h-stat"><span className="h-stat-n">SHA-256</span><span className="h-stat-l">tamper-evident ledger</span></div>
            <div className="h-stat-div"/>
            <div className="h-stat"><span className="h-stat-n">Jun 30</span><span className="h-stat-l">Colorado AI Act deadline</span></div>
          </div>
        </R>
        <R d={140}>
          <div className="h-c">
            <button onClick={() => guestLogin()} disabled={loading} className="btn-p" aria-label={loading ? 'Loading demo' : 'Try the platform'}>{loading ? 'Loading...' : 'Try Platform'} <ArrowRight size={14} aria-hidden="true"/></button>
            <Link to="/login" className="btn-g" aria-label="Sign in to your account">Sign In</Link>
          </div>
        </R>
        {error && <p className="h-err">{error}</p>}
      </section>

      {/* Product UI — Governance Dashboard */}
      <section className="ui-s">
        <R>
          <div className="ui-frame" aria-hidden="true">
            <div className="ui-bar"><div className="ui-dots"><i/><i/><i/></div><span className="ui-url">stryda.ai/governance/dashboard</span></div>
            <div className="ui-body">
              <div className="ui-sidebar">
                <div className="ui-sb-h">Governance</div>
                {['Dashboard','Policies','Compliance','Risk','AI Registry','Audit'].map(n=>(
                  <div key={n} className="ui-sb-item">{n}</div>
                ))}
              </div>
              <div className="ui-canvas">
                <div className="ui-gov-grid">
                  <div className="ui-gov-card">
                    <div className="ui-gov-card-h">Compliance Score</div>
                    <div className="ui-gov-score">94<span className="ui-gov-pct">%</span></div>
                    <div className="ui-gov-bar"><div className="ui-gov-bar-fill" style={{width:'94%'}}/></div>
                  </div>
                  <div className="ui-gov-card">
                    <div className="ui-gov-card-h">Active Policies</div>
                    <div className="ui-gov-score">23</div>
                    <div className="ui-gov-sub">3 violations today</div>
                  </div>
                  <div className="ui-gov-card">
                    <div className="ui-gov-card-h">AI Systems</div>
                    <div className="ui-gov-score">47</div>
                    <div className="ui-gov-sub">12 high-risk</div>
                  </div>
                  <div className="ui-gov-card">
                    <div className="ui-gov-card-h">Cost Today</div>
                    <div className="ui-gov-score">$142</div>
                    <div className="ui-gov-sub">Under budget</div>
                  </div>
                </div>
              </div>
              <div className="ui-panel">
                <div className="ui-panel-h">Live Alerts</div>
                <div className="ui-panel-row"><span className="ui-badge-r">BLOCKED</span><span>PII detected</span></div>
                <div className="ui-panel-row"><span className="ui-badge-w">PENDING</span><span>VP approval</span></div>
                <div className="ui-panel-row"><span className="ui-badge-g">PASSED</span><span>Cost check</span></div>
                <div className="ui-panel-row"><span className="ui-badge-g">PASSED</span><span>Scope check</span></div>
                <div className="ui-panel-row"><span className="ui-badge-w">PENDING</span><span>EU AI Act</span></div>
              </div>
            </div>
          </div>
        </R>
      </section>

      {/* The honest landscape */}
      <section className="gap-s">
        <R><h2 className="sec-h">The real competitive landscape</h2></R>
        <R d={40}><p className="gap-sub">Enterprise governance platforms were built for data science teams managing ML models in production.<br className="hide-m"/> Nobody built accountability infrastructure for the teams running AI agents on Zapier, Make, and n8n.</p></R>
        <div className="gap-grid">
          {[
            { t: 'Zenity', d: 'Agent security for Microsoft Copilot, Salesforce, AWS Bedrock. Gartner Cool Vendor.', who: '$60M raised · Fortune 500 only', gap: "Doesn't cover Zapier/Make/n8n" },
            { t: 'Credo AI', d: 'Policy docs, regulatory mapping, audit artifacts. Forrester Leader.', who: '$41M raised · $30-200K/yr', gap: "Documentation, not runtime enforcement" },
            { t: 'WitnessAI', d: 'Network-level AI visibility and monitoring. Monitors MCP servers.', who: '$58M raised · Enterprise only', gap: "No no-code platform integration" },
            { t: 'MS Toolkit', d: 'Open-source runtime security. Sub-ms enforcement. OWASP coverage.', who: 'Free · Released Apr 2, 2026', gap: "Infrastructure, not product. No UI." },
          ].map((g,i)=>(
            <R key={g.t} d={i*50}>
              <div className="gap-card">
                <h3 className="gap-card-t">{g.t}</h3>
                <p className="gap-card-d">{g.d}</p>
                <p className="gap-card-who">{g.who}</p>
                <div className="gap-card-gap"><X size={12} aria-hidden="true"/> {g.gap}</div>
              </div>
            </R>
          ))}
        </div>
        <R d={200}>
          <div className="gap-stryda">
            <ShieldCheck size={20} aria-hidden="true"/>
            <div>
              <div className="gap-stryda-t">Stryda: governance for the rest of us</div>
              <div className="gap-stryda-d">The first AI accountability platform purpose-built for no-code automation stacks. Runtime authorization, tamper-evident audit trails, and compliance — accessible to teams of any size.</div>
            </div>
          </div>
        </R>
      </section>

      {/* Pillars */}
      <section className="p-s">
        {[
          { Icon: Pause, t: 'Mid-execution approval gates', b: 'Pause any AI workflow mid-run for human review. Slack, email, or in-app approval. A capability most governance tools lack.' },
          { Icon: Power, t: 'Kill switches', b: 'Stop rogue agents in real-time. Instant termination with full audit trail of what happened.' },
          { Icon: DollarSign, t: 'Cost governance', b: 'Per-run, per-agent, and per-team budgets. Prevent AI from spending more than employees.' },
          { Icon: ScrollText, t: 'Policy engine', b: 'Define rules that auto-enforce: "no AI spend over $X", "customer-facing AI needs VP approval".' },
          { Icon: ShieldCheck, t: 'Compliance frameworks', b: 'Pre-built templates for EU AI Act, NIST AI RMF, ISO 42001. Audit-ready reports.' },
          { Icon: Eye, t: 'Runtime monitoring', b: 'See what every AI agent is doing right now. PII detection, content filtering, guardrails.' },
        ].map((p,i)=>(
          <R key={p.t} d={i*50}>
            <div className="p-card">
              <div className="p-icon"><p.Icon size={18} aria-hidden="true"/></div>
              <h3 className="p-t">{p.t}</h3>
              <p className="p-b">{p.b}</p>
            </div>
          </R>
        ))}
      </section>

      {/* How it works */}
      <section className="hw-s">
        <R><h2 className="sec-h">How it works</h2></R>
        <div className="hw-row">
          {[
            { n: '1', t: 'Define', d: 'Set governance policies, approval chains, cost limits, and compliance requirements.' },
            { n: '2', t: 'Connect', d: 'Register AI systems. Connect agents, workflows, and LLM providers to your governance layer.' },
            { n: '3', t: 'Enforce', d: 'Policies auto-enforce at runtime. Approvals pause execution. Violations are blocked instantly.' },
            { n: '4', t: 'Report', d: 'Audit trails, compliance dashboards, cost reports. Always ready for regulators.' },
          ].map((s,i)=>(
            <R key={s.n} d={i*50}>
              <div className="hw-step">
                <div className="hw-n">{s.n}</div>
                <h3 className="hw-t">{s.t}</h3>
                <p className="hw-d">{s.d}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* Regulations */}
      <section className="m-s">
        <R>
          <div className="m-strip">
            {['EU AI Act', 'NIST AI RMF', 'ISO 42001', 'Colorado SB24-205', 'NYC LL 144', 'GDPR', 'SOC 2'].map(m=>(
              <span key={m} className="m-tag">{m}</span>
            ))}
          </div>
          <p className="m-sub">Pre-built compliance tracking templates. Map policies to regulatory requirements.</p>
        </R>
      </section>

      {/* Features */}
      <section className="f-s">
        <R><h2 className="sec-h">Complete governance toolkit</h2></R>
        <div className="f-grid">
          {[
            { icon: ScrollText, t: 'Policy Engine', d: 'Define, version, and auto-enforce governance rules.' },
            { icon: Layers, t: 'AI System Registry', d: 'Catalog every AI system. Classify risk. Assign owners.' },
            { icon: AlertTriangle, t: 'Risk Assessment', d: 'Score AI systems on bias, privacy, operational risk.' },
            { icon: Shield, t: 'Approval Workflows', d: 'Multi-level approvals with role-based routing.' },
            { icon: FileSearch, t: 'Audit Trail', d: 'Tamper-evident logs of every AI decision and action.' },
            { icon: Scale, t: 'Compliance Reports', d: 'One-click audit reports for any regulatory framework.' },
          ].map((f,i)=>(
            <R key={f.t} d={i*30}>
              <div className="f-item">
                <f.icon size={15} className="f-icon" aria-hidden="true"/>
                <div><div className="f-t">{f.t}</div><div className="f-d">{f.d}</div></div>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* Who we're for */}
      <section className="gap-s" style={{paddingTop:'2rem'}}>
        <R><h2 className="sec-h">Built for teams like yours</h2></R>
        <R d={40}><p className="gap-sub">If you run AI automations on no-code platforms and need governance without a $150K budget or a data science team.</p></R>
        <div className="gap-grid">
          {[
            { t: 'Ops teams on Zapier', d: 'You have 50+ Zaps running AI steps. You need to know what they cost, what data they touch, and whether they comply.', who: '', gap: '' },
            { t: 'SMBs facing regulation', d: 'The Colorado AI Act (Jun 30) and EU AI Act (Aug 2) apply to you. You need authorization scopes, audit trails, and compliance reporting — without hiring a governance team.', who: '', gap: '' },
            { t: 'IT generalists', d: 'You manage the AI stack but you are not a data scientist. You need governance that works without writing code.', who: '', gap: '' },
          ].map((g,i)=>(
            <R key={g.t} d={i*50}>
              <div className="gap-card">
                <h3 className="gap-card-t">{g.t}</h3>
                <p className="gap-card-d">{g.d}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* Honest comparison */}
      <section className="c-s">
        <R><h2 className="sec-h">Honest comparison</h2></R>
        <R><p className="gap-sub" style={{marginBottom:'1.5rem'}}>We are not pretending competitors do not exist. Here is what everyone does well — and what only we do.</p></R>
        <R d={60}>
          <div className="c-wrap">
            <table className="c-tbl" role="table" aria-label="Honest feature comparison">
              <thead><tr>
                <th scope="col" className="c-th" style={{width:'28%'}}>Capability</th>
                <th scope="col" className="c-th c-thc" style={{width:'12%'}}>Zenity</th>
                <th scope="col" className="c-th c-thc" style={{width:'12%'}}>Credo AI</th>
                <th scope="col" className="c-th c-thc" style={{width:'12%'}}>WitnessAI</th>
                <th scope="col" className="c-th c-thc" style={{width:'12%'}}>MS Toolkit</th>
                <th scope="col" className="c-th c-thc c-ths" style={{width:'12%'}}>Stryda</th>
              </tr></thead>
              <tbody>
                {([
                  ['Runtime policy enforcement', true, false, false, true, true],
                  ['Enterprise platform coverage', true, false, true, true, false],
                  ['No-code stack support', false, false, false, false, true],
                  ['Mid-execution approvals', false, false, false, false, true],
                  ['Per-run cost controls', false, false, false, false, true],
                  ['Kill switches', true, false, false, true, true],
                  ['Compliance frameworks', false, true, false, false, true],
                  ['Bias/fairness auditing', false, true, false, false, false],
                  ['Shadow AI discovery', true, false, true, false, true],
                  ['AI system registry', true, false, true, false, true],
                  ['No data science team needed', false, false, false, false, true],
                  ['Starts under $600/year', false, false, false, true, true],
                  ['Self-serve (PLG)', false, false, false, true, true],
                ] as [string, boolean, boolean, boolean, boolean, boolean][]).map(([f, ze, cr, wi, ms, st])=>(
                  <tr key={f} className="c-tr">
                    <th scope="row" className="c-td">{f}</th>
                    <td className="c-td c-tdc">{ze ? <><Check size={14} className="c-ck-m" aria-hidden="true"/><span className="sr-only">Yes</span></> : <><X size={14} className="c-x" aria-hidden="true"/><span className="sr-only">No</span></>}</td>
                    <td className="c-td c-tdc">{cr ? <><Check size={14} className="c-ck-m" aria-hidden="true"/><span className="sr-only">Yes</span></> : <><X size={14} className="c-x" aria-hidden="true"/><span className="sr-only">No</span></>}</td>
                    <td className="c-td c-tdc">{wi ? <><Check size={14} className="c-ck-m" aria-hidden="true"/><span className="sr-only">Yes</span></> : <><X size={14} className="c-x" aria-hidden="true"/><span className="sr-only">No</span></>}</td>
                    <td className="c-td c-tdc">{ms ? <><Check size={14} className="c-ck-m" aria-hidden="true"/><span className="sr-only">Yes</span></> : <><X size={14} className="c-x" aria-hidden="true"/><span className="sr-only">No</span></>}</td>
                    <td className="c-td c-tdc c-tds"><>{st ? <Check size={14} className="c-ck" aria-hidden="true"/> : <X size={14} className="c-x" aria-hidden="true"/>}<span className="sr-only">{st ? 'Yes' : 'No'}</span></>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </R>
      </section>

      {/* CTA */}
      <section className="cta">
        <R>
          <h2 className="sec-h">Colorado AI Act enforces June 30.<br/>EU AI Act enforces August 2.<br/>Start for free today.</h2>
          <div className="h-c" style={{marginTop:'1.5rem'}}>
            <button onClick={() => guestLogin()} disabled={loading} className="btn-p btn-glow" aria-label={loading ? 'Loading demo' : 'Start governing your AI'}>{loading ? 'Loading...' : 'Start Governing'} <ArrowRight size={14} aria-hidden="true"/></button>
          </div>
        </R>
      </section>

      <Footer/>
    </div>
  );
}

const CSS = `
.lp{
  --lp-bg:#FAFAF8;
  --lp-card-bg:#FFFFFF;
  --lp-heading:#0C0B09;
  --lp-text:#4A4840;
  --lp-subtle:#8C8A84;
  --lp-border:#DDDBD2;
  --lp-btn-primary-bg:#0C0B09;
  --lp-btn-primary-text:#FAFAF8;
  background:var(--lp-bg);color:var(--lp-text);font-family:'DM Sans',system-ui,sans-serif;
  line-height:1.55}

/* Hero */
.h{max-width:720px;margin:0 auto;padding:7rem 1.25rem 2.5rem;text-align:center}
@media(min-width:640px){.h{padding:9rem 2rem 3rem}}
.h-tag{font-size:12px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-subtle);font-weight:500;margin-bottom:1.4rem}
.h-t{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.85rem,5vw,3.4rem);font-weight:400;line-height:1.15;letter-spacing:-0.03em;color:var(--lp-heading);margin-bottom:1.2rem}
.h-g{font-style:italic;background:linear-gradient(135deg,#3b82f6,#06b6d4 60%,#7c3aed);-webkit-background-clip:text;-webkit-text-fill-color:transparent;background-clip:text}
.h-s{font-size:14px;line-height:1.65;color:var(--lp-subtle);max-width:520px;margin:0 auto 2rem}
@media(min-width:640px){.h-s{font-size:15px}}
.hide-m{display:inline}@media(max-width:500px){.hide-m{display:none}}
.h-c{display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap}
.h-err{color:#f87171;font-size:13px;margin-top:1rem}

/* Hero stats */
.h-stats{display:flex;align-items:center;justify-content:center;gap:14px;margin-bottom:2.5rem;flex-wrap:wrap}
@media(min-width:640px){.h-stats{gap:24px}}
.h-stat{text-align:center}
.h-stat-n{display:block;font-size:22px;font-weight:700;color:var(--lp-heading);font-family:'Instrument Serif',Georgia,serif}
@media(min-width:640px){.h-stat-n{font-size:26px}}
.h-stat-l{font-size:10px;color:var(--lp-subtle);text-transform:uppercase;letter-spacing:0.06em;margin-top:2px}
@media(min-width:640px){.h-stat-l{font-size:11px}}
.h-stat-div{width:1px;height:32px;background:var(--lp-border)}
@media(max-width:500px){.h-stat-div{display:none}}

/* Buttons */
.btn-p{display:inline-flex;align-items:center;gap:7px;background:var(--lp-btn-primary-bg);color:var(--lp-btn-primary-text);font-weight:500;font-size:14px;padding:11px 24px;border-radius:8px;border:none;cursor:pointer;font-family:inherit;transition:all 0.2s;box-shadow:0 1px 2px rgba(0,0,0,0.06)}
.btn-p:hover{opacity:0.92;transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,0.1)}
.btn-p:disabled{opacity:0.5;cursor:not-allowed}
.btn-glow{box-shadow:0 0 24px rgba(59,130,246,0.12)}
.btn-g{font-size:14px;color:var(--lp-text);text-decoration:none;padding:11px 20px;border-radius:8px;border:1px solid var(--lp-border);transition:all 0.2s}
.btn-g:hover{border-color:var(--lp-heading);color:var(--lp-heading);background:var(--lp-card-bg)}

/* Product UI */
.ui-s{max-width:1080px;margin:0 auto;padding:0 1.25rem 3rem}
@media(min-width:640px){.ui-s{padding:0 2rem 4rem}}
.ui-frame{border:1px solid var(--lp-border);border-radius:10px;overflow:hidden;background:var(--lp-card-bg);box-shadow:0 2px 20px rgba(0,0,0,0.04)}
@media(min-width:640px){.ui-frame{border-radius:12px}}
.ui-bar{display:flex;align-items:center;gap:10px;padding:8px 12px;border-bottom:1px solid var(--lp-border);background:var(--lp-bg)}
.ui-dots{display:flex;gap:4px}.ui-dots i{width:8px;height:8px;border-radius:50%;background:var(--lp-border);display:block}
.ui-url{font-size:10px;color:var(--lp-subtle);font-family:monospace;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ui-body{display:flex;min-height:220px}
@media(min-width:640px){.ui-body{min-height:260px}}

.ui-sidebar{width:140px;border-right:1px solid var(--lp-border);padding:12px 10px;flex-shrink:0}
.ui-sb-h{font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:var(--lp-subtle);margin-bottom:8px}
.ui-sb-item{font-size:11px;color:var(--lp-text);padding:5px 8px;border-radius:5px;margin-bottom:2px;cursor:default;transition:background 0.15s}
.ui-sb-item:hover{background:var(--lp-border)}

.ui-canvas{flex:1;padding:12px;display:flex;align-items:center;justify-content:center}
@media(min-width:640px){.ui-canvas{padding:20px}}
.ui-gov-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;width:100%}
@media(min-width:640px){.ui-gov-grid{gap:10px}}
.ui-gov-card{background:var(--lp-bg);border:1px solid var(--lp-border);border-radius:8px;padding:10px}
@media(min-width:640px){.ui-gov-card{padding:14px}}
.ui-gov-card-h{font-size:8px;text-transform:uppercase;letter-spacing:0.08em;color:var(--lp-subtle);font-weight:600;margin-bottom:4px}
@media(min-width:640px){.ui-gov-card-h{font-size:9px;margin-bottom:6px}}
.ui-gov-score{font-size:22px;font-weight:700;color:var(--lp-heading);line-height:1}
@media(min-width:640px){.ui-gov-score{font-size:28px}}
.ui-gov-pct{font-size:14px;font-weight:400;color:var(--lp-subtle)}
@media(min-width:640px){.ui-gov-pct{font-size:16px}}
.ui-gov-sub{font-size:9px;color:var(--lp-subtle);margin-top:4px}
@media(min-width:640px){.ui-gov-sub{font-size:10px}}
.ui-gov-bar{height:4px;background:var(--lp-border);border-radius:2px;margin-top:8px;overflow:hidden}
.ui-gov-bar-fill{height:100%;background:linear-gradient(90deg,#3b82f6,#06b6d4);border-radius:2px}

.ui-panel{width:170px;border-left:1px solid var(--lp-border);padding:12px 10px;flex-shrink:0}
.ui-panel-h{font-size:10px;font-weight:600;color:var(--lp-heading);margin-bottom:10px;font-family:monospace}
.ui-panel-row{display:flex;align-items:center;gap:6px;font-size:10px;padding:5px 0;border-bottom:1px solid var(--lp-border)}
.ui-panel-row:last-child{border-bottom:none}
.ui-badge-w{background:rgba(245,158,11,0.1);color:#d97706;padding:1px 6px;border-radius:4px;font-size:8px;font-weight:600;font-family:inherit;flex-shrink:0}
.ui-badge-r{background:rgba(239,68,68,0.1);color:#dc2626;padding:1px 6px;border-radius:4px;font-size:8px;font-weight:600;font-family:inherit;flex-shrink:0}
.ui-badge-g{background:rgba(34,197,94,0.1);color:#16a34a;padding:1px 6px;border-radius:4px;font-size:8px;font-weight:600;font-family:inherit;flex-shrink:0}

@media(max-width:700px){
  .ui-sidebar,.ui-panel{display:none}
  .ui-gov-grid{grid-template-columns:1fr 1fr}
}

/* Gap / Competitive landscape section */
.gap-s{max-width:1080px;margin:0 auto;padding:3rem 1.25rem 1.5rem}
@media(min-width:640px){.gap-s{padding:4rem 2rem 2rem}}
.gap-sub{font-size:13px;line-height:1.65;color:var(--lp-subtle);text-align:center;margin-bottom:2rem;max-width:480px;margin-left:auto;margin-right:auto}
@media(min-width:640px){.gap-sub{font-size:14px}}
.gap-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;background:none}
@media(min-width:800px){.gap-grid{grid-template-columns:repeat(4,1fr)}}
.gap-grid>div{display:flex}
.gap-card{background:var(--lp-card-bg);padding:1.5rem 1.25rem;border-radius:10px;border:1px solid var(--lp-border);display:flex;flex-direction:column;width:100%}
@media(min-width:640px){.gap-card{padding:1.75rem 1.5rem}}
.gap-card-t{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:4px}
.gap-card-d{font-size:12px;color:var(--lp-text);margin-bottom:8px;line-height:1.5}
.gap-card-who{font-size:11px;color:var(--lp-subtle);margin-bottom:10px;font-style:italic}
.gap-card-gap{font-size:12px;color:#dc2626;display:flex;align-items:center;gap:5px;font-weight:500;margin-top:auto;padding-top:4px}
.gap-stryda{display:flex;align-items:flex-start;gap:14px;background:rgba(59,130,246,0.05);border:1px solid rgba(59,130,246,0.15);border-radius:10px;padding:1.25rem 1.5rem;margin-top:2rem;max-width:700px;margin-left:auto;margin-right:auto;color:var(--lp-heading)}
.gap-stryda-t{font-size:14px;font-weight:600;margin-bottom:3px}
.gap-stryda-d{font-size:12px;color:var(--lp-text);line-height:1.55}
@media(max-width:700px){.gap-grid{grid-template-columns:1fr}}

/* Pillars */
.p-s{max-width:1080px;margin:0 auto;padding:1rem 1.25rem 3rem;display:grid;grid-template-columns:repeat(3,1fr);gap:12px;background:none}
@media(min-width:640px){.p-s{padding:1.5rem 2rem 4rem}}
.p-s>div{display:flex}
.p-card{background:var(--lp-card-bg);padding:1.75rem 1.5rem;transition:all 0.15s;border-radius:10px;border:1px solid var(--lp-border);display:flex;flex-direction:column;width:100%}
@media(min-width:640px){.p-card{padding:2rem 1.75rem}}
.p-card:hover{border-color:var(--lp-subtle);box-shadow:0 2px 8px rgba(0,0,0,0.04)}
.p-icon{width:38px;height:38px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:rgba(59,130,246,0.07);color:var(--lp-heading);margin-bottom:14px}
.p-t{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:4px}
.p-b{font-size:12px;color:var(--lp-text);line-height:1.55;flex:1}
@media(max-width:700px){.p-s{grid-template-columns:1fr}}

/* How it works */
.hw-s{max-width:1080px;margin:0 auto;padding:3rem 1.25rem}
@media(min-width:640px){.hw-s{padding:4.5rem 2rem}}
.hw-row{display:grid;grid-template-columns:repeat(4,1fr);gap:12px;background:none;margin-top:2rem}
.hw-row>div{display:flex}
.hw-step{background:var(--lp-card-bg);padding:1.5rem 1.25rem;text-align:center;border-radius:10px;border:1px solid var(--lp-border);display:flex;flex-direction:column;align-items:center;width:100%}
@media(min-width:640px){.hw-step{padding:2rem 1.5rem}}
.hw-n{width:32px;height:32px;border-radius:50%;background:rgba(59,130,246,0.08);color:var(--lp-heading);display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:700;margin:0 auto 12px}
.hw-t{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:4px}
.hw-d{font-size:12px;color:var(--lp-text);line-height:1.5}
@media(max-width:700px){.hw-row{grid-template-columns:1fr 1fr}}
@media(max-width:500px){.hw-row{grid-template-columns:1fr}}

/* Regulations strip */
.m-s{max-width:1080px;margin:0 auto;padding:2.5rem 1.25rem;text-align:center}
@media(min-width:640px){.m-s{padding:3.5rem 2rem}}
.m-strip{display:flex;flex-wrap:wrap;gap:8px;justify-content:center;margin-bottom:10px}
.m-tag{font-size:12px;padding:5px 12px;border-radius:6px;border:1px solid var(--lp-border);color:var(--lp-text);background:var(--lp-card-bg);font-weight:500}
.m-sub{font-size:11px;color:var(--lp-subtle);line-height:1.5}

/* Features */
.f-s{max-width:1080px;margin:0 auto;padding:3rem 1.25rem}
@media(min-width:640px){.f-s{padding:4.5rem 2rem}}
.sec-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.35rem,2.5vw,1.75rem);font-weight:400;line-height:1.25;letter-spacing:-0.015em;color:var(--lp-heading);text-align:center;margin-bottom:1rem}
.f-grid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px}
.f-grid>div{display:flex}
.f-item{display:flex;align-items:flex-start;gap:12px;padding:16px 18px;border:1px solid var(--lp-border);border-radius:10px;transition:all 0.15s;background:var(--lp-card-bg);width:100%}
.f-item:hover{border-color:var(--lp-subtle);box-shadow:0 2px 8px rgba(0,0,0,0.04)}
.f-icon{color:var(--lp-subtle);margin-top:2px;flex-shrink:0}
.f-t{font-size:13px;font-weight:600;color:var(--lp-heading);margin-bottom:2px}
.f-d{font-size:12px;color:var(--lp-text);line-height:1.5}
@media(max-width:768px){.f-grid{grid-template-columns:1fr 1fr}}
@media(max-width:500px){.f-grid{grid-template-columns:1fr}}

/* Compare */
.c-s{max-width:1080px;margin:0 auto;padding:3rem 1.25rem}
@media(min-width:640px){.c-s{padding:4.5rem 2rem}}
.c-wrap{border:1px solid var(--lp-border);border-radius:10px;overflow-x:auto;-webkit-overflow-scrolling:touch;background:var(--lp-card-bg);margin-top:1.5rem}
.c-tbl{width:100%;border-collapse:collapse;font-size:14px;min-width:600px}
.c-th{padding:12px 16px;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.08em;color:var(--lp-subtle);border-bottom:1px solid var(--lp-border);text-align:left}
.c-thc{text-align:center}
.c-ths{color:var(--lp-heading);background:rgba(59,130,246,0.04)}
.c-tr{transition:background 0.1s}.c-tr:hover{background:rgba(59,130,246,0.02)}
.c-td{padding:11px 16px;border-bottom:1px solid var(--lp-border);color:var(--lp-heading);font-size:13px}
.c-tdc{text-align:center}
.c-tds{background:rgba(59,130,246,0.03)}
.c-tr:last-child .c-td{border-bottom:none}
.c-x{color:var(--lp-subtle);opacity:0.25}
.c-ck{color:#3b82f6}
.c-ck-m{color:var(--lp-subtle);opacity:0.5}

/* CTA */
.cta{padding:4rem 1.25rem;text-align:center;border-top:1px solid var(--lp-border)}
@media(min-width:640px){.cta{padding:5rem 2rem}}
`;
