import { Link } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import { ArrowRight, Play, Check, X, Sparkles, ChevronDown } from 'lucide-react';
import { useEffect, useRef, useState, useCallback } from 'react';
import LandingNav from './landing/LandingNav';
import Footer from '../components/common/Footer';

/* ─────────────────────────────────────────────────
   SCROLL PROGRESS HOOK
───────────────────────────────────────────────── */
function useScrollProgress() {
  const [progress, setProgress] = useState(0);
  const [scrollY, setScrollY] = useState(0);
  useEffect(() => {
    const onScroll = () => {
      const el = document.documentElement;
      const total = el.scrollHeight - el.clientHeight;
      setProgress(total > 0 ? window.scrollY / total : 0);
      setScrollY(window.scrollY);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  return { progress, scrollY };
}

/* ─────────────────────────────────────────────────
   INTERSECTION REVEAL
───────────────────────────────────────────────── */
function useReveal(threshold = 0.1) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const obs = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) { setVisible(true); obs.disconnect(); } },
      { threshold },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [threshold]);
  return { ref, visible };
}

function R({ children, delay = 0, up = 40, className = '' }: {
  children: React.ReactNode; delay?: number; up?: number; className?: string;
}) {
  const { ref, visible } = useReveal();
  return (
    <div ref={ref} className={className} style={{
      opacity: visible ? 1 : 0,
      transform: visible ? 'none' : `translateY(${up}px)`,
      transition: `opacity 1s cubic-bezier(0.16,1,0.3,1) ${delay}ms, transform 1s cubic-bezier(0.16,1,0.3,1) ${delay}ms`,
    }}>{children}</div>
  );
}

