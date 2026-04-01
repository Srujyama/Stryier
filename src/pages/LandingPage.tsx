import { Link } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import {
  ArrowRight, Play, GitBranch, Shield, DollarSign,
  Database, Brain, Sparkles, ChevronDown, Check, X, Zap,
  BarChart2, Users, Lock, Globe, MessageSquare,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import LandingNav from './landing/LandingNav';
import Footer from '../components/common/Footer';

/* ─── Intersection Observer reveal ─── */
function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) { setVisible(true); obs.disconnect(); } },
      { threshold: 0.12 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  return { ref, visible };
}

function Reveal({ children, className = '', delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const { ref, visible } = useReveal();
  return (
    <div
      ref={ref}
      className={className}
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? 'translateY(0)' : 'translateY(48px)',
        transition: `opacity 0.9s cubic-bezier(0.16,1,0.3,1) ${delay}ms, transform 0.9s cubic-bezier(0.16,1,0.3,1) ${delay}ms`,
      }}
    >
      {children}
    </div>
  );
}

/* ─── Workflow canvas mockup ─── */
function WorkflowMockup() {
  const nodes = [
    { id: 'trigger', label: 'Webhook Trigger', x: 40, y: 90, color: '#06b6d4', icon: '⚡' },
    { id: 'ai', label: 'AI Agent', x: 220, y: 90, color: '#7c3aed', icon: '🧠' },
    { id: 'approval', label: 'Human Review', x: 400, y: 90, color: '#f59e0b', icon: '👁' },
    { id: 'action', label: 'Send Email', x: 580, y: 90, color: '#10b981', icon: '✉' },
  ];

  return (
    <div className="workflow-mockup relative w-full rounded-2xl overflow-hidden border border-white/[0.08] bg-[#0c0c10]" style={{ minHeight: 220 }}>
      {/* Toolbar */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-white/[0.05]" style={{ background: 'rgba(255,255,255,0.02)' }}>
        <div className="w-3 h-3 rounded-full bg-red-500/60" />
        <div className="w-3 h-3 rounded-full bg-amber-500/60" />
        <div className="w-3 h-3 rounded-full bg-emerald-500/60" />
        <span className="ml-3 text-xs text-zinc-600 font-mono">stryda — workflow editor</span>
        <div className="ml-auto flex items-center gap-3">
          <span className="text-[10px] text-emerald-400 bg-emerald-400/10 border border-emerald-400/20 px-2 py-0.5 rounded-full">● Live</span>
          <span className="text-[10px] text-zinc-600">$0.04 / run</span>
        </div>
      </div>

      {/* Canvas */}
      <div className="relative px-6 py-8 overflow-x-auto">
        <svg className="absolute inset-0 w-full h-full pointer-events-none" style={{ opacity: 0.15 }}>
          <defs>
            <pattern id="grid" width="24" height="24" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="1" r="0.8" fill="rgba(255,255,255,0.3)" />
            </pattern>
          </defs>
          <rect width="100%" height="100%" fill="url(#grid)" />
        </svg>

        <div className="relative z-10 flex items-center gap-0" style={{ minWidth: 700 }}>
          {nodes.map((node, i) => (
            <div key={node.id} className="flex items-center">
              <div
                className="node-card relative flex flex-col items-center justify-center rounded-xl px-5 py-4 text-center"
                style={{
                  background: `${node.color}10`,
                  border: `1px solid ${node.color}35`,
                  minWidth: 130,
                  boxShadow: `0 0 24px ${node.color}15`,
                }}
              >
                <span className="text-xl mb-1">{node.icon}</span>
                <span className="text-xs font-medium text-white/80">{node.label}</span>
                <div
                  className="absolute -top-1.5 -right-1.5 w-3 h-3 rounded-full border-2"
                  style={{ background: node.color, borderColor: '#0c0c10' }}
                />
              </div>
              {i < nodes.length - 1 && (
                <div className="flex items-center" style={{ width: 50 }}>
                  <div className="flex-1 border-t border-dashed border-white/20" />
                  <ArrowRight size={10} className="text-zinc-600 -ml-1" />
                </div>
              )}
            </div>
          ))}
        </div>

        {/* Floating status pill */}
        <div className="absolute bottom-4 right-4 flex items-center gap-2 bg-[#0a0a0e] border border-white/[0.06] rounded-full px-3 py-1.5 text-[11px]">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-400 animate-pulse" />
          <span className="text-zinc-400">Awaiting approval · 2 pending</span>
        </div>
      </div>
    </div>
  );
}

/* ─── Dashboard preview ─── */
function DashboardMockup() {
  const bars = [42, 67, 38, 81, 55, 73, 90, 64, 48, 77, 83, 59];
  return (
    <div className="rounded-2xl overflow-hidden border border-white/[0.07] bg-[#0c0c10]">
      <div className="flex items-center gap-2 px-4 py-3 border-b border-white/[0.05]" style={{ background: 'rgba(255,255,255,0.02)' }}>
        <div className="w-3 h-3 rounded-full bg-red-500/60" />
        <div className="w-3 h-3 rounded-full bg-amber-500/60" />
        <div className="w-3 h-3 rounded-full bg-emerald-500/60" />
        <span className="ml-3 text-xs text-zinc-600 font-mono">stryda — dashboard</span>
      </div>
      <div className="p-5">
        {/* Stats row */}
        <div className="grid grid-cols-3 gap-3 mb-5">
          {[
            { label: 'Runs today', value: '1,247', color: '#06b6d4', delta: '+12%' },
            { label: 'Avg cost', value: '$0.06', color: '#7c3aed', delta: '-8%' },
            { label: 'Approvals', value: '23', color: '#f59e0b', delta: '3 pending' },
          ].map(s => (
            <div key={s.label} className="rounded-xl p-3" style={{ background: `${s.color}08`, border: `1px solid ${s.color}20` }}>
              <p className="text-[10px] text-zinc-500 mb-1">{s.label}</p>
              <p className="text-lg font-bold text-white">{s.value}</p>
              <p className="text-[10px]" style={{ color: s.color }}>{s.delta}</p>
            </div>
          ))}
        </div>
        {/* Mini chart */}
        <div className="rounded-xl p-3 border border-white/[0.05] bg-white/[0.01]">
          <p className="text-[10px] text-zinc-600 mb-3 font-mono uppercase tracking-wider">Agent runs · last 12h</p>
          <div className="flex items-end gap-1" style={{ height: 48 }}>
            {bars.map((h, i) => (
              <div
                key={i}
                className="flex-1 rounded-sm"
                style={{
                  height: `${h}%`,
                  background: `linear-gradient(to top, #7c3aed, #06b6d4)`,
                  opacity: 0.7 + (i / bars.length) * 0.3,
                }}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ─── Marquee ticker ─── */
const TICKER_ITEMS = [
  { icon: <Zap size={12} />, text: 'Workflow deployed in 4 minutes' },
  { icon: <DollarSign size={12} />, text: '$0.04 average cost per run' },
  { icon: <Shield size={12} />, text: 'Human approval gate triggered' },
  { icon: <Brain size={12} />, text: 'Agent memory updated' },
  { icon: <BarChart2 size={12} />, text: '1,247 runs completed today' },
  { icon: <Check size={12} />, text: 'Budget threshold: 23% used' },
  { icon: <Users size={12} />, text: 'Team review: approved' },
  { icon: <Globe size={12} />, text: 'Webhook received · processing' },
];

function Marquee() {
  const items = [...TICKER_ITEMS, ...TICKER_ITEMS];
  return (
    <div className="overflow-hidden relative" style={{ mask: 'linear-gradient(90deg, transparent, black 8%, black 92%, transparent)' }}>
      <div className="flex gap-6 marquee-track" style={{ width: 'max-content' }}>
        {items.map((item, i) => (
          <div key={i} className="flex items-center gap-2 text-[11px] text-zinc-500 whitespace-nowrap px-4 py-2 rounded-full border border-white/[0.05] bg-white/[0.02]">
            <span className="text-zinc-600">{item.icon}</span>
            {item.text}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Main ─── */
export default function LandingPage() {
  const { guestLogin, loading, error } = useAuthStore();
  const [scrollY, setScrollY] = useState(0);

  useEffect(() => {
    const handler = () => setScrollY(window.scrollY);
    window.addEventListener('scroll', handler, { passive: true });
    return () => window.removeEventListener('scroll', handler);
  }, []);

  const heroParallax = Math.min(scrollY * 0.25, 180);
  const heroOpacity = Math.max(1 - scrollY / 700, 0);

  return (
    <div className="landing-root">
      <style>{`
        /* ── Base ── */
        .landing-root {
          background: #060609;
          color: #e4e4e7;
          font-family: 'Inter', system-ui, -apple-system, sans-serif;
          overflow-x: hidden;
        }
        .landing-root ::selection { background: rgba(124,58,237,0.4); color: white; }

        /* ── Grain ── */
        .grain {
          position: fixed; inset: 0; pointer-events: none; z-index: 9999;
          opacity: 0.035;
          background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
        }

        /* ── Aurora hero background ── */
        .aurora-bg {
          position: absolute; inset: 0; pointer-events: none;
          background:
            radial-gradient(ellipse 90% 60% at 20% 40%, rgba(124,58,237,0.18) 0%, transparent 60%),
            radial-gradient(ellipse 70% 50% at 80% 20%, rgba(6,182,212,0.12) 0%, transparent 60%),
            radial-gradient(ellipse 60% 40% at 50% 80%, rgba(168,85,247,0.08) 0%, transparent 60%);
          animation: auroraShift 12s ease-in-out infinite alternate;
        }
        @keyframes auroraShift {
          0%   { filter: hue-rotate(0deg) brightness(1); }
          50%  { filter: hue-rotate(15deg) brightness(1.1); }
          100% { filter: hue-rotate(-10deg) brightness(0.95); }
        }

        /* ── Glow blobs ── */
        .glow-blob {
          position: absolute; border-radius: 50%;
          filter: blur(100px); pointer-events: none;
        }

        /* ── Dividers ── */
        .divider { height: 1px; background: linear-gradient(90deg, transparent, rgba(124,58,237,0.25), rgba(6,182,212,0.15), transparent); }

        /* ── Feature card ── */
        .feature-card {
          position: relative; overflow: hidden;
          transition: transform 0.4s cubic-bezier(0.16,1,0.3,1), border-color 0.4s, box-shadow 0.4s;
        }
        .feature-card:hover {
          transform: translateY(-6px);
          border-color: rgba(124,58,237,0.25) !important;
          box-shadow: 0 24px 60px rgba(0,0,0,0.4), 0 0 0 1px rgba(124,58,237,0.1);
        }
        .feature-card::before {
          content: '';
          position: absolute; inset: 0;
          background: radial-gradient(600px circle at var(--mouse-x, 50%) var(--mouse-y, 50%), rgba(124,58,237,0.07), transparent 40%);
          pointer-events: none;
        }

        /* ── Step connector line ── */
        .step-line {
          position: absolute; left: 19px; top: 44px; bottom: -32px;
          width: 1px;
          background: linear-gradient(to bottom, rgba(124,58,237,0.4), transparent);
        }

        /* ── Marquee ── */
        .marquee-track {
          animation: marqueeScroll 36s linear infinite;
        }
        @keyframes marqueeScroll {
          from { transform: translateX(0); }
          to   { transform: translateX(-50%); }
        }

        /* ── Scroll bounce ── */
        @keyframes scrollBounce {
          0%, 100% { transform: translateY(0) translateX(-50%); opacity: 0.4; }
          50%       { transform: translateY(8px) translateX(-50%); opacity: 0.8; }
        }

        /* ── Comp table ── */
        .comp-table th, .comp-table td {
          padding: 1rem 1.25rem; text-align: center;
          border-bottom: 1px solid rgba(255,255,255,0.04);
        }
        .comp-table th { font-size: 0.7rem; text-transform: uppercase; letter-spacing: 0.12em; color: rgba(255,255,255,0.25); font-weight: 500; }
        .comp-table td:first-child, .comp-table th:first-child { text-align: left; }

        /* ── Testimonial card ── */
        .testi-card {
          transition: transform 0.4s cubic-bezier(0.16,1,0.3,1), border-color 0.4s;
        }
        .testi-card:hover {
          transform: translateY(-4px);
          border-color: rgba(255,255,255,0.1) !important;
        }

        /* ── Node pulse ── */
        @keyframes nodePulse {
          0%, 100% { opacity: 0.6; transform: scale(1); }
          50%       { opacity: 1; transform: scale(1.05); }
        }
        .node-card { animation: nodePulse 3s ease-in-out infinite; }
        .node-card:nth-child(2) { animation-delay: 0.75s; }
        .node-card:nth-child(3) { animation-delay: 1.5s; }
        .node-card:nth-child(4) { animation-delay: 2.25s; }

        /* ── Serif display ── */
        .display-serif {
          font-family: 'Georgia', 'Times New Roman', serif;
          font-style: italic;
        }

        /* ── Badge pill ── */
        .badge-pill {
          display: inline-flex; align-items: center; gap: 6px;
          border: 1px solid rgba(255,255,255,0.08);
          background: rgba(255,255,255,0.03);
          border-radius: 9999px; padding: 6px 16px;
          font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase;
          color: rgba(228,228,231,0.5);
        }

        /* ── Gradient text ── */
        .grad-violet { background: linear-gradient(135deg, #c084fc, #818cf8, #67e8f9); -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text; }
        .grad-amber  { background: linear-gradient(135deg, #fbbf24, #f97316); -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text; }
        .grad-cyan   { background: linear-gradient(135deg, #22d3ee, #38bdf8); -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text; }
      `}</style>

      <div className="grain" />
      <LandingNav />

      {/* ═══════════════════════════════════════════
          HERO
      ═══════════════════════════════════════════ */}
      <section className="relative min-h-screen flex flex-col items-center justify-center px-6 overflow-hidden">
        <div className="aurora-bg" />

        {/* Extra glow blobs */}
        <div className="glow-blob" style={{ width: 700, height: 700, top: -200, left: '10%', background: 'radial-gradient(circle, rgba(124,58,237,0.22), transparent)', opacity: 0.8 }} />
        <div className="glow-blob" style={{ width: 500, height: 500, top: 50, right: '5%', background: 'radial-gradient(circle, rgba(6,182,212,0.15), transparent)' }} />
        <div className="glow-blob" style={{ width: 400, height: 400, bottom: -100, left: '40%', background: 'radial-gradient(circle, rgba(168,85,247,0.1), transparent)' }} />

        <div
          className="relative z-10 text-center max-w-5xl mx-auto w-full"
          style={{ transform: `translateY(${heroParallax}px)`, opacity: heroOpacity }}
        >
          {/* Eyebrow badge */}
          <div className="badge-pill mb-10 mx-auto">
            <Sparkles size={10} style={{ color: '#c084fc' }} />
            AI Workflow Platform &nbsp;·&nbsp; Human-in-the-Loop &nbsp;·&nbsp; Cost Control
          </div>

          {/* Display heading — mix sans + serif italic */}
          <h1 className="font-bold leading-[1.04] tracking-tight mb-8" style={{ fontSize: 'clamp(2.8rem, 7.5vw, 6.5rem)' }}>
            <span className="block text-white">The AI agent platform</span>
            <span className="display-serif grad-violet" style={{ fontSize: 'clamp(3rem, 8vw, 7rem)', fontWeight: 700 }}>
              you actually control.
            </span>
          </h1>

          <p className="text-lg md:text-xl text-zinc-400 leading-relaxed max-w-2xl mx-auto mb-12" style={{ fontWeight: 300 }}>
            Visual workflows. Human approval gates. Real-time cost tracking.
            Agent memory. Company knowledge. One platform. $29/month.
          </p>

          {error && (
            <div className="max-w-md mx-auto mb-6 bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-xl text-sm">{error}</div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-8">
            <Link
              to="/login"
              className="group flex items-center gap-2.5 bg-white text-black font-semibold px-9 py-4 rounded-full text-base transition-all duration-300 hover:bg-zinc-100 hover:shadow-[0_0_60px_rgba(124,58,237,0.25)]"
            >
              Start building free
              <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform duration-300" />
            </Link>
            <button
              onClick={() => guestLogin()}
              disabled={loading}
              className="group flex items-center gap-2.5 text-zinc-300 font-medium px-9 py-4 rounded-full border border-white/[0.12] hover:border-white/25 hover:bg-white/[0.04] transition-all duration-300 text-base disabled:opacity-50"
            >
              <Play size={15} className="text-violet-400" fill="currentColor" />
              {loading ? 'Loading…' : 'Try live demo'}
            </button>
          </div>

          <p className="text-[11px] text-zinc-700 tracking-[0.15em] uppercase">No credit card &nbsp;·&nbsp; Free tier available &nbsp;·&nbsp; Deploy in &lt;10 min</p>
        </div>

        {/* Scroll cue */}
        <div className="absolute bottom-10 left-1/2" style={{ animation: 'scrollBounce 2.5s ease-in-out infinite' }}>
          <ChevronDown size={20} className="text-zinc-700" />
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          MARQUEE TICKER
      ═══════════════════════════════════════════ */}
      <div className="divider" />
      <div className="py-5" style={{ background: 'rgba(255,255,255,0.01)' }}>
        <Marquee />
      </div>
      <div className="divider" />

      {/* ═══════════════════════════════════════════
          PRODUCT PREVIEW
      ═══════════════════════════════════════════ */}
      <section className="py-28 px-6 relative">
        <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse 80% 40% at 50% 0%, rgba(124,58,237,0.06), transparent)' }} />
        <div className="max-w-6xl mx-auto">
          <Reveal className="text-center mb-16">
            <p className="text-xs text-violet-400 uppercase tracking-[0.25em] font-medium mb-4">The Product</p>
            <h2 className="text-3xl md:text-5xl font-bold tracking-tight text-white mb-4">
              See it in action.
            </h2>
            <p className="text-zinc-500 max-w-xl mx-auto" style={{ fontWeight: 300 }}>
              A real-time canvas for AI workflows. Every node, every approval, every dollar — visible.
            </p>
          </Reveal>

          <Reveal delay={150}>
            <WorkflowMockup />
          </Reveal>

          <div className="grid md:grid-cols-2 gap-6 mt-8">
            <Reveal delay={200}>
              <DashboardMockup />
            </Reveal>
            <Reveal delay={280}>
              {/* Memory panel mockup */}
              <div className="rounded-2xl overflow-hidden border border-white/[0.07] bg-[#0c0c10]">
                <div className="flex items-center gap-2 px-4 py-3 border-b border-white/[0.05]" style={{ background: 'rgba(255,255,255,0.02)' }}>
                  <div className="w-3 h-3 rounded-full bg-red-500/60" />
                  <div className="w-3 h-3 rounded-full bg-amber-500/60" />
                  <div className="w-3 h-3 rounded-full bg-emerald-500/60" />
                  <span className="ml-3 text-xs text-zinc-600 font-mono">stryda — agent memory</span>
                </div>
                <div className="p-5 space-y-3">
                  {[
                    { type: 'user', label: 'User Memory', color: '#3b82f6', snippet: 'Customer prefers invoice via email, net-30 terms', time: '2m ago' },
                    { type: 'agent', label: 'Agent Memory', color: '#7c3aed', snippet: 'Last outreach: Monday 9am — high open rate', time: '8m ago' },
                    { type: 'system', label: 'System Memory', color: '#10b981', snippet: 'Company policy: no discounts above 20% without approval', time: '1h ago' },
                    { type: 'user', label: 'User Memory', color: '#3b82f6', snippet: 'Ticket #4821 escalated — sentiment: frustrated', time: '3h ago' },
                  ].map((m, i) => (
                    <div key={i} className="flex items-start gap-3 p-3 rounded-xl" style={{ background: `${m.color}08`, border: `1px solid ${m.color}18` }}>
                      <div className="w-2 h-2 rounded-full mt-1.5 shrink-0" style={{ background: m.color }} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5">
                          <span className="text-[10px] font-medium uppercase tracking-wider" style={{ color: m.color }}>{m.label}</span>
                          <span className="text-[10px] text-zinc-700">{m.time}</span>
                        </div>
                        <p className="text-xs text-zinc-400 leading-relaxed truncate">{m.snippet}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </Reveal>
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          FIVE SYSTEMS
      ═══════════════════════════════════════════ */}
      <div className="divider mx-auto max-w-4xl" />

      <section className="py-32 px-6">
        <div className="max-w-6xl mx-auto">
          <Reveal>
            <p className="text-xs text-violet-400 uppercase tracking-[0.25em] font-medium mb-5">The Platform</p>
            <h2 className="font-bold tracking-tight leading-[1.08] mb-5 text-white max-w-4xl" style={{ fontSize: 'clamp(2rem, 5vw, 4rem)' }}>
              Five systems every AI-powered business needs.{' '}
              <span className="display-serif grad-violet" style={{ fontWeight: 700 }}>In one place.</span>
            </h2>
            <p className="text-lg text-zinc-500 max-w-xl mb-20" style={{ fontWeight: 300 }}>
              Every competitor has one or two. We built all five into a single canvas.
            </p>
          </Reveal>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {[
              {
                icon: GitBranch, title: 'Workflow Builder', kicker: '01', color: '#7c3aed',
                desc: 'Drag nodes onto a canvas. Connect with edges. Each node is a step: AI call, webhook, condition, approval gate. Deploy in minutes. No code.',
                detail: '10+ node types · Visual canvas · Snap-to-grid',
              },
              {
                icon: Shield, title: 'Human-in-the-Loop', kicker: '02', color: '#f59e0b',
                desc: 'Toggle approval on any step. The agent pauses, serializes state to the database, and waits. You review the full context and click Approve or Reject.',
                detail: 'Full state serialization · Timeout policies · Concurrent-safe',
              },
              {
                icon: DollarSign, title: 'Cost Control', kicker: '03', color: '#10b981',
                desc: 'See cost estimates while you build. Set per-run, daily, and monthly budgets. When a run exceeds the limit, it auto-pauses and asks you before spending more.',
                detail: 'Per-run · Daily · Monthly budgets · Real-time tracking',
              },
              {
                icon: Database, title: 'Agent Memory', kicker: '04', color: '#3b82f6',
                desc: 'Agents remember past interactions, customer preferences, and learned patterns. Memory is stored, tagged, and recalled automatically in future runs.',
                detail: 'User · Agent · System memory types · Auto-recall',
              },
            ].map((f, i) => (
              <Reveal key={f.title} delay={i * 90}>
                <div
                  className="feature-card bg-white/[0.02] border border-white/[0.06] rounded-3xl p-10 h-full"
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    e.currentTarget.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
                    e.currentTarget.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
                  }}
                >
                  <div className="flex items-center justify-between mb-6">
                    <div
                      className="w-11 h-11 rounded-2xl flex items-center justify-center"
                      style={{ background: `${f.color}15`, border: `1px solid ${f.color}30` }}
                    >
                      <f.icon size={18} style={{ color: f.color }} />
                    </div>
                    <span className="text-xs text-zinc-700 font-mono tracking-wider">{f.kicker}</span>
                  </div>
                  <h3 className="text-xl font-bold text-white mb-3">{f.title}</h3>
                  <p className="text-zinc-400 leading-relaxed mb-6 text-sm" style={{ fontWeight: 300 }}>{f.desc}</p>
                  <p className="text-[11px] text-zinc-700 font-mono tracking-wide">{f.detail}</p>
                </div>
              </Reveal>
            ))}
          </div>

          {/* Fifth — Company Brain */}
          <Reveal delay={360} className="mt-5">
            <div
              className="feature-card bg-white/[0.02] border border-white/[0.06] rounded-3xl p-10"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                e.currentTarget.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
                e.currentTarget.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
              }}
            >
              <div className="flex items-center justify-between mb-6">
                <div className="w-11 h-11 rounded-2xl flex items-center justify-center" style={{ background: '#a855f715', border: '1px solid #a855f730' }}>
                  <Brain size={18} style={{ color: '#a855f7' }} />
                </div>
                <span className="text-xs text-zinc-700 font-mono tracking-wider">05</span>
              </div>
              <div className="md:flex items-start gap-16">
                <div className="flex-1">
                  <h3 className="text-xl font-bold text-white mb-3">Company Brain</h3>
                  <p className="text-zinc-400 leading-relaxed text-sm" style={{ fontWeight: 300 }}>
                    Your agents search your documentation, knowledge base, and company policies before they act.
                    RAG-powered retrieval means agents always have the right context. No hallucination. No guessing.
                  </p>
                </div>
                <p className="text-[11px] text-zinc-700 font-mono tracking-wide mt-4 md:mt-0 whitespace-nowrap self-end">
                  RAG retrieval · Auto-embedding · Policy enforcement
                </p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          HOW IT WORKS — vertical steps
      ═══════════════════════════════════════════ */}
      <section className="py-32 px-6 relative overflow-hidden">
        <div className="absolute inset-0 pointer-events-none" style={{ background: 'radial-gradient(ellipse 80% 60% at 50% 50%, rgba(124,58,237,0.05), transparent)' }} />
        <div className="max-w-5xl mx-auto">
          <Reveal className="mb-20">
            <p className="text-xs text-amber-400 uppercase tracking-[0.25em] font-medium mb-5">The Hard Problem</p>
            <h2 className="font-bold tracking-tight leading-[1.08] text-white max-w-3xl" style={{ fontSize: 'clamp(2rem, 5vw, 4rem)' }}>
              Pause. Wait. Resume.{' '}
              <span className="display-serif grad-amber" style={{ fontWeight: 700 }}>Exactly where it left off.</span>
            </h2>
          </Reveal>

          <div className="space-y-0">
            {[
              {
                step: '01', title: 'Trigger',
                color: '#06b6d4',
                desc: 'A webhook fires. Your workflow starts. The AI agent begins executing steps — calling APIs, writing data, making decisions — at machine speed.',
                icon: Zap,
              },
              {
                step: '02', title: 'Serialize',
                color: '#7c3aed',
                desc: 'When the agent hits an approval gate, the complete execution state is captured — every variable, every output, every token count — and written to the database. The process is killed.',
                icon: Lock,
              },
              {
                step: '03', title: 'Notify',
                color: '#f59e0b',
                desc: 'A notification fires with full context: what the agent was doing, what it wants to do next, how much it has spent. Slack, email, in-app. The human decides.',
                icon: MessageSquare,
              },
              {
                step: '04', title: 'Resume',
                color: '#10b981',
                desc: 'On approval, state is reconstructed from the database. Execution continues from precisely the next step. If two people approve simultaneously, only one resume fires. Idempotent.',
                icon: Play,
              },
            ].map((s, i) => (
              <Reveal key={s.step} delay={i * 120}>
                <div className="relative flex gap-8 pb-12 last:pb-0">
                  {/* Left: step number + connector */}
                  <div className="relative flex flex-col items-center shrink-0">
                    <div
                      className="w-10 h-10 rounded-2xl flex items-center justify-center text-xs font-bold z-10"
                      style={{ background: `${s.color}18`, border: `1px solid ${s.color}35`, color: s.color }}
                    >
                      {s.step}
                    </div>
                    {i < 3 && <div className="step-line" style={{ background: `linear-gradient(to bottom, ${s.color}40, transparent)` }} />}
                  </div>
                  {/* Right: content */}
                  <div className="pt-1 pb-2 flex-1">
                    <div className="flex items-center gap-3 mb-3">
                      <s.icon size={14} style={{ color: s.color }} />
                      <h3 className="text-xl font-bold text-white">{s.title}</h3>
                    </div>
                    <p className="text-zinc-500 leading-relaxed max-w-xl" style={{ fontWeight: 300, fontSize: '0.95rem' }}>{s.desc}</p>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          STATS BAND
      ═══════════════════════════════════════════ */}
      <div className="divider" />
      <section className="py-24 px-6">
        <div className="max-w-5xl mx-auto">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-px" style={{ background: 'rgba(255,255,255,0.05)', borderRadius: '1.5rem', overflow: 'hidden' }}>
            {[
              { value: '$0.06', label: 'Avg cost per run', color: '#06b6d4' },
              { value: '~80%', label: 'Auto-handled by agents', color: '#7c3aed' },
              { value: '100%', label: 'Sensitive actions reviewed', color: '#f59e0b' },
              { value: '<10min', label: 'Time to first workflow', color: '#10b981' },
            ].map((s, i) => (
              <Reveal key={s.label} delay={i * 80}>
                <div className="text-center py-12 px-6" style={{ background: '#060609' }}>
                  <p className="font-bold text-white mb-2 tracking-tight" style={{ fontSize: 'clamp(2rem, 4vw, 3rem)', color: s.color }}>{s.value}</p>
                  <p className="text-xs text-zinc-600 tracking-wider uppercase">{s.label}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>
      <div className="divider" />

      {/* ═══════════════════════════════════════════
          TESTIMONIALS
      ═══════════════════════════════════════════ */}
      <section className="py-32 px-6 relative">
        <div className="max-w-6xl mx-auto">
          <Reveal className="mb-16 text-center">
            <p className="text-xs text-zinc-500 uppercase tracking-[0.25em] font-medium mb-4">Trusted by teams</p>
            <h2 className="text-3xl md:text-5xl font-bold tracking-tight text-white">
              What builders are saying.
            </h2>
          </Reveal>

          <div className="grid md:grid-cols-3 gap-5">
            {[
              {
                quote: "We deployed our first approval workflow in under an hour. The human-in-the-loop gates changed how we think about AI in production.",
                name: 'Sarah Chen', role: 'Head of Ops · Meridian Labs',
                color: '#7c3aed',
              },
              {
                quote: "Cost control alone was worth the switch. We went from 'we have no idea what we're spending' to full visibility per workflow, per run.",
                name: 'Marcus Rivera', role: 'CTO · Fieldstone AI',
                color: '#06b6d4',
              },
              {
                quote: "The memory system is genuinely different. Our agents remember customer context across sessions. It feels like working with a team that never forgets.",
                name: 'Priya Nair', role: 'AI Lead · Crestview Digital',
                color: '#10b981',
              },
            ].map((t, i) => (
              <Reveal key={t.name} delay={i * 100}>
                <div className="testi-card bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8 h-full">
                  {/* Quote mark */}
                  <div className="text-4xl font-serif mb-4" style={{ color: t.color, lineHeight: 1, opacity: 0.6 }}>"</div>
                  <p className="text-zinc-300 leading-relaxed mb-8 text-sm" style={{ fontWeight: 300 }}>{t.quote}</p>
                  <div className="flex items-center gap-3 mt-auto">
                    <div
                      className="w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold"
                      style={{ background: `${t.color}20`, color: t.color }}
                    >
                      {t.name[0]}
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-white">{t.name}</p>
                      <p className="text-[11px] text-zinc-600">{t.role}</p>
                    </div>
                  </div>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          USE CASES
      ═══════════════════════════════════════════ */}
      <div className="divider mx-auto max-w-4xl" />

      <section className="py-32 px-6">
        <div className="max-w-6xl mx-auto">
          <Reveal>
            <p className="text-xs text-cyan-400 uppercase tracking-[0.25em] font-medium mb-5">Use Cases</p>
            <h2 className="font-bold tracking-tight mb-16 text-white" style={{ fontSize: 'clamp(2rem, 4.5vw, 3.5rem)' }}>Built for real work.</h2>
          </Reveal>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[
              { icon: Users, title: 'Customer Support', color: '#3b82f6', desc: 'AI triages tickets, drafts responses, and remembers past interactions. Sensitive cases go to a human. Every API call tracked.' },
              { icon: BarChart2, title: 'Sales Operations', color: '#10b981', desc: 'AI qualifies leads automatically. Budget caps prevent runaway spend. The team reviews high-value prospects before outreach.' },
              { icon: Shield, title: 'Content Moderation', color: '#f59e0b', desc: 'AI classifies content at scale. Borderline cases are flagged for human review. 100% of sensitive content gets a second look.' },
              { icon: DollarSign, title: 'Financial Ops', color: '#06b6d4', desc: 'AI processes invoices and reconciliations. Anything above a threshold pauses for approval. Full audit trail on every decision.' },
              { icon: Globe, title: 'Marketing Agencies', color: '#a855f7', desc: 'AI writes and sends client deliverables. Stryda ensures the AI asks before sending anything external. Costs tracked per client.' },
              { icon: GitBranch, title: 'DevOps & Engineering', color: '#7c3aed', desc: 'AI monitors alerts, triages incidents, and drafts runbooks. Human gates on production changes. Webhook integration to any tool.' },
            ].map((u, i) => (
              <Reveal key={u.title} delay={i * 70}>
                <div
                  className="feature-card bg-white/[0.02] border border-white/[0.06] rounded-2xl p-7 h-full"
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    e.currentTarget.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
                    e.currentTarget.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
                  }}
                >
                  <div className="w-9 h-9 rounded-xl flex items-center justify-center mb-5" style={{ background: `${u.color}15`, border: `1px solid ${u.color}25` }}>
                    <u.icon size={16} style={{ color: u.color }} />
                  </div>
                  <h3 className="text-base font-bold text-white mb-2">{u.title}</h3>
                  <p className="text-sm text-zinc-500 leading-relaxed" style={{ fontWeight: 300 }}>{u.desc}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          COMPARISON TABLE
      ═══════════════════════════════════════════ */}
      <div className="divider mx-auto max-w-4xl" />

      <section className="py-32 px-6">
        <div className="max-w-5xl mx-auto">
          <Reveal>
            <p className="text-xs text-violet-400 uppercase tracking-[0.25em] font-medium mb-5">Competition</p>
            <h2 className="font-bold tracking-tight leading-[1.08] mb-3 text-white" style={{ fontSize: 'clamp(2rem, 4.5vw, 3.5rem)' }}>
              Every competitor is missing pieces.
            </h2>
            <p className="text-zinc-500 mb-16 text-lg" style={{ fontWeight: 300 }}>We built the complete stack.</p>
          </Reveal>

          <Reveal delay={180}>
            <div className="border border-white/[0.06] rounded-2xl overflow-hidden">
              <table className="comp-table w-full text-sm">
                <thead>
                  <tr style={{ background: 'rgba(255,255,255,0.02)' }}>
                    <th>Platform</th>
                    <th>Builder</th>
                    <th>HITL</th>
                    <th>Cost</th>
                    <th>Memory</th>
                    <th>Brain</th>
                    <th>Price</th>
                  </tr>
                </thead>
                <tbody>
                  {[
                    { name: 'Zapier', builder: true, hitl: false, cost: false, memory: false, brain: false, price: '$29.99+ per-task' },
                    { name: 'n8n', builder: true, hitl: 'partial', cost: false, memory: false, brain: false, price: '$60+' },
                    { name: 'Relay.app', builder: true, hitl: true, cost: false, memory: false, brain: false, price: '$138' },
                    { name: 'Make.com', builder: true, hitl: false, cost: false, memory: false, brain: false, price: '$9+ credits' },
                  ].map(r => (
                    <tr key={r.name}>
                      <td className="text-zinc-400 font-medium">{r.name}</td>
                      {[r.builder, r.hitl, r.cost, r.memory, r.brain].map((v, i) => (
                        <td key={i}>
                          {v === true ? <Check size={15} className="text-emerald-500 mx-auto" /> :
                           v === false ? <X size={15} className="text-zinc-800 mx-auto" /> :
                           <span className="text-amber-500 text-xs font-medium">~</span>}
                        </td>
                      ))}
                      <td className="text-zinc-600 text-xs">{r.price}</td>
                    </tr>
                  ))}
                  <tr style={{ borderTop: '1px solid rgba(124,58,237,0.3)', background: 'rgba(124,58,237,0.04)' }}>
                    <td className="font-bold text-white">
                      <span className="flex items-center gap-2">
                        Stryda
                        <span className="text-[9px] bg-violet-600/80 text-white px-2 py-0.5 rounded-full font-semibold tracking-wider">YOU</span>
                      </span>
                    </td>
                    {[1, 2, 3, 4, 5].map(i => (
                      <td key={i}><Check size={15} className="text-emerald-400 mx-auto" /></td>
                    ))}
                    <td className="text-white font-bold text-sm">From $29</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ═══════════════════════════════════════════
          FINAL CTA
      ═══════════════════════════════════════════ */}
      <section className="py-48 px-6 relative overflow-hidden">
        <div className="aurora-bg" style={{ opacity: 0.6 }} />
        <div className="glow-blob" style={{ width: 800, height: 800, bottom: -300, left: '20%', background: 'radial-gradient(circle, rgba(124,58,237,0.2), transparent)' }} />
        <div className="glow-blob" style={{ width: 500, height: 500, bottom: -200, right: '15%', background: 'radial-gradient(circle, rgba(6,182,212,0.1), transparent)' }} />

        <Reveal className="max-w-3xl mx-auto text-center relative z-10">
          <div className="badge-pill mb-8 mx-auto">
            <Sparkles size={10} style={{ color: '#c084fc' }} />
            Join early access
          </div>
          <h2 className="font-bold tracking-tight leading-[1.08] mb-6 text-white" style={{ fontSize: 'clamp(2.5rem, 6vw, 5rem)' }}>
            Stop losing money on{' '}
            <span className="display-serif grad-violet" style={{ fontWeight: 700 }}>uncontrolled AI agents.</span>
          </h2>
          <p className="text-zinc-400 mb-4 max-w-xl mx-auto" style={{ fontWeight: 300, fontSize: '1.05rem' }}>
            The simple, powerful platform that lets any company build AI workflows, stay in control, and never get surprised by the bill.
          </p>
          <p className="text-[11px] text-zinc-700 tracking-[0.15em] uppercase mb-12">$29/month flat · No per-task fees · All five systems included</p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link
              to="/login"
              className="group flex items-center gap-2.5 bg-white text-black font-semibold px-10 py-4 rounded-full text-base transition-all duration-300 hover:bg-zinc-100 hover:shadow-[0_0_80px_rgba(124,58,237,0.3)]"
            >
              Start building free
              <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform duration-300" />
            </Link>
            <Link
              to="/pricing"
              className="text-zinc-400 hover:text-white font-medium px-9 py-4 rounded-full border border-white/[0.1] hover:border-white/20 transition-all duration-300"
            >
              View pricing
            </Link>
          </div>
        </Reveal>
      </section>

      <Footer />
    </div>
  );
}
