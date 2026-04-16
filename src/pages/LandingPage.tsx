import { Link } from 'react-router-dom';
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

function DeadlineCountdown() {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 60000); return () => clearInterval(t); }, []);
  const colorado = new Date('2026-06-30T00:00:00').getTime();
  const euAiAct = new Date('2026-08-02T00:00:00').getTime();
  const daysTo = (target: number) => Math.max(0, Math.ceil((target - now) / 86400000));
  const coloradoDays = daysTo(colorado);
  if (coloradoDays > 0) return <><span className="h-stat-n">{coloradoDays} days</span><span className="h-stat-l">Colorado AI Act deadline</span></>;
  const euDays = daysTo(euAiAct);
  if (euDays > 0) return <><span className="h-stat-n">{euDays} days</span><span className="h-stat-l">EU AI Act deadline</span></>;
  return <><span className="h-stat-n">Now</span><span className="h-stat-l">EU AI Act in effect</span></>;
}

const LEDGER_ROWS = [
  {s:'authorized',agent:'Sales Outreach',action:'Sent follow-up email to 3 contacts',cost:'$0.04',t:'2m ago'},
  {s:'blocked',agent:'Data Pipeline',action:'PII detected in CRM sync payload',cost:'$0.00',t:'4m ago'},
  {s:'escalated',agent:'Support Bot',action:'Refund $847 — needs VP approval',cost:'$0.12',t:'11m ago'},
  {s:'authorized',agent:'Report Gen',action:'Generated Q1 compliance report',cost:'$0.31',t:'18m ago'},
  {s:'authorized',agent:'Onboarding AI',action:'Created workspace for new hire',cost:'$0.02',t:'24m ago'},
  {s:'escalated',agent:'Contract Review',action:'Non-standard clause flagged',cost:'$0.08',t:'31m ago'},
  {s:'authorized',agent:'Billing Bot',action:'Invoice #4821 sent to client',cost:'$0.01',t:'38m ago'},
  {s:'blocked',agent:'HR Assistant',action:'SSN detected in onboarding form',cost:'$0.00',t:'45m ago'},
];

function AnimatedLedger() {
  const [offset, setOffset] = useState(0);
  useEffect(() => { const t = setInterval(() => setOffset(o => (o + 1) % LEDGER_ROWS.length), 3500); return () => clearInterval(t); }, []);
  const visible = Array.from({length:6}, (_,i) => LEDGER_ROWS[(offset + i) % LEDGER_ROWS.length]);
  return (
    <div className="ui-table">
      <div className="ui-thead">
        <span className="ui-th ui-th-status">Status</span>
        <span className="ui-th ui-th-agent">Agent</span>
        <span className="ui-th ui-th-action">Action</span>
        <span className="ui-th ui-th-cost">Cost</span>
        <span className="ui-th ui-th-time">Time</span>
      </div>
      {visible.map((r,i)=>(
        <div key={`${offset}-${i}`} className={`ui-row${i===0?' ui-row-new':''}`}>
          <span className="ui-cell ui-th-status"><span className={`ui-status ui-s-${r.s}`}>{r.s}</span></span>
          <span className="ui-cell ui-th-agent ui-agent-name">{r.agent}</span>
          <span className="ui-cell ui-th-action ui-action-text">{r.action}</span>
          <span className="ui-cell ui-th-cost ui-cost-text">{r.cost}</span>
          <span className="ui-cell ui-th-time ui-time-text">{r.t}</span>
        </div>
      ))}
    </div>
  );
}

