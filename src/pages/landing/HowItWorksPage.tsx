import { ArrowRight, Play, Zap, GitBranch, Shield, DollarSign, Eye, CheckCircle } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { useEffect, useRef, useState } from 'react';
import LandingNav from './LandingNav';
import Footer from '../../components/common/Footer';

function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  const [v, setV] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const obs = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setV(true); obs.disconnect(); } }, { threshold: 0.08 });
    obs.observe(el); return () => obs.disconnect();
  }, []);
  return { ref, v };
}
function R({ children, delay = 0, className = '' }: { children: React.ReactNode; delay?: number; className?: string }) {
  const { ref, v } = useReveal();
  return (
    <div ref={ref} className={className} style={{
      opacity: v ? 1 : 0,
      transform: v ? 'translateY(0)' : 'translateY(20px)',
      transition: `opacity 0.9s cubic-bezier(0.16,1,0.3,1) ${delay}ms, transform 0.9s cubic-bezier(0.16,1,0.3,1) ${delay}ms`,
    }}>{children}</div>
  );
}

/* Live animated "workflow being built" graphic */
function BuildGraphic() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setStep(s => (s + 1) % 5), 1400);
    return () => clearInterval(iv);
  }, []);
  const nodes = [
    { icon: Zap,       label:'webhook_trigger', color:'#d4d4d8' },
    { icon: GitBranch, label:'ai_decision',     color:'#a1a1aa' },
    { icon: Shield,    label:'hitl_gate',        color:'#a1a1aa' },
    { icon: DollarSign,label:'budget_check',     color:'#d4d4d8' },
    { icon: CheckCircle,label:'output_email',   color:'#a1a1aa' },
  ];
  return (
    <div style={{ background:'var(--lp-shell-bg)', border:'1px solid var(--lp-shell-border)', borderRadius:16, padding:20, boxShadow:'0 24px 48px rgba(0,0,0,0.12)', fontFamily:'monospace' }}>
      <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:16 }}>
        <i style={{ display:'block', width:10, height:10, borderRadius:'50%', background:'var(--lp-text)', opacity:0.7 }}/>
        <i style={{ display:'block', width:10, height:10, borderRadius:'50%', background:'var(--lp-subtle)', opacity:0.7 }}/>
        <i style={{ display:'block', width:10, height:10, borderRadius:'50%', background:'var(--lp-text)', opacity:0.7 }}/>
        <span style={{ fontSize:10, color:'var(--lp-subtle)', marginLeft:6 }}>workflow_canvas.tsx</span>
      </div>
      {nodes.map((n, i) => (
        <div key={n.label}>
          <div style={{
            display:'flex', alignItems:'center', gap:10, padding:'9px 12px', borderRadius:9,
            border:`1px solid ${i <= step ? `${n.color}40` : 'var(--lp-border)'}`,
            background: i === step ? `${n.color}12` : i < step ? `${n.color}07` : 'transparent',
            boxShadow: i === step ? `0 0 18px ${n.color}20` : 'none',
            transform: i === step ? 'scale(1.02)' : 'scale(1)',
            transition: 'all 0.4s cubic-bezier(0.16,1,0.3,1)',
          }}>
            <n.icon size={13} style={{ color: i <= step ? n.color : 'var(--lp-subtle)', transition:'color 0.4s', flexShrink:0 }}/>
            <span style={{ fontSize:11, color: i <= step ? 'var(--lp-text)' : 'var(--lp-subtle)', transition:'color 0.4s' }}>{n.label}</span>
            {i < step && <span style={{ marginLeft:'auto', fontSize:9, color:'#d4d4d8' }}>✓</span>}
            {i === step && <span style={{ marginLeft:'auto', fontSize:9, color:n.color, animation:'hiw-pulse 1s ease-in-out infinite' }}>◉ active</span>}
          </div>
          {i < nodes.length - 1 && (
            <div style={{ display:'flex', justifyContent:'center', margin:'4px 0' }}>
              <div style={{ width:1, height:10, background: i < step ? nodes[i].color + '50' : 'var(--lp-border)', transition:'background 0.5s' }}/>
            </div>
          )}
        </div>
      ))}
      <div style={{ marginTop:14, padding:'8px 12px', background:'var(--lp-shell-bar)', borderRadius:8, border:'1px solid var(--lp-border)' }}>
        <div style={{ display:'flex', justifyContent:'space-between', fontSize:10, color:'var(--lp-text)' }}>
          <span>est_cost_per_run</span>
          <span style={{ color:'var(--lp-heading)' }}>$0.0063</span>
        </div>
      </div>
    </div>
  );
}

