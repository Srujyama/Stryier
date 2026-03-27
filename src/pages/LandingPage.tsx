import { Link } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import {
  ArrowRight, Play, GitBranch, Shield, DollarSign,
  Database, Brain, Sparkles, ChevronDown, Check, X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

/* ═══════════════════════════════════════════════════════════════════
   STRYDA — Landing Page
   Cinematic dark-mode. Ferrari-level editorial. Saki-level spacing.
   ═══════════════════════════════════════════════════════════════════ */

function Logo({ size = 28 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
      <rect x="22" y="4" width="20" height="16" rx="4" fill="#7c3aed" />
      <path d="M32 20L32 30" stroke="white" strokeWidth="3" strokeLinecap="round" />
      <path d="M14 30L50 30" stroke="white" strokeWidth="3" strokeLinecap="round" />
      <path d="M14 30L14 40" stroke="white" strokeWidth="3" strokeLinecap="round" />
      <path d="M50 30L50 40" stroke="white" strokeWidth="3" strokeLinecap="round" />
      <rect x="4" y="40" width="20" height="16" rx="4" fill="#06b6d4" />
      <rect x="40" y="40" width="20" height="16" rx="4" fill="#7c3aed" />
    </svg>
  );
}

/* Intersection Observer reveal hook */
function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([e]) => { if (e.isIntersecting) { setVisible(true); obs.disconnect(); } },
      { threshold: 0.15 },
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
        transform: visible ? 'translateY(0)' : 'translateY(40px)',
        transition: `opacity 0.8s cubic-bezier(0.16,1,0.3,1) ${delay}ms, transform 0.8s cubic-bezier(0.16,1,0.3,1) ${delay}ms`,
      }}
    >
      {children}
    </div>
  );
}

