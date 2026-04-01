import { Link } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { ArrowRight, Play, Check, X, Sparkles, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, useCallback } from 'react';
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
      transform: v ? 'translateY(0) scale(1)' : 'translateY(36px) scale(0.99)',
      transition: `opacity 0.9s cubic-bezier(0.16,1,0.3,1) ${delay}ms, transform 0.9s cubic-bezier(0.16,1,0.3,1) ${delay}ms`,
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
    { node: -1, phase: 'boot',     log: 'POST /runs/f8a3c1/exec', logColor: '#06b6d4' },
    { node: -1, phase: 'boot',     log: 'execute_workflow(run_id="f8a3c1")', logColor: '#a1a1aa' },
    { node: -1, phase: 'boot',     log: '_topological_sort() → [trigger, llm, hitl, action]', logColor: '#7c3aed' },
    { node:  0, phase: 'running',  log: 'Node[0] webhook_trigger → COMPLETED  0ms', logColor: '#10b981' },
    { node:  1, phase: 'running',  log: 'Node[1] ai_action → call_claude(claude-sonnet-4)', logColor: '#c084fc' },
    { node:  1, phase: 'running',  log: '  input_tokens=412  output_tokens=318', logColor: '#a1a1aa' },
    { node:  1, phase: 'running',  log: '  cost=$0.0063  accumulated=$0.0063', logColor: '#f59e0b' },
    { node:  1, phase: 'done',     log: 'Node[1] → COMPLETED  1.4s', logColor: '#10b981' },
    { node:  2, phase: 'gate',     log: 'Node[2] requiresApproval=True → gate check', logColor: '#f59e0b' },
    { node:  2, phase: 'gate',     log: '  Serializing node_results → Firestore', logColor: '#f59e0b' },
    { node:  2, phase: 'paused',   log: '  run.status = "waiting_approval"  ⏸', logColor: '#f97316' },
    { node:  2, phase: 'paused',   log: '  notify() → Slack #ops + email', logColor: '#a1a1aa' },
    { node:  2, phase: 'paused',   log: '  ... awaiting human decision ...', logColor: '#3f3f46' },
    { node:  2, phase: 'approved', log: 'POST /approvals/f8a3c1/approve', logColor: '#06b6d4' },
    { node:  2, phase: 'approved', log: '  idempotency_key OK — first approve', logColor: '#a1a1aa' },
    { node:  3, phase: 'resume',   log: 'Resuming from Node[3] send_email', logColor: '#7c3aed' },
    { node:  3, phase: 'done',     log: 'Node[3] → COMPLETED  0.3s', logColor: '#10b981' },
    { node: -1, phase: 'complete', log: 'run.status="completed"  total_cost=$0.0063  ✓', logColor: '#22d3ee' },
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
    { id: 'trigger', label: 'webhook_trigger', color: '#06b6d4', sym: '⚡' },
    { id: 'llm',     label: 'ai_action',       color: '#7c3aed', sym: '◈' },
    { id: 'hitl',    label: 'hitl_gate',        color: '#f59e0b', sym: '◉' },
    { id: 'action',  label: 'send_email',       color: '#10b981', sym: '→' },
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
                <span style={{ fontSize:16, color: isActive ? n.color : isDone ? n.color+'90' : '#3f3f46', transition:'color 0.35s' }}>{n.sym}</span>
                <div>
                  <div style={{ fontSize:10.5, color: isActive ? '#e4e4e7' : isDone ? '#a1a1aa' : '#3f3f46', transition:'color 0.35s', whiteSpace:'nowrap' }}>{n.label}</div>
                  <div style={{ fontSize:9, letterSpacing:'0.1em', color: isActive ? n.color : '#3f3f46', transition:'color 0.35s' }}>
                    {isActive ? (isPaused ? 'PAUSED' : 'RUNNING') : isDone ? 'DONE' : 'PENDING'}
                  </div>
                </div>
                {(isDone && !isPaused) && <span style={{ position:'absolute', top:-7, right:-7, fontSize:9, background:'#10b98120', border:'1px solid #10b98135', color:'#10b981', padding:'2px 5px', borderRadius:999 }}>✓</span>}
                {isPaused && <span style={{ position:'absolute', top:-7, right:-7, fontSize:9, background:'#f59e0b20', border:'1px solid #f59e0b35', color:'#f59e0b', padding:'2px 5px', borderRadius:999, animation:'gPulse 1s ease-in-out infinite' }}>⏸</span>}
                {isActive && !isPaused && <span style={{ position:'absolute', top:-7, right:-7, fontSize:9, background:`${n.color}20`, border:`1px solid ${n.color}35`, color:n.color, padding:'2px 5px', borderRadius:999 }}><span style={{ display:'inline-block', width:4, height:4, borderRadius:'50%', background:n.color, marginRight:3, animation:'gPulse 1s ease-in-out infinite' }}/>RUN</span>}
              </div>
              {i < NODES.length - 1 && (
                <div style={{ display:'flex', alignItems:'center', width:36, flexShrink:0 }}>
                  <div style={{ flex:1, height:1, background: cur.node > i || cur.phase==='complete' ? NODES[i].color : '#27272a', transition:'background 0.5s' }}/>
                  <svg width="5" height="8" viewBox="0 0 5 8"><path d="M0 0L5 4L0 8" fill="none" stroke={cur.node > i || cur.phase==='complete' ? NODES[i].color : '#27272a'} strokeWidth="1.3"/></svg>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Terminal log */}
      <div style={{ borderTop:'1px solid rgba(255,255,255,0.04)' }}>
        <div style={{ display:'flex', alignItems:'center', gap:6, padding:'6px 12px', borderBottom:'1px solid rgba(255,255,255,0.03)', background:'rgba(255,255,255,0.01)' }}>
          <span style={{ width:5, height:5, borderRadius:'50%', background:'#10b981', display:'block', animation:'gPulse 1.5s ease-in-out infinite' }}/>
          <span style={{ fontSize:10, color:'#3f3f46', fontFamily:'monospace' }}>stdout</span>
        </div>
        <div style={{ padding:'10px 12px', minHeight:130, maxHeight:148, overflow:'hidden', fontFamily:'"JetBrains Mono","Fira Code",monospace' }}>
          {logs.map((l, i) => (
            <div key={i} style={{ fontSize:10.5, lineHeight:1.65, color:l.logColor, opacity:0.35 + (i/logs.length)*0.65, whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
              <span style={{ color:'#3f3f46', marginRight:6 }}>›</span>{l.log}
            </div>
          ))}
          <div style={{ display:'flex', alignItems:'center', gap:5, marginTop:2 }}>
            <span style={{ color:'#3f3f46', fontFamily:'monospace' }}>›</span>
            <span style={{ color:'#7c3aed', animation:'gBlink 1s step-end infinite', fontFamily:'monospace' }}>█</span>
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
          { name:'claude-sonnet-4-20250514', color:'#c084fc', active:true,  badge:'PRIMARY' },
          { name:'gpt-4o',                   color:'#60a5fa', active:false, badge:'FALLBACK' },
        ].map(m => (
          <div key={m.name} style={{ display:'flex', alignItems:'center', gap:6, padding:'5px 10px', borderRadius:6, fontSize:10, border:`1px solid ${m.active?'rgba(192,132,252,0.22)':'rgba(255,255,255,0.05)'}`, background: m.active?'rgba(192,132,252,0.06)':'transparent', color: m.active?'#a1a1aa':'#3f3f46' }}>
            <span style={{ width:5, height:5, borderRadius:'50%', background:m.color, display:'block', flexShrink:0 }}/>
            {m.name}
            <span style={{ fontSize:8, padding:'1px 5px', borderRadius:3, background: m.active?'rgba(192,132,252,0.15)':'rgba(82,82,91,0.15)', color: m.active?'#c084fc':'#52525b', marginLeft:2 }}>{m.badge}</span>
          </div>
        ))}
      </div>

      {/* Stream box */}
      <div style={{ margin:12, border:'1px solid rgba(255,255,255,0.05)', borderRadius:8, overflow:'hidden' }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'6px 10px', background:'rgba(255,255,255,0.02)', fontSize:10, fontFamily:'monospace', borderBottom:'1px solid rgba(255,255,255,0.03)', color:'#52525b' }}>
          <span>response_text</span>
          {phase==='streaming' && <span style={{ color:'#06b6d4', fontSize:9, background:'rgba(6,182,212,0.1)', padding:'2px 7px', borderRadius:4, animation:'gPulse 1s ease-in-out infinite' }}>streaming…</span>}
          {phase==='done' && <span style={{ color:'#10b981', fontSize:9, background:'rgba(16,185,129,0.1)', padding:'2px 7px', borderRadius:4 }}>✓ done</span>}
        </div>
        <div style={{ padding:'10px', fontFamily:'"JetBrains Mono","Fira Code",monospace', fontSize:10.5, color:'#a1a1aa', lineHeight:1.65, minHeight:72 }}>
          {streamedText || <span style={{ color:'#3f3f46' }}>awaiting invocation…</span>}
          {phase==='streaming' && <span style={{ color:'#7c3aed', animation:'gBlink 1s step-end infinite' }}>▊</span>}
        </div>
      </div>

      {/* Token meters */}
      <div style={{ display:'flex', alignItems:'flex-end', gap:10, padding:'10px 12px', borderTop:'1px solid rgba(255,255,255,0.03)', fontFamily:'monospace' }}>
        {[
          { label:'input_tokens', val:inTokens, max:600, color:'#7c3aed' },
          { label:'output_tokens', val:outTokens, max:400, color:'#06b6d4' },
        ].map(m => (
          <div key={m.label} style={{ flex:1 }}>
            <div style={{ fontSize:9, color:'#3f3f46', textTransform:'uppercase', letterSpacing:'0.08em', marginBottom:4 }}>{m.label}</div>
            <div style={{ height:4, background:'rgba(255,255,255,0.05)', borderRadius:999, overflow:'hidden' }}>
              <div style={{ height:'100%', width:`${Math.min(m.val/m.max*100,100)}%`, background:m.color, borderRadius:999, boxShadow:`0 0 6px ${m.color}50`, transition:'width 0.1s linear' }}/>
            </div>
            <div style={{ fontSize:11, color:m.color, marginTop:4, fontWeight:600 }}>{m.val.toLocaleString()}</div>
          </div>
        ))}
        <div style={{ textAlign:'center', minWidth:70 }}>
          <div style={{ fontSize:9, color:'#3f3f46', textTransform:'uppercase', letterSpacing:'0.08em', marginBottom:8 }}>cost_usd</div>
          <div style={{ fontSize:15, fontWeight:700, color: cost>0.005?'#f59e0b':'#10b981', fontFamily:'monospace', transition:'color 0.3s' }}>${cost.toFixed(6)}</div>
        </div>
      </div>

      {/* Pricing table */}
      <div style={{ borderTop:'1px solid rgba(255,255,255,0.03)', padding:'9px 12px', fontFamily:'"JetBrains Mono","Fira Code",monospace', fontSize:10.5, display:'flex', flexDirection:'column', gap:3 }}>
        <span style={{ color:'#3f3f46' }}># PRICING per 1M tokens</span>
        {[
          { m:'claude-sonnet-4', i:'$3.00',  o:'$15.00', a:true },
          { m:'claude-3-haiku',  i:'$0.25',  o:'$1.25',  a:false },
          { m:'gpt-4o',          i:'$2.50',  o:'$10.00', a:false },
        ].map(p => (
          <div key={p.m} style={{ display:'flex', gap:14, alignItems:'center', opacity: p.a?1:0.35 }}>
            <span style={{ color: p.a?'#c084fc':'#52525b', minWidth:160 }}>{p.m}</span>
            <span style={{ color:'#06b6d4' }}>in {p.i}</span>
            <span style={{ color:'#f59e0b' }}>out {p.o}</span>
            {p.a && <span style={{ color:'#52525b', marginLeft:'auto' }}>← active</span>}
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
    { label:'budget_limit_per_run', v:pRun,     lim:'$1.00',  color:'#7c3aed', warn:0.75 },
    { label:'daily_budget',         v:pDaily,   lim:'$10.00', color:'#06b6d4', warn:0.80 },
    { label:'monthly_budget',       v:pMonthly, lim:'$50.00', color:'#10b981', warn:0.70 },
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
        <div style={{ fontSize:9, color:'#3f3f46', fontFamily:'monospace', textTransform:'uppercase', letterSpacing:'0.1em', marginBottom:4 }}>cost_per_run · live</div>
        <svg viewBox={`0 0 ${Math.max(spikes.length*5,1)} 44`} preserveAspectRatio="none" style={{ width:'100%', height:44, display:'block' }}>
          <defs>
            <linearGradient id="bsg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.45"/>
              <stop offset="100%" stopColor="#7c3aed" stopOpacity="0"/>
            </linearGradient>
          </defs>
          {spikes.length > 1 && <>
            <polyline
              points={spikes.map((v,i)=>`${i*5},${44-v*40}`).join(' ')}
              fill="none" stroke="#7c3aed" strokeWidth="1.5"
              style={{ filter:'drop-shadow(0 0 3px #7c3aed)' }}
            />
            <polygon
              points={`0,44 ${spikes.map((v,i)=>`${i*5},${44-v*40}`).join(' ')} ${(spikes.length-1)*5},44`}
              fill="url(#bsg)"
            />
            {/* Warn threshold line */}
            <line x1="0" y1={44-0.75*40} x2={spikes.length*5} y2={44-0.75*40} stroke="#f97316" strokeWidth="0.8" strokeDasharray="4 3" opacity="0.5"/>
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
                <span style={{ fontSize:10, color:'#71717a' }}>{b.label}</span>
                <span style={{ fontSize:9, color: over?'#f97316':'#3f3f46' }}>{over ? '⚠ GATE PENDING' : `limit: ${b.lim}`}</span>
              </div>
              <div style={{ position:'relative', height:6, background:'rgba(255,255,255,0.04)', borderRadius:999 }}>
                <div style={{ height:'100%', width:`${b.v*100}%`, borderRadius:999, transition:'width 0.12s linear', background: over ? 'linear-gradient(90deg,#f97316,#ef4444)' : `linear-gradient(90deg,${b.color},${b.color}cc)`, boxShadow: over ? '0 0 10px #f9731650' : `0 0 7px ${b.color}35` }}/>
                <div style={{ position:'absolute', left:`${b.warn*100}%`, top:-3, width:1, height:12, borderLeft:`1px dashed ${over?'#f97316':'#3f3f46'}` }}/>
              </div>
              <div style={{ textAlign:'right', fontSize:10, color: over?'#f97316':b.color, marginTop:3, fontFamily:'monospace' }}>{(b.v*100).toFixed(1)}%</div>
            </div>
          );
        })}
      </div>

      {/* Schema */}
      <div style={{ borderTop:'1px solid rgba(255,255,255,0.03)', padding:'9px 12px', fontFamily:'"JetBrains Mono","Fira Code",monospace', fontSize:10.5, display:'flex', flexDirection:'column', gap:3 }}>
        <span style={{ color:'#3f3f46' }}># models.py — BudgetConfig</span>
        {[
          ['budget_limit_per_run','Float','1.0'],
          ['daily_budget','Float','10.0'],
          ['monthly_budget','Float','50.0'],
        ].map(([k,t,d]) => (
          <div key={k} style={{ display:'flex', gap:10 }}>
            <span style={{ color:'#c084fc', minWidth:180 }}>{k}</span>
            <span style={{ color:'#06b6d4' }}>{t}</span>
            <span style={{ color:'#52525b' }}>= {d}</span>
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
    { label:'requiresApproval = True on node',  color:'#f59e0b', sym:'◉' },
    { label:'_check_approval_gate() triggered', color:'#f97316', sym:'⚑' },
    { label:'node_results serialized → Firestore', color:'#7c3aed', sym:'⬛' },
    { label:'run.status = "waiting_approval"',  color:'#ef4444', sym:'⏸' },
    { label:'notify() → Slack + email + in-app', color:'#06b6d4', sym:'◎' },
    { label:'POST /approve → idempotent resume',color:'#10b981', sym:'▶' },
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
                color: i<=step ? s.color : '#3f3f46',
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
                color: i===step?'#e4e4e7': i<step?'#71717a':'#3f3f46',
                transform: i===step?'translateX(4px)':'translateX(0)',
                transition:'all 0.45s cubic-bezier(0.16,1,0.3,1)',
              }}>{s.label}</div>
            </div>
          </div>
        ))}
      </div>

      {/* Code snippet */}
      <div style={{ borderTop:'1px solid rgba(255,255,255,0.03)', padding:'9px 12px', fontFamily:'"JetBrains Mono","Fira Code",monospace', fontSize:10.5, display:'flex', flexDirection:'column', gap:3 }}>
        <span style={{ color:'#3f3f46' }}># idempotent concurrent safety</span>
        <span><span style={{ color:'#7c3aed' }}>if</span> approval.status == <span style={{ color:'#10b981' }}>"approved"</span>: <span style={{ color:'#f59e0b' }}>return</span></span>
        <span>run.status = <span style={{ color:'#10b981' }}>"running"</span>; <span style={{ color:'#06b6d4' }}>execute_workflow</span>(run_id)</span>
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
    { type:'user',   color:'#3b82f6', key:'customer_pref',   val:'"invoice_email": true, "net_terms": 30' },
    { type:'agent',  color:'#7c3aed', key:'last_outreach',   val:'"day": "Monday", "open_rate": 0.68' },
    { type:'system', color:'#10b981', key:'policy_discount', val:'"max_pct": 20, "requires_approval": true' },
    { type:'user',   color:'#3b82f6', key:'ticket_4821',     val:'"sentiment": "frustrated", "escalated": true' },
    { type:'agent',  color:'#7c3aed', key:'claude_ctx',      val:'"tokens_budget": 8192, "model": "sonnet-4"' },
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
        <span className="g-badge" style={{ color:'#c084fc', borderColor:'rgba(192,132,252,0.3)', background:'rgba(192,132,252,0.08)', fontSize:10, padding:'2px 8px', borderRadius:999, border:'1px solid' }}>● indexing</span>
      </div>

      {/* Type legend */}
      <div style={{ display:'flex', gap:14, padding:'8px 12px', borderBottom:'1px solid rgba(255,255,255,0.03)', fontFamily:'monospace' }}>
        {[['user','#3b82f6'],['agent','#7c3aed'],['system','#10b981']].map(([t,c])=>(
          <div key={t} style={{ display:'flex', alignItems:'center', gap:5 }}>
            <span style={{ width:6, height:6, borderRadius:'50%', background:c as string, display:'block' }}/>
            <span style={{ fontSize:10, color:'#52525b' }}>{t}</span>
          </div>
        ))}
        <span style={{ marginLeft:'auto', fontSize:9, color:'#3f3f46' }}>cosine similarity recall</span>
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
              <div style={{ fontSize:10, color: i===active?'#a1a1aa':'#52525b', marginBottom:2 }}>{m.key}</div>
              <div style={{ fontSize:10, color:'#3f3f46', overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>
                {'{ '}<span style={{ color: i===active?'#71717a':'#3f3f46' }}>{m.val}</span>{' }'}
              </div>
            </div>
            {i===active && <span style={{ fontSize:9, color:m.color, flexShrink:0 }}>← recalled</span>}
          </div>
        ))}
      </div>

      {/* Inject indicator */}
      <div style={{ borderTop:'1px solid rgba(255,255,255,0.03)', padding:'8px 12px', display:'flex', alignItems:'center', gap:7, fontFamily:'monospace', fontSize:9.5, color:'#3f3f46' }}>
        <span style={{ color:'#7c3aed' }}>◈</span>
        auto-injected into system_prompt before every ai_action node
      </div>
    </div>
  );
}

