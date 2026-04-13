import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { ArrowRight, Play, Check, X, Workflow, Users, DollarSign, Brain, BookOpen, Store, Shield, Zap, Clock } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import LandingNav from './landing/LandingNav';
import Footer from '../components/common/Footer';

/* ─── intersection reveal ─── */
function useReveal(threshold = 0.08) {
  const ref = useRef<HTMLDivElement>(null);
  const [v, setV] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const obs = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) { setV(true); obs.disconnect(); } },
      { threshold },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [threshold]);
  return { ref, v };
}

function R({ children, delay = 0, className = '' }: { children: React.ReactNode; delay?: number; className?: string }) {
  const { ref, v } = useReveal();
  return (
    <div ref={ref} className={className} style={{
      opacity: v ? 1 : 0,
      transform: v ? 'translateY(0)' : 'translateY(20px)',
      transition: `opacity 0.7s cubic-bezier(0.25,1,0.5,1) ${delay}ms, transform 0.7s cubic-bezier(0.25,1,0.5,1) ${delay}ms`,
    }}>{children}</div>
  );
}

/* ══════════════════════════════════════════════
   LIVE EXECUTION ENGINE TERMINAL
   engine.py: execute_workflow() topological walk
══════════════════════════════════════════════ */
function EngineTerminal() {
  const [frame, setFrame] = useState(0);
  const fRef = useRef(0);

  const FRAMES = [
    { node: -1, phase: 'boot',     log: 'POST /runs/f8a3c1/exec', logColor: '#7aada0' },
    { node: -1, phase: 'boot',     log: 'execute_workflow(run_id="f8a3c1")', logColor: '#9c998f' },
    { node: -1, phase: 'boot',     log: '_topological_sort() -> [trigger, llm, hitl, action]', logColor: '#c8a96e' },
    { node:  0, phase: 'running',  log: 'Node[0] webhook_trigger -> COMPLETED  0ms', logColor: '#6aad72' },
    { node:  1, phase: 'running',  log: 'Node[1] ai_action -> call_claude(claude-sonnet-4)', logColor: '#c8a96e' },
    { node:  1, phase: 'running',  log: '  input_tokens=412  output_tokens=318', logColor: '#9c998f' },
    { node:  1, phase: 'running',  log: '  cost=$0.0063  accumulated=$0.0063', logColor: '#c4a44a' },
    { node:  1, phase: 'done',     log: 'Node[1] -> COMPLETED  1.4s', logColor: '#6aad72' },
    { node:  2, phase: 'gate',     log: 'Node[2] requiresApproval=True -> gate check', logColor: '#c4a44a' },
    { node:  2, phase: 'gate',     log: '  Serializing node_results -> Firestore', logColor: '#c4a44a' },
    { node:  2, phase: 'paused',   log: '  run.status = "waiting_approval"', logColor: '#c47060' },
    { node:  2, phase: 'paused',   log: '  notify() -> Slack #ops + email', logColor: '#9c998f' },
    { node:  2, phase: 'paused',   log: '  ... awaiting human decision ...', logColor: '#4a4740' },
    { node:  2, phase: 'approved', log: 'POST /approvals/f8a3c1/approve', logColor: '#7aada0' },
    { node:  2, phase: 'approved', log: '  idempotency_key OK', logColor: '#9c998f' },
    { node:  3, phase: 'resume',   log: 'Resuming from Node[3] send_email', logColor: '#c8a96e' },
    { node:  3, phase: 'done',     log: 'Node[3] -> COMPLETED  0.3s', logColor: '#6aad72' },
    { node: -1, phase: 'complete', log: 'run.status="completed"  total_cost=$0.0063', logColor: '#7aada0' },
  ];

  const [logs, setLogs] = useState<typeof FRAMES>([]);

  useEffect(() => {
    const iv = setInterval(() => {
      fRef.current = (fRef.current + 1);
      const f = fRef.current;
      const idx = f % (FRAMES.length + 4);
      if (idx === 0) { setLogs([]); setFrame(-1); return; }
      if (idx < FRAMES.length) {
        const cur = FRAMES[idx];
        setFrame(idx);
        setLogs(prev => [...prev, cur].slice(-8));
      }
    }, 650);
    return () => clearInterval(iv);
  }, []);

  const cur = FRAMES[frame] ?? FRAMES[0];

  const NODES = [
    { id: 'trigger', label: 'webhook_trigger', color: '#7aada0', sym: 'Z' },
    { id: 'llm',     label: 'ai_action',       color: '#c8a96e', sym: 'A' },
    { id: 'hitl',    label: 'hitl_gate',        color: '#c4a44a', sym: 'H' },
    { id: 'action',  label: 'send_email',       color: '#6aad72', sym: 'S' },
  ];

  return (
    <div className="g-shell" role="region" aria-label="Workflow execution terminal animation">
      <div className="g-bar">
        <span className="g-dots"><i className="gd r"/><i className="gd y"/><i className="gd g"/></span>
        <span className="g-title">engine.py — execute_workflow()</span>
        <span className={`g-badge ${cur.phase === 'complete' ? 'gc' : cur.phase === 'paused' ? 'gy' : cur.phase === 'gate' ? 'go' : 'gm'}`}>
          {cur.phase === 'complete' ? 'done' : cur.phase === 'paused' ? 'waiting' : cur.phase === 'gate' ? 'gate' : 'running'}
        </span>
      </div>

      <div style={{ display:'flex', alignItems:'center', padding:'16px 14px', gap:0, overflowX:'auto' }}>
        {NODES.map((n, i) => {
          const isActive = cur.node === i;
          const isDone   = cur.node > i || cur.phase === 'complete';
          const isPaused = i === 2 && (cur.phase === 'paused' || cur.phase === 'gate');
          return (
            <div key={n.id} style={{ display:'flex', alignItems:'center' }}>
              <div style={{
                display:'flex', alignItems:'center', gap:8,
                padding:'9px 13px', borderRadius:10, minWidth:136, position:'relative',
                border: `1px solid ${isActive||isPaused ? n.color+'50' : isDone ? n.color+'25' : 'rgba(255,255,255,0.06)'}`,
                background: isActive ? `${n.color}12` : isDone ? `${n.color}07` : 'rgba(255,255,255,0.015)',
                boxShadow: isActive ? `0 0 20px ${n.color}25` : 'none',
                transform: isActive ? 'scale(1.04)' : 'scale(1)',
                transition: 'all 0.35s cubic-bezier(0.16,1,0.3,1)',
              }}>
                <span style={{ fontSize:14, fontWeight:600, color: isActive ? n.color : isDone ? n.color+'90' : '#4a4740', transition:'color 0.35s', fontFamily:'monospace' }}>{n.sym}</span>
                <div>
                  <div style={{ fontSize:10.5, color: isActive ? '#d8d4cc' : isDone ? '#9c998f' : '#4a4740', transition:'color 0.35s', whiteSpace:'nowrap' }}>{n.label}</div>
                  <div style={{ fontSize:9, letterSpacing:'0.1em', color: isActive ? n.color : '#4a4740', transition:'color 0.35s' }}>
                    {isActive ? (isPaused ? 'PAUSED' : 'RUNNING') : isDone ? 'DONE' : 'PENDING'}
                  </div>
                </div>
              </div>
              {i < NODES.length - 1 && (
                <div style={{ display:'flex', alignItems:'center', width:36, flexShrink:0 }}>
                  <div style={{ flex:1, height:1, background: cur.node > i || cur.phase==='complete' ? NODES[i].color : '#2a2a28', transition:'background 0.5s' }}/>
                  <svg width="5" height="8" viewBox="0 0 5 8" aria-hidden="true"><path d="M0 0L5 4L0 8" fill="none" stroke={cur.node > i || cur.phase==='complete' ? NODES[i].color : '#2a2a28'} strokeWidth="1.3"/></svg>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ borderTop:'1px solid rgba(255,255,255,0.04)' }}>
        <div style={{ display:'flex', alignItems:'center', gap:6, padding:'6px 12px', borderBottom:'1px solid rgba(255,255,255,0.03)', background:'rgba(255,255,255,0.01)' }}>
          <span style={{ width:5, height:5, borderRadius:'50%', background:'#6aad72', display:'block', animation:'gPulse 1.5s ease-in-out infinite' }}/>
          <span style={{ fontSize:10, color:'#4a4740', fontFamily:'monospace' }}>stdout</span>
        </div>
        <div style={{ padding:'10px 12px', minHeight:130, maxHeight:148, overflow:'hidden', fontFamily:'"JetBrains Mono","Fira Code",monospace' }}>
          {logs.map((l, i) => (
            <div key={i} style={{ fontSize:10.5, lineHeight:1.65, color:l.logColor, opacity:0.35 + (i/logs.length)*0.65, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
              <span style={{ color:'#4a4740', marginRight:6 }}>{'>'}</span>{l.log}
            </div>
          ))}
          <div style={{ display:'flex', alignItems:'center', gap:5, marginTop:2 }}>
            <span style={{ color:'#4a4740', fontFamily:'monospace' }}>{'>'}</span>
            <span style={{ color:'#c8a96e', animation:'gBlink 1s step-end infinite', fontFamily:'monospace' }}>_</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════
   MAIN PAGE
══════════════════════════════════════════════ */
export default function LandingPage() {
  const { guestLogin, loading, error, user } = useAuthStore();
  const navigate = useNavigate();

  useEffect(() => {
    if (user?.isGuest) navigate('/dashboard');
  }, [user, navigate]);

  const features = [
    { Icon: Workflow, title: 'AI Workflows', desc: 'Visual builder with 30+ node types. Drag, connect, deploy.' },
    { Icon: Users, title: 'Human-in-the-Loop', desc: 'Approval gates on any node. AI proposes, humans decide.' },
    { Icon: DollarSign, title: 'Cost Control', desc: 'Per-run, daily, and monthly budgets. Never an unexpected bill.' },
    { Icon: Brain, title: 'CRM & Memory', desc: 'Every customer interaction remembered. Context-aware responses.' },
    { Icon: BookOpen, title: 'Knowledge Base', desc: 'Upload docs, PDFs, websites. AI retrieves what it needs.' },
    { Icon: Store, title: 'Marketplace', desc: 'Pre-built templates. One-click import. Ship in minutes.' },
  ];

  const comparisonRows = [
    { feature: 'AI-native workflows', zapier: false, stryda: true },
    { feature: 'Human approval gates', zapier: false, stryda: true },
    { feature: 'Per-run cost tracking', zapier: false, stryda: true },
    { feature: 'Built-in memory / CRM', zapier: false, stryda: true },
    { feature: 'Bring your own API keys', zapier: false, stryda: true },
    { feature: 'Self-hostable', zapier: false, stryda: true },
    { feature: 'Visual workflow builder', zapier: true, stryda: true },
    { feature: 'App integrations', zapier: true, stryda: true },
  ];

  return (
    <div className="lp landing-root" role="main">
      <style>{GLOBAL_CSS}</style>
      <LandingNav />

      {/* ══════ HERO ══════ */}
      <section className="lp-hero" aria-label="Hero">
        <div className="lp-hero-aurora" />
        <div className="lp-hero-inner">
          <R>
            <h1 className="lp-hero-h1">
              Automate Everything.<br />
              <span className="lp-hero-italic">Control Everything.</span>
            </h1>
          </R>
          <R delay={120}>
            <p className="lp-hero-sub">
              AI workflow automation with human-in-the-loop approval, real-time cost tracking, and built-in memory. The platform teams trust when AI decisions matter.
            </p>
          </R>
          <R delay={200}>
            <div className="lp-hero-ctas">
              <button onClick={() => guestLogin()} disabled={loading} className="lp-btn-fill" aria-label="Start free trial">
                {loading ? 'Loading...' : 'Start Free'} <ArrowRight size={15} aria-hidden="true" />
              </button>
              <Link to="/how-it-works" className="lp-btn-outline" aria-label="Watch product demo">
                <Play size={14} aria-hidden="true" /> Watch Demo
              </Link>
            </div>
          </R>
          {error && <div className="lp-error" role="alert">{error}</div>}
          <R delay={300}>
            <div className="lp-trust">
              <span className="lp-trust-label">Trusted by 500+ teams</span>
              <div className="lp-trust-logos">
                {['Acme Corp', 'Globex', 'Initech', 'Hooli', 'Pied Piper'].map(name => (
                  <div key={name} className="lp-trust-logo">{name}</div>
                ))}
              </div>
            </div>
          </R>
        </div>
      </section>

      {/* ══════ SOCIAL PROOF METRICS ══════ */}
      <section className="lp-metrics-section" aria-label="Platform metrics">
        <div className="lp-metrics-row">
          {[
            { value: '10,000+', label: 'Workflows Built' },
            { value: '99.9%', label: 'Uptime SLA' },
            { value: '50ms', label: 'Avg Response' },
            { value: 'SOC 2', label: 'Compliant' },
          ].map((m, i) => (
            <R key={m.label} delay={i * 80}>
              <div className="lp-metric">
                <span className="lp-metric-value">{m.value}</span>
                <span className="lp-metric-label">{m.label}</span>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* ══════ ENGINE TERMINAL (visual centerpiece) ══════ */}
      <section className="lp-terminal-section" aria-label="Live engine preview">
        <R>
          <p className="lp-section-label">Live Engine Preview</p>
          <h2 className="lp-section-h2">See what happens under the hood</h2>
        </R>
        <R delay={100}>
          <div className="lp-terminal-wrap">
            <EngineTerminal />
          </div>
        </R>
      </section>

      {/* ══════ FEATURES GRID ══════ */}
      <section className="lp-features-section" aria-label="Platform capabilities">
        <R>
          <p className="lp-section-label">Capabilities</p>
          <h2 className="lp-section-h2">Everything you need, nothing you don't</h2>
        </R>
        <div className="lp-features-grid">
          {features.map((f, i) => (
            <R key={f.title} delay={i * 60}>
              <div className="lp-feature-card">
                <div className="lp-feature-icon">
                  <f.Icon size={20} aria-hidden="true" />
                </div>
                <h3 className="lp-feature-title">{f.title}</h3>
                <p className="lp-feature-desc">{f.desc}</p>
              </div>
            </R>
          ))}
        </div>
      </section>

      {/* ══════ COMPARISON TABLE ══════ */}
      <section className="lp-compare-section" aria-label="Feature comparison">
        <R>
          <p className="lp-section-label">Compare</p>
          <h2 className="lp-section-h2">Why teams switch from Zapier</h2>
        </R>
        <R delay={100}>
          <div className="lp-compare-table-wrap">
            <table className="lp-compare-table">
              <thead>
                <tr>
                  <th className="lp-compare-th lp-compare-th-feature">Feature</th>
                  <th className="lp-compare-th lp-compare-th-other">Zapier</th>
                  <th className="lp-compare-th lp-compare-th-stryda">Stryda</th>
                </tr>
              </thead>
              <tbody>
                {comparisonRows.map(row => (
                  <tr key={row.feature} className="lp-compare-row">
                    <td className="lp-compare-td lp-compare-td-feature">{row.feature}</td>
                    <td className="lp-compare-td lp-compare-td-other">
                      {row.zapier ? <Check size={16} className="lp-check-muted" aria-hidden="true" /> : <X size={16} className="lp-x-mark" aria-hidden="true" />}
                      <span className="sr-only">{row.zapier ? 'Yes' : 'No'}</span>
                    </td>
                    <td className="lp-compare-td lp-compare-td-stryda">
                      <Check size={16} className="lp-check-stryda" aria-hidden="true" />
                      <span className="sr-only">Yes</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </R>
      </section>

      {/* ══════ BOTTOM CTA ══════ */}
      <section className="lp-cta-section" aria-label="Get started">
        <div className="lp-cta-glow" />
        <R>
          <h2 className="lp-cta-h2">Ready to automate?</h2>
          <p className="lp-cta-sub">Start free — no credit card required.</p>
          <div className="lp-hero-ctas" style={{ justifyContent: 'center' }}>
            <button onClick={() => guestLogin()} disabled={loading} className="lp-btn-fill lp-btn-fill-glow" aria-label="Get started for free">
              {loading ? 'Loading...' : 'Get Started'} <ArrowRight size={15} aria-hidden="true" />
            </button>
            <Link to="/pricing" className="lp-btn-outline" aria-label="View pricing plans">
              View Pricing
            </Link>
          </div>
        </R>
      </section>

      <Footer />
    </div>
  );
}

/* ══════════════════════════════════════════════
   CSS
══════════════════════════════════════════════ */
const GLOBAL_CSS = `
/* ─ root ─ */
.lp {
  background: var(--lp-bg);
  color: var(--lp-text);
  font-family: 'DM Sans', system-ui, sans-serif;
  overflow-x: hidden;
}

/* ─ animations ─ */
@keyframes gPulse { 0%,100%{opacity:0.5;transform:scale(0.95)} 50%{opacity:1;transform:scale(1.05)} }
@keyframes gBlink { 0%,100%{opacity:1} 50%{opacity:0} }
@keyframes auroraShift {
  0% { filter:blur(80px) hue-rotate(0deg); opacity:0.7; }
  50% { filter:blur(100px) hue-rotate(12deg); opacity:0.5; }
  100% { filter:blur(80px) hue-rotate(-8deg); opacity:0.7; }
}

/* ═══════════════════════
   HERO
═══════════════════════ */
.lp-hero {
  position: relative;
  min-height: 92vh;
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 8rem 1.5rem 4rem;
  overflow: hidden;
}
.lp-hero-aurora {
  position: absolute; inset: 0; z-index: 0; pointer-events: none;
  background:
    radial-gradient(ellipse 55% 45% at 25% 50%, rgba(139,92,246, var(--lp-aurora-opacity)) 0%, transparent 70%),
    radial-gradient(ellipse 45% 40% at 65% 35%, rgba(6,182,212, var(--lp-aurora-opacity)) 0%, transparent 70%),
    radial-gradient(ellipse 35% 45% at 75% 70%, rgba(245,158,11, var(--lp-aurora-opacity)) 0%, transparent 70%);
  animation: auroraShift 14s ease-in-out infinite alternate;
}
.lp-hero-inner {
  position: relative;
  z-index: 1;
  max-width: 780px;
  margin: 0 auto;
}
.lp-hero-h1 {
  font-family: 'Instrument Serif', Georgia, serif;
  font-size: clamp(2.8rem, 6.5vw, 4.8rem);
  font-weight: 400;
  line-height: 1.08;
  letter-spacing: -0.025em;
  color: var(--lp-heading);
  margin-bottom: 1.5rem;
}
.lp-hero-italic {
  font-style: italic;
  background: linear-gradient(135deg, #a78bfa 0%, #38bdf8 50%, #fbbf24 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
}
.lp-hero-sub {
  font-size: 1.05rem;
  line-height: 1.7;
  color: var(--lp-text);
  max-width: 560px;
  margin: 0 auto 2.5rem;
}
.lp-hero-ctas {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 14px;
  flex-wrap: wrap;
  margin-bottom: 3.5rem;
}
.lp-error {
  background: rgba(239,68,68,0.08);
  border: 1px solid rgba(239,68,68,0.15);
  color: #f87171;
  padding: 10px 18px;
  border-radius: 8px;
  font-size: 13px;
  margin-bottom: 1.5rem;
  display: inline-block;
}

/* Buttons */
.lp-btn-fill {
  display: inline-flex; align-items: center; gap: 8px;
  background: var(--lp-btn-primary-bg);
  color: var(--lp-btn-primary-text);
  font-weight: 500; font-size: 14px;
  padding: 13px 28px; border-radius: 10px;
  border: none; cursor: pointer;
  font-family: 'DM Sans', system-ui, sans-serif;
  transition: all 0.2s ease;
  box-shadow: 0 1px 3px rgba(0,0,0,0.1);
}
.lp-btn-fill:hover {
  opacity: 0.92;
  transform: translateY(-1px);
  box-shadow: 0 6px 20px rgba(0,0,0,0.15);
}
.lp-btn-fill:active { transform: translateY(0); }
.lp-btn-fill:disabled { opacity: 0.5; cursor: not-allowed; }
.lp-btn-fill-glow { box-shadow: 0 2px 8px rgba(0,0,0,0.1), 0 0 40px rgba(139,92,246,0.12); }

.lp-btn-outline {
  display: inline-flex; align-items: center; gap: 8px;
  color: var(--lp-btn-ghost-text);
  font-weight: 400; font-size: 14px;
  padding: 13px 28px; border-radius: 10px;
  cursor: pointer; background: none;
  border: 1px solid var(--lp-btn-ghost-border);
  font-family: 'DM Sans', system-ui, sans-serif;
  transition: all 0.2s ease;
  text-decoration: none;
}
.lp-btn-outline:hover {
  border-color: var(--lp-heading);
  color: var(--lp-heading);
  background: var(--lp-card-bg);
  box-shadow: 0 2px 10px rgba(0,0,0,0.06);
}

/* Trust bar */
.lp-trust {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
}
.lp-trust-label {
  font-size: 12px;
  color: var(--lp-subtle);
  text-transform: uppercase;
  letter-spacing: 0.12em;
  font-weight: 500;
}
.lp-trust-logos {
  display: flex;
  align-items: center;
  gap: 24px;
  flex-wrap: wrap;
  justify-content: center;
}
.lp-trust-logo {
  padding: 8px 20px;
  border-radius: 6px;
  background: var(--lp-card-bg);
  border: 1px solid var(--lp-border);
  font-size: 12px;
  font-weight: 500;
  color: var(--lp-subtle);
  letter-spacing: 0.02em;
  opacity: 0.6;
  transition: opacity 0.2s;
}
.lp-trust-logo:hover { opacity: 1; }

/* ═══════════════════════
   METRICS
═══════════════════════ */
.lp-metrics-section {
  padding: 0 1.5rem;
  position: relative;
}
.lp-metrics-section::before {
  content: '';
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  top: 0;
  width: min(1080px, 100%);
  height: 1px;
  background: var(--lp-border);
}
.lp-metrics-row {
  max-width: 1080px;
  margin: 0 auto;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  border: 1px solid var(--lp-border);
  border-radius: 12px;
  overflow: hidden;
  background: var(--lp-card-bg);
  transform: translateY(-32px);
}
.lp-metric {
  padding: 2rem 1.5rem;
  text-align: center;
  position: relative;
}
.lp-metric:not(:last-child)::after {
  content: '';
  position: absolute;
  right: 0;
  top: 20%;
  height: 60%;
  width: 1px;
  background: var(--lp-border);
}
.lp-metric-value {
  display: block;
  font-family: 'DM Sans', system-ui, sans-serif;
  font-size: 1.75rem;
  font-weight: 700;
  color: var(--lp-heading);
  letter-spacing: -0.02em;
  margin-bottom: 4px;
}
.lp-metric-label {
  display: block;
  font-size: 12px;
  color: var(--lp-subtle);
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
@media(max-width:640px) {
  .lp-metrics-row { grid-template-columns: repeat(2, 1fr); }
  .lp-metric:nth-child(2)::after { display: none; }
  .lp-metric:nth-child(1),
  .lp-metric:nth-child(2) { border-bottom: 1px solid var(--lp-border); }
}

/* ═══════════════════════
   SECTION SHARED
═══════════════════════ */
.lp-section-label {
  font-size: 11px;
  color: var(--lp-text);
  text-transform: uppercase;
  letter-spacing: 0.12em;
  font-weight: 500;
  margin-bottom: 0.75rem;
  text-align: center;
}
.lp-section-h2 {
  font-family: 'Instrument Serif', Georgia, serif;
  font-size: clamp(1.6rem, 3vw, 2.4rem);
  font-weight: 400;
  line-height: 1.25;
  letter-spacing: -0.015em;
  color: var(--lp-heading);
  margin-bottom: 1rem;
  text-align: center;
}

/* ═══════════════════════
   ENGINE TERMINAL SECTION
═══════════════════════ */
.lp-terminal-section {
  padding: 4rem 1.5rem 6rem;
  max-width: 1080px;
  margin: 0 auto;
}
.lp-terminal-wrap {
  margin-top: 2rem;
  border-radius: 12px;
  overflow: hidden;
  box-shadow: 0 8px 40px rgba(0,0,0,0.08), 0 0 80px rgba(139,92,246,0.06);
}

/* shared graphic shell */
.g-shell {
  background: var(--lp-shell-bg);
  border: 1px solid var(--lp-shell-border);
  border-radius: 10px; overflow: hidden;
  font-family: 'JetBrains Mono','Fira Code', monospace; font-size: 12px;
  box-shadow: 0 4px 24px rgba(0,0,0,0.06), 0 0 0 1px var(--lp-shell-border);
  transition: box-shadow 0.3s ease;
}
.g-shell:hover { box-shadow: 0 8px 40px rgba(0,0,0,0.1), 0 0 0 1px var(--lp-shell-border); }
.g-bar { display: flex; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid var(--lp-shell-border); background: var(--lp-shell-bar); }
.g-dots { display: flex; gap: 5px; align-items: center; }
.gd { display: block; width: 10px; height: 10px; border-radius: 50%; }
.gd.r { background: #71717a; opacity: 0.5; }
.gd.y { background: #52525b; opacity: 0.5; }
.gd.g { background: #a1a1aa; opacity: 0.5; }
.g-title { font-size: 11px; color: var(--lp-subtle); flex: 1; margin-left: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.g-badge { font-size: 10px; padding: 2px 8px; border-radius: 999px; border: 1px solid; font-weight: 500; flex-shrink: 0; }
.gm { color: #a1a1aa; border-color: rgba(161,161,170,0.2); background: rgba(161,161,170,0.05); }
.gc { color: #d4d4d8; border-color: rgba(212,212,216,0.2); background: rgba(212,212,216,0.05); }
.gy { color: #a1a1aa; border-color: rgba(161,161,170,0.2); background: rgba(161,161,170,0.05); }
.go { color: #71717a; border-color: rgba(113,113,122,0.2); background: rgba(113,113,122,0.05); }
.gi { color: #3f3f46; border-color: rgba(63,63,70,0.3); background: transparent; }

/* ═══════════════════════
   FEATURES GRID
═══════════════════════ */
.lp-features-section {
  padding: 6rem 1.5rem 7rem;
  max-width: 1080px;
  margin: 0 auto;
}
.lp-features-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 1px;
  background: var(--lp-border);
  border-radius: 12px;
  overflow: hidden;
  margin-top: 3rem;
}
.lp-feature-card {
  background: var(--lp-card-bg);
  padding: 2rem 1.75rem;
  transition: all 0.3s cubic-bezier(0.25,1,0.5,1);
  position: relative;
}
.lp-feature-card:hover {
  background: var(--lp-shell-bg);
  transform: translateY(-3px);
  box-shadow: 0 12px 32px rgba(0,0,0,0.08);
  z-index: 1;
}
.lp-feature-icon {
  width: 40px; height: 40px;
  border-radius: 10px;
  display: flex; align-items: center; justify-content: center;
  background: rgba(139,92,246,0.08);
  color: var(--lp-heading);
  margin-bottom: 16px;
  transition: transform 0.3s ease;
}
.lp-feature-card:hover .lp-feature-icon { transform: scale(1.1); }
.lp-feature-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--lp-heading);
  margin-bottom: 6px;
  font-family: 'DM Sans', system-ui, sans-serif;
}
.lp-feature-desc {
  font-size: 13px;
  color: var(--lp-text);
  line-height: 1.6;
}
@media(max-width:768px) { .lp-features-grid { grid-template-columns: 1fr; } }

/* ═══════════════════════
   COMPARISON TABLE
═══════════════════════ */
.lp-compare-section {
  padding: 6rem 1.5rem 7rem;
  max-width: 720px;
  margin: 0 auto;
  position: relative;
}
.lp-compare-table-wrap {
  margin-top: 2.5rem;
  border: 1px solid var(--lp-border);
  border-radius: 12px;
  overflow: hidden;
  background: var(--lp-card-bg);
}
.lp-compare-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}
.lp-compare-th {
  padding: 14px 20px;
  text-align: left;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--lp-subtle);
  border-bottom: 1px solid var(--lp-border);
}
.lp-compare-th-feature { width: 55%; }
.lp-compare-th-other { width: 22%; text-align: center; }
.lp-compare-th-stryda {
  width: 23%;
  text-align: center;
  color: var(--lp-heading);
  background: rgba(139,92,246,0.04);
}
.lp-compare-row { transition: background 0.15s; }
.lp-compare-row:hover { background: var(--lp-shell-bg); }
.lp-compare-td {
  padding: 13px 20px;
  border-bottom: 1px solid var(--lp-border);
}
.lp-compare-td-feature {
  color: var(--lp-heading);
  font-weight: 400;
}
.lp-compare-td-other { text-align: center; }
.lp-compare-td-stryda {
  text-align: center;
  background: rgba(139,92,246,0.03);
}
.lp-compare-row:last-child .lp-compare-td { border-bottom: none; }
.lp-check-muted { color: var(--lp-subtle); display: inline-block; }
.lp-x-mark { color: #9c998f; opacity: 0.4; display: inline-block; }
.lp-check-stryda { color: #8b5cf6; display: inline-block; }

/* ═══════════════════════
   BOTTOM CTA
═══════════════════════ */
.lp-cta-section {
  position: relative;
  padding: 8rem 1.5rem;
  text-align: center;
  overflow: hidden;
  border-top: 1px solid var(--lp-border);
}
.lp-cta-glow {
  position: absolute; inset: 0; z-index: 0; pointer-events: none;
  background:
    radial-gradient(ellipse 70% 50% at 50% 80%, rgba(139,92,246,0.06) 0%, transparent 60%),
    radial-gradient(ellipse 50% 40% at 30% 20%, rgba(6,182,212,0.03) 0%, transparent 50%),
    radial-gradient(ellipse 50% 40% at 70% 20%, rgba(245,158,11,0.03) 0%, transparent 50%);
}
.lp-cta-h2 {
  font-family: 'Instrument Serif', Georgia, serif;
  font-size: clamp(2rem, 4.5vw, 3.2rem);
  font-weight: 400;
  line-height: 1.15;
  letter-spacing: -0.02em;
  color: var(--lp-heading);
  margin-bottom: 1rem;
  position: relative;
  z-index: 1;
}
.lp-cta-sub {
  font-size: 15px;
  color: var(--lp-text);
  margin-bottom: 2.5rem;
  position: relative;
  z-index: 1;
}
`;