/* Employee analogy graphic */
function AnalogyGraphic() {
  return (
    <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:12 }}>
      {[
        { title:'Job description', sub:'What to do', icon:'', color:'#a1a1aa', desc:"You define every step. That's the workflow builder." },
        { title:'Decision authority', sub:'What needs your OK', icon:'', color:'#a1a1aa', desc:"You choose what requires approval. That's HITL." },
        { title:'Spending limit', sub:'How much to spend', icon:'', color:'#d4d4d8', desc:"You set the budget. That's cost control." },
      ].map(a => (
        <div key={a.title} style={{ background:`${a.color}08`, border:`1px solid ${a.color}22`, borderRadius:14, padding:'18px 16px', textAlign:'center' }}>
          <div style={{ fontSize:24, marginBottom:10 }}>{a.icon}</div>
          <p style={{ fontSize:12, fontWeight:700, color:'var(--lp-heading)', marginBottom:3 }}>{a.title}</p>
          <p style={{ fontSize:9, color:a.color, textTransform:'uppercase', letterSpacing:'0.1em', marginBottom:8 }}>{a.sub}</p>
          <p style={{ fontSize:11, color:'var(--lp-text)', lineHeight:1.5, fontWeight:300 }}>{a.desc}</p>
        </div>
      ))}
    </div>
  );
}

const STEPS = [
  {
    num:'01', icon: GitBranch, accent:'#d4d4d8',
    title:'Open the canvas',
    desc:'Drag trigger, AI, decision, and output nodes onto a visual editor. Connect them with arrows. Each node is a step — AI call, webhook, condition, approval gate. Your workflow takes shape in seconds.',
    detail:'No code required · Snap-to-grid · Minimap for large workflows',
  },
  {
    num:'02', icon: Shield, accent:'#a1a1aa',
    title:'Set approval gates',
    desc:'Click any node. Toggle "Require Human Approval." Choose who gets notified and what context they see. The engine will pause there, serialize full state, and wait for your response before continuing.',
    detail:'requiresApproval flag · Slack + email · timeout policies',
  },
  {
    num:'03', icon: DollarSign, accent:'#d4d4d8',
    title:'Set the budget',
    desc:'The cost meter updates live as you add nodes. Set a per-run cap. If a run exceeds it, the agent auto-pauses — using the same HITL path. You approve the overage or reject it. Every dollar tracked.',
    detail:'budget_limit_per_run · daily_budget · monthly_budget',
  },
  {
    num:'04', icon: Eye, accent:'#a1a1aa',
    title:'Deploy & watch',
    desc:'Hit deploy. Your agent is live, controlled, and budgeted. Watch it work from the unified dashboard. Every run, every approval, every cost visible in real time. Take action from anywhere.',
    detail:'Live run monitoring · approval dashboard · cost analytics',
  },
];

const USE_CASES = [
  { title:'Customer support',   color:'#a1a1aa', desc:'AI triages tickets, drafts responses, escalates to humans for complex issues. Stryda ensures it asks before sending anything to a customer.' },
  { title:'Sales ops',          color:'#a1a1aa', desc:'AI qualifies leads, enriches data, drafts outreach. Stryda caps spend and requires approval before sending emails.' },
  { title:'Content moderation', color:'#a1a1aa', desc:'AI reviews user-generated content. Borderline cases go to a human reviewer. 100% of sensitive content gets a second look.' },
  { title:'Invoice processing', color:'#d4d4d8', desc:'AI reads invoices, routes payments. Stryda requires human approval for anything above your threshold.' },
  { title:'Employee onboarding',color:'#d4d4d8', desc:'AI generates personalized onboarding plans. Stryda lets HR review before sending to new hires.' },
  { title:'Data enrichment',    color:'#a1a1aa', desc:'AI researches companies and contacts. Stryda tracks API costs per record and pauses if spend spikes.' },
];