/* ══════════════════════════════════════════════
   SCROLL PROGRESS LINE
══════════════════════════════════════════════ */
function ProgressLine({ scrollY }: { scrollY: number }) {
  const [pct, setPct] = useState(0);
  useEffect(() => {
    const h = document.documentElement;
    setPct(scrollY / Math.max(h.scrollHeight - h.clientHeight, 1));
  }, [scrollY]);
  return (
    <div style={{ position:'fixed', top:0, left:0, right:0, height:2, zIndex:9998, background:'rgba(255,255,255,0.03)' }}>
      <div style={{ height:'100%', width:`${pct*100}%`, background:'linear-gradient(90deg,#7c3aed,#06b6d4)', boxShadow:'0 0 8px #7c3aed80', transition:'width 0.12s linear' }}/>
    </div>
  );
}

/* ══════════════════════════════════════════════
   MAIN PAGE
══════════════════════════════════════════════ */
export default function LandingPage() {
  const { guestLogin, loading, error } = useAuthStore();
  const scrollY = useScrollY();
  const heroY = Math.min(scrollY * 0.22, 160);
  const heroO = Math.max(1 - scrollY / 680, 0);

  const onCardMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
  }, []);

  return (
    <div className="lp">
      <style>{GLOBAL_CSS}</style>
      <ProgressLine scrollY={scrollY} />
      <div className="grain"/>
      <LandingNav/>

      {/* ══════ HERO ══════ */}
      <section className="hero-wrap">
        <div className="aurora"/>
        <div className="blob" style={{ width:900,height:900,top:-300,left:'0%', background:'radial-gradient(circle,rgba(124,58,237,0.22),transparent)' }}/>
        <div className="blob" style={{ width:600,height:600,top:-50,right:'-5%', background:'radial-gradient(circle,rgba(6,182,212,0.13),transparent)' }}/>
        <div className="blob" style={{ width:500,height:500,bottom:-120,left:'42%', background:'radial-gradient(circle,rgba(168,85,247,0.1),transparent)' }}/>

        <div style={{ position:'relative', zIndex:10, textAlign:'center', maxWidth:900, width:'100%', transform:`translateY(${heroY}px)`, opacity:heroO }}>
          <div className="eyebrow">
            <Sparkles size={10} style={{ color:'#c084fc' }}/>
            Visual workflows · Human approval gates · Real-time cost control
          </div>

          <h1 className="hero-h1">
            <span className="h1-sans">The AI agent platform</span>
            <span className="h1-serif">you actually control.</span>
          </h1>

          <p className="hero-p">
            Build and run AI workflows with a visual canvas, human-in-the-loop gates,
            per-run budget enforcement, persistent agent memory, and a company knowledge base.
            One platform. $29/month.
          </p>

          {error && <div className="err-pill">{error}</div>}

          <div className="hero-btns">
            <Link to="/login" className="btn-white">
              Start building free <ArrowRight size={14} style={{ transition:'transform 0.3s' }} className="arr"/>
            </Link>
            <button onClick={()=>guestLogin()} disabled={loading} className="btn-ghost">
              <Play size={13} fill="currentColor" style={{ color:'#c084fc' }}/>
              {loading?'Loading…':'Try live demo'}
            </button>
          </div>
          <p className="hero-fine">No credit card · Free tier · Deploy in &lt;10 min</p>
        </div>

        <div className="scroll-cue"><ChevronDown size={18}/></div>
      </section>

      {/* ══════ FEATURE SECTIONS — unified spine ══════ */}
      <div className="spine-wrap">
        {/* Vertical spine line */}
        <div className="spine-line"/>

        <FeatureSection
          num="01" accent="#06b6d4" side="left"
          label="Workflow Engine"
          heading={<>Topological execution,<br/><em>state-serialized at every gate.</em></>}
          body={<>The engine walks nodes in dependency order via <code>_topological_sort()</code>. At every human gate, the entire <code>node_results</code> dict is written to Firestore — every variable, token count, output. Process exits. On approval, state is reconstructed and execution continues from the <em>exact</em> next node. Idempotent. Concurrent-safe.</>}
          tags={['_topological_sort()','_check_approval_gate()','serialize → DB','idempotent resume']}
          tagClass="tag-cyan"
          graphic={<EngineTerminal/>}
          onMove={onCardMove}
        />

        <FeatureSection
          num="02" accent="#c084fc" side="right"
          label="AI Service"
          heading={<>Claude Sonnet primary,<br/><em>GPT-4o fallback. BYOK.</em></>}
          body={<>Each AI node calls <code>call_claude()</code> with your system prompt and accumulated context. Token counts are tracked per node, costs calculated against the live pricing table, and totals accumulated on the run. Bring your own API key — it overrides the platform key entirely.</>}
          tags={['call_claude()','calculate_cost()','estimate_node_cost()','BYOK support']}
          tagClass="tag-violet"
          graphic={<AIServiceGraphic/>}
          onMove={onCardMove}
        />

        <FeatureSection
          num="03" accent="#10b981" side="left"
          label="Cost Control"
          heading={<>Per-run, daily, monthly.<br/><em>Auto-gate before it blows.</em></>}
          body={<>The <code>BudgetConfig</code> model stores three independent thresholds. The engine checks all three before and after every AI call. Hit a limit and the run auto-pauses — the same serialization path as HITL. You approve the overage or reject it. Every token, every dollar, tracked.</>}
          tags={['budget_limit_per_run','daily_budget','monthly_budget','auto-pause gate']}
          tagClass="tag-green"
          graphic={<BudgetGraphic/>}
          onMove={onCardMove}
        />

        <FeatureSection
          num="04" accent="#f59e0b" side="right"
          label="Human-in-the-Loop"
          heading={<>Agent pauses.<br/><em>You decide. It resumes.</em></>}
          body={<>Toggle <code>requiresApproval</code> on any canvas node. The engine hits the gate, creates an <code>Approval</code> record, notifies via Slack and email with the full run context, and sets <code>run.status = "waiting_approval"</code>. On your approval, execution continues — once, no matter how many people click.</>}
          tags={['requiresApproval flag','Approval model','notify()','idempotent resume']}
          tagClass="tag-amber"
          graphic={<HITLGraphic/>}
          onMove={onCardMove}
        />

        <FeatureSection
          num="05" accent="#60a5fa" side="left"
          label="Agent Memory"
          heading={<>Three memory types.<br/><em>Auto-recalled into context.</em></>}
          body={<>The <code>Memory</code> model stores <code>user</code>, <code>agent</code>, and <code>system</code> entries as key-value pairs with vector embeddings in Firestore. Before every AI call, relevant memories are retrieved by cosine similarity and injected into the system prompt automatically.</>}
          tags={['type: user/agent/system','vector embedding','cosine recall','auto-inject']}
          tagClass="tag-blue"
          graphic={<MemoryGraphic/>}
          onMove={onCardMove}
        />
      </div>

      <div className="connector-line"/>

      {/* ══════ STATS ══════ */}
      <section style={{ padding:'5rem 1.5rem' }}>
        <div className="stats-inner" style={{ maxWidth:960, margin:'0 auto', display:'grid', gridTemplateColumns:'repeat(4,1fr)', border:'1px solid rgba(255,255,255,0.05)', borderRadius:20, overflow:'hidden' }}>
          {[
            { v:'$0.06',   l:'avg cost per run',          c:'#06b6d4' },
            { v:'~80%',    l:'auto-handled by agents',    c:'#7c3aed' },
            { v:'100%',    l:'sensitive actions reviewed', c:'#f59e0b' },
            { v:'<10 min', l:'time to first workflow',    c:'#10b981' },
          ].map((s,i)=>(
            <R key={s.l} delay={i*70}>
              <div style={{ display:'flex',flexDirection:'column',alignItems:'center',justifyContent:'center', padding:'3rem 1rem', textAlign:'center', borderRight: i < 3 ? '1px solid rgba(255,255,255,0.05)' : 'none' }}>
                <span style={{ fontSize:'clamp(1.8rem,3vw,2.8rem)', fontWeight:700, letterSpacing:'-0.03em', color:s.c, display:'block', marginBottom:6 }}>{s.v}</span>
                <span style={{ fontSize:10, color:'#52525b', textTransform:'uppercase', letterSpacing:'0.1em' }}>{s.l}</span>
              </div>
            </R>
          ))}
        </div>
      </section>

      <div className="connector-line"/>

      {/* ══════ COMPARISON ══════ */}
      <section style={{ padding:'5rem 1.5rem' }}>
        <R>
          <div style={{ textAlign:'center', maxWidth:700, margin:'0 auto 3rem' }}>
            <p style={{ fontSize:11, textTransform:'uppercase', letterSpacing:'0.2em', color:'#7c3aed', marginBottom:'1rem', fontWeight:600 }}>Competition</p>
            <h2 className="section-h2">Every competitor is missing pieces.<br/><em className="em-grad">We built the complete stack.</em></h2>
          </div>
        </R>
        <R delay={140}>
          <div style={{ maxWidth:860, margin:'0 auto', border:'1px solid rgba(255,255,255,0.06)', borderRadius:16, overflow:'hidden' }}>
            <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13, fontFamily:'Inter,system-ui,sans-serif' }}>
              <thead>
                <tr style={{ background:'rgba(255,255,255,0.015)' }}>
                  {['Platform','Builder','HITL','Cost','Memory','Brain','Price'].map(h=>(
                    <th key={h} style={{ padding:'12px 14px', fontSize:10, textTransform:'uppercase', letterSpacing:'0.12em', color:'rgba(255,255,255,0.22)', fontWeight:500, textAlign: h==='Platform'?'left':'center', borderBottom:'1px solid rgba(255,255,255,0.04)' }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  { n:'Zapier',   b:true, h:false, c:false, m:false, br:false, p:'$29.99+ per-task' },
                  { n:'n8n',      b:true, h:'~',   c:false, m:false, br:false, p:'$60+' },
                  { n:'Relay.app',b:true, h:true,  c:false, m:false, br:false, p:'$138' },
                  { n:'Make.com', b:true, h:false, c:false, m:false, br:false, p:'$9+ credits' },
                ].map(r=>(
                  <tr key={r.n} style={{ borderBottom:'1px solid rgba(255,255,255,0.03)' }}>
                    <td style={{ padding:'12px 14px', color:'#71717a', fontWeight:500 }}>{r.n}</td>
                    {[r.b,r.h,r.c,r.m,r.br].map((v,i)=>(
                      <td key={i} style={{ textAlign:'center', padding:'12px 14px' }}>
                        {v===true?<Check size={14} style={{ color:'#22c55e',margin:'0 auto',display:'block' }}/>:v===false?<X size={14} style={{ color:'#27272a',margin:'0 auto',display:'block' }}/>:<span style={{ color:'#f59e0b',fontSize:12 }}>~</span>}
                      </td>
                    ))}
                    <td style={{ textAlign:'center', padding:'12px 14px', color:'#52525b', fontSize:11 }}>{r.p}</td>
                  </tr>
                ))}
                <tr style={{ borderTop:'1px solid rgba(124,58,237,0.35)', background:'rgba(124,58,237,0.04)' }}>
                  <td style={{ padding:'12px 14px', color:'#fff', fontWeight:700 }}>
                    Stryda <span style={{ fontSize:9, background:'#7c3aed', color:'#fff', padding:'2px 6px', borderRadius:4, marginLeft:6, fontWeight:700, letterSpacing:'0.06em' }}>YOU</span>
                  </td>
                  {[1,2,3,4,5].map(i=>(
                    <td key={i} style={{ textAlign:'center', padding:'12px 14px' }}><Check size={14} style={{ color:'#4ade80', margin:'0 auto', display:'block' }}/></td>
                  ))}
                  <td style={{ textAlign:'center', padding:'12px 14px', color:'#fff', fontWeight:700, fontSize:13 }}>$29 flat</td>
                </tr>
              </tbody>
            </table>
          </div>
        </R>
      </section>

      <div className="connector-line"/>

      {/* ══════ CTA ══════ */}
      <section style={{ position:'relative', padding:'10rem 1.5rem', overflow:'hidden' }}>
        <div className="aurora" style={{ opacity:0.65 }}/>
        <div className="blob" style={{ width:900,height:900,bottom:-350,left:'10%', background:'radial-gradient(circle,rgba(124,58,237,0.2),transparent)' }}/>
        <div className="blob" style={{ width:600,height:600,bottom:-250,right:'5%', background:'radial-gradient(circle,rgba(6,182,212,0.1),transparent)' }}/>
        <R className="cta-content">
          <div className="eyebrow" style={{ marginBottom:'1.5rem' }}>
            <Sparkles size={10} style={{ color:'#c084fc' }}/> Join early access
          </div>
          <h2 style={{ fontSize:'clamp(2.2rem,5.5vw,4.5rem)', fontWeight:700, lineHeight:1.1, letterSpacing:'-0.03em', color:'#fff', marginBottom:'1.25rem' }}>
            Stop losing money on<br/>
            <em style={{ fontFamily:'Georgia,serif', background:'linear-gradient(135deg,#c084fc,#818cf8,#67e8f9)', WebkitBackgroundClip:'text', WebkitTextFillColor:'transparent', backgroundClip:'text' }}>
              uncontrolled AI agents.
            </em>
          </h2>
          <p style={{ color:'#71717a', fontSize:'1rem', lineHeight:1.75, fontWeight:300, marginBottom:'2.5rem', maxWidth:560, margin:'0 auto 2.5rem' }}>
            Visual builder, HITL gates, budget enforcement, agent memory, company brain.
            One flat price. All five systems. No per-task fees.
          </p>
          <div className="hero-btns">
            <Link to="/login" className="btn-white">
              Start building free <ArrowRight size={14} className="arr"/>
            </Link>
            <Link to="/pricing" className="btn-ghost" style={{ textDecoration:'none' }}>View pricing</Link>
          </div>
        </R>
      </section>

      <Footer/>
    </div>
  );
}

