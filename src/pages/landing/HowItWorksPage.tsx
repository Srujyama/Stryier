import { ArrowRight, Play, Zap, GitBranch, Shield, DollarSign, Eye, CheckCircle, Briefcase, Wallet, Headphones, TrendingUp, Filter, FileText, Users, Database } from 'lucide-react';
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
    { icon: Zap,       label:'webhook_trigger', color:'#8b5cf6' },
    { icon: GitBranch, label:'ai_decision',     color:'#6366f1' },
    { icon: Shield,    label:'hitl_gate',        color:'#8b5cf6' },
    { icon: DollarSign,label:'budget_check',     color:'#a78bfa' },
    { icon: CheckCircle,label:'output_email',   color:'#6366f1' },
  ];
  return (
    <div className="hiw-build-graphic">
      <div style={{ display:'flex', alignItems:'center', gap:6, marginBottom:16 }}>
        <i style={{ display:'block', width:10, height:10, borderRadius:'50%', background:'#ef4444', opacity:0.8 }}/>
        <i style={{ display:'block', width:10, height:10, borderRadius:'50%', background:'#eab308', opacity:0.8 }}/>
        <i style={{ display:'block', width:10, height:10, borderRadius:'50%', background:'#22c55e', opacity:0.8 }}/>
        <span style={{ fontSize:10, color:'var(--lp-subtle)', marginLeft:6 }}>workflow_canvas.tsx</span>
      </div>
      {nodes.map((n, i) => (
        <div key={n.label}>
          <div style={{
            display:'flex', alignItems:'center', gap:10, padding:'9px 12px', borderRadius:9,
            border:`1px solid ${i <= step ? `${n.color}40` : 'var(--lp-border)'}`,
            background: i === step ? `${n.color}15` : i < step ? `${n.color}08` : 'transparent',
            boxShadow: i === step ? `0 0 24px ${n.color}25` : 'none',
            transform: i === step ? 'scale(1.02)' : 'scale(1)',
            transition: 'all 0.4s cubic-bezier(0.16,1,0.3,1)',
          }}>
            <n.icon size={13} style={{ color: i <= step ? n.color : 'var(--lp-subtle)', transition:'color 0.4s', flexShrink:0 }}/>
            <span style={{ fontSize:11, color: i <= step ? 'var(--lp-text)' : 'var(--lp-subtle)', transition:'color 0.4s' }}>{n.label}</span>
            {i < step && <span style={{ marginLeft:'auto', fontSize:9, color:'#22c55e' }}>&#10003;</span>}
            {i === step && <span style={{ marginLeft:'auto', fontSize:9, color:n.color, animation:'hiw-pulse 1s ease-in-out infinite' }}>&#9673; active</span>}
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
          <span style={{ color:'var(--lp-heading)', fontWeight:600 }}>$0.0063</span>
        </div>
      </div>
    </div>
  );
}

/* Employee analogy graphic */
function AnalogyGraphic() {
  const items = [
    { title:'Job description', sub:'What to do', Icon: Briefcase, color:'#8b5cf6', desc:"You define every step. That's the workflow builder." },
    { title:'Decision authority', sub:'What needs your OK', Icon: Shield, color:'#6366f1', desc:"You choose what requires approval. That's HITL." },
    { title:'Spending limit', sub:'How much to spend', Icon: Wallet, color:'#a78bfa', desc:"You set the budget. That's cost control." },
  ];
  return (
    <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr 1fr', gap:16 }} className="hiw-analogy-grid">
      {items.map(a => (
        <div key={a.title} className="hiw-analogy-card" style={{ ['--ac-color' as any]: a.color }}>
          <div className="hiw-analogy-accent"/>
          <div className="hiw-analogy-icon-wrap" style={{ background:`${a.color}14`, border:`1px solid ${a.color}28` }}>
            <a.Icon size={20} style={{ color: a.color }}/>
          </div>
          <p style={{ fontSize:13, fontWeight:700, color:'var(--lp-heading)', marginBottom:4 }}>{a.title}</p>
          <p style={{ fontSize:9, color:a.color, textTransform:'uppercase', letterSpacing:'0.12em', marginBottom:10, fontWeight:600 }}>{a.sub}</p>
          <p style={{ fontSize:12, color:'var(--lp-text)', lineHeight:1.6, fontWeight:300 }}>{a.desc}</p>
        </div>
      ))}
    </div>
  );
}

const STEPS = [
  {
    num:'01', icon: GitBranch, accent:'#8b5cf6',
    title:'Open the canvas',
    desc:'Drag trigger, AI, decision, and output nodes onto a visual editor. Connect them with arrows. Each node is a step — AI call, webhook, condition, approval gate. Your workflow takes shape in seconds.',
    detail:'No code required · Snap-to-grid · Minimap for large workflows',
  },
  {
    num:'02', icon: Shield, accent:'#6366f1',
    title:'Set approval gates',
    desc:'Click any node. Toggle "Require Human Approval." Choose who gets notified and what context they see. The engine will pause there, serialize full state, and wait for your response before continuing.',
    detail:'requiresApproval flag · Slack + email · timeout policies',
  },
  {
    num:'03', icon: DollarSign, accent:'#a78bfa',
    title:'Set the budget',
    desc:'The cost meter updates live as you add nodes. Set a per-run cap. If a run exceeds it, the agent auto-pauses — using the same HITL path. You approve the overage or reject it. Every dollar tracked.',
    detail:'budget_limit_per_run · daily_budget · monthly_budget',
  },
  {
    num:'04', icon: Eye, accent:'#8b5cf6',
    title:'Deploy & watch',
    desc:'Hit deploy. Your agent is live, controlled, and budgeted. Watch it work from the unified dashboard. Every run, every approval, every cost visible in real time. Take action from anywhere.',
    detail:'Live run monitoring · approval dashboard · cost analytics',
  },
];

const USE_CASES = [
  { title:'Customer support',   Icon: Headphones, color:'#8b5cf6', desc:'AI triages tickets, drafts responses, escalates to humans for complex issues. Stryda ensures it asks before sending anything to a customer.' },
  { title:'Sales ops',          Icon: TrendingUp, color:'#6366f1', desc:'AI qualifies leads, enriches data, drafts outreach. Stryda caps spend and requires approval before sending emails.' },
  { title:'Content moderation', Icon: Filter,     color:'#a78bfa', desc:'AI reviews user-generated content. Borderline cases go to a human reviewer. 100% of sensitive content gets a second look.' },
  { title:'Invoice processing', Icon: FileText,   color:'#8b5cf6', desc:'AI reads invoices, routes payments. Stryda requires human approval for anything above your threshold.' },
  { title:'Employee onboarding',Icon: Users,      color:'#6366f1', desc:'AI generates personalized onboarding plans. Stryda lets HR review before sending to new hires.' },
  { title:'Data enrichment',    Icon: Database,   color:'#a78bfa', desc:'AI researches companies and contacts. Stryda tracks API costs per record and pauses if spend spikes.' },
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
        <div className="hiw-blob hiw-blob-1"/>
        <div className="hiw-blob hiw-blob-2"/>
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
            <div className="hiw-step-blob" style={{ [i%2===0?'left':'right']:'0%', background:`radial-gradient(circle,${s.accent}0c,transparent)` }}/>
            <div className={`hiw-step-grid ${i%2!==0?'hiw-rev':''}`}>
              <div>
                <R>
                  <div className="hiw-step-badge" style={{ background:`linear-gradient(135deg,${s.accent},${s.accent}90)` }}>
                    <span>{s.num}</span>
                  </div>
                  <div className="hiw-step-icon" style={{ background:`${s.accent}12`, border:`1px solid ${s.accent}22`, boxShadow:`0 0 30px ${s.accent}10` }}>
                    <s.icon size={22} style={{ color:s.accent }}/>
                  </div>
                  <h2 className="hiw-step-h2">{s.title}</h2>
                  <p className="hiw-step-body">{s.desc}</p>
                  <div className="hiw-step-detail">{s.detail}</div>
                </R>
              </div>
              <R delay={100}>
                {i === 0 ? <BuildGraphic/> : (
                  <div className="hiw-placeholder" style={{ borderColor:`${s.accent}18`, background:`${s.accent}05` }}>
                    <div className="hiw-placeholder-glow" style={{ background:`radial-gradient(circle,${s.accent}12,transparent)` }}/>
                    <s.icon size={40} style={{ color:`${s.accent}50`, position:'relative', zIndex:1 }}/>
                    <p style={{ color:`${s.accent}70`, fontSize:12, marginTop:12, fontFamily:'monospace', position:'relative', zIndex:1 }}>{s.detail.split('·')[0].trim()}</p>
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
                <div className="hiw-uc-icon-wrap" style={{ background:`${u.color}12`, border:`1px solid ${u.color}22` }}>
                  <u.Icon size={16} style={{ color: u.color }}/>
                </div>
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
        <div className="hiw-aurora hiw-cta-aurora"/>
        <div className="hiw-blob hiw-blob-3"/>
        <R className="hiw-cta-inner">
          <h2 className="hiw-h2">see it for yourself.</h2>
          <p className="hiw-lead" style={{ marginBottom:'2rem', fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>pre-loaded with real workflows, approvals, and cost data. no signup needed.</p>
          <button
            onClick={() => guestLogin()} disabled={loading}
            className="hiw-cta-btn"
          >
            <Play size={14} fill="currentColor"/> {loading ? 'Loading...' : 'Try the live demo'} <ArrowRight size={14}/>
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

/* Aurora background */
.hiw-aurora {
  position:absolute; inset:0; pointer-events:none;
  opacity: var(--lp-aurora-opacity);
  background:
    radial-gradient(ellipse 60% 50% at 20% 30%, rgba(139,92,246,0.3) 0%, transparent 60%),
    radial-gradient(ellipse 50% 60% at 80% 20%, rgba(99,102,241,0.2) 0%, transparent 60%),
    radial-gradient(ellipse 40% 40% at 50% 80%, rgba(167,139,250,0.15) 0%, transparent 60%);
  animation: hiw-aurora-shift 12s ease-in-out infinite alternate;
}
@keyframes hiw-aurora-shift {
  0% { transform: scale(1) translate(0,0); }
  50% { transform: scale(1.05) translate(-1%,1%); }
  100% { transform: scale(1) translate(1%,-1%); }
}

/* Blobs */
.hiw-blob {
  position:absolute; border-radius:50%; pointer-events:none; z-index:0;
  animation: hiw-blob-float 10s ease-in-out infinite alternate;
}
.hiw-blob-1 { width:700px; height:700px; top:-200px; left:5%; background:radial-gradient(circle,rgba(139,92,246,0.12),transparent); }
.hiw-blob-2 { width:500px; height:500px; top:0; right:5%; background:radial-gradient(circle,rgba(99,102,241,0.08),transparent); animation-delay: -3s; }
.hiw-blob-3 { width:800px; height:800px; bottom:-300px; left:15%; background:radial-gradient(circle,rgba(139,92,246,0.12),transparent); }
@keyframes hiw-blob-float {
  0% { transform: translate(0, 0) scale(1); }
  100% { transform: translate(15px, -10px) scale(1.03); }
}

.hiw-step-blob { position:absolute; width:500px; height:500px; top:5%; border-radius:50%; pointer-events:none; z-index:0; }

.hiw-divider { height:1px; background:linear-gradient(90deg,transparent,var(--lp-border),transparent); max-width:800px; margin:0 auto; }
.hiw-divider-accent { height:1px; background:linear-gradient(90deg,transparent,var(--lp-border),transparent); max-width:1100px; margin:0 auto; }

/* Hero */
.hiw-hero { position:relative; padding:7rem 1.5rem 5rem; text-align:left; overflow:hidden; }
.hiw-hero-inner { position:relative; z-index:10; max-width:700px; margin:0 auto; }
.hiw-eyebrow { font-size:10px; text-transform:lowercase; letter-spacing:0.2em; font-weight:500; color:#8b5cf6; margin-bottom:1rem; font-family:'JetBrains Mono','Fira Code',monospace; }
.hiw-h1 { font-size:clamp(2.4rem,5vw,4.8rem); font-weight:400; line-height:1.1; letter-spacing:-0.03em; color:var(--lp-heading); margin-bottom:1.25rem; }
.hiw-h1 em {
  font-family:'Instrument Serif',Georgia,serif; font-style:italic;
  background: linear-gradient(135deg, #8b5cf6, #c084fc, #a78bfa);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}
.hiw-h2 { font-size:clamp(1.8rem,3.5vw,3rem); font-weight:400; line-height:1.12; letter-spacing:-0.025em; color:var(--lp-heading); margin-bottom:1rem; }
.hiw-lead { font-size:1rem; color:var(--lp-text); line-height:1.72; font-weight:300; max-width:580px; margin:0 auto 1.5rem; font-family:'JetBrains Mono','Fira Code',monospace; }

/* Steps timeline */
.hiw-steps-wrap { position:relative; }
.hiw-spine {
  position:absolute; left:50%; top:0; bottom:0; width:2px;
  background: linear-gradient(180deg, transparent, var(--lp-border) 10%, var(--lp-border) 90%, transparent);
  transform: translateX(-50%);
  z-index:1;
}
@media(max-width:900px){ .hiw-spine { left:24px; } }

.hiw-step-section { position:relative; padding:5rem 1.5rem; overflow:hidden; }
.hiw-step-grid { max-width:1100px; margin:0 auto; display:grid; grid-template-columns:1fr 1fr; gap:4.5rem; align-items:center; }
.hiw-rev { direction:rtl; }
.hiw-rev > * { direction:ltr; }
@media(max-width:900px){ .hiw-step-grid,.hiw-rev { grid-template-columns:1fr !important; gap:2.5rem !important; direction:ltr !important; } }

/* Step badge — gradient pill */
.hiw-step-badge {
  display:inline-flex; align-items:center; justify-content:center;
  width:36px; height:36px; border-radius:50%; margin-bottom:1rem;
  box-shadow: 0 4px 15px rgba(139,92,246,0.25);
}
.hiw-step-badge span {
  font-size:11px; font-weight:700; color:#fff; letter-spacing:0.05em;
  font-family:'JetBrains Mono','Fira Code',monospace;
}

.hiw-step-icon { width:48px; height:48px; border-radius:14px; display:flex; align-items:center; justify-content:center; margin-bottom:1.25rem; transition: box-shadow 0.3s; }
.hiw-step-h2 { font-size:clamp(1.6rem,2.8vw,2.4rem); font-weight:400; line-height:1.15; letter-spacing:-0.02em; color:var(--lp-heading); margin-bottom:1rem; }
.hiw-step-body { color:var(--lp-text); line-height:1.72; font-weight:300; font-size:0.95rem; margin-bottom:1rem; font-family:'JetBrains Mono','Fira Code',monospace; }
.hiw-step-detail { font-size:11px; font-family:'JetBrains Mono','Fira Code',monospace; color:var(--lp-subtle); letter-spacing:0.05em; }

/* Build graphic — frosted glass */
.hiw-build-graphic {
  background: var(--lp-shell-bg);
  border: 1px solid var(--lp-shell-border);
  border-radius: 16px;
  padding: 20px;
  box-shadow: 0 24px 48px rgba(0,0,0,0.12), 0 0 0 1px rgba(255,255,255,0.05) inset;
  font-family: monospace;
  backdrop-filter: blur(12px);
}

/* Placeholder graphic — frosted glass */
.hiw-placeholder {
  border:1px solid; border-radius:16px; height:240px; display:flex; flex-direction:column;
  align-items:center; justify-content:center; position:relative; overflow:hidden;
  backdrop-filter: blur(8px);
  box-shadow: 0 8px 32px rgba(0,0,0,0.06);
  transition: box-shadow 0.4s, transform 0.4s;
}
.hiw-placeholder:hover { transform: translateY(-2px); box-shadow: 0 12px 40px rgba(0,0,0,0.1); }
.hiw-placeholder-glow {
  position:absolute; inset:0; pointer-events:none;
}

/* Analogy cards */
.hiw-analogy { position:relative; padding:5rem 1.5rem; overflow:hidden; }
.hiw-analogy-inner { position:relative; z-index:10; max-width:900px; margin:0 auto; text-align:left; }
.hiw-analogy-grid {}
@media(max-width:700px){ .hiw-analogy-grid { grid-template-columns:1fr !important; } }

.hiw-analogy-card {
  background: var(--lp-card-bg);
  border: 1px solid var(--lp-border);
  border-radius: 16px;
  padding: 24px 20px;
  text-align: center;
  position: relative;
  overflow: hidden;
  transition: transform 0.4s cubic-bezier(0.16,1,0.3,1), box-shadow 0.4s;
}
.hiw-analogy-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 12px 40px rgba(0,0,0,0.08);
}
.hiw-analogy-accent {
  position:absolute; top:0; left:0; right:0; height:3px;
  background: linear-gradient(90deg, var(--ac-color), transparent);
  border-radius: 16px 16px 0 0;
}
.hiw-analogy-icon-wrap {
  width:48px; height:48px; border-radius:14px; display:flex; align-items:center; justify-content:center;
  margin: 0 auto 14px;
}

/* Use cases */
.hiw-usecases { padding:5rem 1.5rem; }
.hiw-uc-header { text-align:left; margin-bottom:3rem; }
.hiw-uc-grid { max-width:1100px; margin:0 auto; display:grid; grid-template-columns:repeat(3,1fr); gap:14px; }
@media(max-width:900px){ .hiw-uc-grid { grid-template-columns:1fr 1fr; } }
@media(max-width:600px){ .hiw-uc-grid { grid-template-columns:1fr; } }

.hiw-uc-card {
  background: var(--lp-card-bg);
  border: 1px solid var(--lp-border);
  border-radius: 14px;
  padding: 22px 20px;
  transition: border-color 0.3s, transform 0.4s cubic-bezier(0.16,1,0.3,1), box-shadow 0.4s, background 0.4s;
  position: relative;
  overflow: hidden;
}
.hiw-uc-card::before {
  content:'';
  position:absolute; inset:0;
  background: linear-gradient(135deg, var(--uc-color, #8b5cf6)08, transparent 60%);
  opacity: 0;
  transition: opacity 0.4s;
}
.hiw-uc-card:hover {
  border-color: var(--uc-color, var(--lp-text));
  transform: translateY(-3px);
  box-shadow: 0 12px 30px rgba(0,0,0,0.08);
}
.hiw-uc-card:hover::before { opacity:1; }

.hiw-uc-icon-wrap {
  width:36px; height:36px; border-radius:10px;
  display:flex; align-items:center; justify-content:center;
  margin-bottom:14px;
  transition: box-shadow 0.3s;
}
.hiw-uc-card:hover .hiw-uc-icon-wrap {
  box-shadow: 0 4px 15px rgba(139,92,246,0.15);
}
.hiw-uc-title { font-size:13px; font-weight:700; color:var(--lp-heading); margin-bottom:7px; position:relative; }
.hiw-uc-desc { font-size:12px; color:var(--lp-text); line-height:1.6; font-weight:300; position:relative; }

/* CTA */
.hiw-cta { position:relative; padding:8rem 1.5rem; text-align:left; overflow:hidden; }
.hiw-cta-aurora { opacity:0.6 !important; }
.hiw-cta-inner {
  position:relative; z-index:10; max-width:560px; margin:0 auto;
  background: var(--lp-card-bg);
  border: 1px solid var(--lp-border);
  border-radius: 24px;
  padding: 3.5rem 3rem;
  backdrop-filter: blur(16px);
  box-shadow: 0 24px 60px rgba(0,0,0,0.08);
  text-align: center;
}
.hiw-cta-btn {
  display:inline-flex; align-items:center; gap:8px;
  background: linear-gradient(135deg, #8b5cf6, #6366f1);
  color: #fff;
  font-weight:600; font-size:15px; padding:14px 36px; border-radius:12px;
  cursor:pointer; border:none;
  transition: all 0.3s;
  font-family:'JetBrains Mono','Fira Code',monospace;
  box-shadow: 0 4px 20px rgba(139,92,246,0.3);
}
.hiw-cta-btn:hover { box-shadow: 0 8px 30px rgba(139,92,246,0.45); transform: translateY(-1px); }
.hiw-cta-btn:disabled { opacity:0.5; cursor:not-allowed; box-shadow:none; transform:none; }
@keyframes hiw-pulse { 0%,100%{opacity:0.6} 50%{opacity:1} }
`;
