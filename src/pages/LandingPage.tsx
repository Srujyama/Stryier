import { Link } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { ArrowRight, Play, Check, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import LandingNav from './landing/LandingNav';
import Footer from '../components/common/Footer';

/* ─── scroll Y ─── */
function useScrollY() {
  const [y, setY] = useState(0);
  useEffect(() => {
    const h = () => setY(window.scrollY);
    window.addEventListener('scroll', h, { passive: true });
    return () => window.removeEventListener('scroll', h);
  }, []);
  return y;
}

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

  /* 18-frame cinematic sequence */
  const FRAMES = [
    { node: -1, phase: 'boot',     log: 'POST /runs/f8a3c1/exec', logColor: '#7aada0' },
    { node: -1, phase: 'boot',     log: 'execute_workflow(run_id="f8a3c1")', logColor: '#9c998f' },
    { node: -1, phase: 'boot',     log: '_topological_sort() → [trigger, llm, hitl, action]', logColor: '#c8a96e' },
    { node:  0, phase: 'running',  log: 'Node[0] webhook_trigger → COMPLETED  0ms', logColor: '#6aad72' },
    { node:  1, phase: 'running',  log: 'Node[1] ai_action → call_claude(claude-sonnet-4)', logColor: '#c8a96e' },
    { node:  1, phase: 'running',  log: '  input_tokens=412  output_tokens=318', logColor: '#9c998f' },
    { node:  1, phase: 'running',  log: '  cost=$0.0063  accumulated=$0.0063', logColor: '#c4a44a' },
    { node:  1, phase: 'done',     log: 'Node[1] → COMPLETED  1.4s', logColor: '#6aad72' },
    { node:  2, phase: 'gate',     log: 'Node[2] requiresApproval=True → gate check', logColor: '#c4a44a' },
    { node:  2, phase: 'gate',     log: '  Serializing node_results → Firestore', logColor: '#c4a44a' },
    { node:  2, phase: 'paused',   log: '  run.status = "waiting_approval"  ⏸', logColor: '#c47060' },
    { node:  2, phase: 'paused',   log: '  notify() → Slack #ops + email', logColor: '#9c998f' },
    { node:  2, phase: 'paused',   log: '  ... awaiting human decision ...', logColor: '#4a4740' },
    { node:  2, phase: 'approved', log: 'POST /approvals/f8a3c1/approve', logColor: '#7aada0' },
    { node:  2, phase: 'approved', log: '  idempotency_key OK — first approve', logColor: '#9c998f' },
    { node:  3, phase: 'resume',   log: 'Resuming from Node[3] send_email', logColor: '#c8a96e' },
    { node:  3, phase: 'done',     log: 'Node[3] → COMPLETED  0.3s', logColor: '#6aad72' },
    { node: -1, phase: 'complete', log: 'run.status="completed"  total_cost=$0.0063  ✓', logColor: '#7aada0' },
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
    { id: 'trigger', label: 'webhook_trigger', color: '#7aada0', sym: '⚡' },
    { id: 'llm',     label: 'ai_action',       color: '#c8a96e', sym: '◈' },
    { id: 'hitl',    label: 'hitl_gate',        color: '#c4a44a', sym: '◉' },
    { id: 'action',  label: 'send_email',       color: '#6aad72', sym: '→' },
  ];

  return (
    <div className="g-shell">
      <div className="g-bar">
        <span className="g-dots"><i className="gd r"/><i className="gd y"/><i className="gd g"/></span>
        <span className="g-title">engine.py — execute_workflow()</span>
        <span className={`g-badge ${cur.phase === 'complete' ? 'gc' : cur.phase === 'paused' ? 'gy' : cur.phase === 'gate' ? 'go' : 'gm'}`}>
          {cur.phase === 'complete' ? '✓ done' : cur.phase === 'paused' ? '⏸ waiting' : cur.phase === 'gate' ? '⚑ gate' : '● running'}
        </span>
      </div>

      {/* Node pipeline */}
      <div style={{ display:'flex', alignItems:'center', padding:'16px 14px', gap:0, overflowX:'auto' }}>
        {NODES.map((n, i) => {
          const isActive = cur.node === i;
          const isDone   = cur.node > i || cur.phase === 'complete';
          const isPaused = i === 2 && (cur.phase === 'paused' || cur.phase === 'gate');
          const isResume = i === 2 && cur.phase === 'approved';
          return (
            <div key={n.id} style={{ display:'flex', alignItems:'center' }}>
              <div style={{
                display:'flex', alignItems:'center', gap:8,
                padding:'9px 13px', borderRadius:10, minWidth:136, position:'relative',
                border: `1px solid ${isActive||isPaused||isResume ? n.color+'50' : isDone ? n.color+'25' : 'rgba(255,255,255,0.06)'}`,
                background: isActive ? `${n.color}12` : isDone ? `${n.color}07` : 'rgba(255,255,255,0.015)',
                boxShadow: isActive ? `0 0 20px ${n.color}25` : 'none',
                transform: isActive ? 'scale(1.04)' : 'scale(1)',
                transition: 'all 0.35s cubic-bezier(0.16,1,0.3,1)',
              }}>
                <span style={{ fontSize:16, color: isActive ? n.color : isDone ? n.color+'90' : '#4a4740', transition:'color 0.35s' }}>{n.sym}</span>
                <div>
                  <div style={{ fontSize:10.5, color: isActive ? '#d8d4cc' : isDone ? '#9c998f' : '#4a4740', transition:'color 0.35s', whiteSpace:'nowrap' }}>{n.label}</div>
                  <div style={{ fontSize:9, letterSpacing:'0.1em', color: isActive ? n.color : '#4a4740', transition:'color 0.35s' }}>
                    {isActive ? (isPaused ? 'PAUSED' : 'RUNNING') : isDone ? 'DONE' : 'PENDING'}
                  </div>
                </div>
                {(isDone && !isPaused) && <span style={{ position:'absolute', top:-7, right:-7, fontSize:9, background:'#6aad7220', border:'1px solid #6aad7235', color:'#6aad72', padding:'2px 5px', borderRadius:999 }}>✓</span>}
                {isPaused && <span style={{ position:'absolute', top:-7, right:-7, fontSize:9, background:'#c4a44a20', border:'1px solid #c4a44a35', color:'#c4a44a', padding:'2px 5px', borderRadius:999, animation:'gPulse 1s ease-in-out infinite' }}>⏸</span>}
                {isActive && !isPaused && <span style={{ position:'absolute', top:-7, right:-7, fontSize:9, background:`${n.color}20`, border:`1px solid ${n.color}35`, color:n.color, padding:'2px 5px', borderRadius:999 }}><span style={{ display:'inline-block', width:4, height:4, borderRadius:'50%', background:n.color, marginRight:3, animation:'gPulse 1s ease-in-out infinite' }}/>RUN</span>}
              </div>
              {i < NODES.length - 1 && (
                <div style={{ display:'flex', alignItems:'center', width:36, flexShrink:0 }}>
                  <div style={{ flex:1, height:1, background: cur.node > i || cur.phase==='complete' ? NODES[i].color : '#2a2a28', transition:'background 0.5s' }}/>
                  <svg width="5" height="8" viewBox="0 0 5 8"><path d="M0 0L5 4L0 8" fill="none" stroke={cur.node > i || cur.phase==='complete' ? NODES[i].color : '#2a2a28'} strokeWidth="1.3"/></svg>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Terminal log */}
      <div style={{ borderTop:'1px solid rgba(255,255,255,0.04)' }}>
        <div style={{ display:'flex', alignItems:'center', gap:6, padding:'6px 12px', borderBottom:'1px solid rgba(255,255,255,0.03)', background:'rgba(255,255,255,0.01)' }}>
          <span style={{ width:5, height:5, borderRadius:'50%', background:'#6aad72', display:'block', animation:'gPulse 1.5s ease-in-out infinite' }}/>
          <span style={{ fontSize:10, color:'#4a4740', fontFamily:'monospace' }}>stdout</span>
        </div>
        <div style={{ padding:'10px 12px', minHeight:130, maxHeight:148, overflow:'hidden', fontFamily:'"JetBrains Mono","Fira Code",monospace' }}>
          {logs.map((l, i) => (
            <div key={i} style={{ fontSize:10.5, lineHeight:1.65, color:l.logColor, opacity:0.35 + (i/logs.length)*0.65, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
              <span style={{ color:'#4a4740', marginRight:6 }}>›</span>{l.log}
            </div>
          ))}
          <div style={{ display:'flex', alignItems:'center', gap:5, marginTop:2 }}>
            <span style={{ color:'#4a4740', fontFamily:'monospace' }}>›</span>
            <span style={{ color:'#c8a96e', animation:'gBlink 1s step-end infinite', fontFamily:'monospace' }}>█</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════
   LIVE AI CALL GRAPHIC
   ai_service.py: call_claude() + cost calc
══════════════════════════════════════════════ */
function AIServiceGraphic() {
  const [t, setT] = useState(0);
  const tRef = useRef(0);
  const TOTAL = 100;
  const STREAM_TEXT = 'Based on the customer profile and previous interactions, I recommend a personalized outreach. The customer responds best to email on weekday mornings. Suggested: schedule a 30-min product demo focused on the approval workflow and cost controls.';

  useEffect(() => {
    const iv = setInterval(() => {
      tRef.current = (tRef.current + 1) % (TOTAL + 10);
      setT(tRef.current);
    }, 80);
    return () => clearInterval(iv);
  }, []);

  const phase = t < 5 ? 'idle' : t < 12 ? 'connecting' : t < 75 ? 'streaming' : t < TOTAL ? 'done' : 'idle';
  const streamProgress = phase === 'streaming' ? Math.min((t - 12) / 63, 1) : phase === 'done' ? 1 : 0;
  const streamedText = STREAM_TEXT.slice(0, Math.floor(streamProgress * STREAM_TEXT.length));
  const inTokens = phase === 'idle' ? 0 : 412;
  const outTokens = phase === 'streaming' ? Math.floor(streamProgress * 318) : phase === 'done' ? 318 : 0;
  const cost = (inTokens * 3.0 + outTokens * 15.0) / 1_000_000;

  return (
    <div className="g-shell">
      <div className="g-bar">
        <span className="g-dots"><i className="gd r"/><i className="gd y"/><i className="gd g"/></span>
        <span className="g-title">ai_service.py — call_claude()</span>
        <span className={`g-badge ${phase==='streaming'?'gm':phase==='done'?'gc':'gi'}`}>
          {phase==='idle'?'○ idle':phase==='connecting'?'● init':phase==='streaming'?'◎ streaming':'✓ complete'}
        </span>
      </div>

      {/* Model rows */}
      <div style={{ display:'flex', gap:8, padding:'10px 12px', borderBottom:'1px solid rgba(255,255,255,0.04)', fontFamily:'monospace' }}>
        {[
          { name:'claude-sonnet-4-20250514', color:'#c8a96e', active:true,  badge:'PRIMARY' },
          { name:'gpt-4o',                   color:'#8da4c8', active:false, badge:'FALLBACK' },
        ].map(m => (
          <div key={m.name} style={{ display:'flex', alignItems:'center', gap:6, padding:'5px 10px', borderRadius:6, fontSize:10, border:`1px solid ${m.active?'rgba(192,132,252,0.22)':'rgba(255,255,255,0.05)'}`, background: m.active?'rgba(192,132,252,0.06)':'transparent', color: m.active?'#9c998f':'#4a4740' }}>
            <span style={{ width:5, height:5, borderRadius:'50%', background:m.color, display:'block', flexShrink:0 }}/>
            {m.name}
            <span style={{ fontSize:8, padding:'1px 5px', borderRadius:3, background: m.active?'rgba(192,132,252,0.15)':'rgba(82,82,91,0.15)', color: m.active?'#c8a96e':'#5a5750', marginLeft:2 }}>{m.badge}</span>
          </div>
        ))}
      </div>

      {/* Stream box */}
      <div style={{ margin:12, border:'1px solid rgba(255,255,255,0.05)', borderRadius:8, overflow:'hidden' }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'6px 10px', background:'rgba(255,255,255,0.02)', fontSize:10, fontFamily:'monospace', borderBottom:'1px solid rgba(255,255,255,0.03)', color:'#5a5750' }}>
          <span>response_text</span>
          {phase==='streaming' && <span style={{ color:'#7aada0', fontSize:9, background:'rgba(6,182,212,0.1)', padding:'2px 7px', borderRadius:4, animation:'gPulse 1s ease-in-out infinite' }}>streaming…</span>}
          {phase==='done' && <span style={{ color:'#6aad72', fontSize:9, background:'rgba(16,185,129,0.1)', padding:'2px 7px', borderRadius:4 }}>✓ done</span>}
        </div>
        <div style={{ padding:'10px', fontFamily:'"JetBrains Mono","Fira Code",monospace', fontSize:10.5, color:'#9c998f', lineHeight:1.65, minHeight:72 }}>
          {streamedText || <span style={{ color:'#4a4740' }}>awaiting invocation…</span>}
          {phase==='streaming' && <span style={{ color:'#c8a96e', animation:'gBlink 1s step-end infinite' }}>▊</span>}
        </div>
      </div>

      {/* Token meters */}
      <div style={{ display:'flex', alignItems:'flex-end', gap:10, padding:'10px 12px', borderTop:'1px solid rgba(255,255,255,0.03)', fontFamily:'monospace' }}>
        {[
          { label:'input_tokens', val:inTokens, max:600, color:'#c8a96e' },
          { label:'output_tokens', val:outTokens, max:400, color:'#7aada0' },
        ].map(m => (
          <div key={m.label} style={{ flex:1 }}>
            <div style={{ fontSize:9, color:'#4a4740', textTransform:'uppercase', letterSpacing:'0.08em', marginBottom:4 }}>{m.label}</div>
            <div style={{ height:4, background:'rgba(255,255,255,0.05)', borderRadius:999, overflow:'hidden' }}>
              <div style={{ height:'100%', width:`${Math.min(m.val/m.max*100,100)}%`, background:m.color, borderRadius:999, boxShadow:`0 0 6px ${m.color}50`, transition:'width 0.1s linear' }}/>
            </div>
            <div style={{ fontSize:11, color:m.color, marginTop:4, fontWeight:600 }}>{m.val.toLocaleString()}</div>
          </div>
        ))}
        <div style={{ textAlign:'center', minWidth:70 }}>
          <div style={{ fontSize:9, color:'#4a4740', textTransform:'uppercase', letterSpacing:'0.08em', marginBottom:8 }}>cost_usd</div>
          <div style={{ fontSize:15, fontWeight:700, color: cost>0.005?'#c4a44a':'#6aad72', fontFamily:'monospace', transition:'color 0.3s' }}>${cost.toFixed(6)}</div>
        </div>
      </div>

      {/* Pricing table */}
      <div style={{ borderTop:'1px solid rgba(255,255,255,0.03)', padding:'9px 12px', fontFamily:'"JetBrains Mono","Fira Code",monospace', fontSize:10.5, display:'flex', flexDirection:'column', gap:3 }}>
        <span style={{ color:'#4a4740' }}># PRICING per 1M tokens</span>
        {[
          { m:'claude-sonnet-4', i:'$3.00',  o:'$15.00', a:true },
          { m:'claude-3-haiku',  i:'$0.25',  o:'$1.25',  a:false },
          { m:'gpt-4o',          i:'$2.50',  o:'$10.00', a:false },
        ].map(p => (
          <div key={p.m} style={{ display:'flex', gap:14, alignItems:'center', opacity: p.a?1:0.35 }}>
            <span style={{ color: p.a?'#c8a96e':'#5a5750', minWidth:160 }}>{p.m}</span>
            <span style={{ color:'#7aada0' }}>in {p.i}</span>
            <span style={{ color:'#c4a44a' }}>out {p.o}</span>
            {p.a && <span style={{ color:'#5a5750', marginLeft:'auto' }}>← active</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════
   LIVE BUDGET ENFORCER
   BudgetConfig: per_run / daily / monthly
══════════════════════════════════════════════ */
function BudgetGraphic() {
  const [t, setT] = useState(0);
  const tRef = useRef(0);
  const [spikes, setSpikes] = useState<number[]>([]);

  useEffect(() => {
    const iv = setInterval(() => {
      tRef.current += 1;
      const n = tRef.current;
      setT(n);
      const v = (Math.sin(n * 0.25) * 0.28 + 0.5) * 0.9;
      setSpikes(p => [...p, v].slice(-40));
    }, 110);
    return () => clearInterval(iv);
  }, []);

  const pRun     = Math.min((Math.sin(t * 0.25) * 0.28 + 0.5) * 0.9, 1);
  const pDaily   = Math.min(0.08 + t * 0.005, 1);
  const pMonthly = Math.min(0.03 + t * 0.0018, 1);

  const bars = [
    { label:'budget_limit_per_run', v:pRun,     lim:'$1.00',  color:'#c8a96e', warn:0.75 },
    { label:'daily_budget',         v:pDaily,   lim:'$10.00', color:'#7aada0', warn:0.80 },
    { label:'monthly_budget',       v:pMonthly, lim:'$50.00', color:'#6aad72', warn:0.70 },
  ];

  return (
    <div className="g-shell">
      <div className="g-bar">
        <span className="g-dots"><i className="gd r"/><i className="gd y"/><i className="gd g"/></span>
        <span className="g-title">budget_config — real-time enforcement</span>
        <span className={`g-badge ${pRun > 0.75 ? 'go' : 'gc'}`}>{pRun > 0.75 ? '⚠ gate pending' : '● enforcing'}</span>
      </div>

      {/* Sparkline */}
      <div style={{ padding:'10px 12px 6px', borderBottom:'1px solid rgba(255,255,255,0.03)' }}>
        <div style={{ fontSize:9, color:'#4a4740', fontFamily:'monospace', textTransform:'uppercase', letterSpacing:'0.1em', marginBottom:4 }}>cost_per_run · live</div>
        <svg viewBox={`0 0 ${Math.max(spikes.length*5,1)} 44`} preserveAspectRatio="none" style={{ width:'100%', height:44, display:'block' }}>
          <defs>
            <linearGradient id="bsg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#c8a96e" stopOpacity="0.45"/>
              <stop offset="100%" stopColor="#c8a96e" stopOpacity="0"/>
            </linearGradient>
          </defs>
          {spikes.length > 1 && <>
            <polyline
              points={spikes.map((v,i)=>`${i*5},${44-v*40}`).join(' ')}
              fill="none" stroke="#c8a96e" strokeWidth="1.5"
              style={{ filter:'drop-shadow(0 0 3px #c8a96e)' }}
            />
            <polygon
              points={`0,44 ${spikes.map((v,i)=>`${i*5},${44-v*40}`).join(' ')} ${(spikes.length-1)*5},44`}
              fill="url(#bsg)"
            />
            {/* Warn threshold line */}
            <line x1="0" y1={44-0.75*40} x2={spikes.length*5} y2={44-0.75*40} stroke="#c47060" strokeWidth="0.8" strokeDasharray="4 3" opacity="0.5"/>
          </>}
        </svg>
      </div>

      {/* Budget bars */}
      <div style={{ padding:'12px 12px', display:'flex', flexDirection:'column', gap:13 }}>
        {bars.map(b => {
          const over = b.v >= b.warn;
          return (
            <div key={b.label}>
              <div style={{ display:'flex', justifyContent:'space-between', marginBottom:5, fontFamily:'monospace' }}>
                <span style={{ fontSize:10, color:'#78756e' }}>{b.label}</span>
                <span style={{ fontSize:9, color: over?'#c47060':'#4a4740' }}>{over ? '⚠ GATE PENDING' : `limit: ${b.lim}`}</span>
              </div>
              <div style={{ position:'relative', height:6, background:'rgba(255,255,255,0.04)', borderRadius:999 }}>
                <div style={{ height:'100%', width:`${b.v*100}%`, borderRadius:999, transition:'width 0.12s linear', background: over ? 'linear-gradient(90deg,#c47060,#c47060)' : `linear-gradient(90deg,${b.color},${b.color}cc)`, boxShadow: over ? '0 0 10px #c4706050' : `0 0 7px ${b.color}35` }}/>
                <div style={{ position:'absolute', left:`${b.warn*100}%`, top:-3, width:1, height:12, borderLeft:`1px dashed ${over?'#c47060':'#4a4740'}` }}/>
              </div>
              <div style={{ textAlign:'right', fontSize:10, color: over?'#c47060':b.color, marginTop:3, fontFamily:'monospace' }}>{(b.v*100).toFixed(1)}%</div>
            </div>
          );
        })}
      </div>

      {/* Schema */}
      <div style={{ borderTop:'1px solid rgba(255,255,255,0.03)', padding:'9px 12px', fontFamily:'"JetBrains Mono","Fira Code",monospace', fontSize:10.5, display:'flex', flexDirection:'column', gap:3 }}>
        <span style={{ color:'#4a4740' }}># models.py — BudgetConfig</span>
        {[
          ['budget_limit_per_run','Float','1.0'],
          ['daily_budget','Float','10.0'],
          ['monthly_budget','Float','50.0'],
        ].map(([k,t,d]) => (
          <div key={k} style={{ display:'flex', gap:10 }}>
            <span style={{ color:'#c8a96e', minWidth:180 }}>{k}</span>
            <span style={{ color:'#7aada0' }}>{t}</span>
            <span style={{ color:'#5a5750' }}>= {d}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════
   HITL STATE MACHINE
   _check_approval_gate() → serialize → notify → resume
══════════════════════════════════════════════ */
function HITLGraphic() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setStep(s => (s + 1) % 6), 1800);
    return () => clearInterval(iv);
  }, []);

  const STEPS = [
    { label:'requiresApproval = True on node',  color:'#c4a44a', sym:'◉' },
    { label:'_check_approval_gate() triggered', color:'#c47060', sym:'⚑' },
    { label:'node_results serialized → Firestore', color:'#c8a96e', sym:'⬛' },
    { label:'run.status = "waiting_approval"',  color:'#c47060', sym:'⏸' },
    { label:'notify() → Slack + email + in-app', color:'#7aada0', sym:'◎' },
    { label:'POST /approve → idempotent resume',color:'#6aad72', sym:'▶' },
  ];

  return (
    <div className="g-shell">
      <div className="g-bar">
        <span className="g-dots"><i className="gd r"/><i className="gd y"/><i className="gd g"/></span>
        <span className="g-title">_check_approval_gate() — state machine</span>
        <span className="g-badge go">● gate active</span>
      </div>

      <div style={{ padding:'14px 12px', display:'flex', flexDirection:'column', gap:0, fontFamily:'"JetBrains Mono","Fira Code",monospace' }}>
        {STEPS.map((s, i) => (
          <div key={s.label} style={{ display:'flex', alignItems:'flex-start', gap:10 }}>
            <div style={{ display:'flex', flexDirection:'column', alignItems:'center', flexShrink:0 }}>
              <div style={{
                width:30, height:30, borderRadius:8, display:'flex', alignItems:'center', justifyContent:'center',
                fontSize:13, border:`1px solid ${i<=step?`${s.color}45`:'rgba(255,255,255,0.05)'}`,
                background: i===step?`${s.color}15`:'transparent',
                color: i<=step ? s.color : '#4a4740',
                boxShadow: i===step?`0 0 14px ${s.color}25`:'none',
                transition:'all 0.45s cubic-bezier(0.16,1,0.3,1)',
              }}>{s.sym}</div>
              {i < STEPS.length-1 && (
                <div style={{ width:1, height:18, background: i<step?`${s.color}40`:'rgba(255,255,255,0.05)', transition:'background 0.5s', margin:'3px 0' }}/>
              )}
            </div>
            <div style={{ paddingTop:6 }}>
              <div style={{
                fontSize:10.5, lineHeight:1.4,
                color: i===step?'#d8d4cc': i<step?'#78756e':'#4a4740',
                transform: i===step?'translateX(4px)':'translateX(0)',
                transition:'all 0.45s cubic-bezier(0.16,1,0.3,1)',
              }}>{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Code snippet */}
      <div style={{ borderTop:'1px solid rgba(255,255,255,0.03)', padding:'9px 12px', fontFamily:'"JetBrains Mono","Fira Code",monospace', fontSize:10.5, display:'flex', flexDirection:'column', gap:3 }}>
        <span style={{ color:'#4a4740' }}># idempotent concurrent safety</span>
        <span><span style={{ color:'#c8a96e' }}>if</span> approval.status == <span style={{ color:'#6aad72' }}>"approved"</span>: <span style={{ color:'#c4a44a' }}>return</span></span>
        <span>run.status = <span style={{ color:'#6aad72' }}>"running"</span>; <span style={{ color:'#7aada0' }}>execute_workflow</span>(run_id)</span>
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════
   MEMORY STORE
   Memory model: type=user/agent/system, recall
══════════════════════════════════════════════ */
function MemoryGraphic() {
  const [active, setActive] = useState(0);
  const MEMS = [
    { type:'user',   color:'#8da4c8', key:'customer_pref',   val:'"invoice_email": true, "net_terms": 30' },
    { type:'agent',  color:'#c8a96e', key:'last_outreach',   val:'"day": "Monday", "open_rate": 0.68' },
    { type:'system', color:'#6aad72', key:'policy_discount', val:'"max_pct": 20, "requires_approval": true' },
    { type:'user',   color:'#8da4c8', key:'ticket_4821',     val:'"sentiment": "frustrated", "escalated": true' },
    { type:'agent',  color:'#c8a96e', key:'claude_ctx',      val:'"tokens_budget": 8192, "model": "sonnet-4"' },
  ];
  useEffect(() => {
    const iv = setInterval(() => setActive(a => (a+1) % MEMS.length), 1600);
    return () => clearInterval(iv);
  }, []);

  return (
    <div className="g-shell">
      <div className="g-bar">
        <span className="g-dots"><i className="gd r"/><i className="gd y"/><i className="gd g"/></span>
        <span className="g-title">memory_store — firestore + vector recall</span>
        <span className="g-badge" style={{ color:'#c8a96e', borderColor:'rgba(192,132,252,0.3)', background:'rgba(192,132,252,0.08)', fontSize:10, padding:'2px 8px', borderRadius:999, border:'1px solid' }}>● indexing</span>
      </div>

      {/* Type legend */}
      <div style={{ display:'flex', gap:14, padding:'8px 12px', borderBottom:'1px solid rgba(255,255,255,0.03)', fontFamily:'monospace' }}>
        {[['user','#8da4c8'],['agent','#c8a96e'],['system','#6aad72']].map(([t,c])=>(
          <div key={t} style={{ display:'flex', alignItems:'center', gap:5 }}>
            <span style={{ width:6, height:6, borderRadius:'50%', background:c as string, display:'block' }}/>
            <span style={{ fontSize:10, color:'#5a5750' }}>{t}</span>
          </div>
        ))}
        <span style={{ marginLeft:'auto', fontSize:9, color:'#4a4740' }}>cosine similarity recall</span>
      </div>

      {/* Memory rows */}
      <div style={{ padding:'10px 10px', display:'flex', flexDirection:'column', gap:5, fontFamily:'"JetBrains Mono","Fira Code",monospace' }}>
        {MEMS.map((m, i) => (
          <div key={m.key} style={{
            display:'flex', alignItems:'flex-start', gap:8, padding:'8px 10px',
            borderRadius:8, border:`1px solid ${i===active?`${m.color}35`:'rgba(255,255,255,0.04)'}`,
            background: i===active?`${m.color}07`:'transparent',
            transform: i===active?'translateX(3px)':'none',
            transition:'all 0.4s cubic-bezier(0.16,1,0.3,1)',
            position:'relative', overflow:'hidden',
          }}>
            {i===active && <div style={{ position:'absolute', left:0, top:0, bottom:0, width:2, background:m.color, animation:'gPulse 1s ease-in-out infinite' }}/>}
            <span style={{ fontSize:9, padding:'2px 6px', borderRadius:4, border:`1px solid ${m.color}25`, background:`${m.color}14`, color:m.color, fontWeight:600, letterSpacing:'0.05em', flexShrink:0 }}>{m.type}</span>
            <div style={{ flex:1, minWidth:0 }}>
              <div style={{ fontSize:10, color: i===active?'#9c998f':'#5a5750', marginBottom:2 }}>{m.key}</div>
              <div style={{ fontSize:10, color:'#4a4740', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                {'{ '}<span style={{ color: i===active?'#78756e':'#4a4740' }}>{m.val}</span>{' }'}
              </div>
            </div>
            {i===active && <span style={{ fontSize:9, color:m.color, flexShrink:0 }}>← recalled</span>}
          </div>
        ))}
      </div>

      {/* Inject indicator */}
      <div style={{ borderTop:'1px solid rgba(255,255,255,0.03)', padding:'8px 12px', display:'flex', alignItems:'center', gap:7, fontFamily:'monospace', fontSize:9.5, color:'#4a4740' }}>
        <span style={{ color:'#c8a96e' }}>◈</span>
        auto-injected into system_prompt before every ai_action node
      </div>
    </div>
  );
}


/* ══════════════════════════════════════════════
   MAIN PAGE — clean minimal layout
══════════════════════════════════════════════ */
export default function LandingPage() {
  const { guestLogin, loading, error } = useAuthStore();
  useScrollY(); // keep hook alive for nav scroll detection

  return (
    <div className="lp">
      <style>{GLOBAL_CSS}</style>
      <LandingNav/>

      {/* ══════ HERO — left-aligned, Sylor-style ══════ */}
      <section className="hero-wrap">
        <div className="hero-inner">
          <p className="hero-tag">AI WORKFLOW PLATFORM WITH MEMORY</p>
          <h1 className="hero-h1">
            AI agents that<br/>remember everything
          </h1>

          <p className="hero-p">
            workflows that learn from every interaction. chatbots that<br/>
            remember customer history. agents that get smarter over time.<br/>
            context-aware AI automation. 223 integrations.
          </p>

          {error && <div className="err-pill">{error}</div>}

          <div className="hero-btns">
            <Link to="/login" className="btn-primary">
              start building free <ArrowRight size={14} className="arr"/>
            </Link>
            <button onClick={()=>guestLogin()} disabled={loading} className="btn-ghost">
              {loading?'loading…':'see how it works'}
            </button>
          </div>

          {/* Stats row */}
          <div className="hero-stats">
            {[
              { v:'223+', l:'integrations' },
              { v:'22', l:'AI models' },
              { v:'6', l:'products' },
              { v:'3', l:'AI providers' },
            ].map(s=>(
              <div key={s.l} className="hero-stat">
                <span className="hero-stat-val">{s.v}</span>
                <span className="hero-stat-label">{s.l}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ══════ PRODUCT GRID — 6 products like Zapier ══════ */}
      <section className="sec">
        <R>
          <p className="sec-label">Platform</p>
          <h2 className="sec-h2">Six products. One workspace.</h2>
          <p className="sec-body" style={{ maxWidth:560, margin:'0 auto 3rem' }}>
            Everything you need to automate work with AI. Workflows, chatbots, agents, tables, forms — all connected.
          </p>
        </R>
        <R delay={60}>
          <div className="product-grid">
            {[
              { name:'Workflows', desc:'Visual builder with 30+ node types. Every AI node auto-injects memories from past runs — your workflows learn and improve over time.', label:'Build', color:'#8b5cf6' },
              { name:'Chatbots', desc:'AI chatbots that remember every customer. Past orders, previous tickets, conversation history — all injected as context automatically.', label:'Deploy', color:'#06b6d4' },
              { name:'Agents', desc:'Autonomous agents that get smarter with each run. They remember what worked, what failed, and adapt their approach accordingly.', label:'Automate', color:'#f59e0b' },
              { name:'Memory', desc:'The context layer that makes everything smart. Customer history, learned patterns, team knowledge — automatically recalled by every AI node.', label:'Remember', color:'#a855f7' },
              { name:'Tables', desc:'Structured data that powers your automations. Customer records, order history, ticket logs — queryable by workflows and agents.', label:'Store', color:'#22c55e' },
              { name:'Forms', desc:'Collect data from customers and trigger workflows. Submissions auto-populate tables and feed context into your AI memory.', label:'Collect', color:'#3b82f6' },
            ].map((p, i) => (
              <R key={p.name} delay={i * 40}>
                <div className="product-card">
                  <div className="product-dot" style={{ background: p.color }} />
                  <span className="product-tag" style={{ color: p.color }}>{p.label}</span>
                  <h3 className="product-name">{p.name}</h3>
                  <p className="product-desc">{p.desc}</p>
                </div>
              </R>
            ))}
          </div>
        </R>
      </section>

      {/* ══════ DASHBOARD PREVIEW — Sylor-style terminal card ══════ */}
      <section className="sec">
        <R delay={60}>
          <div className="dash-preview">
            <div className="dash-bar">
              <div className="dash-dots"><i/><i/><i/></div>
              <span className="dash-path">stryda / workflows / production</span>
            </div>
            <div className="dash-grid">
              <div className="dash-metric">
                <span className="dash-metric-label">WORKFLOW SUCCESS RATE</span>
                <span className="dash-metric-val">94<span style={{fontSize:'60%',opacity:0.5}}>%</span></span>
                <div className="dash-bar-fill"><div style={{width:'94%',background:'#22c55e'}}/></div>
              </div>
              <div className="dash-metric">
                <span className="dash-metric-label">COST THIS MONTH</span>
                <span className="dash-metric-val">$47<span style={{fontSize:'60%',opacity:0.5}}>.23</span></span>
                <div className="dash-bar-fill"><div style={{width:'47%',background:'#8b5cf6'}}/></div>
              </div>
            </div>
            <div className="dash-activity">
              <span className="dash-metric-label">AGENT ACTIVITY — 1,247 RUNS</span>
              <div className="dash-activity-row">
                {[
                  {name:'workflows',count:892,color:'#8b5cf6'},
                  {name:'chatbots',count:203,color:'#06b6d4'},
                  {name:'agents',count:128,color:'#f59e0b'},
                  {name:'forms',count:24,color:'#3b82f6'},
                ].map(a=>(
                  <span key={a.name} className="dash-activity-item">
                    <i style={{background:a.color}}/> {a.name} <span style={{color:'#3f3f46',marginLeft:4}}>{a.count}</span>
                  </span>
                ))}
              </div>
            </div>
          </div>
        </R>
      </section>

      {/* ══════ AI MODELS — clean text section ══════ */}
      <section className="sec" style={{ borderTop:'1px solid rgba(255,255,255,0.05)' }}>
        <R>
          <p className="sec-label">AI PROVIDERS</p>
          <h2 className="sec-h2">three providers. 22 models. your key.</h2>
        </R>
        <R delay={40}>
          <div className="provider-row">
            {[
              {name:'Anthropic',models:'Claude Opus 4, Sonnet 4.5, Haiku 4.5',color:'#d97706'},
              {name:'OpenAI',models:'GPT-4.1, GPT-4o, o3, o4-mini',color:'#22c55e'},
              {name:'Google',models:'Gemini 2.5 Pro, Flash, Flash Lite',color:'#3b82f6'},
            ].map(p=>(
              <div key={p.name} className="provider-card">
                <div className="provider-dot" style={{background:p.color}}/>
                <span className="provider-name">{p.name}</span>
                <span className="provider-models">{p.models}</span>
              </div>
            ))}
          </div>
        </R>
      </section>

      {/* ══════ USE CASES ══════ */}
      <section className="sec">
        <R>
          <p className="sec-label">Use Cases</p>
          <h2 className="sec-h2">What teams build with Stryda.</h2>
        </R>
        <R delay={60}>
          <div className="usecase-grid">
            {[
              { title:'Customer Support', desc:'AI that remembers every customer. Past orders, previous complaints, sentiment history — every ticket gets personalized context, not a generic response.', teams:'Support, CX, E-commerce' },
              { title:'E-commerce', desc:'Shopify sellers: automate support triage with full order history. AI knows the customer bought 3x this month and had a return last week.', teams:'Shopify, DTC, E-commerce' },
              { title:'Sales Ops', desc:'Score leads with context. AI remembers past interactions, deal history, and company research. Follow-ups reference real conversations.', teams:'Sales, RevOps' },
              { title:'Marketing', desc:'Content workflows that learn your brand voice. Each run improves based on past performance data stored in memory.', teams:'Marketing, Content' },
              { title:'Engineering', desc:'Incident response bots that remember past outages. Code review agents that learn your codebase patterns over time.', teams:'Engineering, DevOps' },
              { title:'Finance', desc:'Invoice processing that remembers vendor patterns. Expense auditing that learns your policy exceptions.', teams:'Finance, Ops' },
            ].map((uc, i) => (
              <R key={uc.title} delay={i * 30}>
                <div className="usecase-card">
                  <h4 className="usecase-title">{uc.title}</h4>
                  <p className="usecase-desc">{uc.desc}</p>
                  <span className="usecase-teams">{uc.teams}</span>
                </div>
              </R>
            ))}
          </div>
        </R>
      </section>

      {/* ══════ INTEGRATIONS ══════ */}
      <section className="sec">
        <R>
          <p className="sec-label">Integrations</p>
          <h2 className="sec-h2">223 apps. Connect everything.</h2>
          <p className="sec-body" style={{ maxWidth:480, margin:'0 auto 2rem' }}>
            Slack, Gmail, Sheets, HubSpot, Stripe, GitHub, Notion, Jira, Salesforce, and 214 more. OAuth or API key. One-click connect.
          </p>
        </R>
      </section>

      {/* ══════ CTA ══════ */}
      <section className="sec" style={{ padding:'6rem 1.5rem', borderTop:'1px solid rgba(255,255,255,0.05)' }}>
        <R>
          <h2 className="sec-h2" style={{ fontSize:'clamp(1.8rem,4vw,2.8rem)', maxWidth:600 }}>
            stop juggling tools. start building the system.
          </h2>
          <p className="sec-body" style={{ maxWidth:480, marginBottom:'2rem' }}>
            workflows, chatbots, agents, tables, forms. one platform, one price. start free. upgrade when you're ready.
          </p>
          <div className="hero-btns">
            <Link to="/login" className="btn-primary">
              start building free <ArrowRight size={14} className="arr"/>
            </Link>
            <Link to="/pricing" className="btn-ghost" style={{ textDecoration:'none' }}>view pricing</Link>
          </div>
        </R>
      </section>

      <Footer/>
    </div>
  );
}

/* ══════════════════════════════════════════════
   GLOBAL CSS
══════════════════════════════════════════════ */
const GLOBAL_CSS = `
/* ─ root ─ */
.lp { background:#0a0a12; color:#71717a; font-family:'DM Sans',system-ui,sans-serif; overflow-x:hidden; }
.lp ::selection { background:rgba(255,255,255,0.12); color:#fff; }

/* ─ hero ─ */
.hero-wrap { min-height:90vh; display:flex; align-items:center; padding:8rem 1.5rem 4rem; }
.hero-inner { max-width:1080px; margin:0 auto; width:100%; }
.hero-tag { font-size:11px; text-transform:uppercase; letter-spacing:0.18em; color:#52525b; margin-bottom:1.5rem; font-family:'JetBrains Mono','Fira Code',monospace; border:1px solid rgba(255,255,255,0.08); display:inline-block; padding:5px 14px; border-radius:4px; }
.hero-h1 { font-size:clamp(2.8rem,6vw,4.5rem); font-weight:400; line-height:1.1; letter-spacing:-0.03em; color:#fafafa; margin-bottom:1.5rem; font-family:'DM Sans',system-ui,sans-serif; }
.hero-p { font-size:14px; color:#52525b; line-height:1.8; max-width:520px; margin-bottom:2.5rem; font-family:'JetBrains Mono','Fira Code',monospace; font-weight:400; }
.err-pill { background:rgba(239,68,68,0.08); border:1px solid rgba(239,68,68,0.15); color:#f87171; padding:10px 16px; border-radius:6px; font-size:13px; margin-bottom:1.5rem; }
.hero-btns { display:flex; flex-wrap:wrap; align-items:center; gap:12px; margin-bottom:3rem; }
.btn-primary { display:inline-flex; align-items:center; gap:8px; background:#fafafa; color:#0a0a12; font-weight:500; font-size:13px; padding:10px 22px; border-radius:6px; text-decoration:none; transition:all 0.15s ease; font-family:'JetBrains Mono','Fira Code',monospace; }
.btn-primary:hover { background:#e4e4e7; }
.btn-primary:hover .arr { transform:translateX(3px); }
.arr { transition:transform 0.15s; }
.btn-ghost { display:inline-flex; align-items:center; gap:8px; color:#71717a; font-weight:400; font-size:13px; padding:10px 22px; border-radius:6px; cursor:pointer; background:none; border:1px solid rgba(255,255,255,0.1); transition:all 0.15s ease; text-decoration:none; font-family:'JetBrains Mono','Fira Code',monospace; }
.btn-ghost:hover { border-color:rgba(255,255,255,0.2); color:#a1a1aa; }
.btn-ghost:disabled { opacity:0.4; cursor:not-allowed; }
.hero-stats { display:flex; gap:3rem; }
.hero-stat-val { display:block; font-size:1.6rem; font-weight:600; color:#fafafa; letter-spacing:-0.02em; font-family:'JetBrains Mono','Fira Code',monospace; }
.hero-stat-label { font-size:11px; color:#3f3f46; font-family:'JetBrains Mono','Fira Code',monospace; }
@media(max-width:600px){ .hero-stats { gap:1.5rem; flex-wrap:wrap; } }

/* ─ sections ─ */
.sec { padding:5rem 1.5rem; max-width:1080px; margin:0 auto; }
.sec-label { font-size:11px; text-transform:uppercase; letter-spacing:0.18em; color:#3f3f46; margin-bottom:0.75rem; font-weight:500; font-family:'JetBrains Mono','Fira Code',monospace; }
.sec-h2 { font-size:clamp(1.5rem,2.5vw,2rem); font-weight:400; line-height:1.3; letter-spacing:-0.01em; color:#e4e4e7; margin-bottom:1rem; }
.sec-body { font-size:14px; color:#52525b; line-height:1.7; font-family:'JetBrains Mono','Fira Code',monospace; }

/* ─ two column layout ─ */
.two-col { display:grid; grid-template-columns:1fr 1fr; gap:4rem; align-items:center; }
@media(max-width:768px){ .two-col { grid-template-columns:1fr; gap:2rem; } }

/* ─ shared graphic shell ─ */
.g-shell {
  background:#0d0d15;
  border:1px solid rgba(255,255,255,0.06);
  border-radius:8px; overflow:hidden;
  font-family:'JetBrains Mono','Fira Code',monospace; font-size:12px;
}
.g-bar { display:flex; align-items:center; gap:8px; padding:10px 14px; border-bottom:1px solid rgba(255,255,255,0.04); background:rgba(255,255,255,0.015); }
.g-dots { display:flex; gap:5px; align-items:center; }
.gd { display:block; width:10px; height:10px; border-radius:50%; }
.gd.r { background:#71717a; opacity:0.5; }
.gd.y { background:#52525b; opacity:0.5; }
.gd.g { background:#a1a1aa; opacity:0.5; }
.g-title { font-size:11px; color:#3f3f46; flex:1; margin-left:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.g-badge { font-size:10px; padding:2px 8px; border-radius:999px; border:1px solid; font-weight:500; flex-shrink:0; }
.gm { color:#a1a1aa; border-color:rgba(161,161,170,0.2); background:rgba(161,161,170,0.05); }
.gc { color:#d4d4d8; border-color:rgba(212,212,216,0.2); background:rgba(212,212,216,0.05); }
.gy { color:#a1a1aa; border-color:rgba(161,161,170,0.2); background:rgba(161,161,170,0.05); }
.go { color:#71717a; border-color:rgba(113,113,122,0.2); background:rgba(113,113,122,0.05); }
.gi { color:#3f3f46; border-color:rgba(63,63,70,0.3); background:transparent; }

/* ─ animations ─ */
@keyframes gPulse { 0%,100%{opacity:0.5;transform:scale(0.95)} 50%{opacity:1;transform:scale(1.05)} }
@keyframes gBlink { 0%,100%{opacity:1} 50%{opacity:0} }

/* ─ product grid ─ */
.product-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:1px; background:rgba(255,255,255,0.05); border-radius:8px; overflow:hidden; }
.product-card { background:#0a0a12; padding:1.75rem; display:flex; flex-direction:column; gap:6px; }
.product-dot { width:6px; height:6px; border-radius:50%; margin-bottom:4px; }
.product-tag { font-size:10px; text-transform:uppercase; letter-spacing:0.14em; font-weight:500; font-family:'JetBrains Mono','Fira Code',monospace; }
.product-name { font-size:1rem; font-weight:500; color:#e4e4e7; }
.product-desc { font-size:12px; color:#52525b; line-height:1.6; font-family:'JetBrains Mono','Fira Code',monospace; }
@media(max-width:768px){ .product-grid { grid-template-columns:1fr; } }

/* ─ use case grid ─ */
.usecase-grid { display:grid; grid-template-columns:repeat(3,1fr); gap:1px; background:rgba(255,255,255,0.05); border-radius:8px; overflow:hidden; }
.usecase-card { background:#0a0a12; padding:1.5rem; }
.usecase-title { font-size:14px; font-weight:500; color:#e4e4e7; margin-bottom:6px; }
.usecase-desc { font-size:12px; color:#52525b; line-height:1.6; margin-bottom:10px; font-family:'JetBrains Mono','Fira Code',monospace; }
.usecase-teams { font-size:10px; color:#3f3f46; text-transform:uppercase; letter-spacing:0.12em; font-family:'JetBrains Mono','Fira Code',monospace; }
@media(max-width:768px){ .usecase-grid { grid-template-columns:1fr; } }

/* ─ dashboard preview ─ */
.dash-preview { background:#0d0d15; border:1px solid rgba(255,255,255,0.06); border-radius:8px; overflow:hidden; font-family:'JetBrains Mono','Fira Code',monospace; }
.dash-bar { display:flex; align-items:center; gap:10px; padding:10px 14px; border-bottom:1px solid rgba(255,255,255,0.04); }
.dash-dots { display:flex; gap:5px; }
.dash-dots i { display:block; width:8px; height:8px; border-radius:50%; background:#3f3f46; }
.dash-path { font-size:11px; color:#3f3f46; }
.dash-grid { display:grid; grid-template-columns:1fr 1fr; border-bottom:1px solid rgba(255,255,255,0.04); }
.dash-metric { padding:20px; border-right:1px solid rgba(255,255,255,0.04); }
.dash-metric:last-child { border-right:none; }
.dash-metric-label { display:block; font-size:10px; color:#3f3f46; letter-spacing:0.12em; text-transform:uppercase; margin-bottom:8px; }
.dash-metric-val { display:block; font-size:2rem; font-weight:600; color:#fafafa; letter-spacing:-0.02em; margin-bottom:10px; }
.dash-bar-fill { height:3px; background:rgba(255,255,255,0.05); border-radius:2px; overflow:hidden; }
.dash-bar-fill div { height:100%; border-radius:2px; }
.dash-activity { padding:16px 20px; }
.dash-activity-row { display:flex; gap:20px; margin-top:8px; flex-wrap:wrap; }
.dash-activity-item { display:flex; align-items:center; gap:5px; font-size:11px; color:#52525b; }
.dash-activity-item i { display:block; width:6px; height:6px; border-radius:50%; }

/* ─ provider cards ─ */
.provider-row { display:grid; grid-template-columns:repeat(3,1fr); gap:1px; background:rgba(255,255,255,0.05); border-radius:8px; overflow:hidden; margin-top:2rem; }
.provider-card { background:#0a0a12; padding:1.5rem; display:flex; flex-direction:column; gap:6px; }
.provider-dot { width:6px; height:6px; border-radius:50%; margin-bottom:2px; }
.provider-name { font-size:14px; font-weight:500; color:#e4e4e7; }
.provider-models { font-size:11px; color:#3f3f46; font-family:'JetBrains Mono','Fira Code',monospace; line-height:1.6; }
@media(max-width:600px){ .provider-row { grid-template-columns:1fr; } }

/* ─ cta ─ */
.cta-content { max-width:640px; margin:0 auto; }
`;
