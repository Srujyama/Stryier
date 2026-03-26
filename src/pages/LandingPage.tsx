import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../stores/authStore';
import {
  Zap, Shield, DollarSign, ArrowRight, Check, Star, Play,
  GitBranch, Bot, ChevronRight, Sparkles, Lock, BarChart3,
  Users, Globe, Clock, MousePointer, Eye, TrendingUp,
} from 'lucide-react';
import clsx from 'clsx';

export default function LandingPage() {
  const navigate = useNavigate();
  const { guestLogin, loading } = useAuthStore();
  const [hoveredFeature, setHoveredFeature] = useState<number | null>(null);
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'annual'>('annual');

  const handleGuestDemo = async () => {
    try {
      await guestLogin();
      navigate('/dashboard');
    } catch { /* handled by store */ }
  };

  const handleGetStarted = () => {
    navigate('/login');
  };

  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white overflow-hidden">
      {/* ───── NAV ───── */}
      <nav className="relative z-50 border-b border-white/5">
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-gradient-to-br from-violet-500 to-indigo-600 rounded-lg flex items-center justify-center">
              <Zap size={16} className="text-white" />
            </div>
            <span className="text-lg font-bold tracking-tight">AgentFlow</span>
          </div>
          <div className="hidden md:flex items-center gap-8 text-sm text-zinc-400">
            <a href="#features" className="hover:text-white transition-colors">Features</a>
            <a href="#how-it-works" className="hover:text-white transition-colors">How it works</a>
            <a href="#pricing" className="hover:text-white transition-colors">Pricing</a>
            <a href="#comparison" className="hover:text-white transition-colors">vs Zapier</a>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={handleGetStarted}
              className="text-sm text-zinc-400 hover:text-white transition-colors px-3 py-1.5"
            >
              Sign in
            </button>
            <button
              onClick={handleGuestDemo}
              disabled={loading}
              className="text-sm bg-white text-black font-medium px-4 py-2 rounded-lg hover:bg-zinc-200 transition-colors disabled:opacity-50"
            >
              {loading ? 'Loading...' : 'Try Demo'}
            </button>
          </div>
        </div>
      </nav>

      {/* ───── HERO ───── */}
      <section className="relative pt-20 pb-32 overflow-hidden">
        {/* Gradient orbs */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[600px] bg-gradient-to-b from-violet-600/20 via-indigo-600/10 to-transparent rounded-full blur-3xl pointer-events-none" />
        <div className="absolute top-20 left-1/4 w-[400px] h-[400px] bg-violet-600/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute top-40 right-1/4 w-[300px] h-[300px] bg-indigo-600/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 max-w-7xl mx-auto px-6">
          {/* Badge */}
          <div className="flex justify-center mb-8">
            <div className="flex items-center gap-2 bg-white/5 border border-white/10 rounded-full pl-2 pr-4 py-1.5 text-xs">
              <span className="bg-gradient-to-r from-violet-500 to-indigo-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider">New</span>
              <span className="text-zinc-300">The control layer for AI agents</span>
              <ChevronRight size={12} className="text-zinc-500" />
            </div>
          </div>

          {/* Headline */}
          <h1 className="text-center text-5xl md:text-7xl lg:text-8xl font-bold tracking-tight leading-[0.95] mb-6">
            <span className="block text-white">Build, control, and</span>
            <span className="block bg-gradient-to-r from-violet-400 via-indigo-400 to-cyan-400 bg-clip-text text-transparent">
              budget AI agents
            </span>
          </h1>

          <p className="text-center text-lg md:text-xl text-zinc-400 max-w-2xl mx-auto mb-10 leading-relaxed">
            The first platform where workflow, human approval, and cost control
            live on the same canvas. Stop flying blind with your AI agents.
          </p>

          {/* CTA */}
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4 mb-16">
            <button
              onClick={handleGuestDemo}
              disabled={loading}
              className="group flex items-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-semibold px-8 py-4 rounded-xl text-lg hover:shadow-lg hover:shadow-violet-600/25 transition-all disabled:opacity-50"
            >
              <Play size={18} />
              {loading ? 'Creating demo...' : 'Try live demo'}
              <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
            </button>
            <button
              onClick={handleGetStarted}
              className="flex items-center gap-2 text-zinc-400 hover:text-white font-medium px-6 py-4 rounded-xl border border-white/10 hover:border-white/20 transition-all"
            >
              Create free account
            </button>
          </div>

          {/* Social proof */}
          <div className="flex flex-col items-center gap-4 mb-16">
            <div className="flex items-center gap-1">
              {[1,2,3,4,5].map(i => <Star key={i} size={16} className="text-amber-400 fill-amber-400" />)}
            </div>
            <p className="text-sm text-zinc-500">
              Trusted by teams at <span className="text-zinc-300">500+ companies</span> running AI agents in production
            </p>
          </div>

          {/* Hero visual — animated workflow preview */}
          <div className="relative max-w-5xl mx-auto">
            <div className="absolute inset-0 bg-gradient-to-t from-[#0a0a0f] via-transparent to-transparent z-10 pointer-events-none" />
            <div className="bg-zinc-900/80 backdrop-blur-sm border border-white/10 rounded-2xl p-1 shadow-2xl shadow-black/50">
              <div className="bg-zinc-950 rounded-xl overflow-hidden">
                {/* Fake browser bar */}
                <div className="flex items-center gap-2 px-4 py-3 border-b border-white/5">
                  <div className="flex gap-1.5">
                    <div className="w-3 h-3 rounded-full bg-red-500/80" />
                    <div className="w-3 h-3 rounded-full bg-amber-500/80" />
                    <div className="w-3 h-3 rounded-full bg-emerald-500/80" />
                  </div>
                  <div className="flex-1 flex justify-center">
                    <div className="bg-zinc-800 rounded-lg px-4 py-1 text-xs text-zinc-500 font-mono">
                      app.agentflow.ai/workflows
                    </div>
                  </div>
                </div>
                {/* Fake canvas */}
                <div className="relative h-[420px] bg-[#0d0d14] overflow-hidden">
                  {/* Dot grid */}
                  <div className="absolute inset-0 opacity-20" style={{backgroundImage: 'radial-gradient(circle, #333 1px, transparent 1px)', backgroundSize: '24px 24px'}} />

                  {/* Animated nodes */}
                  <div className="absolute top-8 left-1/2 -translate-x-1/2 animate-[fadeIn_0.5s_ease-out]">
                    <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-6 py-3 flex items-center gap-3">
                      <Zap size={16} className="text-amber-400" />
                      <div>
                        <p className="text-sm font-semibold text-amber-200">Refund Request</p>
                        <p className="text-[10px] text-amber-400/60">Trigger</p>
                      </div>
                    </div>
                  </div>

                  {/* Connection line */}
                  <svg className="absolute top-[76px] left-1/2 -translate-x-[1px] w-[2px] h-[40px]">
                    <line x1="1" y1="0" x2="1" y2="40" stroke="#6366f1" strokeWidth="2" strokeDasharray="4 4" className="animate-[dash_2s_linear_infinite]" />
                  </svg>

                  <div className="absolute top-[116px] left-1/2 -translate-x-1/2 animate-[fadeIn_0.8s_ease-out]">
                    <div className="bg-indigo-500/10 border border-indigo-500/30 rounded-xl px-6 py-3 flex items-center gap-3">
                      <Bot size={16} className="text-indigo-400" />
                      <div>
                        <p className="text-sm font-semibold text-indigo-200">AI Classifies Ticket</p>
                        <p className="text-[10px] text-indigo-400/60">Claude Sonnet  ·  ~$0.015</p>
                      </div>
                    </div>
                  </div>

                  <svg className="absolute top-[180px] left-1/2 -translate-x-[1px] w-[2px] h-[40px]">
                    <line x1="1" y1="0" x2="1" y2="40" stroke="#6366f1" strokeWidth="2" strokeDasharray="4 4" className="animate-[dash_2s_linear_infinite]" />
                  </svg>

                  <div className="absolute top-[220px] left-1/2 -translate-x-1/2 animate-[fadeIn_1.1s_ease-out]">
                    <div className="bg-purple-500/10 border border-purple-500/30 rounded-xl px-6 py-3 flex items-center gap-3 relative">
                      <GitBranch size={16} className="text-purple-400" />
                      <div>
                        <p className="text-sm font-semibold text-purple-200">AI Validates</p>
                        <p className="text-[10px] text-purple-400/60">Claude Haiku  ·  ~$0.002</p>
                      </div>
                      {/* HITL badge */}
                      <div className="absolute -right-2 -top-2 bg-amber-500 text-[9px] text-black font-bold px-1.5 py-0.5 rounded-full flex items-center gap-0.5">
                        <Shield size={8} /> HITL
                      </div>
                    </div>
                  </div>

                  <svg className="absolute top-[286px] left-1/2 -translate-x-[1px] w-[2px] h-[40px]">
                    <line x1="1" y1="0" x2="1" y2="40" stroke="#6366f1" strokeWidth="2" strokeDasharray="4 4" className="animate-[dash_2s_linear_infinite]" />
                  </svg>

                  <div className="absolute top-[326px] left-1/2 -translate-x-1/2 animate-[fadeIn_1.4s_ease-out]">
                    <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-6 py-3 flex items-center gap-3">
                      <ArrowRight size={16} className="text-emerald-400" />
                      <div>
                        <p className="text-sm font-semibold text-emerald-200">Process Refund</p>
                        <p className="text-[10px] text-emerald-400/60">Output</p>
                      </div>
                    </div>
                  </div>

                  {/* Cost meter overlay */}
                  <div className="absolute top-4 right-4 bg-zinc-900/90 backdrop-blur border border-white/10 rounded-xl p-4 w-48 animate-[fadeIn_1.6s_ease-out]">
                    <div className="flex items-center gap-2 mb-2">
                      <DollarSign size={12} className="text-emerald-400" />
                      <span className="text-xs font-semibold text-zinc-300">Cost / run</span>
                    </div>
                    <p className="text-xl font-bold text-emerald-400">$0.032</p>
                    <div className="mt-2 h-1.5 bg-zinc-800 rounded-full overflow-hidden">
                      <div className="h-full w-[32%] bg-gradient-to-r from-emerald-500 to-emerald-400 rounded-full" />
                    </div>
                    <p className="text-[10px] text-zinc-500 mt-1">Budget: $0.10/run</p>
                  </div>

                  {/* Approval overlay */}
                  <div className="absolute bottom-4 right-4 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 w-56 animate-[fadeIn_1.8s_ease-out]">
                    <div className="flex items-center gap-2 mb-2">
                      <Shield size={12} className="text-amber-400" />
                      <span className="text-xs font-semibold text-amber-300">Approval Required</span>
                    </div>
                    <p className="text-[11px] text-amber-200/80 mb-2">Refund $127.00 for Order #4821</p>
                    <div className="flex gap-2">
                      <div className="flex-1 bg-emerald-500/20 text-emerald-300 text-[10px] text-center py-1 rounded font-semibold">Approve</div>
                      <div className="flex-1 bg-red-500/20 text-red-300 text-[10px] text-center py-1 rounded font-semibold">Reject</div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* ───── LOGOS ───── */}
      <section className="border-y border-white/5 py-12">
        <div className="max-w-7xl mx-auto px-6">
          <p className="text-center text-xs text-zinc-600 uppercase tracking-widest mb-8">Powering agent workflows at</p>
          <div className="flex items-center justify-center gap-12 md:gap-16 text-zinc-600 flex-wrap">
            {['TechCorp', 'Quantum AI', 'DataSync', 'NexGen', 'CloudBase', 'AI Labs'].map(name => (
              <span key={name} className="text-lg font-bold tracking-wider opacity-40 hover:opacity-60 transition-opacity">{name}</span>
            ))}
          </div>
        </div>
      </section>

      {/* ───── THE PROBLEM ───── */}
      <section className="py-24">
        <div className="max-w-4xl mx-auto px-6 text-center">
          <h2 className="text-3xl md:text-5xl font-bold mb-6 tracking-tight">
            Your AI agents are <span className="text-red-400">flying blind</span>
          </h2>
          <p className="text-lg text-zinc-400 mb-12 leading-relaxed">
            Today, building an agent workflow means Zapier. Controlling it means a Slack bot hack.
            Tracking cost means digging through OpenAI billing. Three tools. None talking to each other.
          </p>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              { icon: MousePointer, title: 'Build in Zapier', desc: 'Visual workflow, but $299+/mo and no AI cost awareness', color: 'text-red-400 bg-red-500/10 border-red-500/20' },
              { icon: Lock, title: 'Hack approvals in Slack', desc: 'Custom bot, constantly breaking, no context for reviewers', color: 'text-red-400 bg-red-500/10 border-red-500/20' },
              { icon: Eye, title: 'Track costs... nowhere', desc: 'Manually match API calls to workflows. Miss the $400 bill.', color: 'text-red-400 bg-red-500/10 border-red-500/20' },
            ].map((item, i) => (
              <div key={i} className={clsx('border rounded-xl p-6 text-left', item.color)}>
                <item.icon size={24} className="mb-3" />
                <h3 className="font-semibold text-white mb-2">{item.title}</h3>
                <p className="text-sm text-zinc-400">{item.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ───── THE SOLUTION — 3 FEATURES ───── */}
      <section id="features" className="py-24 bg-gradient-to-b from-transparent via-violet-950/10 to-transparent">
        <div className="max-w-7xl mx-auto px-6">
          <div className="text-center mb-16">
            <div className="inline-flex items-center gap-2 bg-violet-500/10 border border-violet-500/20 rounded-full px-4 py-1.5 text-sm text-violet-300 mb-6">
              <Sparkles size={14} /> Three systems. One canvas.
            </div>
            <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-4">
              Everything your AI agents need
            </h2>
            <p className="text-lg text-zinc-400 max-w-2xl mx-auto">
              Build what they do. Control what they can do without asking.
              Limit what they can spend without stopping.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {[
              {
                icon: GitBranch,
                title: 'Visual Workflow Builder',
                desc: 'Drag-and-drop canvas. Connect AI actions, decisions, and outputs. No code required. Deploy in minutes.',
                color: 'from-indigo-600 to-violet-600',
                borderColor: 'border-indigo-500/20 hover:border-indigo-500/40',
                items: ['8 node types', 'Claude & GPT models', 'Drag-and-drop canvas', 'One-click deploy'],
              },
              {
                icon: Shield,
                title: 'Human-in-the-Loop',
                desc: 'One toggle on any node. Agent pauses, sends context, waits for approval. Same mechanism for HITL and budget.',
                color: 'from-amber-500 to-orange-500',
                borderColor: 'border-amber-500/20 hover:border-amber-500/40',
                items: ['One-click approval gates', 'Full execution context', 'Timeout & escalation', 'Email / Slack / In-app'],
              },
              {
                icon: DollarSign,
                title: 'Cost Control',
                desc: 'See cost estimates live as you build. Set budgets per-run and monthly. Auto-pause when limits are hit.',
                color: 'from-emerald-500 to-cyan-500',
                borderColor: 'border-emerald-500/20 hover:border-emerald-500/40',
                items: ['Real-time cost estimate', 'Per-run budget caps', 'Monthly spend limits', 'Spend by model/workflow'],
              },
            ].map((feature, i) => (
              <div
                key={i}
                className={clsx(
                  'relative bg-zinc-900/50 border rounded-2xl p-8 transition-all duration-300 group',
                  feature.borderColor,
                  hoveredFeature === i && 'scale-[1.02] shadow-xl'
                )}
                onMouseEnter={() => setHoveredFeature(i)}
                onMouseLeave={() => setHoveredFeature(null)}
              >
                <div className={clsx('w-12 h-12 rounded-xl bg-gradient-to-br flex items-center justify-center mb-6', feature.color)}>
                  <feature.icon size={22} className="text-white" />
                </div>
                <h3 className="text-xl font-bold text-white mb-3">{feature.title}</h3>
                <p className="text-sm text-zinc-400 mb-6 leading-relaxed">{feature.desc}</p>
                <ul className="space-y-2">
                  {feature.items.map((item) => (
                    <li key={item} className="flex items-center gap-2 text-sm text-zinc-300">
                      <Check size={14} className="text-emerald-400 shrink-0" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ───── HOW IT WORKS ───── */}
      <section id="how-it-works" className="py-24">
        <div className="max-w-5xl mx-auto px-6">
          <div className="text-center mb-16">
            <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-4">
              From zero to deployed in 5 minutes
            </h2>
            <p className="text-lg text-zinc-400">Not 5 hours. Not 5 sprints. Five minutes.</p>
          </div>

          <div className="space-y-0">
            {[
              {
                step: '01',
                title: 'Open the canvas',
                desc: 'Drag trigger, AI, decision, and output nodes. Connect them. Your workflow is alive.',
                color: 'from-violet-500 to-indigo-500',
              },
              {
                step: '02',
                title: 'Toggle approval gates',
                desc: 'Click any node. Toggle "Require Human Approval." Set who gets notified and what they see. One click.',
                color: 'from-amber-500 to-orange-500',
              },
              {
                step: '03',
                title: 'Set the budget',
                desc: 'The cost meter updates live as you build. Drag the budget slider. If a run exceeds it — auto-pause, ask a human.',
                color: 'from-emerald-500 to-cyan-500',
              },
              {
                step: '04',
                title: 'Hit deploy',
                desc: "That's it. Your agent is live, controlled, and budgeted. Watch it work from the unified dashboard.",
                color: 'from-indigo-500 to-violet-500',
              },
            ].map((item, i) => (
              <div key={i} className="flex gap-8 items-start py-8 group">
                <div className="shrink-0 w-16 text-center">
                  <span className={clsx('text-3xl font-black bg-gradient-to-b bg-clip-text text-transparent', item.color)}>
                    {item.step}
                  </span>
                  {i < 3 && <div className="w-px h-12 bg-zinc-800 mx-auto mt-2" />}
                </div>
                <div>
                  <h3 className="text-xl font-bold text-white mb-2 group-hover:text-violet-300 transition-colors">{item.title}</h3>
                  <p className="text-zinc-400 leading-relaxed">{item.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ───── COMPARISON TABLE ───── */}
      <section id="comparison" className="py-24 bg-gradient-to-b from-transparent via-indigo-950/10 to-transparent">
        <div className="max-w-5xl mx-auto px-6">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-4">
              Why teams switch from Zapier
            </h2>
            <p className="text-lg text-zinc-400">The comparison nobody else wants you to see</p>
          </div>

          <div className="bg-zinc-900/50 border border-white/10 rounded-2xl overflow-hidden">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/5">
                  <th className="text-left p-4 text-zinc-500 font-medium">Feature</th>
                  <th className="p-4 text-center">
                    <div className="flex items-center justify-center gap-2">
                      <div className="w-6 h-6 bg-gradient-to-br from-violet-500 to-indigo-600 rounded flex items-center justify-center">
                        <Zap size={12} />
                      </div>
                      <span className="font-bold text-white">AgentFlow</span>
                    </div>
                  </th>
                  <th className="p-4 text-center text-zinc-400">Zapier</th>
                  <th className="p-4 text-center text-zinc-400">Relay.app</th>
                  <th className="p-4 text-center text-zinc-400">n8n</th>
                </tr>
              </thead>
              <tbody>
                {[
                  ['Visual workflow builder', true, true, true, true],
                  ['Human-in-the-loop', true, false, true, 'Partial'],
                  ['Real-time cost tracking', true, false, false, false],
                  ['Per-run budget caps', true, false, false, false],
                  ['Live cost on canvas', true, false, false, false],
                  ['No-code friendly', true, true, true, false],
                  ['AI-native (Claude/GPT)', true, 'Partial', 'Partial', 'Partial'],
                  ['Flat pricing', true, false, true, true],
                  ['Template library', true, true, false, true],
                  ['Starting price', '$29/mo', '$299/mo', '$Free+', '$Free+'],
                ].map((row, i) => (
                  <tr key={i} className="border-b border-white/5 hover:bg-white/[0.02]">
                    <td className="p-4 text-zinc-300 font-medium">{row[0] as string}</td>
                    {[row[1], row[2], row[3], row[4]].map((val, j) => (
                      <td key={j} className="p-4 text-center">
                        {val === true ? (
                          <Check size={16} className={j === 0 ? 'text-emerald-400 mx-auto' : 'text-zinc-600 mx-auto'} />
                        ) : val === false ? (
                          <span className="text-zinc-700">—</span>
                        ) : (
                          <span className={j === 0 ? 'text-white font-bold' : 'text-zinc-500'}>{val as string}</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* ───── PRICING ───── */}
      <section id="pricing" className="py-24">
        <div className="max-w-5xl mx-auto px-6">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-4">
              Simple, flat pricing
            </h2>
            <p className="text-lg text-zinc-400 mb-8">No per-task fees. No surprise bills. No BS.</p>

            {/* Billing toggle */}
            <div className="inline-flex bg-zinc-900 rounded-lg p-1 border border-white/10">
              <button
                onClick={() => setBillingCycle('monthly')}
                className={clsx('px-4 py-2 rounded-md text-sm font-medium transition-colors', billingCycle === 'monthly' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white')}
              >
                Monthly
              </button>
              <button
                onClick={() => setBillingCycle('annual')}
                className={clsx('px-4 py-2 rounded-md text-sm font-medium transition-colors', billingCycle === 'annual' ? 'bg-white text-black' : 'text-zinc-400 hover:text-white')}
              >
                Annual <span className="text-emerald-400 text-xs ml-1">-20%</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            {[
              {
                name: 'Starter',
                price: billingCycle === 'annual' ? 23 : 29,
                desc: 'For individuals and small teams',
                features: ['5 workflows', '1,000 runs/mo', 'All node types', 'HITL approvals', 'Cost dashboard', 'Email support'],
                cta: 'Start free trial',
                highlight: false,
              },
              {
                name: 'Pro',
                price: billingCycle === 'annual' ? 79 : 99,
                desc: 'For growing teams with production agents',
                features: ['Unlimited workflows', '25,000 runs/mo', 'All node types', 'Advanced HITL', 'Full cost analytics', 'Template library', 'Priority support', 'Team collaboration'],
                cta: 'Start free trial',
                highlight: true,
              },
              {
                name: 'Enterprise',
                price: null,
                desc: 'For large-scale agent operations',
                features: ['Unlimited everything', 'Custom integrations', 'SSO / SAML', 'Dedicated support', 'SLA guarantee', 'On-prem option', 'Custom model routing', 'Audit logs'],
                cta: 'Talk to sales',
                highlight: false,
              },
            ].map((plan) => (
              <div
                key={plan.name}
                className={clsx(
                  'border rounded-2xl p-8 transition-all relative',
                  plan.highlight
                    ? 'bg-gradient-to-b from-violet-950/50 to-zinc-900/50 border-violet-500/30 shadow-lg shadow-violet-600/10'
                    : 'bg-zinc-900/30 border-white/10'
                )}
              >
                {plan.highlight && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-gradient-to-r from-violet-500 to-indigo-500 text-white text-xs font-bold px-4 py-1 rounded-full">
                    Most Popular
                  </div>
                )}
                <h3 className="text-lg font-bold text-white mb-1">{plan.name}</h3>
                <p className="text-sm text-zinc-500 mb-4">{plan.desc}</p>
                <div className="mb-6">
                  {plan.price !== null ? (
                    <div className="flex items-baseline gap-1">
                      <span className="text-4xl font-bold text-white">${plan.price}</span>
                      <span className="text-zinc-500">/mo</span>
                    </div>
                  ) : (
                    <span className="text-4xl font-bold text-white">Custom</span>
                  )}
                </div>
                <button
                  onClick={handleGuestDemo}
                  className={clsx(
                    'w-full py-3 rounded-xl font-semibold text-sm transition-colors mb-6',
                    plan.highlight
                      ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white hover:shadow-lg hover:shadow-violet-600/25'
                      : 'bg-white/5 text-white border border-white/10 hover:bg-white/10'
                  )}
                >
                  {plan.cta}
                </button>
                <ul className="space-y-3">
                  {plan.features.map((f) => (
                    <li key={f} className="flex items-center gap-2 text-sm text-zinc-400">
                      <Check size={14} className="text-violet-400 shrink-0" />
                      {f}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ───── STATS ───── */}
      <section className="py-16 border-y border-white/5">
        <div className="max-w-7xl mx-auto px-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-8 text-center">
            {[
              { value: '10x', label: 'cheaper than Zapier', icon: TrendingUp },
              { value: '5 min', label: 'to deploy first agent', icon: Clock },
              { value: '99.9%', label: 'uptime SLA', icon: Globe },
              { value: '2,400+', label: 'workflow templates', icon: Users },
            ].map(stat => (
              <div key={stat.label}>
                <stat.icon size={20} className="text-violet-400 mx-auto mb-3" />
                <p className="text-3xl md:text-4xl font-bold text-white mb-1">{stat.value}</p>
                <p className="text-sm text-zinc-500">{stat.label}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ───── FINAL CTA ───── */}
      <section className="py-24 relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-b from-violet-600/10 via-indigo-600/5 to-transparent pointer-events-none" />
        <div className="relative z-10 max-w-3xl mx-auto px-6 text-center">
          <h2 className="text-3xl md:text-5xl font-bold tracking-tight mb-6">
            Stop losing money on<br />uncontrolled AI agents
          </h2>
          <p className="text-lg text-zinc-400 mb-10">
            The window is 12-18 months. Every week you wait, your agents are spending
            without budgets, acting without approvals, and running without visibility.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
            <button
              onClick={handleGuestDemo}
              disabled={loading}
              className="group flex items-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-semibold px-8 py-4 rounded-xl text-lg hover:shadow-lg hover:shadow-violet-600/25 transition-all disabled:opacity-50"
            >
              <Play size={18} />
              {loading ? 'Loading...' : 'Try the live demo'}
              <ArrowRight size={16} className="group-hover:translate-x-1 transition-transform" />
            </button>
            <p className="text-sm text-zinc-600">No credit card required. Demo in 10 seconds.</p>
          </div>
        </div>
      </section>

      {/* ───── FOOTER ───── */}
      <footer className="border-t border-white/5 py-12">
        <div className="max-w-7xl mx-auto px-6">
          <div className="flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-2">
              <div className="w-7 h-7 bg-gradient-to-br from-violet-500 to-indigo-600 rounded-lg flex items-center justify-center">
                <Zap size={14} className="text-white" />
              </div>
              <span className="font-bold">AgentFlow</span>
            </div>
            <div className="flex items-center gap-6 text-sm text-zinc-600">
              <span>Privacy</span>
              <span>Terms</span>
              <span>Status</span>
              <span>Docs</span>
            </div>
            <p className="text-xs text-zinc-700">&copy; 2025 AgentFlow Inc.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