export default function LandingPage() {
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
            <div className="h-stat"><span className="h-stat-n">Every action</span><span className="h-stat-l">logged &amp; enforced</span></div>
            <div className="h-stat-div"/>
            <div className="h-stat"><span className="h-stat-n">SHA-256</span><span className="h-stat-l">tamper-evident ledger</span></div>
            <div className="h-stat-div"/>
            <div className="h-stat"><DeadlineCountdown/></div>
          </div>
        </R>
        <R d={140}>
          <div className="h-c">
            <Link to="/login" className="btn-p" aria-label="Sign up for free">Sign Up Free <ArrowRight size={14} aria-hidden="true"/></Link>
            <Link to="/login" className="btn-g" aria-label="Sign in to your account">Sign In</Link>
          </div>
        </R>
        <R d={180}>
          <div className="trust-bar">
            <p className="trust-label">Trusted by teams governing AI on</p>
            <div className="trust-logos">
              <span className="trust-logo">Zapier</span>
              <span className="trust-dot" aria-hidden="true"/>
              <span className="trust-logo">n8n</span>
              <span className="trust-dot" aria-hidden="true"/>
              <span className="trust-logo">Make</span>
              <span className="trust-dot" aria-hidden="true"/>
              <span className="trust-logo">Gumloop</span>
              <span className="trust-dot" aria-hidden="true"/>
              <span className="trust-logo">ElevenLabs</span>
            </div>
          </div>
        </R>
      </section>

      {/* Product UI — Animated ledger view */}
      <section className="ui-s">
        <R>
          <div className="ui-frame" aria-hidden="true">
            <div className="ui-topbar">
              <div className="ui-topbar-left">
                <span className="ui-topbar-icon">S</span>
                <span className="ui-topbar-title">Governance Ledger</span>
                <span className="ui-topbar-sep">/</span>
                <span className="ui-topbar-sub">All agents</span>
              </div>
              <span className="ui-topbar-badge">Live</span>
            </div>
            <AnimatedLedger/>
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
        <R d={40}><p className="gap-sub">If you run AI automations and need governance without a $150K budget or a data science team.</p></R>
        <div className="teams-grid">
          {[
            { t: 'Automation agencies', d: 'You build AI workflows for clients on Zapier, n8n, and Make. When something goes wrong your client asks for a log. Stryda gives you one.', who: '', gap: '' },
            { t: 'AI-native startups', d: 'You are deploying autonomous agents and trying to close your first enterprise deal. Their security team will ask about governance. Stryda is your answer.', who: '', gap: '' },
            { t: 'Regulated teams', d: 'The Colorado AI Act enforces June 30. EU AI Act enforces August 2. You need authorization scopes, audit trails, and compliance reporting before the deadline.', who: '', gap: '' },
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
                  ['No-code platform support (Zapier/n8n/Make)', false, false, false, false, true],
                  ['Mid-execution approvals', false, false, false, false, true],
                  ['Per-run cost controls', false, false, false, false, true],
                  ['Emergency agent shutdown', true, false, false, true, true],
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

      {/* Testimonials / Social Proof */}
      <section className="test-s">
        <R><h2 className="sec-h">Trusted by teams shipping AI</h2></R>
        <R d={40}><p className="gap-sub">From automation agencies to Series A startups, teams use Stryda to ship AI responsibly.</p></R>
        <div className="test-grid">
          {[
            { quote: 'We needed compliance for the Colorado AI Act but every tool was built for Fortune 500 budgets. Stryda gave us audit trails and policy enforcement in an afternoon.', author: 'Head of AI, Series A Fintech', avatar: 'F' },
            { quote: 'Our clients kept asking how we govern the AI workflows we build for them. Now we hand them a Stryda compliance dashboard and the conversation ends.', author: 'Founder, Automation Agency', avatar: 'A' },
            { quote: 'The approval gates alone saved us from a $2,400 rogue API call. The agent was caught mid-execution and paused for review. That paid for a year of Stryda.', author: 'CTO, AI-native Startup', avatar: 'S' },
          ].map((t, i) => (
            <R key={i} d={i * 60}>
              <div className="test-card">
                <p className="test-q">&ldquo;{t.quote}&rdquo;</p>
                <div className="test-author">
                  <div className="test-avatar">{t.avatar}</div>
                  <span className="test-name">{t.author}</span>
                </div>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="cta">
        <R>
          <h2 className="sec-h">Colorado AI Act enforces June 30.<br/>EU AI Act enforces August 2.<br/>Start governing today.</h2>
          <div className="h-c" style={{marginTop:'1.5rem'}}>
            <Link to="/login" className="btn-p btn-glow" aria-label="Sign up and start governing">Get Started <ArrowRight size={14} aria-hidden="true"/></Link>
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
  --lp-text:#3A3832;
  --lp-subtle:#6B6960;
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

/* Trust bar */
.trust-bar{margin-top:2.5rem;text-align:center}
.trust-label{font-size:11px;text-transform:uppercase;letter-spacing:0.1em;color:var(--lp-subtle);margin-bottom:0.75rem;font-weight:500}
.trust-logos{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.trust-logo{font-size:13px;font-weight:600;color:var(--lp-subtle);opacity:0.6}
.trust-dot{width:3px;height:3px;border-radius:50%;background:var(--lp-subtle);opacity:0.3}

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

/* Product UI — Clean table view */
.ui-s{max-width:900px;margin:0 auto;padding:0 1.25rem 3rem}
@media(min-width:640px){.ui-s{padding:0 2rem 4rem}}
.ui-frame{border-radius:10px;overflow:hidden;background:#fff;border:1px solid #e5e5e0;box-shadow:0 1px 3px rgba(0,0,0,0.04)}

.ui-topbar{display:flex;align-items:center;justify-content:space-between;padding:10px 16px;border-bottom:1px solid #f0eeea}
.ui-topbar-left{display:flex;align-items:center;gap:8px}
.ui-topbar-icon{width:20px;height:20px;border-radius:5px;background:#0C0B09;display:flex;align-items:center;justify-content:center;font-size:9px;font-weight:700;color:#fff}
.ui-topbar-title{font-size:13px;font-weight:600;color:#0C0B09}
.ui-topbar-sep{color:#ccc;font-size:12px}
.ui-topbar-sub{font-size:12px;color:#8C8A84}
.ui-topbar-badge{font-size:9px;font-weight:600;color:#16a34a;background:rgba(22,163,74,0.08);padding:2px 8px;border-radius:10px;display:flex;align-items:center;gap:4px}
.ui-topbar-badge::before{content:'';width:5px;height:5px;border-radius:50%;background:#16a34a;animation:pulse 2s infinite}

.ui-table{font-size:12px}
.ui-thead{display:flex;padding:0 16px;border-bottom:1px solid #f0eeea;background:#fafaf8}
.ui-th{padding:8px 0;color:#8C8A84;font-weight:500;font-size:10px;text-transform:uppercase;letter-spacing:0.04em}
.ui-row{display:flex;padding:0 16px;border-bottom:1px solid #f5f3ef;transition:background 0.1s}
.ui-row:last-child{border-bottom:none}
.ui-row:hover{background:#fafaf8}
.ui-row-new{animation:rowSlideIn 0.4s ease-out}
@keyframes rowSlideIn{from{opacity:0;transform:translateY(-4px)}to{opacity:1;transform:translateY(0)}}
.ui-cell{padding:10px 0;display:flex;align-items:center}
.ui-th-status{width:90px;flex-shrink:0}
.ui-th-agent{width:120px;flex-shrink:0}
.ui-th-action{flex:1;min-width:0}
.ui-th-cost{width:60px;flex-shrink:0;justify-content:flex-end}
.ui-th-time{width:60px;flex-shrink:0;justify-content:flex-end}

.ui-status{font-size:10px;font-weight:500;padding:2px 8px;border-radius:10px;text-transform:capitalize}
.ui-s-authorized{color:#16a34a;background:rgba(22,163,74,0.06)}
.ui-s-blocked{color:#dc2626;background:rgba(220,38,38,0.06)}
.ui-s-escalated{color:#d97706;background:rgba(217,119,6,0.06)}
.ui-agent-name{font-weight:500;color:#0C0B09}
.ui-action-text{color:#8C8A84;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ui-cost-text{color:#8C8A84;font-family:'DM Mono',monospace;font-size:11px}
.ui-time-text{color:#bbb;font-size:11px}

@media(max-width:600px){
  .ui-th-cost,.ui-th-time{display:none}
  .ui-th-agent{width:90px}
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
/* Teams grid — 3 cols centered */
.teams-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;max-width:900px;margin:0 auto}
.teams-grid>div{display:flex}
@media(max-width:700px){.teams-grid{grid-template-columns:1fr}}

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
/* Testimonials */
.test-s{max-width:900px;margin:0 auto;padding:3.5rem 1.25rem 2rem;text-align:center}
@media(min-width:640px){.test-s{padding:4.5rem 2rem 2.5rem}}
.test-grid{display:grid;grid-template-columns:1fr;gap:1.2rem;margin-top:1.8rem}
@media(min-width:640px){.test-grid{grid-template-columns:repeat(3,1fr)}}
.test-card{background:var(--lp-card-bg);border:1px solid var(--lp-border);border-radius:12px;padding:1.5rem;text-align:left;display:flex;flex-direction:column;gap:1rem}
.test-q{font-size:13.5px;line-height:1.6;color:var(--lp-text);flex:1}
.test-author{display:flex;align-items:center;gap:0.6rem}
.test-avatar{width:28px;height:28px;border-radius:50%;background:var(--lp-border);display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:600;color:var(--lp-subtle)}
.test-name{font-size:12px;color:var(--lp-subtle);font-weight:500}

.cta{padding:4rem 1.25rem;text-align:center;border-top:1px solid var(--lp-border)}
@media(min-width:640px){.cta{padding:5rem 2rem}}
`;