export default function LandingPage() {
  const { guestLogin, loading, error } = useAuthStore();
  const [scrollY, setScrollY] = useState(0);

  useEffect(() => {
    const handler = () => setScrollY(window.scrollY);
    window.addEventListener('scroll', handler, { passive: true });
    return () => window.removeEventListener('scroll', handler);
  }, []);

  const heroParallax = Math.min(scrollY * 0.3, 200);
  const heroOpacity = Math.max(1 - scrollY / 600, 0);

  return (
    <div className="landing-root">
      {/* ─────── GLOBAL STYLES ─────── */}
      <style>{`
        .landing-root {
          background: #050508;
          color: #e4e4e7;
          font-family: 'Inter', system-ui, -apple-system, sans-serif;
          overflow-x: hidden;
        }
        .landing-root ::selection {
          background: rgba(124,58,237,0.4);
          color: white;
        }

        /* Grain overlay */
        .grain {
          position: fixed;
          inset: 0;
          pointer-events: none;
          z-index: 9999;
          opacity: 0.03;
          background-image: url("data:image/svg+xml,%3Csvg viewBox='0 0 256 256' xmlns='http://www.w3.org/2000/svg'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='4' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E");
        }

        /* Ambient glow */
        .hero-glow {
          position: absolute;
          width: 800px; height: 800px;
          border-radius: 50%;
          filter: blur(120px);
          opacity: 0.12;
          pointer-events: none;
        }

        /* Line separator */
        .divider-line {
          height: 1px;
          background: linear-gradient(90deg, transparent, rgba(124,58,237,0.3), transparent);
        }

        /* Feature card hover */
        .feature-card {
          position: relative;
          overflow: hidden;
          transition: transform 0.4s cubic-bezier(0.16,1,0.3,1), border-color 0.4s;
        }
        .feature-card:hover {
          transform: translateY(-4px);
          border-color: rgba(124,58,237,0.3);
        }
        .feature-card::before {
          content: '';
          position: absolute;
          inset: 0;
          background: radial-gradient(600px circle at var(--mouse-x, 50%) var(--mouse-y, 50%), rgba(124,58,237,0.06), transparent 40%);
          pointer-events: none;
        }

        /* Scroll indicator */
        @keyframes scrollBounce {
          0%, 100% { transform: translateY(0); opacity: 0.5; }
          50% { transform: translateY(8px); opacity: 1; }
        }

        /* Counter animation */
        @keyframes countUp {
          from { opacity: 0; transform: translateY(20px); }
          to { opacity: 1; transform: translateY(0); }
        }

        /* Horizontal rule glow */
        .glow-hr {
          height: 1px;
          border: none;
          background: linear-gradient(90deg, transparent, rgba(124,58,237,0.5), rgba(6,182,212,0.3), transparent);
        }

        /* Table styling */
        .comp-table th, .comp-table td {
          padding: 1rem 1.25rem;
          text-align: center;
          border-bottom: 1px solid rgba(255,255,255,0.04);
        }
        .comp-table th { font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.1em; color: rgba(255,255,255,0.3); font-weight: 500; }
        .comp-table td:first-child { text-align: left; }
        .comp-table th:first-child { text-align: left; }
      `}</style>

      {/* Grain */}
      <div className="grain" />

      {/* ─────── NAV ─────── */}
      <nav
        className="fixed top-0 left-0 right-0 z-50 transition-all duration-500"
        style={{
          background: scrollY > 80 ? 'rgba(5,5,8,0.85)' : 'transparent',
          backdropFilter: scrollY > 80 ? 'blur(20px) saturate(1.4)' : 'none',
          borderBottom: scrollY > 80 ? '1px solid rgba(255,255,255,0.05)' : '1px solid transparent',
        }}
      >
        <div className="max-w-7xl mx-auto px-8 h-20 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3 group">
            <Logo size={30} />
            <span className="text-lg font-semibold tracking-tight text-white">Stryda</span>
          </Link>
          <div className="hidden md:flex items-center gap-10 text-sm text-zinc-500">
            <Link to="/features" className="hover:text-white transition-colors duration-300">Features</Link>
            <Link to="/pricing" className="hover:text-white transition-colors duration-300">Pricing</Link>
            <Link to="/how-it-works" className="hover:text-white transition-colors duration-300">How It Works</Link>
            <Link to="/docs" className="hover:text-white transition-colors duration-300">Docs</Link>
          </div>
          <div className="flex items-center gap-4">
            <Link to="/login" className="text-sm text-zinc-400 hover:text-white transition-colors duration-300 hidden sm:block">Log in</Link>
            <Link to="/login" className="text-sm bg-white text-black font-medium px-5 py-2.5 rounded-full hover:bg-zinc-200 transition-colors duration-300">
              Start Free
            </Link>
          </div>
        </div>
      </nav>

      {/* ─────── HERO ─────── */}
      <section className="relative min-h-screen flex flex-col items-center justify-center px-6 overflow-hidden">
        {/* Ambient glows */}
        <div className="hero-glow" style={{ top: '-200px', left: '20%', background: 'radial-gradient(circle, #7c3aed, transparent)' }} />
        <div className="hero-glow" style={{ top: '100px', right: '10%', background: 'radial-gradient(circle, #06b6d4, transparent)', opacity: 0.08 }} />

        <div
          className="relative z-10 text-center max-w-5xl mx-auto"
          style={{ transform: `translateY(${heroParallax}px)`, opacity: heroOpacity }}
        >
          <div className="inline-flex items-center gap-2 border border-white/10 text-zinc-400 text-xs font-medium px-5 py-2 rounded-full mb-10 tracking-wider uppercase">
            <Sparkles size={12} className="text-violet-400" />
            Build &middot; Control &middot; Afford &middot; Remember &middot; Know
          </div>

          <h1 className="text-[clamp(2.5rem,7vw,6rem)] font-bold leading-[1.05] tracking-tight mb-8">
            <span className="block text-white">The AI agent platform</span>
            <span className="block bg-gradient-to-r from-violet-400 via-purple-400 to-cyan-400 bg-clip-text text-transparent">you actually control.</span>
          </h1>

          <p className="text-lg md:text-xl text-zinc-400 leading-relaxed max-w-2xl mx-auto mb-12" style={{ fontWeight: 300 }}>
            Visual workflows. Human approval gates. Real-time cost tracking.
            Agent memory. Company knowledge. One platform. $29/month.
          </p>

          {error && (
            <div className="max-w-md mx-auto mb-8 bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-xl text-sm">{error}</div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-6">
            <Link
              to="/login"
              className="group flex items-center gap-2 bg-white text-black font-semibold px-8 py-4 rounded-full text-base hover:bg-zinc-100 transition-all duration-300 hover:shadow-[0_0_40px_rgba(124,58,237,0.15)]"
            >
              Start building free
              <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
            </Link>
            <button
              onClick={() => guestLogin()}
              disabled={loading}
              className="group flex items-center gap-2 text-zinc-300 font-medium px-8 py-4 rounded-full border border-white/10 hover:border-white/20 hover:bg-white/[0.03] transition-all duration-300 text-base disabled:opacity-50"
            >
              <Play size={16} className="text-violet-400" />
              {loading ? 'Loading...' : 'Try live demo'}
            </button>
          </div>
          <p className="text-xs text-zinc-600 tracking-wider">NO CREDIT CARD &middot; FREE TIER AVAILABLE</p>
        </div>

        {/* Scroll indicator */}
        <div
          className="absolute bottom-8 left-1/2 -translate-x-1/2 flex flex-col items-center gap-2 z-10"
          style={{ animation: 'scrollBounce 2.5s ease-in-out infinite' }}
        >
          <ChevronDown size={20} className="text-zinc-600" />
        </div>
      </section>

      {/* ─────── EDITORIAL: THE PRODUCT ─────── */}
      <div className="glow-hr mx-auto max-w-4xl" />

      <section className="py-32 px-6">
        <div className="max-w-6xl mx-auto">
          <Reveal>
            <p className="text-xs text-violet-400 uppercase tracking-[0.25em] font-medium mb-6">The Platform</p>
            <h2 className="text-4xl md:text-6xl font-bold tracking-tight leading-[1.1] mb-6 text-white max-w-4xl">
              Five systems that every AI-powered business needs. <span className="text-zinc-500">In one place.</span>
            </h2>
            <p className="text-lg text-zinc-500 max-w-2xl mb-20" style={{ fontWeight: 300 }}>
              Every competitor has one or two. We built all five into a single canvas.
            </p>
          </Reveal>

          {/* Feature grid — large editorial cards */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {[
              {
                icon: GitBranch, title: 'Workflow Builder', kicker: '01', color: '#7c3aed',
                desc: 'Drag nodes onto a canvas. Connect with edges. Each node is a step: AI call, webhook, condition, approval gate. Deploy in minutes. No code.',
                detail: '10+ node types \u00B7 Visual canvas \u00B7 Snap-to-grid',
              },
              {
                icon: Shield, title: 'Human-in-the-Loop', kicker: '02', color: '#f59e0b',
                desc: 'Toggle approval on any step. The agent pauses, serializes state to the database, and waits. You review the full context and click Approve or Reject.',
                detail: 'Full state serialization \u00B7 Timeout policies \u00B7 Concurrent-safe',
              },
              {
                icon: DollarSign, title: 'Cost Control', kicker: '03', color: '#10b981',
                desc: 'See cost estimates while you build. Set per-run, daily, and monthly budgets. When a run exceeds the limit, it auto-pauses and asks you before spending more.',
                detail: 'Per-run \u00B7 Daily \u00B7 Monthly budgets \u00B7 Real-time tracking',
              },
              {
                icon: Database, title: 'Agent Memory', kicker: '04', color: '#3b82f6',
                desc: 'Agents remember past interactions, customer preferences, and learned patterns. Memory is stored, tagged, and recalled automatically in future workflow runs.',
                detail: 'User \u00B7 Agent \u00B7 System memory types \u00B7 Auto-recall',
              },
            ].map((f, i) => (
              <Reveal key={f.title} delay={i * 100}>
                <div
                  className="feature-card bg-white/[0.02] border border-white/[0.06] rounded-3xl p-10 h-full"
                  onMouseMove={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    e.currentTarget.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
                    e.currentTarget.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
                  }}
                >
                  <div className="flex items-center gap-4 mb-6">
                    <div
                      className="w-12 h-12 rounded-2xl flex items-center justify-center"
                      style={{ background: `${f.color}15`, border: `1px solid ${f.color}30` }}
                    >
                      <f.icon size={20} style={{ color: f.color }} />
                    </div>
                    <span className="text-xs text-zinc-600 font-mono tracking-wider">{f.kicker}</span>
                  </div>
                  <h3 className="text-2xl font-bold text-white mb-3">{f.title}</h3>
                  <p className="text-zinc-400 leading-relaxed mb-6" style={{ fontWeight: 300 }}>{f.desc}</p>
                  <p className="text-xs text-zinc-600 font-mono tracking-wider">{f.detail}</p>
                </div>
              </Reveal>
            ))}
          </div>

          {/* Fifth pillar — full width */}
          <Reveal delay={400} className="mt-6">
            <div
              className="feature-card bg-white/[0.02] border border-white/[0.06] rounded-3xl p-10"
              onMouseMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                e.currentTarget.style.setProperty('--mouse-x', `${e.clientX - rect.left}px`);
                e.currentTarget.style.setProperty('--mouse-y', `${e.clientY - rect.top}px`);
              }}
            >
              <div className="flex items-center gap-4 mb-6">
                <div className="w-12 h-12 rounded-2xl flex items-center justify-center" style={{ background: '#a855f715', border: '1px solid #a855f730' }}>
                  <Brain size={20} style={{ color: '#a855f7' }} />
                </div>
                <span className="text-xs text-zinc-600 font-mono tracking-wider">05</span>
              </div>
              <div className="md:flex items-start gap-12">
                <div className="flex-1">
                  <h3 className="text-2xl font-bold text-white mb-3">Company Brain</h3>
                  <p className="text-zinc-400 leading-relaxed" style={{ fontWeight: 300 }}>
                    Your agents search your documentation, knowledge base, and company policies before they act.
                    RAG-powered retrieval means agents always have the right context. No hallucination. No guessing.
                  </p>
                </div>
                <p className="text-xs text-zinc-600 font-mono tracking-wider mt-4 md:mt-0 whitespace-nowrap">
                  RAG retrieval &middot; Auto-embedding &middot; Policy enforcement
                </p>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ─────── EDITORIAL: PAUSE & RESUME ─────── */}
      <section className="py-32 px-6 relative">
        <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse 80% 50% at 50% 0%, rgba(124,58,237,0.05), transparent)' }} />
        <div className="max-w-5xl mx-auto relative z-10">
          <Reveal>
            <p className="text-xs text-amber-400 uppercase tracking-[0.25em] font-medium mb-6">The Hard Problem</p>
            <h2 className="text-4xl md:text-6xl font-bold tracking-tight leading-[1.1] mb-8 text-white max-w-4xl">
              Pause. Wait. Resume. <span className="text-zinc-500">Exactly where it left off.</span>
            </h2>
          </Reveal>

          <Reveal delay={150}>
            <div className="grid md:grid-cols-3 gap-8 mt-16">
              {[
                {
                  step: '01', title: 'Serialize',
                  desc: 'When the agent hits an approval gate, we capture the complete execution state — every variable, every output, every token count — and write it to the database. The process is killed.',
                },
                {
                  step: '02', title: 'Notify',
                  desc: 'A notification fires with the full context: what the agent was doing, what it wants to do next, how much it has spent so far. Slack, email, in-app. The human decides.',
                },
                {
                  step: '03', title: 'Resume',
                  desc: 'On approval, the state is reconstructed from the database. Execution continues from precisely the next step. If two people approve simultaneously, only one resume fires. Idempotent.',
                },
              ].map((s, i) => (
                <Reveal key={s.step} delay={i * 120} className="h-full">
                  <div className="bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8 h-full">
                    <span className="text-4xl font-bold text-white/[0.06] block mb-4">{s.step}</span>
                    <h3 className="text-xl font-bold text-white mb-3">{s.title}</h3>
                    <p className="text-zinc-500 leading-relaxed text-sm" style={{ fontWeight: 300 }}>{s.desc}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      {/* ─────── COMPETITION TABLE ─────── */}
      <div className="glow-hr mx-auto max-w-4xl" />

      <section className="py-32 px-6">
        <div className="max-w-5xl mx-auto">
          <Reveal>
            <p className="text-xs text-violet-400 uppercase tracking-[0.25em] font-medium mb-6">Competition</p>
            <h2 className="text-4xl md:text-5xl font-bold tracking-tight leading-[1.1] mb-4 text-white">
              Every competitor is missing pieces.
            </h2>
            <p className="text-zinc-500 mb-16 text-lg" style={{ fontWeight: 300 }}>We built the complete stack.</p>
          </Reveal>

          <Reveal delay={200}>
            <div className="border border-white/[0.06] rounded-2xl overflow-hidden">
              <table className="comp-table w-full text-sm">
                <thead>
                  <tr className="bg-white/[0.02]">
                    <th className="text-left">Platform</th>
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
                      <td className="text-zinc-300 font-medium">{r.name}</td>
                      {[r.builder, r.hitl, r.cost, r.memory, r.brain].map((v, i) => (
                        <td key={i}>
                          {v === true ? <Check size={16} className="text-emerald-500 mx-auto" /> :
                           v === false ? <X size={16} className="text-zinc-700 mx-auto" /> :
                           <span className="text-amber-500 text-xs font-medium">~</span>}
                        </td>
                      ))}
                      <td className="text-zinc-500 text-xs">{r.price}</td>
                    </tr>
                  ))}
                  <tr style={{ borderTop: '2px solid rgba(124,58,237,0.3)' }} className="bg-violet-500/[0.04]">
                    <td className="text-white font-bold flex items-center gap-2">
                      Stryda <span className="text-[10px] bg-violet-600 text-white px-2 py-0.5 rounded-full font-medium">YOU ARE HERE</span>
                    </td>
                    {[1, 2, 3, 4, 5].map(i => (
                      <td key={i}><Check size={16} className="text-emerald-400 mx-auto" /></td>
                    ))}
                    <td className="text-white font-bold text-xs">From $29</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Reveal>
        </div>
      </section>

      {/* ─────── STATS BAND ─────── */}
      <section className="py-24 px-6" style={{ background: 'linear-gradient(180deg, rgba(124,58,237,0.04) 0%, transparent 100%)' }}>
        <div className="max-w-5xl mx-auto">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            {[
              { value: '$0.06', label: 'Average cost per run' },
              { value: '~80%', label: 'Auto-handled by agents' },
              { value: '100%', label: 'Sensitive actions reviewed' },
              { value: '<10min', label: 'Time to first workflow' },
            ].map((s, i) => (
              <Reveal key={s.label} delay={i * 100} className="text-center">
                <p className="text-4xl md:text-5xl font-bold text-white mb-2 tracking-tight">{s.value}</p>
                <p className="text-sm text-zinc-500" style={{ fontWeight: 300 }}>{s.label}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ─────── USE CASES ─────── */}
      <div className="glow-hr mx-auto max-w-4xl" />

      <section className="py-32 px-6">
        <div className="max-w-6xl mx-auto">
          <Reveal>
            <p className="text-xs text-cyan-400 uppercase tracking-[0.25em] font-medium mb-6">Use Cases</p>
            <h2 className="text-4xl md:text-5xl font-bold tracking-tight mb-16 text-white">Built for real work.</h2>
          </Reveal>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              { title: 'Customer Support', desc: 'AI triages tickets, drafts responses, and remembers past interactions. Sensitive cases go to a human. Every API call tracked.' },
              { title: 'Sales Operations', desc: 'AI qualifies leads automatically. Budget caps prevent runaway spend. The team reviews high-value prospects before outreach.' },
              { title: 'Content Moderation', desc: 'AI classifies content at scale. Borderline cases are flagged for human review. 100% of sensitive content gets a second look.' },
              { title: 'Financial Ops', desc: 'AI processes invoices and reconciliations. Anything above a threshold pauses for approval. Full audit trail on every decision.' },
              { title: 'Marketing Agencies', desc: 'AI writes and sends client deliverables. Stryda ensures the AI asks before sending anything external. Costs tracked per client.' },
              { title: 'DevOps & Engineering', desc: 'AI monitors alerts, triages incidents, and drafts runbooks. Human gates on production changes. Webhook integration to any tool.' },
            ].map((u, i) => (
              <Reveal key={u.title} delay={i * 80}>
                <div className="bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8 h-full hover:border-white/[0.12] transition-colors duration-500">
                  <h3 className="text-lg font-bold text-white mb-3">{u.title}</h3>
                  <p className="text-sm text-zinc-500 leading-relaxed" style={{ fontWeight: 300 }}>{u.desc}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* ─────── CTA ─────── */}
      <section className="py-40 px-6 relative overflow-hidden">
        <div className="hero-glow" style={{ bottom: '-200px', left: '30%', background: 'radial-gradient(circle, #7c3aed, transparent)' }} />
        <div className="hero-glow" style={{ bottom: '-100px', right: '20%', background: 'radial-gradient(circle, #06b6d4, transparent)', opacity: 0.06 }} />

        <Reveal className="max-w-3xl mx-auto text-center relative z-10">
          <h2 className="text-4xl md:text-6xl font-bold tracking-tight mb-6 text-white leading-[1.1]">
            Stop losing money on uncontrolled AI agents.
          </h2>
          <p className="text-lg text-zinc-400 mb-4" style={{ fontWeight: 300 }}>
            The simple, powerful platform that lets any company build AI workflows, stay in control, and never get surprised by the bill.
          </p>
          <p className="text-xs text-zinc-600 tracking-wider uppercase mb-10">$29/month flat &middot; No per-task fees &middot; All five systems included</p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <Link
              to="/login"
              className="group flex items-center gap-2 bg-white text-black font-semibold px-8 py-4 rounded-full text-base hover:bg-zinc-100 transition-all duration-300 hover:shadow-[0_0_60px_rgba(124,58,237,0.2)]"
            >
              Start building free
              <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
            </Link>
            <Link
              to="/pricing"
              className="text-zinc-400 hover:text-white font-medium px-8 py-4 rounded-full border border-white/10 hover:border-white/20 transition-all duration-300"
            >
              View pricing
            </Link>
          </div>
        </Reveal>
      </section>

      {/* ─────── FOOTER ─────── */}
      <footer className="border-t border-white/[0.04] py-16 px-6">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-8">
          <div className="flex items-center gap-3">
            <Logo size={22} />
            <span className="font-semibold text-white">Stryda</span>
          </div>
          <div className="flex items-center gap-10 text-sm text-zinc-600">
            <Link to="/features" className="hover:text-white transition-colors duration-300">Features</Link>
            <Link to="/pricing" className="hover:text-white transition-colors duration-300">Pricing</Link>
            <Link to="/how-it-works" className="hover:text-white transition-colors duration-300">How It Works</Link>
            <Link to="/docs" className="hover:text-white transition-colors duration-300">Docs</Link>
          </div>
          <p className="text-xs text-zinc-700">&copy; 2025 Stryda Inc.</p>
        </div>
      </footer>
    </div>
  );
}