/* ══════════════════════════════════════════════
   FEATURE SECTION COMPONENT
══════════════════════════════════════════════ */
function FeatureSection({ num, accent, side, label, heading, body, tags, tagClass, graphic, onMove }: {
  num: string; accent: string; side: 'left'|'right';
  label: string; heading: React.ReactNode; body: React.ReactNode;
  tags: string[]; tagClass: string; graphic: React.ReactNode;
  onMove: (e: React.MouseEvent<HTMLDivElement>) => void;
}) {
  return (
    <section style={{ position:'relative', padding:'5rem 1.5rem', overflow:'hidden' }}>
      <div style={{ position:'absolute', inset:0, background:`radial-gradient(ellipse 65% 50% at ${side==='left'?'18%':'82%'} 50%, ${accent}0b, transparent)`, pointerEvents:'none' }}/>
      <div className="feat-grid" style={{ maxWidth:1160, margin:'0 auto', display:'grid', gridTemplateColumns:'1fr 1fr', gap:'4.5rem', alignItems:'center', direction: side==='right'?'rtl':'ltr' }}>
        <div style={{ direction:'ltr' }}>
          <R>
            <p style={{ fontSize:11, textTransform:'uppercase', letterSpacing:'0.2em', color:accent, marginBottom:'1rem', fontWeight:600, fontFamily:'Inter,sans-serif' }}>{num} / {label}</p>
            <h2 className="section-h2" style={{ marginBottom:'1.25rem' }}>{heading}</h2>
            <p style={{ color:'#71717a', lineHeight:1.75, fontWeight:300, fontSize:'0.95rem', marginBottom:'1.5rem', fontFamily:'Inter,sans-serif' }}>{body}</p>
            <div style={{ display:'flex', flexWrap:'wrap', gap:7 }}>
              {tags.map(t=>(
                <span key={t} className={`tag ${tagClass}`}>{t}</span>
              ))}
            </div>
          </R>
        </div>
        <div style={{ direction:'ltr', minWidth:0 }}>
          <R delay={110}>
            <div
              className="g-card"
              onMouseMove={onMove}
              style={{ '--acc': accent } as React.CSSProperties}
            >
              {graphic}
            </div>
          </R>
        </div>
      </div>
    </section>
  );
}

