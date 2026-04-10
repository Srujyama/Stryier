import {
  GitBranch, Shield, DollarSign, Check, Bot, Zap, ArrowRight,
  Database, Brain, Globe, Clock, Bell, Key, Plug, LayoutTemplate,
  Activity, Eye, Lock, MessageSquare, Webhook, BarChart3,
  Sparkles, CircleDot,
} from 'lucide-react';
import { Link } from 'react-router-dom';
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

const PILLARS = [
  {
    num: '01', icon: GitBranch, accent: '#8b5cf6', title: 'Visual Workflow Builder',
    desc: 'Drag nodes onto a canvas. Connect with edges. Each node is a step — AI call, webhook, condition, approval gate. Your entire agent workflow becomes a visual graph. No code. Deploy in minutes.',
    features: [
      '10+ node types: trigger, AI action, decision, transform, condition, output, webhook, delay',
      'Choose Claude or GPT per node — live cost estimates as you build',
      'Drag-and-drop from a categorized palette onto the canvas',
      'Snap-to-grid alignment and minimap for large workflows',
      'Webhook triggers, cron schedules, API calls, or manual runs',
      'Real-time save — never lose work',
    ],
    graphic: (
      <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
        {[
          { icon: Zap,       label:'Webhook received',      sub:'TRIGGER',  color:'#8b5cf6' },
          { icon: Bot,       label:'Claude classifies intent', sub:'AI DECISION', color:'#a78bfa' },
          { icon: GitBranch, label:'Route by urgency',      sub:'CONDITION', color:'#7c3aed' },
          { icon: Shield,    label:'Human reviews draft',   sub:'HITL GATE', color:'#6d28d9' },
          { icon: ArrowRight,label:'Send response',         sub:'OUTPUT',   color:'#8b5cf6' },
        ].map((n, i) => (
          <div key={i}>
            {i > 0 && <div style={{ width:2, height:16, background:'linear-gradient(180deg,rgba(139,92,246,0.4),rgba(139,92,246,0.1))', margin:'0 auto 10px', borderRadius:2 }}/>}
            <div className="fp-flow-node" style={{ display:'flex', alignItems:'center', gap:10, padding:'12px 16px', borderRadius:12, border:`1px solid ${n.color}30`, background:`${n.color}08` }}>
              <div style={{ width:28, height:28, borderRadius:8, background:`${n.color}18`, display:'flex', alignItems:'center', justifyContent:'center' }}>
                <n.icon size={14} style={{ color:n.color, flexShrink:0 }}/>
              </div>
              <div>
                <span style={{ fontSize:13, fontWeight:600, color:'var(--lp-heading)', display:'block' }}>{n.label}</span>
                <span style={{ fontSize:9, color:n.color, letterSpacing:'0.1em', fontFamily:'monospace' }}>{n.sub}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    ),
  },
  {
    num: '02', icon: Shield, accent: '#6366f1', title: 'Human-in-the-Loop',
    desc: 'Toggle approval on any node. The agent serializes its full state to the database, sends you the complete context, and waits. Could be 5 minutes or 5 days. On response, it resumes exactly where it left off. Idempotent.',
    features: [
      'One-click toggle on any workflow step',
      'Full execution context shown to reviewer — AI outputs, costs, token counts',
      'Notify via in-app, Slack webhook, or email',
      'Configurable timeout: auto-approve, auto-reject, or auto-skip after N minutes',
      'Concurrent-safe: two simultaneous approvals never double-fire the workflow',
      'State serialized to DB — server restarts don\'t lose paused workflows',
      'Same mechanism powers budget overages (exceeded = approval request)',
    ],
    graphic: (
      <div style={{ background:'rgba(99,102,241,0.04)', border:'1px solid rgba(99,102,241,0.15)', borderRadius:14, padding:'20px', backdropFilter:'blur(8px)' }}>
        <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:14 }}>
          <div style={{ width:28, height:28, borderRadius:8, background:'rgba(99,102,241,0.12)', display:'flex', alignItems:'center', justifyContent:'center' }}>
            <Shield size={14} style={{ color:'#6366f1' }}/>
          </div>
          <span style={{ fontSize:13, fontWeight:700, color:'#6366f1' }}>Approval Required</span>
        </div>
        <p style={{ fontSize:12, color:'var(--lp-text)', marginBottom:6 }}>Your agent wants to process a <strong style={{ color:'var(--lp-heading)' }}>$289 refund</strong> for Acme Corp.</p>
        <p style={{ fontSize:10, color:'var(--lp-text)', marginBottom:12 }}>Product defect · warranty valid · confidence 94%</p>
        <div style={{ background:'var(--lp-shell-bar)', borderRadius:10, padding:'12px 14px', marginBottom:14, fontFamily:'monospace', fontSize:10, color:'var(--lp-text)', lineHeight:1.7, border:'1px solid var(--lp-border)' }}>
          <span style={{ color:'var(--lp-subtle)' }}>context:</span><br/>
          <span>customer: sarah@acme.com</span><br/>
          <span>order #4821 · $289 · warranty valid</span><br/>
          <span>ai_recommendation: full_refund</span><br/>
          <span style={{ color:'var(--lp-text)' }}>run_cost_so_far: $0.03</span>
        </div>
        <div style={{ display:'flex', gap:10 }}>
          <div style={{ flex:1, background:'linear-gradient(135deg,#6366f1,#8b5cf6)', color:'#fff', textAlign:'center', padding:'10px', borderRadius:8, fontSize:12, fontWeight:700, cursor:'pointer' }}>Approve</div>
          <div style={{ flex:1, background:'var(--lp-shell-bar)', color:'var(--lp-text)', border:'1px solid var(--lp-border)', textAlign:'center', padding:'10px', borderRadius:8, fontSize:12, fontWeight:600, cursor:'pointer' }}>Reject</div>
        </div>
        <div style={{ display:'flex', gap:12, marginTop:10, fontSize:10, color:'var(--lp-subtle)' }}>
          <span>auto-rejects in 24h</span>
          <span>· Slack + email sent</span>
        </div>
      </div>
    ),
  },
  {
    num: '03', icon: DollarSign, accent: '#10b981', title: 'Cost Control',
    desc: 'Three layers of budget enforcement. Per-run limits catch runaway workflows. Daily limits cap aggregate spend. Monthly limits protect your bottom line. Hit any limit — the workflow pauses and asks a human.',
    features: [
      'Live cost meter on the canvas — estimated cost per node as you build',
      'Per-run budget caps that auto-pause workflows mid-execution',
      'Daily spend limits across all workflows',
      'Monthly global budget with configurable alert thresholds',
      'Breakdown by workflow, AI model, and day in the cost dashboard',
      'BYOK — use your own Anthropic or OpenAI keys',
      'Keys encrypted at rest with Fernet. Never stored in plaintext.',
    ],
    graphic: (
      <div>
        <p style={{ fontSize:11, color:'var(--lp-subtle)', fontFamily:'monospace', textTransform:'uppercase', letterSpacing:'0.1em', marginBottom:12 }}>monthly spend</p>
        <p style={{ fontSize:36, fontWeight:700, color:'var(--lp-heading)', letterSpacing:'-0.03em', marginBottom:4 }}>$47.23</p>
        <p style={{ fontSize:12, color:'var(--lp-text)', marginBottom:10 }}>of $100.00 budget · 47%</p>
        <div style={{ height:8, background:'var(--lp-border)', borderRadius:999, marginBottom:20, overflow:'hidden' }}>
          <div style={{ height:'100%', width:'47%', background:'linear-gradient(90deg,#10b981,#34d399)', borderRadius:999 }}/>
        </div>
        {[
          { name:'Customer Refund Agent', cost:'$28.41', runs:'142 runs', pct:60 },
          { name:'Content Moderation',    cost:'$12.87', runs:'89 runs',  pct:27 },
          { name:'Lead Qualification',    cost:'$5.95',  runs:'34 runs',  pct:13 },
        ].map(w => (
          <div key={w.name} style={{ borderTop:'1px solid var(--lp-border)', padding:'10px 0', display:'flex', alignItems:'center', justifyContent:'space-between', gap:8 }}>
            <div style={{ flex:1, minWidth:0 }}>
              <p style={{ fontSize:12, color:'var(--lp-text)', fontWeight:500, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{w.name}</p>
              <p style={{ fontSize:10, color:'var(--lp-subtle)' }}>{w.runs}</p>
            </div>
            <span style={{ fontSize:12, fontFamily:'monospace', color:'var(--lp-heading)', fontWeight:600 }}>{w.cost}</span>
          </div>
        ))}
      </div>
    ),
  },
  {
    num: '04', icon: Database, accent: '#f59e0b', title: 'Agent Memory',
    desc: 'Your agents remember. Customer preferences, learned patterns, past decisions — stored, tagged, and automatically recalled in future workflow runs. Three memory types work together to give agents persistent, growing intelligence.',
    features: [
      'User memories — facts you tell the agent (customer preferences, business rules)',
      'Agent memories — patterns the agent discovers during execution',
      'System memories — performance insights and optimization data',
      'Tag-based organization with full-text search',
      'Filter by type, workflow, or keyword',
      'Relevance scoring for automatic context injection',
      'Manual creation, editing, and deletion via the Memory page',
    ],
    graphic: (
      <div style={{ display:'flex', flexDirection:'column', gap:10 }}>
        {[
          { type:'user',   color:'#f59e0b', text:'Acme Corp prefers email over Slack for refund notifications.', tag:'customer-pref' },
          { type:'agent',  color:'#8b5cf6', text:'Support tickets from *.edu are 3x more likely to be feature requests.', tag:'pattern' },
          { type:'system', color:'#10b981', text:'Claude Haiku is 23% faster than Sonnet for classification with no accuracy loss.', tag:'performance' },
        ].map((m, i) => (
          <div key={i} className="fp-memory-card" style={{ padding:'12px 14px', borderRadius:10, border:`1px solid ${m.color}20`, background:`${m.color}06` }}>
            <div style={{ display:'flex', alignItems:'center', gap:7, marginBottom:5 }}>
              <span style={{ fontSize:9, padding:'2px 8px', borderRadius:6, background:`${m.color}15`, color:m.color, fontWeight:700, border:`1px solid ${m.color}20` }}>{m.type}</span>
              <span style={{ fontSize:9, color:'var(--lp-subtle)', fontFamily:'monospace' }}>#{m.tag}</span>
            </div>
            <p style={{ fontSize:11, color:'var(--lp-text)', lineHeight:1.5, fontWeight:300 }}>{m.text}</p>
          </div>
        ))}
      </div>
    ),
  },
  {
    num: '05', icon: Brain, accent: '#ec4899', title: 'Company Brain',
    desc: 'Your agents search your documentation, knowledge base, and policies before acting. RAG-powered retrieval ensures agents always have the right context. No hallucination. Your institutional knowledge becomes their foundation.',
    features: [
      'Upload documents, PDFs, and knowledge base articles',
      'Automatic chunking and embedding for retrieval',
      'RAG-powered context injection into every AI node',
      'Policy enforcement — agents check rules before acting',
      'Versioned knowledge base with update tracking',
      'Per-workflow knowledge scope (only relevant docs)',
    ],
    graphic: (
      <div style={{ display:'flex', flexDirection:'column', gap:0 }}>
        {[
          { n:'1', t:'Upload',   d:'Add docs, FAQs, policies, SOPs to the knowledge base.', color:'#ec4899' },
          { n:'2', t:'Index',    d:'Stryda chunks, embeds, and indexes content automatically.', color:'#f472b6' },
          { n:'3', t:'Retrieve', d:'When a workflow runs, relevant context is injected into the prompt.', color:'#db2777' },
          { n:'4', t:'Act',      d:'Agent responds with grounded, accurate information — not hallucinations.', color:'#ec4899' },
        ].map((s, i) => (
          <div key={s.n} style={{ display:'flex', alignItems:'flex-start', gap:14, paddingBottom: i < 3 ? 20 : 0, position:'relative' }}>
            {i < 3 && <div style={{ position:'absolute', left:14, top:34, bottom:0, width:2, background:`linear-gradient(180deg,${s.color}40,${s.color}10)`, borderRadius:2 }}/>}
            <div style={{ width:30, height:30, borderRadius:'50%', background:`${s.color}15`, border:`1px solid ${s.color}30`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:12, fontWeight:700, color:s.color, flexShrink:0, zIndex:1 }}>{s.n}</div>
            <div>
              <p style={{ fontSize:13, fontWeight:600, color:'var(--lp-heading)', marginBottom:2 }}>{s.t}</p>
              <p style={{ fontSize:11, color:'var(--lp-text)', lineHeight:1.5, fontWeight:300 }}>{s.d}</p>
            </div>
          </div>
        ))}
      </div>
    ),
  },
];

const PLATFORM_CAPS = [
  { icon: LayoutTemplate, title:'Template Library',       desc:'Pre-built workflow templates for common use cases. Clone, customize, deploy in minutes.',                        color:'#8b5cf6' },
  { icon: Plug,           title:'Integrations',           desc:'Connect Slack, Gmail, Google Sheets, Notion and more. OAuth-based with encrypted token storage.',                 color:'#6366f1' },
  { icon: Key,            title:'BYOK',                   desc:'Use your own Anthropic or OpenAI API keys. Encrypted at rest with Fernet. Test before saving.',                   color:'#f59e0b' },
  { icon: Bell,           title:'Notifications',          desc:'In-app, Slack, and email for approvals, budget alerts, completions, and failures.',                              color:'#ec4899' },
  { icon: Activity,       title:'Run Monitoring',         desc:'Full execution history per workflow. Per-node results, token counts, costs, duration. Live auto-refresh.',        color:'#10b981' },
  { icon: Eye,            title:'Approval Dashboard',     desc:'Centralized view of all pending approvals. Full context display. Approve or reject in one click.',               color:'#6366f1' },
  { icon: BarChart3,      title:'Cost Analytics',         desc:'Daily spend charts, per-workflow and per-model breakdown. Budget utilization and alert thresholds.',             color:'#10b981' },
  { icon: Lock,           title:'Security',               desc:'Firebase Auth with Google OAuth. JWT verification. Encrypted API key storage. Role-based access control.',  color:'#f59e0b' },
  { icon: Webhook,        title:'Webhooks & API',         desc:'Trigger workflows via HTTP. Full REST API for programmatic access. Platform API keys for server-to-server.',     color:'#8b5cf6' },
];

export default function FeaturesPage() {
  return (
    <div className="fp landing-root">
      <style>{PAGE_CSS}</style>
      <div className="grain"/>
      <LandingNav/>

      {/* Hero */}
      <section className="fp-hero">
        <div className="fp-hero-bg"/>
        <div className="fp-hero-glow fp-hero-glow-1"/>
        <div className="fp-hero-glow fp-hero-glow-2"/>
        <R className="fp-hero-inner">
          <p className="fp-eyebrow"><Sparkles size={12} style={{ display:'inline', verticalAlign:'-1px', marginRight:6 }}/>features</p>
          <h1 className="fp-h1">
            <span className="fp-gradient-text">everything your AI agents need.</span>
            <br/><em>nothing they don't.</em>
          </h1>
          <p className="fp-lead" style={{ fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>five core systems, dozens of capabilities, one canvas. build what they do. control what they decide. limit what they spend.</p>
        </R>
      </section>

      {/* Pillar sections */}
      <div className="fp-spine-wrap">
        <div className="fp-spine"/>
        {PILLARS.map((p, idx) => {
          const side = idx % 2 === 0 ? 'left' : 'right';
          return (
            <section key={p.num} className="fp-pillar">
              <div className={`fp-pillar-grid ${side === 'right' ? 'fp-reverse' : ''}`}>
                <div>
                  <R>
                    <div className="fp-num-badge" style={{ background:`${p.accent}12`, borderColor:`${p.accent}25` }}>
                      <span style={{ color:p.accent }}>{p.num}</span>
                      <span style={{ color:'var(--lp-subtle)' }}> / {p.title}</span>
                    </div>
                    <div className="fp-icon-badge" style={{ background:`${p.accent}12`, border:`1px solid ${p.accent}25` }}>
                      <p.icon size={22} style={{ color:p.accent }}/>
                    </div>
                    <h2 className="fp-pillar-h2">{p.title}</h2>
                    <p className="fp-pillar-body">{p.desc}</p>
                    <ul className="fp-checklist">
                      {p.features.map(f => (
                        <li key={f}>
                          <div className="fp-check-icon">
                            <Check size={10} style={{ color:'#fff', flexShrink:0 }}/>
                          </div>
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </R>
                </div>
                <R delay={100}>
                  <div className="fp-graphic-shell" style={{ borderColor:`${p.accent}15` }}>{p.graphic}</div>
                </R>
              </div>
              {idx < PILLARS.length - 1 && <div className="fp-divider"/>}
            </section>
          );
        })}
      </div>

      {/* Platform capabilities */}
      <div className="fp-divider fp-divider-accent"/>
      <section className="fp-caps">
        <R className="fp-caps-header">
          <p className="fp-eyebrow">platform</p>
          <h2 className="fp-h2"><span className="fp-gradient-text">and everything else you need.</span></h2>
          <p className="fp-lead" style={{ maxWidth:520, fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>beyond the five pillars, stryda includes a complete set of platform capabilities included in every plan.</p>
        </R>
        <div className="fp-caps-grid">
          {PLATFORM_CAPS.map((c, i) => (
            <R key={c.title} delay={i * 50}>
              <div className="fp-cap-card" style={{ '--cap-accent': c.color } as React.CSSProperties}>
                <div className="fp-cap-accent-bar" style={{ background:`linear-gradient(90deg,${c.color},${c.color}60)` }}/>
                <div className="fp-cap-icon" style={{ background:`${c.color}12`, border:`1px solid ${c.color}20` }}>
                  <c.icon size={18} style={{ color:c.color }}/>
                </div>
                <h3 className="fp-cap-title">{c.title}</h3>
                <p className="fp-cap-desc">{c.desc}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* CTA */}
      <section className="fp-cta">
        <div className="fp-cta-bg"/>
        <R className="fp-cta-inner">
          <h2 className="fp-h2"><span className="fp-gradient-text">ready to build?</span></h2>
          <p className="fp-lead" style={{ marginBottom:'2rem', fontFamily: "'JetBrains Mono','Fira Code',monospace" }}>every feature above is included in every plan. no feature gating. no per-task fees.</p>
          <div style={{ display:'flex', flexWrap:'wrap', gap:12, justifyContent:'center' }}>
            <Link to="/login" className="fp-btn-primary">Start building free <ArrowRight size={14}/></Link>
            <Link to="/pricing" className="fp-btn-ghost">View pricing</Link>
          </div>
        </R>
      </section>

      <Footer/>
    </div>
  );
}

const PAGE_CSS = `
.fp { background:var(--lp-bg); color:var(--lp-text); font-family:'JetBrains Mono','Fira Code',monospace; overflow-x:hidden; }
.fp ::selection { background:var(--lp-selection-bg); color:var(--lp-selection-color); }
.grain { position:fixed; inset:0; pointer-events:none; z-index:9997; opacity:0; }
.fp-divider { height:1px; background:linear-gradient(90deg,transparent,var(--lp-border),transparent); max-width:1100px; margin:0 auto; }
.fp-divider-accent { background:linear-gradient(90deg,transparent,rgba(139,92,246,0.2),transparent); }

/* ===== HERO ===== */
.fp-hero { position:relative; padding:8rem 1.5rem 6rem; overflow:hidden; text-align:left; }
.fp-hero-bg { position:absolute; inset:0; background:
  radial-gradient(ellipse 80% 60% at 20% 40%, rgba(139,92,246,0.08) 0%, transparent 70%),
  radial-gradient(ellipse 60% 50% at 80% 30%, rgba(99,102,241,0.06) 0%, transparent 70%); }
.fp-hero-glow { position:absolute; border-radius:50%; filter:blur(80px); pointer-events:none; animation:fp-float 8s ease-in-out infinite; }
.fp-hero-glow-1 { width:500px; height:500px; top:-100px; left:5%; background:rgba(139,92,246,0.1); }
.fp-hero-glow-2 { width:400px; height:400px; top:50px; right:10%; background:rgba(99,102,241,0.07); animation-delay:-4s; animation-direction:reverse; }
@keyframes fp-float {
  0%,100% { transform:translateY(0) scale(1); }
  50% { transform:translateY(-20px) scale(1.05); }
}
.fp-hero-inner { position:relative; z-index:10; max-width:760px; margin:0 auto; }
.fp-eyebrow { font-size:11px; text-transform:lowercase; letter-spacing:0.2em; font-weight:600; margin-bottom:1.25rem; color:#8b5cf6; font-family:'JetBrains Mono','Fira Code',monospace; display:flex; align-items:center; }
.fp-gradient-text { background:linear-gradient(135deg,var(--lp-heading) 0%,#8b5cf6 50%,#6366f1 100%); -webkit-background-clip:text; -webkit-text-fill-color:transparent; background-clip:text; }
.fp-h1 { font-size:clamp(2.4rem,5vw,4.8rem); font-weight:400; line-height:1.1; letter-spacing:-0.03em; color:var(--lp-heading); margin-bottom:1.5rem; }
.fp-h1 em { font-family:'Instrument Serif',Georgia,serif; font-style:italic; color:#c4b5fd; -webkit-text-fill-color:#c4b5fd; }
.fp-h2 { font-size:clamp(1.8rem,3.5vw,3rem); font-weight:400; line-height:1.12; letter-spacing:-0.025em; color:var(--lp-heading); margin-bottom:1rem; }
.fp-lead { font-size:1rem; color:var(--lp-text); line-height:1.72; font-weight:300; max-width:640px; margin:0 auto 1.5rem; font-family:'JetBrains Mono','Fira Code',monospace; }

/* ===== SPINE ===== */
.fp-spine-wrap { position:relative; }
.fp-spine { position:absolute; left:50%; top:0; bottom:0; width:2px; background:linear-gradient(180deg,transparent 0%,rgba(139,92,246,0.15) 10%,rgba(99,102,241,0.15) 90%,transparent 100%); transform:translateX(-50%); z-index:0; }
@media(max-width:900px){ .fp-spine { display:none; } }

/* ===== PILLARS ===== */
.fp-pillar { position:relative; padding:5rem 1.5rem; overflow:hidden; }
.fp-pillar-grid { max-width:1160px; margin:0 auto; display:grid; grid-template-columns:1fr 1fr; gap:4.5rem; align-items:center; }
.fp-reverse { direction:rtl; }
.fp-reverse > * { direction:ltr; }
@media(max-width:900px){ .fp-pillar-grid,.fp-reverse { grid-template-columns:1fr !important; gap:2.5rem !important; direction:ltr !important; } .fp-reverse > * { direction:ltr !important; } }

.fp-num-badge { display:inline-flex; align-items:center; gap:0; font-size:10px; letter-spacing:0.15em; font-weight:600; padding:5px 14px; border-radius:999px; border:1px solid; margin-bottom:1.25rem; font-family:'JetBrains Mono','Fira Code',monospace; backdrop-filter:blur(4px); }
.fp-icon-badge { width:48px; height:48px; border-radius:14px; display:flex; align-items:center; justify-content:center; margin-bottom:1.25rem; transition:transform 0.3s, box-shadow 0.3s; }
.fp-icon-badge:hover { transform:scale(1.08); }
.fp-pillar-h2 { font-size:clamp(1.6rem,2.8vw,2.4rem); font-weight:400; line-height:1.15; letter-spacing:-0.02em; color:var(--lp-heading); margin-bottom:1rem; }
.fp-pillar-body { color:var(--lp-text); line-height:1.72; font-weight:300; font-size:0.95rem; margin-bottom:1.5rem; font-family:'JetBrains Mono','Fira Code',monospace; }

.fp-checklist { list-style:none; padding:0; margin:0; display:flex; flex-direction:column; gap:10px; }
.fp-checklist li { display:flex; align-items:flex-start; gap:10px; font-size:13px; color:var(--lp-text); line-height:1.5; font-weight:300; }
.fp-check-icon { width:18px; height:18px; min-width:18px; border-radius:5px; background:linear-gradient(135deg,#22c55e,#16a34a); display:flex; align-items:center; justify-content:center; margin-top:1px; }

.fp-graphic-shell { background:var(--lp-shell-bg); border:1px solid var(--lp-shell-border); border-radius:18px; padding:24px; box-shadow:0 24px 48px rgba(0,0,0,0.08),0 0 0 1px var(--lp-shell-border); backdrop-filter:blur(12px); transition:transform 0.5s cubic-bezier(0.16,1,0.3,1),box-shadow 0.5s; }
.fp-graphic-shell:hover { transform:translateY(-4px); box-shadow:0 32px 64px rgba(0,0,0,0.12),0 0 0 1px var(--lp-shell-border); }
.fp-flow-node { transition:transform 0.25s,box-shadow 0.25s; }
.fp-flow-node:hover { transform:translateX(4px); }

/* ===== PLATFORM CAPS ===== */
.fp-caps { padding:6rem 1.5rem; }
.fp-caps-header { text-align:left; max-width:640px; margin:0 auto 3.5rem; }
.fp-caps-grid { max-width:1100px; margin:0 auto; display:grid; grid-template-columns:repeat(3,1fr); gap:16px; }
@media(max-width:900px){.fp-caps-grid{grid-template-columns:1fr 1fr;}}
@media(max-width:600px){.fp-caps-grid{grid-template-columns:1fr;}}

.fp-cap-card { position:relative; overflow:hidden; background:var(--lp-card-bg); border:1px solid var(--lp-border); border-radius:16px; padding:24px 22px 22px; transition:border-color 0.4s,transform 0.4s cubic-bezier(0.16,1,0.3,1),box-shadow 0.4s; }
.fp-cap-card:hover { border-color:var(--lp-text); transform:translateY(-4px); box-shadow:0 20px 40px rgba(0,0,0,0.08); }
.fp-cap-accent-bar { position:absolute; top:0; left:0; right:0; height:3px; border-radius:16px 16px 0 0; opacity:0.7; transition:opacity 0.3s; }
.fp-cap-card:hover .fp-cap-accent-bar { opacity:1; }
.fp-cap-icon { width:40px; height:40px; border-radius:12px; display:flex; align-items:center; justify-content:center; margin-bottom:14px; transition:transform 0.3s; }
.fp-cap-card:hover .fp-cap-icon { transform:scale(1.1); }
.fp-cap-title { font-size:14px; font-weight:600; color:var(--lp-heading); margin-bottom:6px; }
.fp-cap-desc { font-size:12px; color:var(--lp-text); line-height:1.65; font-weight:300; }

/* ===== CTA ===== */
.fp-cta { position:relative; padding:8rem 1.5rem; text-align:left; overflow:hidden; }
.fp-cta-bg { position:absolute; inset:0; background:
  radial-gradient(ellipse 70% 50% at 30% 50%, rgba(139,92,246,0.06) 0%, transparent 70%),
  radial-gradient(ellipse 50% 40% at 70% 60%, rgba(99,102,241,0.05) 0%, transparent 70%); }
.fp-cta-inner { position:relative; z-index:10; max-width:600px; margin:0 auto; }

.fp-btn-primary { display:inline-flex; align-items:center; gap:8px; background:linear-gradient(135deg,#7c3aed,#6366f1); color:#fff; font-weight:600; font-size:14px; padding:14px 30px; border-radius:10px; text-decoration:none; transition:all 0.3s; font-family:'JetBrains Mono','Fira Code',monospace; box-shadow:0 4px 16px rgba(124,58,237,0.25); }
.fp-btn-primary:hover { transform:translateY(-2px); box-shadow:0 8px 24px rgba(124,58,237,0.35); }
.fp-btn-ghost { display:inline-flex; align-items:center; gap:8px; color:var(--lp-btn-ghost-text); font-weight:500; font-size:14px; padding:14px 24px; border-radius:10px; text-decoration:none; border:1px solid var(--lp-btn-ghost-border); transition:all 0.3s; font-family:'JetBrains Mono','Fira Code',monospace; }
.fp-btn-ghost:hover { color:var(--lp-heading); border-color:var(--lp-text); transform:translateY(-2px); }

.fp-memory-card { transition:transform 0.25s,box-shadow 0.25s; }
.fp-memory-card:hover { transform:translateY(-2px); }
`;