export default function HowItWorksPage() {
  const { guestLogin, loading } = useAuthStore();
  return (
    <div className="hiw landing-root">
      <style>{PAGE_CSS}</style>
      <div className="grain"/>
      <LandingNav/>

      {/* Hero */}
      <section className="hiw-hero">
        <div className="hiw-aurora"/>
        <div className="hiw-blob" style={{ width:700, height:700, top:-200, left:'5%', background:'radial-gradient(circle,rgba(161,161,170,0.15),transparent)' }}/>
        <div className="hiw-blob" style={{ width:500, height:500, top:0, right:'5%', background:'radial-gradient(circle,rgba(212,212,216,0.1),transparent)' }}/>
        <R className="hiw-hero-inner">
          <p className="hiw-eyebrow">how it works</p>
          <h1 className="hiw-h1">from zero to deployed<br/><em>in 5 minutes.</em></h1>
          <p className="hiw-lead" style={{ fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>not 5 hours. not 5 sprints. four steps, one canvas, real control.</p>
        </R>
      </section>

      {/* Steps */}
      <div className="hiw-steps-wrap">
        <div className="hiw-spine"/>
        {STEPS.map((s, i) => (
          <section key={s.num} className="hiw-step-section">
            <div className="hiw-blob" style={{ width:500, height:500, top:'5%', [i%2===0?'left':'right']:'0%', background:`radial-gradient(circle,${s.accent}0b,transparent)` }}/>
            <div className={`hiw-step-grid ${i%2!==0?'hiw-rev':''}`}>
              <div>
                <R>
                  <p className="hiw-step-num" style={{ color:s.accent }}>{s.num}</p>
                  <div className="hiw-step-icon" style={{ background:`${s.accent}14`, border:`1px solid ${s.accent}28` }}>
                    <s.icon size={22} style={{ color:s.accent }}/>
                  </div>
                  <h2 className="hiw-step-h2">{s.title}</h2>
                  <p className="hiw-step-body">{s.desc}</p>
                  <div className="hiw-step-detail">{s.detail}</div>
                </R>
              </div>
              <R delay={100}>
                {i === 0 ? <BuildGraphic/> : (
                  <div className="hiw-placeholder" style={{ borderColor:`${s.accent}20`, background:`${s.accent}05` }}>
                    <s.icon size={40} style={{ color:`${s.accent}40` }}/>
                    <p style={{ color:`${s.accent}50`, fontSize:12, marginTop:12, fontFamily:'monospace' }}>{s.detail.split('·')[0].trim()}</p>
                  </div>
                )}
              </R>
            </div>
            {i < STEPS.length - 1 && <div className="hiw-divider"/>}
          </section>
        ))}
      </div>

      {/* Analogy */}
      <div className="hiw-divider-accent"/>
      <section className="hiw-analogy">
        <div className="hiw-aurora" style={{ opacity:0.4 }}/>
        <R className="hiw-analogy-inner">
          <p className="hiw-eyebrow">the mental model</p>
          <h2 className="hiw-h2">think of it like hiring an employee.</h2>
          <p className="hiw-lead" style={{ marginBottom:'2.5rem', fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>you do all three at the same time. stryda does all three for your AI agents.</p>
          <AnalogyGraphic/>
        </R>
      </section>

      {/* Use cases */}
      <div className="hiw-divider-accent"/>
      <section className="hiw-usecases">
        <R className="hiw-uc-header">
          <p className="hiw-eyebrow">use cases</p>
          <h2 className="hiw-h2">built for real work.</h2>
        </R>
        <div className="hiw-uc-grid">
          {USE_CASES.map((u, i) => (
            <R key={u.title} delay={i * 60}>
              <div className="hiw-uc-card" style={{ ['--uc-color' as any]: u.color }}>
                <div className="hiw-uc-dot" style={{ background:u.color }}/>
                <h3 className="hiw-uc-title">{u.title}</h3>
                <p className="hiw-uc-desc">{u.desc}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* CTA */}
      <div className="hiw-divider-accent"/>
      <section className="hiw-cta">
        <div className="hiw-aurora" style={{ opacity:0.55 }}/>
        <div className="hiw-blob" style={{ width:800, height:800, bottom:-300, left:'15%', background:'radial-gradient(circle,rgba(161,161,170,0.15),transparent)' }}/>
        <R className="hiw-cta-inner">
          <h2 className="hiw-h2">see it for yourself.</h2>
          <p className="hiw-lead" style={{ marginBottom:'2rem', fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>pre-loaded with real workflows, approvals, and cost data. no signup needed.</p>
          <button
            onClick={() => guestLogin()} disabled={loading}
            className="hiw-cta-btn"
          >
            <Play size={14} fill="currentColor"/> {loading ? 'Loading…' : 'Try the live demo'} <ArrowRight size={14}/>
          </button>
        </R>
      </section>

      <Footer/>
    </div>
  );
}

const PAGE_CSS = `
.hiw { background:var(--lp-bg); color:var(--lp-text); font-family:'JetBrains Mono','Fira Code',monospace; overflow-x:hidden; }
.hiw ::selection { background:var(--lp-selection-bg); color:var(--lp-selection-color); }
.grain { position:fixed; inset:0; pointer-events:none; z-index:9997; opacity:0; }
.hiw-aurora { display:none; }
.hiw-blob { display:none; }
.hiw-divider { height:1px; background:linear-gradient(90deg,transparent,var(--lp-border),transparent); max-width:800px; margin:0 auto; }
.hiw-divider-accent { height:1px; background:linear-gradient(90deg,transparent,var(--lp-border),transparent); max-width:1100px; margin:0 auto; }

.hiw-hero { position:relative; padding:7rem 1.5rem 5rem; text-align:left; overflow:hidden; }
.hiw-hero-inner { position:relative; z-index:10; max-width:700px; margin:0 auto; }
.hiw-eyebrow { font-size:10px; text-transform:lowercase; letter-spacing:0.2em; font-weight:500; color:#8b5cf6; margin-bottom:1rem; font-family:'JetBrains Mono','Fira Code',monospace; }
.hiw-h1 { font-size:clamp(2.4rem,5vw,4.8rem); font-weight:400; line-height:1.1; letter-spacing:-0.03em; color:var(--lp-heading); margin-bottom:1.25rem; }
.hiw-h1 em { font-family:'Instrument Serif',Georgia,serif; font-style:italic; color:#c4b5fd; }
.hiw-h2 { font-size:clamp(1.8rem,3.5vw,3rem); font-weight:400; line-height:1.12; letter-spacing:-0.025em; color:var(--lp-heading); margin-bottom:1rem; }
.hiw-lead { font-size:1rem; color:var(--lp-text); line-height:1.72; font-weight:300; max-width:580px; margin:0 auto 1.5rem; font-family:'JetBrains Mono','Fira Code',monospace; }

.hiw-steps-wrap { position:relative; }
.hiw-spine { display:none; }

.hiw-step-section { position:relative; padding:5rem 1.5rem; overflow:hidden; }
.hiw-step-grid { max-width:1100px; margin:0 auto; display:grid; grid-template-columns:1fr 1fr; gap:4.5rem; align-items:center; }
.hiw-rev { direction:rtl; }
.hiw-rev > * { direction:ltr; }
@media(max-width:900px){ .hiw-step-grid,.hiw-rev { grid-template-columns:1fr !important; gap:2.5rem !important; direction:ltr !important; } }

.hiw-step-num { font-size:10px; text-transform:lowercase; letter-spacing:0.2em; font-weight:500; margin-bottom:1rem; display:block; font-family:'JetBrains Mono','Fira Code',monospace; }
.hiw-step-icon { width:48px; height:48px; border-radius:14px; display:flex; align-items:center; justify-content:center; margin-bottom:1.25rem; }
.hiw-step-h2 { font-size:clamp(1.6rem,2.8vw,2.4rem); font-weight:400; line-height:1.15; letter-spacing:-0.02em; color:var(--lp-heading); margin-bottom:1rem; }
.hiw-step-body { color:var(--lp-text); line-height:1.72; font-weight:300; font-size:0.95rem; margin-bottom:1rem; font-family:'JetBrains Mono','Fira Code',monospace; }
.hiw-step-detail { font-size:11px; font-family:'JetBrains Mono','Fira Code',monospace; color:var(--lp-subtle); letter-spacing:0.05em; }
.hiw-placeholder { border:1px solid; border-radius:16px; height:240px; display:flex; flex-direction:column; align-items:center; justify-content:center; }

.hiw-analogy { position:relative; padding:5rem 1.5rem; overflow:hidden; }
.hiw-analogy-inner { position:relative; z-index:10; max-width:900px; margin:0 auto; text-align:left; }

.hiw-usecases { padding:5rem 1.5rem; }
.hiw-uc-header { text-align:left; margin-bottom:3rem; }
.hiw-uc-grid { max-width:1100px; margin:0 auto; display:grid; grid-template-columns:repeat(3,1fr); gap:14px; }
@media(max-width:900px){ .hiw-uc-grid { grid-template-columns:1fr 1fr; } }
@media(max-width:600px){ .hiw-uc-grid { grid-template-columns:1fr; } }
.hiw-uc-card { background:var(--lp-card-bg); border:1px solid var(--lp-border); border-radius:14px; padding:20px; transition:border-color 0.4s,transform 0.4s cubic-bezier(0.16,1,0.3,1); position:relative; overflow:hidden; }
.hiw-uc-card:hover { border-color:var(--lp-text); transform:translateY(-3px); }
.hiw-uc-dot { width:6px; height:6px; border-radius:50%; margin-bottom:12px; }
.hiw-uc-title { font-size:13px; font-weight:700; color:var(--lp-heading); margin-bottom:7px; }
.hiw-uc-desc { font-size:12px; color:var(--lp-text); line-height:1.6; font-weight:300; }

.hiw-cta { position:relative; padding:8rem 1.5rem; text-align:left; overflow:hidden; }
.hiw-cta-inner { position:relative; z-index:10; max-width:560px; margin:0 auto; }
.hiw-cta-btn { display:inline-flex; align-items:center; gap:8px; background:var(--lp-btn-primary-bg); color:var(--lp-btn-primary-text); font-weight:600; font-size:15px; padding:14px 32px; border-radius:6px; cursor:pointer; border:none; transition:all 0.3s; font-family:'JetBrains Mono','Fira Code',monospace; }
.hiw-cta-btn:hover { opacity:0.9; }
.hiw-cta-btn:disabled { opacity:0.5; cursor:not-allowed; }
@keyframes hiw-pulse { 0%,100%{opacity:0.6} 50%{opacity:1} }
`;