/* ─────────────────────────────────────────────────
   ANIMATED EXECUTION ENGINE GRAPHIC
   Faithfully represents engine.py:
   topological_sort → node walk → HITL gate → serialize → approve → resume
───────────────────────────────────────────────── */
function ExecutionEngine() {
  const [tick, setTick] = useState(0);
  const [activeNode, setActiveNode] = useState(0);
  const [hitlPaused, setHitlPaused] = useState(false);
  const [approved, setApproved] = useState(false);
  const [logLines, setLogLines] = useState<{ text: string; color: string }[]>([]);
  const tickRef = useRef(0);

  const LOG_SEQUENCE = [
    { text: 'POST /runs/exec  →  engine.execute_workflow()', color: '#06b6d4' },
    { text: 'Loading run from DB  ✓  status=running', color: '#a1a1aa' },
    { text: 'canvas_data.nodes = [trigger, llm, hitl_gate, action]', color: '#a1a1aa' },
    { text: '_topological_sort()  →  [0, 1, 2, 3]', color: '#7c3aed' },
    { text: 'Node[0] type=webhook_trigger  →  COMPLETED', color: '#10b981' },
    { text: 'Node[1] type=ai_action  →  call_claude(claude-sonnet-4)', color: '#c084fc' },
    { text: 'tokens: input=412 output=318  cost=$0.0063', color: '#a1a1aa' },
    { text: 'Node[1]  →  COMPLETED', color: '#10b981' },
    { text: 'Node[2] requiresApproval=true  →  _check_approval_gate()', color: '#f59e0b' },
    { text: 'Serializing state → node_results written to DB', color: '#f59e0b' },
    { text: 'run.status = "waiting_approval"  →  PAUSED', color: '#f97316' },
    { text: 'Notification dispatched → Slack + email', color: '#a1a1aa' },
    { text: '... waiting for human review ...', color: '#52525b' },
    { text: 'POST /approvals/approve  →  idempotency_key checked', color: '#06b6d4' },
    { text: 'State reconstructed from node_results', color: '#7c3aed' },
    { text: 'Resuming from Node[3]  →  type=send_email', color: '#10b981' },
    { text: 'Node[3]  →  COMPLETED', color: '#10b981' },
    { text: 'run.status = "completed"  total_cost=$0.0063', color: '#22d3ee' },
  ];

  useEffect(() => {
    const interval = setInterval(() => {
      tickRef.current += 1;
      const t = tickRef.current;
      setTick(t);

      const lineIdx = t % (LOG_SEQUENCE.length + 6);

      if (lineIdx < LOG_SEQUENCE.length) {
        setLogLines(prev => {
          const next = [...prev, LOG_SEQUENCE[lineIdx]];
          return next.slice(-9);
        });
      }

      if (lineIdx < 4) setActiveNode(0);
      else if (lineIdx < 8) setActiveNode(1);
      else if (lineIdx < 13) { setActiveNode(2); setHitlPaused(true); setApproved(false); }
      else if (lineIdx < 17) { setActiveNode(3); setHitlPaused(false); setApproved(true); }
      else { setActiveNode(0); setLogLines([]); setApproved(false); setHitlPaused(false); }
    }, 700);
    return () => clearInterval(interval);
  }, []);

  const nodes = [
    { label: 'webhook_trigger', type: 'TRIGGER', color: '#06b6d4', icon: '⚡' },
    { label: 'ai_action', type: 'AI', color: '#7c3aed', icon: '◈' },
    { label: 'hitl_gate', type: 'APPROVAL', color: '#f59e0b', icon: '◉' },
    { label: 'send_email', type: 'ACTION', color: '#10b981', icon: '→' },
  ];

  return (
    <div className="engine-shell">
      {/* Header */}
      <div className="engine-header">
        <div className="flex items-center gap-2">
          <span className="dot red" /><span className="dot amber" /><span className="dot green" />
        </div>
        <span className="engine-title">engine.py — execute_workflow()</span>
        <div className="flex items-center gap-2 ml-auto">
          <span className="engine-badge cyan">● running</span>
          <span className="engine-badge dim">run_id: f8a3c1</span>
        </div>
      </div>

      {/* Node pipeline */}
      <div className="pipeline">
        {nodes.map((n, i) => {
          const isActive = activeNode === i;
          const isPast = activeNode > i && !(i === 2 && hitlPaused);
          const isPaused = i === 2 && hitlPaused;
          const isApproved = i === 2 && approved;
          return (
            <div key={n.label} className="pipeline-item">
              <div
                className="pipeline-node"
                style={{
                  borderColor: isActive ? n.color : isPast || isApproved ? `${n.color}60` : 'rgba(255,255,255,0.07)',
                  background: isActive ? `${n.color}14` : isPast ? `${n.color}08` : 'rgba(255,255,255,0.02)',
                  boxShadow: isActive ? `0 0 24px ${n.color}30` : 'none',
                  transform: isActive ? 'scale(1.04)' : 'scale(1)',
                  transition: 'all 0.4s cubic-bezier(0.16,1,0.3,1)',
                }}
              >
                <span className="node-icon" style={{ color: isActive ? n.color : isPast ? `${n.color}90` : '#52525b' }}>
                  {n.icon}
                </span>
                <div>
                  <div className="node-label" style={{ color: isActive ? '#fff' : isPast ? '#a1a1aa' : '#52525b' }}>{n.label}</div>
                  <div className="node-type" style={{ color: isActive ? n.color : '#3f3f46' }}>{n.type}</div>
                </div>
                {isPaused && (
                  <span className="node-status-pill" style={{ background: '#f59e0b20', color: '#f59e0b', borderColor: '#f59e0b40' }}>PAUSED</span>
                )}
                {(isPast || (i === 3 && activeNode === 3)) && !isPaused && (
                  <span className="node-status-pill" style={{ background: '#10b98120', color: '#10b981', borderColor: '#10b98140' }}>✓</span>
                )}
                {isActive && !isPaused && (
                  <span className="node-status-pill" style={{ background: `${n.color}20`, color: n.color, borderColor: `${n.color}40` }}>
                    <span className="pulse-dot" style={{ background: n.color }} />RUN
                  </span>
                )}
              </div>
              {i < nodes.length - 1 && (
                <div className="pipeline-arrow" style={{ opacity: activeNode > i ? 0.8 : 0.2 }}>
                  <div className="arrow-line" style={{ background: activeNode > i ? nodes[i].color : '#27272a' }} />
                  <svg width="6" height="10" viewBox="0 0 6 10" style={{ color: activeNode > i ? nodes[i].color : '#27272a' }}>
                    <path d="M0 0 L6 5 L0 10" fill="none" stroke="currentColor" strokeWidth="1.5" />
                  </svg>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Log terminal */}
      <div className="log-terminal">
        <div className="log-bar">
          <span className="log-dot" /><span className="log-title">stdout</span>
          <span className="log-cost">total_cost: ${(tick * 0.0004 % 0.04).toFixed(4)}</span>
        </div>
        <div className="log-body">
          {logLines.map((l, i) => (
            <div
              key={i}
              className="log-line"
              style={{
                color: l.color,
                opacity: 0.4 + (i / logLines.length) * 0.6,
                fontFamily: '"JetBrains Mono", "Fira Code", monospace',
              }}
            >
              <span className="log-prompt">›</span> {l.text}
            </div>
          ))}
          <div className="log-cursor">
            <span style={{ color: '#52525b' }}>›</span>
            <span className="cursor-blink">█</span>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────
   LIVE BUDGET MONITOR
   Represents budget_config: per_run / daily / monthly
───────────────────────────────────────────────── */
function BudgetMonitor() {
  const [vals, setVals] = useState({ run: 0, daily: 0, monthly: 0 });
  const [spikes, setSpikes] = useState<number[]>([]);
  const t = useRef(0);

  useEffect(() => {
    const iv = setInterval(() => {
      t.current += 1;
      const run = Math.min((Math.sin(t.current * 0.3) * 0.3 + 0.5) * 0.8, 1);
      const daily = Math.min(0.1 + t.current * 0.006, 1);
      const monthly = Math.min(0.05 + t.current * 0.002, 1);
      setVals({ run, daily, monthly });
      setSpikes(prev => {
        const n = [...prev, run];
        return n.slice(-32);
      });
    }, 120);
    return () => clearInterval(iv);
  }, []);

  const bars = [
    { label: 'per_run budget', key: 'run' as const, limit: '$1.00', color: '#7c3aed', warn: 0.75 },
    { label: 'daily budget', key: 'daily' as const, limit: '$10.00', color: '#06b6d4', warn: 0.8 },
    { label: 'monthly budget', key: 'monthly' as const, limit: '$50.00', color: '#10b981', warn: 0.7 },
  ];

  return (
    <div className="budget-shell">
      <div className="engine-header">
        <div className="flex items-center gap-2"><span className="dot red" /><span className="dot amber" /><span className="dot green" /></div>
        <span className="engine-title">budget_config — real-time enforcement</span>
        <span className="engine-badge green ml-auto">● enforcing</span>
      </div>

      {/* Sparkline */}
      <div className="sparkline-wrap">
        <div className="sparkline-label">cost/run · live</div>
        <svg viewBox={`0 0 ${spikes.length * 5} 40`} preserveAspectRatio="none" style={{ width: '100%', height: 40 }}>
          <defs>
            <linearGradient id="sg" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#7c3aed" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#7c3aed" stopOpacity="0" />
            </linearGradient>
          </defs>
          {spikes.length > 1 && (
            <>
              <polyline
                points={spikes.map((v, i) => `${i * 5},${40 - v * 36}`).join(' ')}
                fill="none" stroke="#7c3aed" strokeWidth="1.5"
                style={{ filter: 'drop-shadow(0 0 4px #7c3aed)' }}
              />
              <polygon
                points={`0,40 ${spikes.map((v, i) => `${i * 5},${40 - v * 36}`).join(' ')} ${(spikes.length - 1) * 5},40`}
                fill="url(#sg)"
              />
            </>
          )}
        </svg>
      </div>

      {/* Budget bars */}
      <div className="budget-bars">
        {bars.map(b => {
          const pct = vals[b.key];
          const over = pct >= b.warn;
          return (
            <div key={b.key} className="budget-row">
              <div className="budget-meta">
                <span className="budget-name">{b.label}</span>
                <span className="budget-limit" style={{ color: over ? '#f97316' : '#52525b' }}>
                  {over ? '⚠ GATE PENDING' : `limit: ${b.limit}`}
                </span>
              </div>
              <div className="budget-track">
                <div
                  className="budget-fill"
                  style={{
                    width: `${pct * 100}%`,
                    background: over
                      ? 'linear-gradient(90deg, #f97316, #ef4444)'
                      : `linear-gradient(90deg, ${b.color}, ${b.color}cc)`,
                    boxShadow: over ? '0 0 12px #f9731660' : `0 0 8px ${b.color}40`,
                    transition: 'width 0.1s linear',
                  }}
                />
                {/* Threshold marker */}
                <div className="budget-threshold" style={{ left: `${b.warn * 100}%`, borderColor: over ? '#f97316' : '#3f3f46' }} />
              </div>
              <span className="budget-pct" style={{ color: over ? '#f97316' : b.color }}>
                {(pct * 100).toFixed(1)}%
              </span>
            </div>
          );
        })}
      </div>

      {/* DB schema snippet */}
      <div className="schema-snippet">
        <span className="schema-comment">-- models.py: BudgetConfig</span>
        <span><span className="schema-kw">budget_limit_per_run</span> <span className="schema-type">Float</span> <span className="schema-default">default=1.0</span></span>
        <span><span className="schema-kw">daily_budget</span>         <span className="schema-type">Float</span> <span className="schema-default">default=10.0</span></span>
        <span><span className="schema-kw">monthly_budget</span>       <span className="schema-type">Float</span> <span className="schema-default">default=50.0</span></span>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────
   MEMORY STORE GRAPHIC
   Represents Memory model: type=user/agent/system, recall
───────────────────────────────────────────────── */
function MemoryStore() {
  const memories = [
    { type: 'user', color: '#3b82f6', key: 'customer_pref', value: '"prefers_invoice_email": true, "net_terms": 30', age: '2m' },
    { type: 'agent', color: '#7c3aed', key: 'last_outreach', value: '"day": "Monday", "open_rate": 0.68', age: '8m' },
    { type: 'system', color: '#10b981', key: 'policy_discount', value: '"max_discount_pct": 20, "requires_approval": true', age: '1h' },
    { type: 'user', color: '#3b82f6', key: 'ticket_4821', value: '"sentiment": "frustrated", "escalated": true', age: '3h' },
    { type: 'agent', color: '#7c3aed', key: 'claude_context', value: '"tokens_budget": 8192, "model": "claude-sonnet-4"', age: '5h' },
  ];
  const [active, setActive] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setActive(a => (a + 1) % memories.length), 1800);
    return () => clearInterval(iv);
  }, []);

  return (
    <div className="memory-shell">
      <div className="engine-header">
        <div className="flex items-center gap-2"><span className="dot red" /><span className="dot amber" /><span className="dot green" /></div>
        <span className="engine-title">memory_store — auto-recall · firestore</span>
        <span className="engine-badge violet ml-auto">● indexing</span>
      </div>

      {/* Type legend */}
      <div className="memory-legend">
        {[['user', '#3b82f6'], ['agent', '#7c3aed'], ['system', '#10b981']].map(([t, c]) => (
          <div key={t} className="legend-item">
            <span className="legend-dot" style={{ background: c as string }} />
            <span className="legend-label">{t}</span>
          </div>
        ))}
      </div>

      {/* Memory rows */}
      <div className="memory-rows">
        {memories.map((m, i) => (
          <div
            key={m.key}
            className="memory-row"
            style={{
              borderColor: i === active ? `${m.color}40` : 'rgba(255,255,255,0.04)',
              background: i === active ? `${m.color}08` : 'transparent',
              transform: i === active ? 'translateX(4px)' : 'none',
              transition: 'all 0.4s cubic-bezier(0.16,1,0.3,1)',
            }}
          >
            <div className="memory-type-badge" style={{ color: m.color, background: `${m.color}15`, borderColor: `${m.color}25` }}>
              {m.type}
            </div>
            <div className="memory-content">
              <span className="memory-key">{m.key}</span>
              <span className="memory-value">
                {`{ `}<span style={{ color: '#a1a1aa' }}>{m.value}</span>{` }`}
              </span>
            </div>
            <span className="memory-age">{m.age}</span>
            {i === active && <div className="memory-recall-pulse" style={{ background: m.color }} />}
          </div>
        ))}
      </div>

      {/* Recall indicator */}
      <div className="recall-bar">
        <span className="recall-icon">◈</span>
        <span>Vector embedding · cosine similarity recall · auto-inject into context</span>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────
   AI CALL GRAPHIC
   Represents ai_service.py: call_claude + cost calc
───────────────────────────────────────────────── */
function AICallGraphic() {
  const [phase, setPhase] = useState(0); // 0=idle,1=calling,2=streaming,3=done
  const [tokens, setTokens] = useState({ in: 0, out: 0 });
  const [cost, setCost] = useState(0);
  const [stream, setStream] = useState('');
  const SAMPLE = 'Based on the customer profile and previous interactions, I recommend a personalized outreach sequence. The customer has shown interest in enterprise features and responds best to email communication on weekday mornings. Suggested next step: schedule a 30-minute product demo focusing on the approval workflow capabilities.';
  const tRef = useRef(0);

  useEffect(() => {
    const CYCLE = 120;
    const iv = setInterval(() => {
      tRef.current = (tRef.current + 1) % CYCLE;
      const t = tRef.current;
      if (t === 0) { setPhase(0); setTokens({ in: 0, out: 0 }); setCost(0); setStream(''); }
      else if (t === 8) setPhase(1);
      else if (t >= 15 && t < 80) {
        setPhase(2);
        const progress = (t - 15) / 65;
        const chars = Math.floor(progress * SAMPLE.length);
        setStream(SAMPLE.slice(0, chars));
        const inT = 412;
        const outT = Math.floor(progress * 318);
        setTokens({ in: inT, out: outT });
        const c = (inT * 3.0 / 1_000_000) + (outT * 15.0 / 1_000_000);
        setCost(c);
      }
      else if (t >= 80) { setPhase(3); setTokens({ in: 412, out: 318 }); setCost((412 * 3 + 318 * 15) / 1_000_000); }
    }, 80);
    return () => clearInterval(iv);
  }, []);

  return (
    <div className="ai-shell">
      <div className="engine-header">
        <div className="flex items-center gap-2"><span className="dot red" /><span className="dot amber" /><span className="dot green" /></div>
        <span className="engine-title">ai_service.py — call_claude()</span>
        <span className={`engine-badge ml-auto ${phase === 2 ? 'cyan' : phase === 3 ? 'green' : 'dim'}`}>
          {phase === 0 ? '○ idle' : phase === 1 ? '● connecting' : phase === 2 ? '● streaming' : '✓ complete'}
        </span>
      </div>

      {/* Model selector */}
      <div className="model-row">
        <div className="model-chip active">
          <span className="model-dot" style={{ background: '#c084fc' }} />
          claude-sonnet-4-20250514
          <span className="model-badge">PRIMARY</span>
        </div>
        <div className="model-chip">
          <span className="model-dot" style={{ background: '#60a5fa' }} />
          gpt-4o
          <span className="model-badge dim">FALLBACK</span>
        </div>
      </div>

      {/* Stream output */}
      <div className="stream-box">
        <div className="stream-header">
          <span style={{ color: '#52525b' }}>response</span>
          {phase === 2 && <span className="streaming-badge">streaming…</span>}
          {phase === 3 && <span className="streaming-badge done">done</span>}
        </div>
        <div className="stream-content">
          {stream || <span style={{ color: '#3f3f46' }}>awaiting invocation…</span>}
          {phase === 2 && <span className="cursor-blink">▊</span>}
        </div>
      </div>

      {/* Token + cost meters */}
      <div className="token-row">
        <div className="token-meter">
          <span className="token-label">input tokens</span>
          <div className="token-bar-track">
            <div className="token-bar-fill" style={{ width: `${Math.min((tokens.in / 600) * 100, 100)}%`, background: '#7c3aed', transition: 'width 0.1s' }} />
          </div>
          <span className="token-val" style={{ color: '#c084fc' }}>{tokens.in.toLocaleString()}</span>
        </div>
        <div className="token-meter">
          <span className="token-label">output tokens</span>
          <div className="token-bar-track">
            <div className="token-bar-fill" style={{ width: `${Math.min((tokens.out / 400) * 100, 100)}%`, background: '#06b6d4', transition: 'width 0.1s' }} />
          </div>
          <span className="token-val" style={{ color: '#06b6d4' }}>{tokens.out.toLocaleString()}</span>
        </div>
        <div className="token-cost">
          <span className="token-label">cost</span>
          <span className="token-cost-val" style={{ color: cost > 0.005 ? '#f59e0b' : '#10b981' }}>
            ${cost.toFixed(6)}
          </span>
        </div>
      </div>

      {/* Pricing table */}
      <div className="pricing-table">
        <span className="schema-comment">-- PRICING (per 1M tokens)</span>
        {[
          { m: 'claude-sonnet-4', i: '$3.00', o: '$15.00', active: true },
          { m: 'claude-3-haiku', i: '$0.25', o: '$1.25', active: false },
          { m: 'gpt-4o', i: '$2.50', o: '$10.00', active: false },
        ].map(p => (
          <div key={p.m} className="pricing-row" style={{ opacity: p.active ? 1 : 0.4 }}>
            <span style={{ color: p.active ? '#c084fc' : '#52525b' }}>{p.m}</span>
            <span style={{ color: '#06b6d4' }}>in {p.i}</span>
            <span style={{ color: '#f59e0b' }}>out {p.o}</span>
            {p.active && <span className="active-marker">← active</span>}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────
   HITL APPROVAL GRAPHIC
   Represents Approval model + _check_approval_gate
───────────────────────────────────────────────── */
function HITLGraphic() {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => setPhase(p => (p + 1) % 5), 2200);
    return () => clearInterval(iv);
  }, []);

  const steps = [
    { label: 'Agent hits requiresApproval=true gate', icon: '◉', color: '#f59e0b' },
    { label: 'State serialized → node_results → DB', icon: '⬛', color: '#7c3aed' },
    { label: 'Notification → Slack + Email dispatched', icon: '◎', color: '#06b6d4' },
    { label: 'Human reviews context + approves', icon: '◈', color: '#10b981' },
    { label: 'Resume from next node · idempotent', icon: '▶', color: '#22d3ee' },
  ];

  return (
    <div className="hitl-shell">
      <div className="engine-header">
        <div className="flex items-center gap-2"><span className="dot red" /><span className="dot amber" /><span className="dot green" /></div>
        <span className="engine-title">_check_approval_gate() — state machine</span>
        <span className="engine-badge amber ml-auto">● gate active</span>
      </div>

      <div className="hitl-steps">
        {steps.map((s, i) => (
          <div
            key={s.label}
            className="hitl-step"
            style={{
              opacity: i <= phase ? 1 : 0.25,
              transform: i === phase ? 'translateX(6px)' : 'none',
              transition: 'all 0.5s cubic-bezier(0.16,1,0.3,1)',
            }}
          >
            <div
              className="hitl-icon"
              style={{
                color: i <= phase ? s.color : '#3f3f46',
                background: i === phase ? `${s.color}18` : 'transparent',
                borderColor: i <= phase ? `${s.color}40` : '#27272a',
                boxShadow: i === phase ? `0 0 16px ${s.color}30` : 'none',
                transition: 'all 0.5s cubic-bezier(0.16,1,0.3,1)',
              }}
            >
              {s.icon}
            </div>
            <div>
              <div className="hitl-label" style={{ color: i <= phase ? (i === phase ? '#fff' : '#a1a1aa') : '#3f3f46' }}>
                {s.label}
              </div>
              {i < steps.length - 1 && (
                <div className="hitl-connector" style={{ background: i < phase ? `${s.color}50` : '#1c1c1e' }} />
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Idempotency note */}
      <div className="idempotency-note">
        <span className="schema-comment">-- concurrent approve safety</span>
        <span style={{ color: '#a1a1aa' }}>
          <span style={{ color: '#7c3aed' }}>if</span> approval.status == <span style={{ color: '#10b981' }}>"approved"</span>: <span style={{ color: '#f59e0b' }}>return</span>  <span style={{ color: '#52525b' }}># idempotent</span>
        </span>
        <span style={{ color: '#a1a1aa' }}>
          <span style={{ color: '#7c3aed' }}>run</span>.status = <span style={{ color: '#10b981' }}>"running"</span>; <span style={{ color: '#06b6d4' }}>execute_workflow</span>(run_id)
        </span>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────────
   SCROLL PROGRESS BAR
───────────────────────────────────────────────── */
function ProgressBar({ progress }: { progress: number }) {
  return (
    <div style={{
      position: 'fixed', top: 0, left: 0, right: 0, height: 2, zIndex: 9998,
      background: 'rgba(255,255,255,0.04)',
    }}>
      <div style={{
        height: '100%', width: `${progress * 100}%`,
        background: 'linear-gradient(90deg, #7c3aed, #06b6d4)',
        boxShadow: '0 0 8px #7c3aed',
        transition: 'width 0.1s linear',
      }} />
    </div>
  );
}

/* ─────────────────────────────────────────────────
   MAIN PAGE
───────────────────────────────────────────────── */
export default function LandingPage() {
  const { guestLogin, loading, error } = useAuthStore();
  const { progress, scrollY } = useScrollProgress();

  const heroParallax = Math.min(scrollY * 0.22, 160);
  const heroOpacity = Math.max(1 - scrollY / 650, 0);

  const featureCards = useMouseCards();

  return (
    <div className="lp">
      {/* ── Global styles ── */}
      <style>{CSS}</style>

      {/* Progress bar */}
      <ProgressBar progress={progress} />

      {/* Grain */}
      <div className="grain" />

      <LandingNav />

      {/* ══════════════════════════════════════
          HERO — one screen, full bleed
      ══════════════════════════════════════ */}
      <section className="hero-section">
        <div className="aurora" />
        <div className="glow-blob" style={{ width: 800, height: 800, top: -200, left: '5%', background: 'radial-gradient(circle, rgba(124,58,237,0.25), transparent)' }} />
        <div className="glow-blob" style={{ width: 600, height: 600, top: 0, right: '0%', background: 'radial-gradient(circle, rgba(6,182,212,0.12), transparent)' }} />
        <div className="glow-blob" style={{ width: 500, height: 500, bottom: -100, left: '45%', background: 'radial-gradient(circle, rgba(168,85,247,0.1), transparent)' }} />

        <div
          className="hero-content"
          style={{ transform: `translateY(${heroParallax}px)`, opacity: heroOpacity }}
        >
          <div className="eyebrow">
            <Sparkles size={10} style={{ color: '#c084fc' }} />
            Visual workflows &nbsp;·&nbsp; Human approval gates &nbsp;·&nbsp; Real-time cost control
          </div>

          <h1 className="hero-h1">
            <span className="hero-h1-line1">The AI agent platform</span>
            <span className="hero-h1-line2">you actually control.</span>
          </h1>

          <p className="hero-sub">
            Build, run, and govern AI workflows with a visual canvas, human-in-the-loop gates,
            per-run budget enforcement, persistent memory, and a company knowledge base.
            One platform. $29/month.
          </p>

          {error && <div className="error-pill">{error}</div>}

          <div className="hero-ctas">
            <Link to="/login" className="cta-primary">
              Start building free <ArrowRight size={15} className="cta-arrow" />
            </Link>
            <button onClick={() => guestLogin()} disabled={loading} className="cta-secondary">
              <Play size={13} fill="currentColor" style={{ color: '#c084fc' }} />
              {loading ? 'Loading…' : 'Try live demo'}
            </button>
          </div>

          <p className="hero-fine">No credit card · Free tier · Deploy in &lt;10 min</p>
        </div>

        <div className="scroll-cue">
          <ChevronDown size={18} />
        </div>
      </section>

      {/* ══════════════════════════════════════
          SECTION 1 — EXECUTION ENGINE
          Represents: engine.py execute_workflow()
      ══════════════════════════════════════ */}
      <section className="feature-section">
        <div className="section-glow" style={{ background: 'radial-gradient(ellipse 70% 50% at 30% 50%, rgba(6,182,212,0.07), transparent)' }} />
        <div className="feature-layout">
          <R className="feature-copy" delay={0}>
            <p className="section-label" style={{ color: '#06b6d4' }}>01 / Workflow Engine</p>
            <h2 className="section-h2">
              Topological execution,
              <br /><em className="section-em">state-serialized at every gate.</em>
            </h2>
            <p className="section-body">
              The engine walks your nodes in dependency order. At every human gate,
              the <span className="code-inline">node_results</span> dict is fully written to the database —
              every variable, every token count, every output. The process exits.
              On approval, state is reconstructed and execution resumes from the exact next node.
              Idempotent. Concurrent-safe.
            </p>
            <div className="feature-tags">
              {['topological_sort()', '_check_approval_gate()', 'serialize → DB', 'resume exact node'].map(t => (
                <span key={t} className="ftag">{t}</span>
              ))}
            </div>
          </R>
          <R className="feature-graphic" delay={120}>
            <ExecutionEngine />
          </R>
        </div>
      </section>

      <div className="divider" />

      {/* ══════════════════════════════════════
          SECTION 2 — AI SERVICE
          Represents: ai_service.py call_claude()
      ══════════════════════════════════════ */}
      <section className="feature-section reverse">
        <div className="section-glow" style={{ background: 'radial-gradient(ellipse 70% 50% at 70% 50%, rgba(124,58,237,0.07), transparent)' }} />
        <div className="feature-layout reverse">
          <R className="feature-copy" delay={0}>
            <p className="section-label" style={{ color: '#c084fc' }}>02 / AI Service</p>
            <h2 className="section-h2">
              Claude Sonnet primary,
              <br /><em className="section-em">GPT-4o fallback. BYOK.</em>
            </h2>
            <p className="section-body">
              Each AI node calls <span className="code-inline">call_claude()</span> with your system prompt and
              accumulated context. Token counts are tracked per node, costs are calculated
              against the pricing table, and the total is accumulated on the run.
              Bring your own API key — we use it instead of the platform key.
            </p>
            <div className="feature-tags">
              {['call_claude()', 'calculate_cost()', 'estimate_node_cost()', 'BYOK support'].map(t => (
                <span key={t} className="ftag ftag-violet">{t}</span>
              ))}
            </div>
          </R>
          <R className="feature-graphic" delay={120}>
            <AICallGraphic />
          </R>
        </div>
      </section>

      <div className="divider" />

      {/* ══════════════════════════════════════
          SECTION 3 — BUDGET
          Represents: BudgetConfig model
      ══════════════════════════════════════ */}
      <section className="feature-section">
        <div className="section-glow" style={{ background: 'radial-gradient(ellipse 70% 50% at 30% 50%, rgba(16,185,129,0.06), transparent)' }} />
        <div className="feature-layout">
          <R className="feature-copy" delay={0}>
            <p className="section-label" style={{ color: '#10b981' }}>03 / Cost Control</p>
            <h2 className="section-h2">
              Per-run, daily, monthly.
              <br /><em className="section-em">Auto-gate before it blows.</em>
            </h2>
            <p className="section-body">
              The <span className="code-inline">BudgetConfig</span> model stores three independent thresholds.
              The engine checks all three before and after every AI call.
              Hit a limit and the run auto-pauses — same serialization path as HITL.
              You approve the overage or reject it. Every dollar tracked.
            </p>
            <div className="feature-tags">
              {['budget_limit_per_run', 'daily_budget', 'monthly_budget', 'auto-pause gate'].map(t => (
                <span key={t} className="ftag ftag-green">{t}</span>
              ))}
            </div>
          </R>
          <R className="feature-graphic" delay={120}>
            <BudgetMonitor />
          </R>
        </div>
      </section>

      <div className="divider" />

      {/* ══════════════════════════════════════
          SECTION 4 — HITL
          Represents: _check_approval_gate()
      ══════════════════════════════════════ */}
      <section className="feature-section reverse">
        <div className="section-glow" style={{ background: 'radial-gradient(ellipse 70% 50% at 70% 50%, rgba(245,158,11,0.06), transparent)' }} />
        <div className="feature-layout reverse">
          <R className="feature-copy" delay={0}>
            <p className="section-label" style={{ color: '#f59e0b' }}>04 / Human-in-the-Loop</p>
            <h2 className="section-h2">
              Agent pauses.
              <br /><em className="section-em">You decide. It resumes.</em>
            </h2>
            <p className="section-body">
              Toggle <span className="code-inline">requiresApproval</span> on any node in the canvas.
              The engine hits the gate, creates an <span className="code-inline">Approval</span> record,
              notifies via Slack and email with the full run context, and sets
              <span className="code-inline"> run.status = "waiting_approval"</span>.
              On your approval, execution continues — once, no matter how many people click.
            </p>
            <div className="feature-tags">
              {['requiresApproval flag', 'Approval model', 'notify()', 'idempotent resume'].map(t => (
                <span key={t} className="ftag ftag-amber">{t}</span>
              ))}
            </div>
          </R>
          <R className="feature-graphic" delay={120}>
            <HITLGraphic />
          </R>
        </div>
      </section>

      <div className="divider" />

      {/* ══════════════════════════════════════
          SECTION 5 — MEMORY
          Represents: Memory model, auto-recall
      ══════════════════════════════════════ */}
      <section className="feature-section">
        <div className="section-glow" style={{ background: 'radial-gradient(ellipse 70% 50% at 30% 50%, rgba(59,130,246,0.06), transparent)' }} />
        <div className="feature-layout">
          <R className="feature-copy" delay={0}>
            <p className="section-label" style={{ color: '#60a5fa' }}>05 / Agent Memory</p>
            <h2 className="section-h2">
              Three memory types.
              <br /><em className="section-em">Auto-recalled into context.</em>
            </h2>
            <p className="section-body">
              The <span className="code-inline">Memory</span> model stores <span className="code-inline">user</span>,
              <span className="code-inline"> agent</span>, and <span className="code-inline">system</span> memories
              as key-value pairs with vector embeddings in Firestore.
              Before each AI call, relevant memories are retrieved by cosine similarity
              and injected into the system prompt automatically.
            </p>
            <div className="feature-tags">
              {['type: user/agent/system', 'vector embedding', 'cosine recall', 'auto-inject context'].map(t => (
                <span key={t} className="ftag ftag-blue">{t}</span>
              ))}
            </div>
          </R>
          <R className="feature-graphic" delay={120}>
            <MemoryStore />
          </R>
        </div>
      </section>

      <div className="divider" />

      {/* ══════════════════════════════════════
          STATS BAND
      ══════════════════════════════════════ */}
      <section className="stats-section">
        <div className="stats-grid">
          {[
            { v: '$0.06', l: 'avg cost per run', c: '#06b6d4' },
            { v: '~80%', l: 'auto-handled by agents', c: '#7c3aed' },
            { v: '100%', l: 'sensitive actions reviewed', c: '#f59e0b' },
            { v: '<10 min', l: 'time to first workflow', c: '#10b981' },
          ].map((s, i) => (
            <R key={s.l} delay={i * 80}>
              <div className="stat-cell">
                <span className="stat-val" style={{ color: s.c }}>{s.v}</span>
                <span className="stat-label">{s.l}</span>
              </div>
            </R>
          ))}
        </div>
      </section>

      <div className="divider" />

      {/* ══════════════════════════════════════
          COMPARISON TABLE
      ══════════════════════════════════════ */}
      <section className="comp-section">
        <R className="comp-header">
          <p className="section-label" style={{ color: '#7c3aed', textAlign: 'center' }}>Competition</p>
          <h2 className="section-h2" style={{ textAlign: 'center' }}>
            Every competitor is missing pieces.
            <br /><em className="section-em">We built the complete stack.</em>
          </h2>
        </R>
        <R delay={160}>
          <div className="table-wrap">
            <table className="comp-table">
              <thead>
                <tr>
                  {['Platform', 'Builder', 'HITL', 'Cost', 'Memory', 'Brain', 'Price'].map(h => (
                    <th key={h}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  { name: 'Zapier', b: true, h: false, c: false, m: false, br: false, p: '$29.99+ per-task' },
                  { name: 'n8n', b: true, h: 'partial', c: false, m: false, br: false, p: '$60+' },
                  { name: 'Relay.app', b: true, h: true, c: false, m: false, br: false, p: '$138' },
                  { name: 'Make.com', b: true, h: false, c: false, m: false, br: false, p: '$9+ credits' },
                ].map(r => (
                  <tr key={r.name}>
                    <td className="table-name">{r.name}</td>
                    {[r.b, r.h, r.c, r.m, r.br].map((v, i) => (
                      <td key={i} className="table-check">
                        {v === true ? <Check size={14} className="check-yes" /> :
                         v === false ? <X size={14} className="check-no" /> :
                         <span className="check-partial">~</span>}
                      </td>
                    ))}
                    <td className="table-price">{r.p}</td>
                  </tr>
                ))}
                <tr className="table-us">
                  <td className="table-name" style={{ color: '#fff', fontWeight: 700 }}>
                    Stryda <span className="you-badge">YOU</span>
                  </td>
                  {[1,2,3,4,5].map(i => (
                    <td key={i} className="table-check"><Check size={14} className="check-us" /></td>
                  ))}
                  <td className="table-price" style={{ color: '#fff', fontWeight: 700 }}>$29 flat</td>
                </tr>
              </tbody>
            </table>
          </div>
        </R>
      </section>

      <div className="divider" />

      {/* ══════════════════════════════════════
          FINAL CTA
      ══════════════════════════════════════ */}
      <section className="cta-section">
        <div className="aurora" style={{ opacity: 0.7 }} />
        <div className="glow-blob" style={{ width: 900, height: 900, bottom: -300, left: '15%', background: 'radial-gradient(circle, rgba(124,58,237,0.2), transparent)' }} />
        <div className="glow-blob" style={{ width: 600, height: 600, bottom: -200, right: '10%', background: 'radial-gradient(circle, rgba(6,182,212,0.1), transparent)' }} />
        <R className="cta-content">
          <div className="eyebrow">
            <Sparkles size={10} style={{ color: '#c084fc' }} /> Join early access
          </div>
          <h2 className="cta-h2">
            Stop losing money on
            <br /><em className="section-em">uncontrolled AI agents.</em>
          </h2>
          <p className="cta-sub">
            The complete platform — visual builder, HITL gates, budget enforcement,
            agent memory, company brain. $29/month flat.
          </p>
          <div className="hero-ctas">
            <Link to="/login" className="cta-primary">
              Start building free <ArrowRight size={15} className="cta-arrow" />
            </Link>
            <Link to="/pricing" className="cta-ghost">View pricing</Link>
          </div>
        </R>
      </section>

      <Footer />
    </div>
  );
}

/* ─────────────────────────────────────────────────
   MOUSE-TRACK CARDS HOOK (unused in simplified version)
───────────────────────────────────────────────── */
function useMouseCards() {
  const onMove = useCallback((e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty('--mx', `${e.clientX - rect.left}px`);
    e.currentTarget.style.setProperty('--my', `${e.clientY - rect.top}px`);
  }, []);
  return onMove;
}

/* ─────────────────────────────────────────────────
   ALL CSS — single source of truth
───────────────────────────────────────────────── */
const CSS = `
/* ── Reset / Root ── */
.lp { background: #060609; color: #e4e4e7; font-family: 'Inter', system-ui, sans-serif; overflow-x: hidden; }
.lp ::selection { background: rgba(124,58,237,0.4); color: #fff; }

/* ── Grain ── */
.grain {
  position: fixed; inset: 0; pointer-events: none; z-index: 9997; opacity: 0.032;
  background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
}

/* ── Aurora ── */
.aurora {
  position: absolute; inset: 0; pointer-events: none;
  background:
    radial-gradient(ellipse 90% 70% at 15% 40%, rgba(124,58,237,0.2) 0%, transparent 60%),
    radial-gradient(ellipse 60% 60% at 85% 20%, rgba(6,182,212,0.13) 0%, transparent 60%),
    radial-gradient(ellipse 50% 40% at 50% 85%, rgba(168,85,247,0.09) 0%, transparent 60%);
  animation: auroraShift 14s ease-in-out infinite alternate;
}
@keyframes auroraShift {
  0%   { filter: hue-rotate(0deg) brightness(1); }
  50%  { filter: hue-rotate(18deg) brightness(1.08); }
  100% { filter: hue-rotate(-12deg) brightness(0.94); }
}

/* ── Blobs ── */
.glow-blob { position: absolute; border-radius: 50%; filter: blur(90px); pointer-events: none; }

/* ── Divider ── */
.divider { height: 1px; background: linear-gradient(90deg, transparent, rgba(124,58,237,0.2), rgba(6,182,212,0.12), transparent); margin: 0 auto; max-width: 1000px; }

/* ── Hero ── */
.hero-section {
  position: relative; min-height: 100vh;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: 6rem 1.5rem 4rem; overflow: hidden;
}
.hero-content { position: relative; z-index: 10; text-align: center; max-width: 860px; width: 100%; }
.eyebrow {
  display: inline-flex; align-items: center; gap: 7px;
  border: 1px solid rgba(255,255,255,0.08); background: rgba(255,255,255,0.03);
  border-radius: 9999px; padding: 6px 18px;
  font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: rgba(228,228,231,0.45);
  margin-bottom: 2.5rem;
}
.hero-h1 { display: flex; flex-direction: column; gap: 0.1em; margin-bottom: 2rem; }
.hero-h1-line1 {
  font-size: clamp(2.6rem, 6.5vw, 6rem); font-weight: 700;
  line-height: 1.04; letter-spacing: -0.03em; color: #fff;
}
.hero-h1-line2 {
  font-size: clamp(2.8rem, 7vw, 6.5rem); font-weight: 700;
  line-height: 1.04; letter-spacing: -0.03em; font-family: Georgia, serif; font-style: italic;
  background: linear-gradient(135deg, #c084fc, #818cf8, #67e8f9);
  -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text;
}
.hero-sub {
  font-size: 1.1rem; color: #71717a; line-height: 1.7; max-width: 640px; margin: 0 auto 2.5rem;
  font-weight: 300;
}
.error-pill { background: rgba(239,68,68,0.1); border: 1px solid rgba(239,68,68,0.2); color: #f87171; padding: 10px 16px; border-radius: 12px; font-size: 13px; margin-bottom: 1.5rem; }
.hero-ctas { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 14px; margin-bottom: 1.5rem; }
.cta-primary {
  display: inline-flex; align-items: center; gap: 8px;
  background: #fff; color: #000; font-weight: 600; font-size: 15px;
  padding: 14px 32px; border-radius: 9999px; text-decoration: none;
  transition: all 0.3s cubic-bezier(0.16,1,0.3,1);
}
.cta-primary:hover { background: #f4f4f5; box-shadow: 0 0 60px rgba(124,58,237,0.3); }
.cta-primary:hover .cta-arrow { transform: translateX(4px); }
.cta-arrow { transition: transform 0.3s; }
.cta-secondary {
  display: inline-flex; align-items: center; gap: 8px;
  color: #d4d4d8; font-weight: 500; font-size: 15px;
  padding: 14px 28px; border-radius: 9999px; cursor: pointer; background: none;
  border: 1px solid rgba(255,255,255,0.11);
  transition: all 0.3s cubic-bezier(0.16,1,0.3,1);
}
.cta-secondary:hover { border-color: rgba(255,255,255,0.22); background: rgba(255,255,255,0.04); }
.cta-secondary:disabled { opacity: 0.5; cursor: not-allowed; }
.cta-ghost {
  display: inline-flex; align-items: center; gap: 8px;
  color: #71717a; font-weight: 500; font-size: 15px;
  padding: 14px 28px; border-radius: 9999px; text-decoration: none;
  border: 1px solid rgba(255,255,255,0.08);
  transition: all 0.3s;
}
.cta-ghost:hover { color: #fff; border-color: rgba(255,255,255,0.18); }
.hero-fine { font-size: 11px; color: #3f3f46; letter-spacing: 0.12em; text-transform: uppercase; }
.scroll-cue {
  position: absolute; bottom: 2.5rem; left: 50%; transform: translateX(-50%);
  color: #3f3f46;
  animation: scrollBounce 2.5s ease-in-out infinite;
}
@keyframes scrollBounce {
  0%, 100% { transform: translateX(-50%) translateY(0); opacity: 0.4; }
  50%       { transform: translateX(-50%) translateY(8px); opacity: 0.9; }
}

/* ── Feature sections ── */
.feature-section {
  position: relative; padding: 8rem 1.5rem;
  overflow: hidden;
}
.section-glow { position: absolute; inset: 0; pointer-events: none; }
.feature-layout {
  max-width: 1160px; margin: 0 auto;
  display: grid; grid-template-columns: 1fr 1fr; gap: 5rem; align-items: center;
}
.feature-layout.reverse { direction: rtl; }
.feature-layout.reverse > * { direction: ltr; }
@media (max-width: 900px) {
  .feature-layout, .feature-layout.reverse { grid-template-columns: 1fr; gap: 2.5rem; direction: ltr; }
  .feature-layout.reverse > * { direction: ltr; }
}
.feature-copy {}
.feature-graphic { min-width: 0; }

.section-label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.2em; font-weight: 600; margin-bottom: 1rem; display: block; }
.section-h2 {
  font-size: clamp(1.8rem, 3.5vw, 3rem); font-weight: 700;
  line-height: 1.12; letter-spacing: -0.025em; color: #fff; margin-bottom: 1.25rem;
}
.section-em {
  font-family: Georgia, serif; font-style: italic;
  background: linear-gradient(135deg, #c084fc, #818cf8);
  -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text;
}
.section-body { color: #71717a; line-height: 1.75; font-weight: 300; font-size: 0.95rem; margin-bottom: 1.5rem; }
.code-inline {
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: 0.82em; color: #c084fc;
  background: rgba(192,132,252,0.1); border: 1px solid rgba(192,132,252,0.18);
  padding: 1px 5px; border-radius: 4px;
}
.feature-tags { display: flex; flex-wrap: wrap; gap: 8px; }
.ftag {
  font-size: 11px; font-family: monospace;
  background: rgba(6,182,212,0.08); border: 1px solid rgba(6,182,212,0.2); color: #06b6d4;
  padding: 4px 10px; border-radius: 6px;
}
.ftag-violet { background: rgba(124,58,237,0.08); border-color: rgba(124,58,237,0.2); color: #c084fc; }
.ftag-green  { background: rgba(16,185,129,0.08); border-color: rgba(16,185,129,0.2); color: #10b981; }
.ftag-amber  { background: rgba(245,158,11,0.08); border-color: rgba(245,158,11,0.2); color: #f59e0b; }
.ftag-blue   { background: rgba(59,130,246,0.08); border-color: rgba(59,130,246,0.2); color: #60a5fa; }

/* ── Shared engine shell ── */
.engine-shell, .budget-shell, .memory-shell, .ai-shell, .hitl-shell {
  background: #0a0a0f; border: 1px solid rgba(255,255,255,0.07);
  border-radius: 16px; overflow: hidden;
  font-family: 'JetBrains Mono', 'Fira Code', monospace;
  font-size: 12px;
}
.engine-header {
  display: flex; align-items: center; gap: 8px;
  padding: 10px 14px; border-bottom: 1px solid rgba(255,255,255,0.05);
  background: rgba(255,255,255,0.015);
}
.engine-title { font-size: 11px; color: #52525b; flex: 1; margin-left: 4px; }
.engine-badge {
  font-size: 10px; padding: 2px 8px; border-radius: 999px;
  border: 1px solid; font-weight: 500;
}
.engine-badge.cyan   { color: #06b6d4; border-color: rgba(6,182,212,0.3); background: rgba(6,182,212,0.1); }
.engine-badge.green  { color: #10b981; border-color: rgba(16,185,129,0.3); background: rgba(16,185,129,0.1); }
.engine-badge.amber  { color: #f59e0b; border-color: rgba(245,158,11,0.3); background: rgba(245,158,11,0.1); }
.engine-badge.violet { color: #c084fc; border-color: rgba(192,132,252,0.3); background: rgba(192,132,252,0.1); }
.engine-badge.dim    { color: #52525b; border-color: rgba(82,82,91,0.3); background: transparent; }
.dot { display: block; width: 11px; height: 11px; border-radius: 50%; }
.dot.red   { background: #ef4444; opacity: 0.7; }
.dot.amber { background: #f59e0b; opacity: 0.7; }
.dot.green { background: #22c55e; opacity: 0.7; }

/* ── Pipeline ── */
.pipeline {
  display: flex; align-items: center; padding: 20px 16px; gap: 0;
  overflow-x: auto;
}
.pipeline-item { display: flex; align-items: center; }
.pipeline-node {
  display: flex; align-items: center; gap: 8px;
  padding: 10px 14px; border-radius: 10px; border: 1px solid;
  min-width: 130px; position: relative; cursor: default;
}
.node-icon { font-size: 16px; line-height: 1; }
.node-label { font-size: 11px; color: #a1a1aa; white-space: nowrap; }
.node-type  { font-size: 9px; letter-spacing: 0.1em; margin-top: 1px; }
.node-status-pill {
  position: absolute; top: -8px; right: -8px;
  font-size: 9px; padding: 2px 6px; border-radius: 999px; border: 1px solid;
  display: flex; align-items: center; gap: 3px; font-weight: 600;
}
.pulse-dot { width: 5px; height: 5px; border-radius: 50%; animation: pulseDot 1s ease-in-out infinite; }
@keyframes pulseDot { 0%,100%{opacity:0.5;transform:scale(0.8)} 50%{opacity:1;transform:scale(1.2)} }
.pipeline-arrow { display: flex; align-items: center; flex-shrink: 0; padding: 0 2px; }
.arrow-line { width: 28px; height: 1px; }

/* ── Log terminal ── */
.log-terminal { border-top: 1px solid rgba(255,255,255,0.04); }
.log-bar {
  display: flex; align-items: center; gap: 6px; padding: 7px 14px;
  border-bottom: 1px solid rgba(255,255,255,0.03); background: rgba(255,255,255,0.01);
}
.log-dot { width: 6px; height: 6px; border-radius: 50%; background: #10b981; animation: pulseDot 1.5s ease-in-out infinite; }
.log-title { font-size: 10px; color: #3f3f46; }
.log-cost { font-size: 10px; color: #52525b; margin-left: auto; }
.log-body { padding: 10px 14px; min-height: 140px; max-height: 160px; overflow: hidden; }
.log-line { font-size: 10.5px; line-height: 1.6; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.log-prompt { color: #3f3f46; margin-right: 6px; }
.log-cursor { display: flex; align-items: center; gap: 6px; margin-top: 2px; }
.cursor-blink { color: #7c3aed; animation: blink 1s step-end infinite; }
@keyframes blink { 0%,100%{opacity:1} 50%{opacity:0} }

/* ── Budget monitor ── */
.sparkline-wrap { padding: 12px 16px 6px; border-bottom: 1px solid rgba(255,255,255,0.03); }
.sparkline-label { font-size: 9px; color: #3f3f46; letter-spacing: 0.1em; text-transform: uppercase; margin-bottom: 4px; }
.budget-bars { padding: 14px 16px; display: flex; flex-direction: column; gap: 14px; }
.budget-row { display: flex; flex-direction: column; gap: 5px; }
.budget-meta { display: flex; justify-content: space-between; align-items: center; }
.budget-name { font-size: 10px; color: #71717a; }
.budget-limit { font-size: 9px; }
.budget-track { position: relative; height: 6px; background: rgba(255,255,255,0.04); border-radius: 999px; overflow: visible; }
.budget-fill { height: 100%; border-radius: 999px; }
.budget-threshold { position: absolute; top: -3px; width: 1px; height: 12px; border-left: 1px dashed; }
.budget-pct { font-size: 10px; text-align: right; }
.schema-snippet {
  border-top: 1px solid rgba(255,255,255,0.03); padding: 10px 16px;
  display: flex; flex-direction: column; gap: 3px; font-size: 10.5px;
}
.schema-comment { color: #3f3f46; }
.schema-kw { color: #c084fc; }
.schema-type { color: #06b6d4; }
.schema-default { color: #52525b; }

/* ── Memory ── */
.memory-legend { display: flex; gap: 12px; padding: 10px 16px; border-bottom: 1px solid rgba(255,255,255,0.03); }
.legend-item { display: flex; align-items: center; gap: 5px; }
.legend-dot { width: 6px; height: 6px; border-radius: 50%; display: block; }
.legend-label { font-size: 10px; color: #52525b; }
.memory-rows { padding: 10px 12px; display: flex; flex-direction: column; gap: 6px; }
.memory-row {
  display: flex; align-items: flex-start; gap: 8px; padding: 8px 10px;
  border-radius: 8px; border: 1px solid; position: relative; overflow: hidden;
}
.memory-type-badge {
  font-size: 9px; padding: 2px 7px; border-radius: 4px; border: 1px solid;
  font-weight: 600; letter-spacing: 0.05em; white-space: nowrap; flex-shrink: 0;
}
.memory-content { flex: 1; min-width: 0; }
.memory-key { display: block; font-size: 10px; color: #a1a1aa; margin-bottom: 2px; }
.memory-value { display: block; font-size: 10px; color: #52525b; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.memory-age { font-size: 9px; color: #3f3f46; flex-shrink: 0; }
.memory-recall-pulse {
  position: absolute; right: 0; top: 0; bottom: 0; width: 2px;
  animation: recallPulse 0.8s ease-in-out;
}
@keyframes recallPulse { 0%{opacity:0} 50%{opacity:1} 100%{opacity:0} }
.recall-bar {
  border-top: 1px solid rgba(255,255,255,0.03); padding: 8px 14px;
  display: flex; align-items: center; gap: 7px; font-size: 9px; color: #3f3f46;
}
.recall-icon { color: #7c3aed; font-size: 11px; }

/* ── AI call graphic ── */
.model-row { display: flex; gap: 8px; padding: 10px 14px; border-bottom: 1px solid rgba(255,255,255,0.03); }
.model-chip {
  display: flex; align-items: center; gap: 6px; font-size: 10px; color: #52525b;
  padding: 5px 10px; border-radius: 6px; border: 1px solid rgba(255,255,255,0.05);
}
.model-chip.active { color: #a1a1aa; border-color: rgba(192,132,252,0.2); background: rgba(192,132,252,0.05); }
.model-dot { width: 5px; height: 5px; border-radius: 50%; display: block; flex-shrink: 0; }
.model-badge { font-size: 8px; padding: 1px 5px; border-radius: 3px; background: rgba(192,132,252,0.15); color: #c084fc; margin-left: 2px; }
.model-badge.dim { background: rgba(82,82,91,0.15); color: #52525b; }
.stream-box { margin: 12px; border: 1px solid rgba(255,255,255,0.05); border-radius: 8px; overflow: hidden; }
.stream-header { display: flex; align-items: center; justify-content: space-between; padding: 7px 10px; background: rgba(255,255,255,0.02); font-size: 10px; border-bottom: 1px solid rgba(255,255,255,0.04); }
.streaming-badge { font-size: 9px; color: #06b6d4; background: rgba(6,182,212,0.1); padding: 2px 7px; border-radius: 4px; animation: streamPulse 1s ease-in-out infinite; }
.streaming-badge.done { color: #10b981; background: rgba(16,185,129,0.1); animation: none; }
@keyframes streamPulse { 0%,100%{opacity:0.6} 50%{opacity:1} }
.stream-content { padding: 10px; font-size: 10.5px; color: #a1a1aa; line-height: 1.6; min-height: 70px; }
.token-row { display: flex; align-items: flex-end; gap: 10px; padding: 10px 14px; border-top: 1px solid rgba(255,255,255,0.03); }
.token-meter { flex: 1; }
.token-label { display: block; font-size: 9px; color: #3f3f46; margin-bottom: 4px; text-transform: uppercase; letter-spacing: 0.08em; }
.token-bar-track { height: 4px; background: rgba(255,255,255,0.05); border-radius: 999px; overflow: hidden; }
.token-bar-fill { height: 100%; border-radius: 999px; }
.token-val { display: block; font-size: 11px; margin-top: 4px; font-weight: 600; }
.token-cost { text-align: center; }
.token-cost-val { display: block; font-size: 14px; font-weight: 700; font-family: monospace; }
.pricing-table { border-top: 1px solid rgba(255,255,255,0.03); padding: 10px 14px; display: flex; flex-direction: column; gap: 3px; font-size: 10.5px; }
.pricing-row { display: flex; gap: 12px; align-items: center; }
.active-marker { font-size: 9px; color: #52525b; margin-left: auto; }

/* ── HITL ── */
.hitl-steps { padding: 16px; display: flex; flex-direction: column; gap: 0; }
.hitl-step { display: flex; align-items: flex-start; gap: 12px; }
.hitl-icon {
  width: 32px; height: 32px; flex-shrink: 0;
  display: flex; align-items: center; justify-content: center;
  border-radius: 8px; border: 1px solid; font-size: 13px;
}
.hitl-label { font-size: 10.5px; padding-top: 6px; line-height: 1.4; }
.hitl-connector { width: 1px; height: 20px; margin: 4px 0 4px 0; }
.idempotency-note { border-top: 1px solid rgba(255,255,255,0.03); padding: 10px 14px; display: flex; flex-direction: column; gap: 3px; font-size: 10.5px; }

/* ── Stats ── */
.stats-section { padding: 5rem 1.5rem; }
.stats-grid {
  max-width: 960px; margin: 0 auto;
  display: grid; grid-template-columns: repeat(4, 1fr);
  border: 1px solid rgba(255,255,255,0.05); border-radius: 20px; overflow: hidden;
}
@media (max-width: 700px) { .stats-grid { grid-template-columns: 1fr 1fr; } }
.stat-cell {
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  padding: 3rem 1rem; text-align: center;
  border-right: 1px solid rgba(255,255,255,0.05);
}
.stat-cell:last-child { border-right: none; }
.stat-val { font-size: clamp(1.8rem, 3vw, 2.8rem); font-weight: 700; letter-spacing: -0.03em; display: block; margin-bottom: 6px; }
.stat-label { font-size: 11px; color: #52525b; text-transform: uppercase; letter-spacing: 0.1em; }

/* ── Comp table ── */
.comp-section { padding: 6rem 1.5rem; }
.comp-header { max-width: 760px; margin: 0 auto 3rem; }
.table-wrap { max-width: 860px; margin: 0 auto; border: 1px solid rgba(255,255,255,0.06); border-radius: 16px; overflow: hidden; }
.comp-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.comp-table th { padding: 12px 16px; font-size: 10px; text-transform: uppercase; letter-spacing: 0.12em; color: rgba(255,255,255,0.22); font-weight: 500; text-align: center; border-bottom: 1px solid rgba(255,255,255,0.04); background: rgba(255,255,255,0.015); }
.comp-table th:first-child { text-align: left; }
.comp-table td { padding: 12px 16px; border-bottom: 1px solid rgba(255,255,255,0.03); }
.table-name { color: #71717a; font-weight: 500; text-align: left; }
.table-check { text-align: center; }
.table-price { color: #52525b; font-size: 11px; text-align: center; }
.check-yes { color: #22c55e; margin: 0 auto; display: block; }
.check-no  { color: #27272a; margin: 0 auto; display: block; }
.check-partial { color: #f59e0b; font-size: 12px; }
.check-us  { color: #4ade80; margin: 0 auto; display: block; }
.table-us { border-top: 1px solid rgba(124,58,237,0.35) !important; background: rgba(124,58,237,0.04); }
.table-us td { border-bottom: none; }
.you-badge {
  font-size: 9px; background: #7c3aed; color: #fff;
  padding: 2px 6px; border-radius: 4px; margin-left: 6px; font-weight: 700; letter-spacing: 0.06em;
}

/* ── CTA section ── */
.cta-section { position: relative; padding: 10rem 1.5rem; overflow: hidden; }
.cta-content { position: relative; z-index: 10; max-width: 700px; margin: 0 auto; text-align: center; }
.cta-h2 {
  font-size: clamp(2.2rem, 5vw, 4.5rem); font-weight: 700;
  line-height: 1.1; letter-spacing: -0.03em; color: #fff; margin-bottom: 1.25rem;
  margin-top: 1.5rem;
}
.cta-sub { color: #71717a; font-size: 1rem; line-height: 1.7; font-weight: 300; margin-bottom: 2.5rem; }
`;
