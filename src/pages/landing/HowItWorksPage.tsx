import { Link } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight, GitBranch, Shield, DollarSign, Eye,
  Headphones, TrendingUp, Filter, FileText, Users, Database,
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

const STEPS = [
  { num: '01', icon: GitBranch, title: 'Open the canvas', desc: 'Drag trigger, AI, decision, and output nodes onto a visual editor. Connect them with edges. Your workflow takes shape in seconds.', detail: 'No code required. Snap-to-grid. Minimap for large workflows.' },
  { num: '02', icon: Shield, title: 'Set approval gates', desc: 'Click any node, toggle "Require Human Approval." Choose who gets notified. The engine pauses, serializes state, and waits.', detail: 'Slack + email notifications. Configurable timeouts.' },
  { num: '03', icon: DollarSign, title: 'Set the budget', desc: 'The cost meter updates live as you add nodes. Set a per-run cap. Exceed it and the agent auto-pauses for human review.', detail: 'Per-run, daily, and monthly budget caps.' },
  { num: '04', icon: Eye, title: 'Deploy and watch', desc: 'Hit deploy. Your agent is live, controlled, and budgeted. Every run, every approval, every cost visible in real time.', detail: 'Live monitoring. Approval dashboard. Cost analytics.' },
];

const USE_CASES = [
  { title: 'Customer support', Icon: Headphones, desc: 'AI triages tickets, drafts responses. Approval gates before sending to customers.' },
  { title: 'Sales ops', Icon: TrendingUp, desc: 'AI qualifies leads, enriches data. Budget caps on outreach spend.' },
  { title: 'Content moderation', Icon: Filter, desc: 'AI reviews UGC. Borderline cases routed to human reviewers.' },
  { title: 'Invoice processing', Icon: FileText, desc: 'AI reads invoices, routes payments. Human approval above threshold.' },
  { title: 'Employee onboarding', Icon: Users, desc: 'AI generates plans. HR reviews before sending to new hires.' },
  { title: 'Data enrichment', Icon: Database, desc: 'AI researches companies. Cost tracking per record, auto-pause on spikes.' },
];

export default function HowItWorksPage() {
  const { guestLogin, loading } = useAuthStore();
  return (
    <div className="lp" role="main">
      <style>{CSS}</style>
      <LandingNav />

      {/* Hero */}
      <section className="hw-hero">
        <R><p className="h-tag">How It Works</p></R>
        <R d={40}><h1 className="sec-h" style={{ marginBottom: '0.5rem' }}>From zero to deployed in 5 minutes</h1></R>
        <R d={80}><p className="hw-sub">Four steps, one canvas, real control.</p></R>
      </section>

      {/* Steps timeline */}
      <section className="hw-steps">
        {STEPS.map((s, i) => (
          <R key={s.num} d={i * 50}>
            <div className="hw-step">
              <div className="hw-num">{s.num}</div>
              <div className="hw-step-body">
                <h3 className="hw-step-t">{s.title}</h3>
                <p className="hw-step-d">{s.desc}</p>
                <p className="hw-step-detail">{s.detail}</p>
              </div>
            </div>
          </R>
        ))}
      </section>

      {/* Use cases */}
      <section className="hw-uc">
        <R><h2 className="sec-h">Built for real work</h2></R>
        <div className="hw-uc-grid">
          {USE_CASES.map((u, i) => (
            <R key={u.title} d={i * 30}>
              <div className="hw-uc-card">
                <u.Icon size={15} className="hw-uc-icon" aria-hidden="true" />
                <div className="hw-uc-t">{u.title}</div>
                <div className="hw-uc-d">{u.desc}</div>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="cta">
        <R>
          <h2 className="sec-h">See it for yourself.</h2>
          <div className="h-c" style={{ marginTop: '1.5rem' }}>
            <button onClick={() => guestLogin()} disabled={loading} className="btn-p" aria-label={loading ? 'Loading demo' : 'Try the live demo'}>{loading ? 'Loading...' : 'Try the live demo'} <ArrowRight size={14} aria-hidden="true" /></button>
          </div>
        </R>
      </section>

      <Footer />
    </div>
  );
}

const CSS = `
.lp{background:var(--lp-bg);color:var(--lp-text);font-family:'DM Sans',system-ui,sans-serif}

.btn-p{display:inline-flex;align-items:center;gap:6px;background:var(--lp-btn-primary-bg);color:var(--lp-btn-primary-text);font-weight:500;font-size:13px;padding:10px 22px;border-radius:8px;border:none;cursor:pointer;font-family:inherit;transition:all 0.2s;box-shadow:0 1px 2px rgba(0,0,0,0.06)}
.btn-p:hover{opacity:0.92;transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,0.1)}
.btn-p:disabled{opacity:0.5;cursor:not-allowed}

.h-tag{font-size:11px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-subtle);font-weight:500;margin-bottom:1.2rem}
.sec-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.4rem,2.5vw,1.8rem);font-weight:400;line-height:1.2;letter-spacing:-0.015em;color:var(--lp-heading);text-align:center;margin-bottom:1.5rem}
.h-c{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.cta{padding:4rem 1.5rem;text-align:center;border-top:1px solid var(--lp-border)}

/* Hero */
.hw-hero{max-width:620px;margin:0 auto;padding:9rem 1.5rem 2.5rem;text-align:center}
.hw-sub{font-size:15px;line-height:1.6;color:var(--lp-text);max-width:420px;margin:0 auto}

/* Steps */
.hw-steps{max-width:520px;margin:0 auto;padding:2rem 1.5rem 3rem}
.hw-step{display:flex;gap:14px;padding:16px 0;border-bottom:1px solid var(--lp-border);position:relative}
.hw-step:last-child{border-bottom:none}
.hw-num{width:28px;height:28px;border-radius:50%;background:rgba(139,92,246,0.08);color:#8b5cf6;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;flex-shrink:0;margin-top:2px;font-family:monospace}
.hw-step-body{flex:1;min-width:0}
.hw-step-t{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:3px}
.hw-step-d{font-size:12px;color:var(--lp-text);line-height:1.55;margin-bottom:4px}
.hw-step-detail{font-size:11px;color:var(--lp-subtle);line-height:1.45}

/* Use cases */
.hw-uc{max-width:680px;margin:0 auto;padding:3rem 1.5rem}
.hw-uc-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--lp-border);border-radius:10px;overflow:hidden}
@media(max-width:600px){.hw-uc-grid{grid-template-columns:1fr 1fr}}
@media(max-width:400px){.hw-uc-grid{grid-template-columns:1fr}}
.hw-uc-card{background:var(--lp-card-bg);padding:14px 12px;transition:background 0.15s}
.hw-uc-card:hover{background:var(--lp-bg)}
.hw-uc-icon{color:var(--lp-subtle);margin-bottom:6px}
.hw-uc-t{font-size:12px;font-weight:600;color:var(--lp-heading);margin-bottom:2px}
.hw-uc-d{font-size:11px;color:var(--lp-text);line-height:1.45}
`;