/* ══════════════════════════════════════════════
   GLOBAL CSS
══════════════════════════════════════════════ */
const GLOBAL_CSS = `
/* ─ root ─ */
.lp { background:#060609; color:#e4e4e7; font-family:'Inter',system-ui,sans-serif; overflow-x:hidden; }
.lp ::selection { background:rgba(124,58,237,0.4); color:#fff; }

/* ─ grain ─ */
.grain { position:fixed; inset:0; pointer-events:none; z-index:9997; opacity:0.03;
  background-image:url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E"); }

/* ─ aurora ─ */
.aurora { position:absolute; inset:0; pointer-events:none;
  background:
    radial-gradient(ellipse 90% 70% at 15% 40%, rgba(124,58,237,0.2) 0%,transparent 60%),
    radial-gradient(ellipse 60% 60% at 85% 20%, rgba(6,182,212,0.13) 0%,transparent 60%),
    radial-gradient(ellipse 50% 40% at 50% 85%, rgba(168,85,247,0.09) 0%,transparent 60%);
  animation:auroraShift 14s ease-in-out infinite alternate; }
@keyframes auroraShift {
  0%   { filter:hue-rotate(0deg) brightness(1); }
  50%  { filter:hue-rotate(18deg) brightness(1.08); }
  100% { filter:hue-rotate(-12deg) brightness(0.94); } }

/* ─ blobs ─ */
.blob { position:absolute; border-radius:50%; filter:blur(90px); pointer-events:none; }

/* ─ connector line ─ */
.connector-line { height:1px; background:linear-gradient(90deg,transparent,rgba(124,58,237,0.22),rgba(6,182,212,0.14),transparent); max-width:1100px; margin:0 auto; }

/* ─ spine ─ */
.spine-wrap { position:relative; }
.spine-line {
  position:absolute; left:50%; top:0; bottom:0; width:1px;
  background:linear-gradient(to bottom,
    transparent 0%,
    rgba(124,58,237,0.25) 8%,
    rgba(6,182,212,0.2) 30%,
    rgba(16,185,129,0.2) 55%,
    rgba(245,158,11,0.2) 75%,
    rgba(96,165,250,0.2) 90%,
    transparent 100%);
  pointer-events:none;
}
@media(max-width:900px){ .spine-line { display:none; } }

/* ─ hero ─ */
.hero-wrap { position:relative; min-height:100vh; display:flex; flex-direction:column; align-items:center; justify-content:center; padding:6rem 1.5rem 4rem; overflow:hidden; }
.eyebrow { display:inline-flex; align-items:center; gap:7px; border:1px solid rgba(255,255,255,0.08); background:rgba(255,255,255,0.03); border-radius:9999px; padding:6px 18px; font-size:11px; letter-spacing:0.08em; text-transform:uppercase; color:rgba(228,228,231,0.4); margin-bottom:2.5rem; }
.hero-h1 { display:flex; flex-direction:column; gap:0.05em; margin-bottom:1.75rem; }
.h1-sans { font-size:clamp(2.6rem,6.5vw,6rem); font-weight:700; line-height:1.04; letter-spacing:-0.03em; color:#fff; }
.h1-serif { font-size:clamp(2.8rem,7vw,6.5rem); font-weight:700; line-height:1.04; letter-spacing:-0.03em; font-family:Georgia,serif; font-style:italic; background:linear-gradient(135deg,#c084fc,#818cf8,#67e8f9); -webkit-background-clip:text; -webkit-text-fill-color:transparent; background-clip:text; }
.hero-p { font-size:1.1rem; color:#71717a; line-height:1.72; max-width:640px; margin:0 auto 2.5rem; font-weight:300; }
.err-pill { background:rgba(239,68,68,0.1); border:1px solid rgba(239,68,68,0.2); color:#f87171; padding:10px 16px; border-radius:12px; font-size:13px; margin-bottom:1.5rem; }
.hero-btns { display:flex; flex-wrap:wrap; align-items:center; justify-content:center; gap:14px; margin-bottom:1.5rem; }
.btn-white { display:inline-flex; align-items:center; gap:8px; background:#fff; color:#000; font-weight:600; font-size:15px; padding:14px 32px; border-radius:9999px; text-decoration:none; transition:all 0.3s cubic-bezier(0.16,1,0.3,1); }
.btn-white:hover { background:#f4f4f5; box-shadow:0 0 60px rgba(124,58,237,0.3); }
.btn-white:hover .arr { transform:translateX(4px); }
.arr { transition:transform 0.3s; }
.btn-ghost { display:inline-flex; align-items:center; gap:8px; color:#d4d4d8; font-weight:500; font-size:15px; padding:14px 28px; border-radius:9999px; cursor:pointer; background:none; border:1px solid rgba(255,255,255,0.11); transition:all 0.3s cubic-bezier(0.16,1,0.3,1); text-decoration:none; }
.btn-ghost:hover { border-color:rgba(255,255,255,0.22); background:rgba(255,255,255,0.04); }
.btn-ghost:disabled { opacity:0.5; cursor:not-allowed; }
.hero-fine { font-size:11px; color:#3f3f46; letter-spacing:0.12em; text-transform:uppercase; }
.scroll-cue { position:absolute; bottom:2.5rem; left:50%; transform:translateX(-50%); color:#3f3f46; animation:sBounce 2.5s ease-in-out infinite; }
@keyframes sBounce { 0%,100%{transform:translateX(-50%) translateY(0);opacity:0.35} 50%{transform:translateX(-50%) translateY(8px);opacity:0.8} }

/* ─ section text ─ */
.section-h2 { font-size:clamp(1.8rem,3.5vw,3rem); font-weight:700; line-height:1.12; letter-spacing:-0.025em; color:#fff; margin-bottom:1rem; }
.section-h2 em, .em-grad { font-family:Georgia,serif; font-style:italic; background:linear-gradient(135deg,#c084fc,#818cf8); -webkit-background-clip:text; -webkit-text-fill-color:transparent; background-clip:text; }
.lp code { font-family:'JetBrains Mono','Fira Code',monospace; font-size:0.82em; color:#c084fc; background:rgba(192,132,252,0.1); border:1px solid rgba(192,132,252,0.18); padding:1px 5px; border-radius:4px; }

/* ─ tags ─ */
.tag { font-size:10.5px; font-family:monospace; padding:3px 9px; border-radius:5px; border:1px solid; }
.tag-cyan   { background:rgba(6,182,212,0.08);   border-color:rgba(6,182,212,0.2);   color:#06b6d4; }
.tag-violet { background:rgba(124,58,237,0.08);  border-color:rgba(124,58,237,0.2);  color:#c084fc; }
.tag-green  { background:rgba(16,185,129,0.08);  border-color:rgba(16,185,129,0.2);  color:#10b981; }
.tag-amber  { background:rgba(245,158,11,0.08);  border-color:rgba(245,158,11,0.2);  color:#f59e0b; }
.tag-blue   { background:rgba(59,130,246,0.08);  border-color:rgba(59,130,246,0.2);  color:#60a5fa; }

/* ─ graphic card wrapper with mouse-glow ─ */
.g-card { position:relative; border-radius:18px; overflow:hidden; }
.g-card::after {
  content:''; position:absolute; inset:-1px; border-radius:19px; pointer-events:none; z-index:2;
  background:radial-gradient(500px circle at var(--mx,50%) var(--my,50%), rgba(124,58,237,0.1), transparent 55%);
}

/* ─ shared graphic shell ─ */
.g-shell {
  background:#08080d;
  border:1px solid rgba(255,255,255,0.08);
  border-radius:14px; overflow:hidden;
  font-family:'JetBrains Mono','Fira Code',monospace; font-size:12px;
  box-shadow:
    0 0 0 1px rgba(255,255,255,0.03),
    0 24px 48px rgba(0,0,0,0.5),
    inset 0 1px 0 rgba(255,255,255,0.05);
}
.g-bar { display:flex; align-items:center; gap:8px; padding:10px 14px; border-bottom:1px solid rgba(255,255,255,0.05); background:rgba(255,255,255,0.015); }
.g-dots { display:flex; gap:5px; align-items:center; }
.gd { display:block; width:11px; height:11px; border-radius:50%; }
.gd.r { background:#ef4444; opacity:0.7; }
.gd.y { background:#f59e0b; opacity:0.7; }
.gd.g { background:#22c55e; opacity:0.7; }
.g-title { font-size:11px; color:#52525b; flex:1; margin-left:4px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.g-badge { font-size:10px; padding:2px 8px; border-radius:999px; border:1px solid; font-weight:500; flex-shrink:0; }
.gm { color:#7c3aed; border-color:rgba(124,58,237,0.3); background:rgba(124,58,237,0.08); }
.gc { color:#10b981; border-color:rgba(16,185,129,0.3); background:rgba(16,185,129,0.08); }
.gy { color:#f59e0b; border-color:rgba(245,158,11,0.3); background:rgba(245,158,11,0.08); }
.go { color:#f97316; border-color:rgba(249,115,22,0.3); background:rgba(249,115,22,0.08); }
.gi { color:#52525b; border-color:rgba(82,82,91,0.3); background:transparent; }

/* ─ animations ─ */
@keyframes gPulse { 0%,100%{opacity:0.5;transform:scale(0.9)} 50%{opacity:1;transform:scale(1.1)} }
@keyframes gBlink { 0%,100%{opacity:1} 50%{opacity:0} }

/* ─ cta ─ */
.cta-content { position:relative; z-index:10; max-width:700px; margin:0 auto; text-align:center; }

/* ─ responsive ─ */
@media(max-width:900px){
  .feat-grid { grid-template-columns:1fr !important; gap:2.5rem !important; direction:ltr !important; }
  .feat-grid > div { direction:ltr !important; }
  .stats-inner { grid-template-columns:1fr 1fr !important; }
}
`;
