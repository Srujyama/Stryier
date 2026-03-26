import { Link } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import {
  ArrowRight, Play, Check, GitBranch, Shield, DollarSign,
  Bot, Zap, Clock, Webhook, BarChart3, Users, Lock, BookOpen,
  ChevronRight, Sparkles, Globe, Layers,
} from 'lucide-react';

function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none">
      <rect x="22" y="4" width="20" height="16" rx="4" fill="#2D8CFF"/>
      <path d="M32 20L32 30" stroke="#1a1a2e" strokeWidth="3.5" strokeLinecap="round"/>
      <path d="M14 30L50 30" stroke="#1a1a2e" strokeWidth="3.5" strokeLinecap="round"/>
      <path d="M14 30L14 40" stroke="#1a1a2e" strokeWidth="3.5" strokeLinecap="round"/>
      <path d="M50 30L50 40" stroke="#1a1a2e" strokeWidth="3.5" strokeLinecap="round"/>
      <rect x="4" y="40" width="20" height="16" rx="4" fill="#34C759"/>
      <rect x="40" y="40" width="20" height="16" rx="4" fill="#7B61FF"/>
    </svg>
  );
}

export default function LandingPage() {
  const { guestLogin, loading, error } = useAuthStore();

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* ── Nav ── */}
      <nav className="sticky top-0 z-50 bg-white/80 backdrop-blur-lg border-b border-slate-100">
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <Logo size={28} />
            <span className="text-lg font-bold tracking-tight">Stryda</span>
          </Link>
          <div className="hidden md:flex items-center gap-8 text-sm text-slate-600">
            <Link to="/features" className="hover:text-slate-900 transition-colors">Features</Link>
            <Link to="/pricing" className="hover:text-slate-900 transition-colors">Pricing</Link>
            <Link to="/docs" className="hover:text-slate-900 transition-colors">Docs</Link>
          </div>
          <div className="flex items-center gap-3">
            <Link to="/login" className="text-sm text-slate-600 hover:text-slate-900 px-3 py-2 transition-colors">Log in</Link>
            <Link to="/login" className="text-sm bg-slate-900 text-white font-medium px-4 py-2 rounded-lg hover:bg-slate-800 transition-colors">
              Start free
            </Link>
          </div>
        </div>
      </nav>

      {/* ── Hero ── */}
      <section className="pt-20 pb-24 px-6">
        <div className="max-w-3xl mx-auto text-center">
          <div className="inline-flex items-center gap-2 bg-violet-50 text-violet-700 text-sm font-medium px-4 py-1.5 rounded-full mb-8">
            <Sparkles size={14} />
            Workflow + Approval + Cost Control — in one place
          </div>
          <h1 className="text-5xl md:text-6xl font-bold tracking-tight leading-[1.1] mb-6 text-slate-900">
            Build AI agents<br />your team can trust
          </h1>
          <p className="text-xl text-slate-500 leading-relaxed mb-10 max-w-2xl mx-auto">
            The visual platform for building, controlling, and budgeting AI agent workflows.
            No code required. $29/month flat.
          </p>

          {error && (
            <div className="max-w-md mx-auto mb-6 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-lg text-sm">
              {error}
            </div>
          )}

          <div className="flex flex-col sm:flex-row items-center justify-center gap-3 mb-6">
            <Link to="/login" className="flex items-center gap-2 bg-slate-900 text-white font-medium px-6 py-3 rounded-lg hover:bg-slate-800 transition-colors text-base">
              Start building free <ArrowRight size={16} />
            </Link>
            <button
              onClick={() => guestLogin()}
              disabled={loading}
              className="flex items-center gap-2 bg-white text-slate-700 font-medium px-6 py-3 rounded-lg border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition-colors text-base disabled:opacity-50"
            >
              <Play size={16} /> {loading ? 'Loading...' : 'Try demo'}
            </button>
          </div>
          <p className="text-sm text-slate-400">No credit card required. Free tier available.</p>
        </div>
      </section>

      {/* ── Product screenshot placeholder ── */}
      <section className="px-6 pb-24">
        <div className="max-w-5xl mx-auto">
          <div className="bg-slate-50 border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
            <div className="flex items-center gap-2 px-4 py-3 bg-white border-b border-slate-100">
              <div className="flex gap-1.5">
                <div className="w-3 h-3 rounded-full bg-slate-200" />
                <div className="w-3 h-3 rounded-full bg-slate-200" />
                <div className="w-3 h-3 rounded-full bg-slate-200" />
              </div>
              <div className="flex-1 text-center">
                <span className="text-xs text-slate-400 font-mono">app.stryda.ai</span>
              </div>
            </div>
            {/* Canvas preview */}
            <div className="p-8 flex items-center justify-center min-h-[400px] relative">
              <div className="flex flex-col items-center gap-3 w-full max-w-sm">
                {[
                  { icon: Zap, label: 'New support ticket', sub: 'Trigger', bg: 'bg-amber-50 border-amber-200 text-amber-700' },
                  { icon: Bot, label: 'AI classifies urgency', sub: 'Claude Sonnet', bg: 'bg-blue-50 border-blue-200 text-blue-700' },
                  { icon: Shield, label: 'Manager approves escalation', sub: 'HITL Gate', bg: 'bg-violet-50 border-violet-200 text-violet-700' },
                  { icon: ArrowRight, label: 'Route to team', sub: 'Output', bg: 'bg-emerald-50 border-emerald-200 text-emerald-700' },
                ].map((n, i) => (
                  <div key={i} className="w-full">
                    {i > 0 && <div className="w-px h-3 bg-slate-300 mx-auto mb-3" />}
                    <div className={`flex items-center gap-3 px-4 py-3 rounded-xl border ${n.bg}`}>
                      <n.icon size={18} />
                      <div><p className="text-sm font-semibold">{n.label}</p><p className="text-xs opacity-60">{n.sub}</p></div>
                    </div>
                  </div>
                ))}
              </div>
              {/* Cost sidebar */}
              <div className="absolute top-8 right-8 bg-white border border-slate-200 rounded-xl p-4 w-48 shadow-sm">
                <p className="text-xs text-slate-500 mb-1">Estimated cost per run</p>
                <p className="text-2xl font-bold text-slate-900">$0.03</p>
                <div className="mt-2 h-1.5 bg-slate-100 rounded-full"><div className="h-full w-[30%] bg-emerald-500 rounded-full" /></div>
                <p className="text-[10px] text-slate-400 mt-1">Budget: $0.10/run</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ── Three pillars ── */}
      <section className="py-24 px-6 bg-slate-50">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-4">Three problems. One platform.</h2>
            <p className="text-lg text-slate-500 max-w-2xl mx-auto">Every company running AI agents needs these three things. Nobody else bundles them together.</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            {[
              {
                icon: GitBranch, color: 'bg-blue-100 text-blue-600',
                title: 'Visual workflow builder',
                desc: 'Drag and drop AI actions, decisions, and logic onto a canvas. Connect them with arrows. Deploy in minutes. No engineering required.',
                items: ['8 node types', 'Claude & GPT built in', 'Webhooks & HTTP', 'Scheduling & cron'],
              },
              {
                icon: Shield, color: 'bg-violet-100 text-violet-600',
                title: 'Human-in-the-loop',
                desc: 'Toggle approval gates on any step. Your agent pauses, shows context, and waits for a human to approve before continuing.',
                items: ['One-click toggle', 'Full execution context', 'Slack & email alerts', 'Timeout escalation'],
              },
              {
                icon: DollarSign, color: 'bg-emerald-100 text-emerald-600',
                title: 'Cost control',
                desc: 'See what every workflow costs as you build it. Set per-run budgets. When a run gets expensive, it pauses automatically.',
                items: ['Live cost on canvas', 'Per-run budget caps', 'Monthly spend limits', 'Per-model breakdown'],
              },
            ].map((f) => (
              <div key={f.title} className="bg-white rounded-2xl p-8 border border-slate-200">
                <div className={`w-12 h-12 rounded-xl flex items-center justify-center mb-5 ${f.color}`}>
                  <f.icon size={22} />
                </div>
                <h3 className="text-xl font-bold mb-3">{f.title}</h3>
                <p className="text-slate-500 mb-5 leading-relaxed">{f.desc}</p>
                <ul className="space-y-2">
                  {f.items.map((item) => (
                    <li key={item} className="flex items-center gap-2 text-sm text-slate-600">
                      <Check size={14} className="text-emerald-500 shrink-0" /> {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── How it works ── */}
      <section className="py-24 px-6">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-4">Up and running in five minutes</h2>
            <p className="text-lg text-slate-500">Not five hours. Not five sprints.</p>
          </div>
          <div className="space-y-12">
            {[
              { step: '1', title: 'Open the canvas', desc: 'Drag trigger, AI, and output nodes onto the visual editor. Connect them.' },
              { step: '2', title: 'Set approval gates', desc: 'Click any node. Toggle "Require approval." Choose who gets notified.' },
              { step: '3', title: 'Set the budget', desc: 'The cost meter shows the estimate. Set a cap. Overages auto-pause.' },
              { step: '4', title: 'Deploy', desc: 'Hit deploy. Your agent runs, controlled and budgeted. Monitor from the dashboard.' },
            ].map((s) => (
              <div key={s.step} className="flex gap-6 items-start">
                <div className="w-10 h-10 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm font-bold shrink-0">{s.step}</div>
                <div>
                  <h3 className="text-lg font-bold mb-1">{s.title}</h3>
                  <p className="text-slate-500">{s.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Node types ── */}
      <section className="py-24 px-6 bg-slate-50">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold tracking-tight mb-4">Everything you need to build agents</h2>
            <p className="text-lg text-slate-500">8 node types. Two AI providers. Unlimited workflows.</p>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {[
              { icon: Zap, label: 'Trigger', desc: 'Webhook, schedule, or manual', color: 'text-amber-600 bg-amber-50' },
              { icon: Bot, label: 'AI Action', desc: 'Claude or GPT processes data', color: 'text-blue-600 bg-blue-50' },
              { icon: GitBranch, label: 'AI Decision', desc: 'AI routes based on content', color: 'text-violet-600 bg-violet-50' },
              { icon: Layers, label: 'AI Transform', desc: 'Reshape and enrich data', color: 'text-cyan-600 bg-cyan-50' },
              { icon: GitBranch, label: 'Condition', desc: 'If/else branching logic', color: 'text-orange-600 bg-orange-50' },
              { icon: Webhook, label: 'HTTP Request', desc: 'Call any external API', color: 'text-indigo-600 bg-indigo-50' },
              { icon: Clock, label: 'Delay', desc: 'Wait before next step', color: 'text-slate-600 bg-slate-100' },
              { icon: ArrowRight, label: 'Output', desc: 'Send results anywhere', color: 'text-emerald-600 bg-emerald-50' },
            ].map((n) => (
              <div key={n.label} className={`flex items-center gap-3 p-4 rounded-xl border border-slate-200 bg-white`}>
                <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${n.color}`}><n.icon size={18} /></div>
                <div><p className="text-sm font-semibold text-slate-900">{n.label}</p><p className="text-xs text-slate-500">{n.desc}</p></div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── Comparison ── */}
      <section className="py-24 px-6">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl font-bold tracking-tight mb-4">How Stryda compares</h2>
          </div>
          <div className="border border-slate-200 rounded-2xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50">
                  <th className="text-left p-4 font-medium text-slate-500">Feature</th>
                  <th className="p-4 text-center font-bold text-slate-900">Stryda</th>
                  <th className="p-4 text-center text-slate-500">Zapier</th>
                  <th className="p-4 text-center text-slate-500">n8n</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['Visual workflow builder', true, true, true],
                  ['Human-in-the-loop', true, false, 'Partial'],
                  ['Real-time cost tracking', true, false, false],
                  ['Budget caps (auto-pause)', true, false, false],
                  ['No-code friendly', true, true, false],
                  ['AI-native (Claude + GPT)', true, 'Partial', 'Partial'],
                  ['Flat pricing', true, false, true],
                  ['Starting price', '$29/mo', '$299/mo', '$Free+'],
                ].map((row, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className="p-4 text-slate-700">{row[0] as string}</td>
                    {[row[1], row[2], row[3]].map((val, j) => (
                      <td key={j} className="p-4 text-center">
                        {val === true ? <Check size={16} className={j === 0 ? 'text-emerald-500 mx-auto' : 'text-slate-300 mx-auto'} /> :
                         val === false ? <span className="text-slate-300">&mdash;</span> :
                         <span className={j === 0 ? 'font-bold text-slate-900' : 'text-slate-500'}>{val as string}</span>}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ── CTA ── */}
      <section className="py-24 px-6 bg-slate-900 text-white">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="text-3xl md:text-4xl font-bold tracking-tight mb-4">Ready to control your AI agents?</h2>
          <p className="text-lg text-slate-400 mb-8">Start building workflows in minutes. No credit card required.</p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link to="/login" className="flex items-center gap-2 bg-white text-slate-900 font-medium px-6 py-3 rounded-lg hover:bg-slate-100 transition-colors">
              Start building free <ArrowRight size={16} />
            </Link>
            <Link to="/docs" className="flex items-center gap-2 text-slate-400 hover:text-white font-medium px-6 py-3 rounded-lg border border-slate-700 hover:border-slate-600 transition-colors">
              <BookOpen size={16} /> Read the docs
            </Link>
          </div>
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className="py-12 px-6 border-t border-slate-100">
        <div className="max-w-6xl mx-auto flex flex-col md:flex-row items-center justify-between gap-8">
          <div className="flex items-center gap-2.5">
            <Logo size={22} />
            <span className="font-bold text-slate-900">Stryda</span>
          </div>
          <div className="flex items-center gap-8 text-sm text-slate-500">
            <Link to="/features" className="hover:text-slate-900 transition-colors">Features</Link>
            <Link to="/pricing" className="hover:text-slate-900 transition-colors">Pricing</Link>
            <Link to="/docs" className="hover:text-slate-900 transition-colors">Docs</Link>
            <Link to="/how-it-works" className="hover:text-slate-900 transition-colors">How It Works</Link>
          </div>
          <p className="text-sm text-slate-400">&copy; 2025 Stryda Inc.</p>
        </div>
      </footer>
    </div>
  );
}
