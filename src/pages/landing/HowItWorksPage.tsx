import { Link } from 'react-router-dom';
import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight, ScrollText, Shield, Eye, FileText,
  Building2, Stethoscope, Landmark, ShoppingCart, Users, Factory,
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
  { num: '01', icon: ScrollText, title: 'Define your policies', desc: 'Configure governance rules via API: approval requirements, cost caps, data privacy, content safety. Deploy a pre-built pack or write custom policies — the runtime engine enforces what you define.', detail: 'Enforcement actions: allow, log, pause (escalate for approval), block. Policies are versioned; decisions land in the audit ledger.' },
  { num: '02', icon: Shield, title: 'Register your AI systems', desc: 'Catalog every agent or external service in the AI System Registry. Classify risk levels, assign owners, and track customer-facing exposure.', detail: 'Registry is manual today with bulk import; auto-discovery from network traffic is not shipped.' },
  { num: '03', icon: Eye, title: 'Enforce at runtime', desc: 'Every tools/call lands on one pipeline: validate, claim idempotency, evaluate policy, reserve budget, execute, settle, audit. Adapters have no other entrypoint.', detail: 'This is what makes Stryda different — enforcement lives in pipeline.run, not in a side-car.' },
  { num: '04', icon: FileText, title: 'Audit and verify', desc: 'Every decision writes to a per-user SHA-256 hash chain. GET /api/ledger/verify walks the chain and returns the first bad row. Export JSON or CSV with integrity hash.', detail: 'Audit trails are always on. Framework-specific attestation reports (SOC 2, ISO 42001) are not shipped; the ledger is the evidence source.' },
];

const USE_CASES = [
  { title: 'Financial services', Icon: Landmark, desc: 'Govern AI trading models, fraud detection, and customer service bots. Compliance tracking and audit trails.' },
  { title: 'Healthcare', Icon: Stethoscope, desc: 'Track compliance requirements for AI diagnostic tools. Human approval for patient-facing AI decisions.' },
  { title: 'Enterprise AI teams', Icon: Building2, desc: 'Centralize governance across hundreds of AI systems. Policy enforcement without slowing innovation.' },
  { title: 'E-commerce', Icon: ShoppingCart, desc: 'Govern recommendation engines, pricing AI, and customer support bots. Cost controls per-transaction.' },
  { title: 'HR & Recruiting', Icon: Users, desc: 'EU AI Act high-risk compliance tracking. Human oversight and approval gates for screening decisions.' },
  { title: 'Manufacturing', Icon: Factory, desc: 'Govern quality control AI, predictive maintenance, and supply chain optimization. Safety-critical approval gates.' },
];

export default function HowItWorksPage() {
  useEffect(() => { document.title = 'How It Works — Stryda'; return () => { document.title = 'Stryda'; }; }, []);
  return (
    <div className="lp" role="main">
      <style>{CSS}</style>
      <LandingNav />

      {/* Hero */}
      <section className="hw-hero">
        <R><p className="h-tag">How It Works</p></R>
        <R d={40}><h1 className="sec-h" style={{ marginBottom: '0.5rem' }}>Governance in four steps</h1></R>
        <R d={80}><p className="hw-sub">Define policies, register AI systems, enforce at runtime, audit everything.</p></R>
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
        <R><h2 className="sec-h">Built for regulated industries</h2></R>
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
          <h2 className="sec-h">See governance in action.</h2>
          <div className="h-c" style={{ marginTop: '1.5rem' }}>
            <Link to="/signup" className="btn-p" aria-label="Start onboarding">Start onboarding <ArrowRight size={14} aria-hidden="true" /></Link>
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

.btn-p{display:inline-flex;align-items:center;gap:6px;background:var(--lp-btn-primary-bg);color:var(--lp-btn-primary-text);font-weight:500;font-size:13px;padding:10px 22px;border-radius:8px;border:none;cursor:pointer;font-family:inherit;transition:all 0.2s;box-shadow:0 1px 2px rgba(0,0,0,0.06)}
.btn-p:hover{opacity:0.92;transform:translateY(-1px);box-shadow:0 4px 12px rgba(0,0,0,0.1)}
.btn-p:disabled{opacity:0.5;cursor:not-allowed}

.h-tag{font-size:11px;text-transform:uppercase;letter-spacing:0.14em;color:var(--lp-subtle);font-weight:500;margin-bottom:1.2rem}
.sec-h{font-family:'Instrument Serif',Georgia,serif;font-size:clamp(1.4rem,2.5vw,1.8rem);font-weight:400;line-height:1.2;letter-spacing:-0.015em;color:var(--lp-heading);text-align:center;margin-bottom:1.5rem}
.h-c{display:flex;align-items:center;justify-content:center;gap:10px;flex-wrap:wrap}
.cta{padding:4rem 2rem;text-align:center;border-top:1px solid var(--lp-border)}

/* Hero */
.hw-hero{max-width:680px;margin:0 auto;padding:9rem 2rem 2.5rem;text-align:center}
.hw-sub{font-size:15px;line-height:1.6;color:var(--lp-text);max-width:520px;margin:0 auto}

/* Steps */
.hw-steps{max-width:1080px;margin:0 auto;padding:2rem 2rem 3rem;display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media(max-width:600px){.hw-steps{grid-template-columns:1fr}}
.hw-step{display:flex;gap:14px;padding:20px;border:1px solid var(--lp-border);border-radius:10px;background:var(--lp-card-bg);transition:background 0.15s}
.hw-step:hover{background:var(--lp-bg)}
.hw-num{width:28px;height:28px;border-radius:50%;background:rgba(59,130,246,0.08);color:#3b82f6;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:700;flex-shrink:0;margin-top:2px;font-family:monospace}
.hw-step-body{flex:1;min-width:0}
.hw-step-t{font-size:14px;font-weight:600;color:var(--lp-heading);margin-bottom:3px}
.hw-step-d{font-size:12px;color:var(--lp-text);line-height:1.55;margin-bottom:4px}
.hw-step-detail{font-size:11px;color:var(--lp-subtle);line-height:1.45}

/* Use cases */
.hw-uc{max-width:1080px;margin:0 auto;padding:3rem 2rem}
.hw-uc-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:1px;background:var(--lp-border);border-radius:10px;overflow:hidden}
@media(max-width:600px){.hw-uc-grid{grid-template-columns:1fr 1fr}}
@media(max-width:400px){.hw-uc-grid{grid-template-columns:1fr}}
.hw-uc-card{background:var(--lp-card-bg);padding:14px 12px;transition:background 0.15s}
.hw-uc-card:hover{background:var(--lp-bg)}
.hw-uc-icon{color:var(--lp-subtle);margin-bottom:6px}
.hw-uc-t{font-size:12px;font-weight:600;color:var(--lp-heading);margin-bottom:2px}
.hw-uc-d{font-size:11px;color:var(--lp-text);line-height:1.45}
`;
