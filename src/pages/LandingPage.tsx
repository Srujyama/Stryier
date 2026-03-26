import { Link } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import {
  Zap, Shield, DollarSign, ArrowRight, Star, Play,
  GitBranch, Bot, ChevronRight, Sparkles,
} from 'lucide-react';
import LandingNav from './landing/LandingNav';

export default function LandingPage() {
  const { guestLogin, loading, error } = useAuthStore();

  const handleDemo = async () => {
    console.log('%c[LANDING] Try Demo clicked', 'color: #f59e0b; font-weight: bold;');
    await guestLogin();
    console.log('%c[LANDING] guestLogin() returned', 'color: #f59e0b; font-weight: bold;', 'error:', useAuthStore.getState().error);
  };

  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      <LandingNav />

      {/* ───── HERO ───── */}
      <section className="relative pt-20 pb-32 overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[600px] bg-gradient-to-b from-violet-600/20 via-indigo-600/10 to-transparent rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-7xl mx-auto px-6">
          <div className="flex justify-center mb-8">
            <div className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-full pl-2 pr-4 py-1.5 text-xs">
              <span className="bg-gradient-to-r from-violet-500 to-indigo-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">New</span>
              <span className="text-zinc-300">The control layer for AI agents</span>
              <ChevronRight size={12} className="text-zinc-500" />
            </div>
          </div>

          <h1 className="text-center text-5xl md:text-7xl lg:text-8xl font-bold tracking-tight leading-[0.95] mb-6">
            <span className="block text-white">Build, control, and</span>
            <span className="block bg-gradient-to-r from-violet-400 via-indigo-400 to-cyan-400 bg-clip-text text-transparent">budget AI agents</span>
          </h1>

          <p className="text-center text-lg md:text-xl text-zinc-400 max-w-2xl mx-auto mb-10 leading-relaxed">
            The first platform where workflow, human approval, and cost control live on the same canvas.
            Stop flying blind with your AI agents.
          </p>

          {/* Error display */}
          {error && (
            <div className="max-w-lg mx-auto mb-6 bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-xl text-sm text-center">
              {error}
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-16">
            <button onClick={handleDemo} disabled={loading}
              className="group flex items-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-semibold px-8 py-4 rounded-xl text-lg hover:shadow-lg hover:shadow-violet-600/25 transition-all disabled:opacity-50">
              <Play size={18} /> {loading ? 'Loading...' : 'Try live demo'} <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
            </button>
            <Link to="/login" className="flex items-center gap-2 text-zinc-400 hover:text-white font-medium px-6 py-4 rounded-xl border border-white/10 hover:border-white/20 transition-all">
              Create free account
            </Link>
          </div>

          <div className="flex flex-col items-center gap-4 mb-16">
            <div className="flex items-center gap-1">{[1,2,3,4,5].map(i => <Star key={i} size={16} className="text-amber-400 fill-amber-400" />)}</div>
            <p className="text-sm text-zinc-500">Trusted by <span className="text-zinc-300">500+ companies</span> running AI agents in production</p>
          </div>

          {/* Hero visual */}
          <div className="relative max-w-5xl mx-auto">
            <div className="absolute inset-0 bg-gradient-to-t from-[#0a0a0f] via-transparent to-transparent z-10 pointer-events-none" />
            <div className="bg-zinc-900/80 backdrop-blur-sm border border-white/10 rounded-2xl p-1 shadow-2xl shadow-black/50">
              <div className="bg-zinc-950 rounded-xl overflow-hidden">
                <div className="flex items-center gap-2 px-4 py-3 border-b border-white/5">
                  <div className="flex gap-1.5"><div className="w-3 h-3 rounded-full bg-red-500/80" /><div className="w-3 h-3 rounded-full bg-amber-500/80" /><div className="w-3 h-3 rounded-full bg-emerald-500/80" /></div>
                  <div className="flex-1 flex justify-center">              <div className="bg-zinc-800 rounded-lg px-4 py-1 text-xs text-zinc-500 font-mono">app.stryda.ai/workflows</div></div>
                </div>
                <div className="relative h-[380px] bg-[#0d0d14] overflow-hidden">
                  <div className="absolute inset-0 opacity-20" style={{backgroundImage: 'radial-gradient(circle, #333 1px, transparent 1px)', backgroundSize: '24px 24px'}} />
                  {[
                    { y: 20, icon: Zap, label: 'Refund Request', sub: 'Trigger', color: 'amber' },
                    { y: 110, icon: Bot, label: 'AI Classifies Ticket', sub: 'Claude Sonnet · ~$0.015', color: 'indigo' },
                    { y: 200, icon: GitBranch, label: 'AI Validates', sub: 'Claude Haiku · ~$0.002', color: 'purple', hitl: true },
                    { y: 290, icon: ArrowRight, label: 'Process Refund', sub: 'Output', color: 'emerald' },
                  ].map((n, i) => (
                    <div key={i} className="absolute left-1/2 -translate-x-1/2" style={{ top: n.y }}>
                      {i > 0 && <svg className="absolute -top-[34px] left-1/2 -translate-x-[1px] w-[2px] h-[34px]"><line x1="1" y1="0" x2="1" y2="34" stroke="#6366f1" strokeWidth="2" strokeDasharray="4 4" /></svg>}
                      <div className={`bg-${n.color}-500/10 border border-${n.color}-500/30 rounded-xl px-6 py-3 flex items-center gap-3 relative`}>
                        <n.icon size={16} className={`text-${n.color}-400`} />
                        <div><p className="text-sm font-semibold" style={{color: `var(--tw-${n.color}-200, #e2e8f0)`}}>{n.label}</p><p className="text-[10px] opacity-60">{n.sub}</p></div>
                        {n.hitl && <div className="absolute -right-2 -top-2 bg-amber-500 text-[9px] text-black font-bold px-1.5 py-0.5 rounded-full flex items-center gap-0.5"><Shield size={8} /> HITL</div>}
                      </div>
                    </div>
                  ))}
                  <div className="absolute top-4 right-4 bg-zinc-900/90 border border-white/10 rounded-xl p-4 w-44">
                    <div className="flex items-center gap-2 mb-2"><DollarSign size={12} className="text-emerald-400" /><span className="text-xs font-semibold text-zinc-300">Cost / run</span></div>
                    <p className="text-xl font-bold text-emerald-400">$0.032</p>
                    <div className="mt-2 h-1.5 bg-zinc-800 rounded-full overflow-hidden"><div className="h-full w-[32%] bg-emerald-500 rounded-full" /></div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ───── THREE FEATURES PREVIEW ───── */}
      <section className="py-20 border-t border-white/5">
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-4">Three problems. One tool.</h2>
            <p className="text-lg text-zinc-400">Every other tool solves one. Stryda solves all three together.</p>
          </div>
          <div className="grid grid-cols-3 gap-6 mb-8">
            {[
              { icon: GitBranch, title: 'Visual Workflow Builder', desc: 'Drag-and-drop canvas. Connect AI actions. No code. Deploy in minutes.', color: 'from-indigo-600 to-violet-600', border: 'border-indigo-500/20' },
              { icon: Shield, title: 'Human-in-the-Loop', desc: 'One toggle on any node. Agent pauses, sends context, waits for your OK.', color: 'from-amber-500 to-orange-500', border: 'border-amber-500/20' },
              { icon: DollarSign, title: 'Cost Control', desc: 'See costs live as you build. Set budgets. Auto-pause when limits hit.', color: 'from-emerald-500 to-cyan-500', border: 'border-emerald-500/20' },
            ].map(f => (
              <div key={f.title} className={`bg-zinc-900/50 border ${f.border} rounded-2xl p-6 hover:border-opacity-60 transition-all`}>
                <div className={`w-10 h-10 bg-gradient-to-br ${f.color} rounded-xl flex items-center justify-center mb-4`}><f.icon size={18} className="text-white" /></div>
                <h3 className="text-lg font-bold text-white mb-2">{f.title}</h3>
                <p className="text-sm text-zinc-400">{f.desc}</p>
              </div>
            ))}
          </div>
          <div className="text-center">
            <Link to="/features" className="inline-flex items-center gap-2 text-violet-400 hover:text-violet-300 font-medium transition-colors">
              <Sparkles size={14} /> See all features in detail <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </section>

      {/* ───── QUICK LINKS ───── */}
      <section className="py-16 border-t border-white/5">
        <div className="max-w-5xl mx-auto px-6 grid grid-cols-3 gap-6">
          {[
            { to: '/features', title: 'Features', desc: 'Deep dive into Workflow Builder, HITL, and Cost Control', color: 'from-indigo-500 to-violet-600' },
            { to: '/how-it-works', title: 'How It Works', desc: 'From zero to deployed in 5 minutes, step by step', color: 'from-amber-500 to-orange-600' },
            { to: '/pricing', title: 'Pricing', desc: 'Plans starting at $29/mo. Add-ons and marketplace.', color: 'from-emerald-500 to-cyan-600' },
          ].map(l => (
            <Link key={l.to} to={l.to} className="group bg-zinc-900/50 border border-white/5 rounded-2xl p-6 hover:border-violet-500/20 transition-all">
              <div className={`w-8 h-8 bg-gradient-to-br ${l.color} rounded-lg flex items-center justify-center mb-3`}><ArrowRight size={14} className="text-white" /></div>
              <h3 className="font-bold text-white group-hover:text-violet-300 transition-colors mb-1">{l.title}</h3>
              <p className="text-sm text-zinc-500">{l.desc}</p>
            </Link>
          ))}
        </div>
      </section>

      {/* ───── STATS ───── */}
      <section className="py-16 border-t border-white/5">
        <div className="max-w-7xl mx-auto px-6 grid grid-cols-4 gap-8 text-center">
          {[
            { value: '10x', label: 'cheaper than Zapier' },
            { value: '5 min', label: 'to deploy first agent' },
            { value: '99.9%', label: 'uptime SLA' },
            { value: '$29', label: '/mo starting price' },
          ].map(s => (
            <div key={s.label}><p className="text-3xl font-bold text-white mb-1">{s.value}</p><p className="text-sm text-zinc-500">{s.label}</p></div>
          ))}
        </div>
      </section>

      {/* ───── FINAL CTA ───── */}
      <section className="py-24 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-violet-600/10 via-indigo-600/5 to-transparent pointer-events-none" />
        <div className="relative z-10 max-w-3xl mx-auto px-6 text-center">
          <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-6">Stop losing money on<br />uncontrolled AI agents</h2>
          <p className="text-lg text-zinc-400 mb-10">Every week you wait, your agents are spending without budgets and acting without approvals.</p>
          <button onClick={handleDemo} disabled={loading}
            className="group inline-flex items-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-semibold px-8 py-4 rounded-xl text-lg hover:shadow-lg hover:shadow-violet-600/25 transition-all disabled:opacity-50">
            <Play size={18} /> {loading ? 'Loading...' : 'Try the live demo'} <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
          </button>
          <p className="text-sm text-zinc-600 mt-4">No credit card. No signup. Instant demo.</p>
        </div>
      </section>

      <footer className="border-t border-white/5 py-12">
        <div className="max-w-7xl mx-auto px-6 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-2"><div className="w-7 h-7 bg-gradient-to-br from-violet-500 to-indigo-600 rounded-lg flex items-center justify-center"><Zap size={14} className="text-white" /></div>              <span className="font-bold">Stryda</span></div>
          <div className="flex items-center gap-6 text-sm text-zinc-600">            <Link to="/features" className="hover:text-zinc-400 transition-colors">Features</Link><Link to="/how-it-works" className="hover:text-zinc-400 transition-colors">How It Works</Link><Link to="/pricing" className="hover:text-zinc-400 transition-colors">Pricing</Link><Link to="/login" className="hover:text-zinc-400 transition-colors">Sign In</Link></div>
          <p className="text-xs text-zinc-700">&copy; 2025 Stryda Inc.</p>
        </div>
      </footer>
    </div>
  );
}
