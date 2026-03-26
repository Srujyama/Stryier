import { GitBranch, Shield, DollarSign, Check, Bot, Zap, Eye, BarChart3, Users, Lock, Sparkles } from 'lucide-react';
import LandingNav from './LandingNav';

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      <LandingNav />

      <section className="pt-20 pb-16 text-center max-w-4xl mx-auto px-6">
        <div className="inline-flex items-center gap-2 bg-violet-500/10 border border-violet-500/20 rounded-full px-4 py-1.5 text-sm text-violet-300 mb-6">
          <Sparkles size={14} /> Three systems. One canvas.
        </div>
        <h1 className="text-4xl md:text-6xl font-bold tracking-tight mb-6">
          Everything your<br />AI agents need
        </h1>
        <p className="text-lg text-zinc-400 max-w-2xl mx-auto">
          Build what they do. Control what they can do without asking. Limit what they can spend without stopping.
        </p>
      </section>

      {/* Feature 1 — Workflow Builder */}
      <section className="py-20 border-t border-white/5">
        <div className="max-w-6xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <div className="w-12 h-12 bg-gradient-to-br from-indigo-500 to-violet-600 rounded-xl flex items-center justify-center mb-6">
              <GitBranch size={22} className="text-white" />
            </div>
            <h2 className="text-3xl font-bold mb-4">Visual Workflow Builder</h2>
            <p className="text-zinc-400 mb-6 leading-relaxed">
              Imagine a whiteboard. Drag boxes onto it. Each box is a step your agent takes.
              "Receive email → Read it with AI → Decide if urgent → Route accordingly."
              Connect with arrows. Deploy. No code. Anyone can do it.
            </p>
            <ul className="space-y-3">
              {['8 node types: trigger, AI action, AI decision, condition, output, and more', 'Claude and GPT models built in — pick per node', 'Drag-and-drop canvas with real-time cost preview', 'Deploy in 5 minutes, not 5 sprints'].map(f => (
                <li key={f} className="flex items-start gap-2 text-sm text-zinc-300"><Check size={16} className="text-emerald-400 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
          <div className="bg-zinc-900/50 border border-white/10 rounded-2xl p-6">
            <div className="space-y-3">
              {[
                { icon: Zap, label: 'Receive Email', color: 'text-amber-400 bg-amber-500/10 border-amber-500/30', type: 'Trigger' },
                { icon: Bot, label: 'AI Reads & Classifies', color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30', type: 'Claude Sonnet' },
                { icon: GitBranch, label: 'Urgent?', color: 'text-purple-400 bg-purple-500/10 border-purple-500/30', type: 'AI Decision' },
                { icon: Bot, label: 'Draft Reply', color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30', type: 'Claude Haiku' },
              ].map((n, i) => (
                <div key={i} className="flex items-center gap-3">
                  <div className="w-8 text-center text-zinc-700 text-xs">{i > 0 ? '↓' : ''}</div>
                  <div className={`flex-1 flex items-center gap-3 px-4 py-3 rounded-xl border ${n.color}`}>
                    <n.icon size={16} />
                    <div><p className="text-sm font-semibold">{n.label}</p><p className="text-[10px] opacity-60">{n.type}</p></div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Feature 2 — HITL */}
      <section className="py-20 border-t border-white/5 bg-gradient-to-b from-transparent via-amber-950/5 to-transparent">
        <div className="max-w-6xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div className="order-2 lg:order-1 bg-zinc-900/50 border border-white/10 rounded-2xl p-6">
            <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-4 mb-4">
              <div className="flex items-center gap-2 mb-2"><Shield size={14} className="text-amber-400" /><span className="text-sm font-semibold text-amber-300">Approval Required</span></div>
              <p className="text-xs text-zinc-400 mb-3">Your refund agent wants to process a $289 refund for Acme Corp. Product defect within warranty period.</p>
              <div className="flex gap-2">
                <div className="flex-1 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-center py-2 rounded-lg text-sm font-semibold">Approve</div>
                <div className="flex-1 bg-red-500/10 text-red-400 border border-red-500/20 text-center py-2 rounded-lg text-sm font-semibold">Reject</div>
              </div>
            </div>
            <p className="text-xs text-zinc-600 text-center">The agent pauses here. You decide. It continues or stops.</p>
          </div>
          <div className="order-1 lg:order-2">
            <div className="w-12 h-12 bg-gradient-to-br from-amber-500 to-orange-600 rounded-xl flex items-center justify-center mb-6">
              <Shield size={22} className="text-white" />
            </div>
            <h2 className="text-3xl font-bold mb-4">Human-in-the-Loop</h2>
            <p className="text-zinc-400 mb-6 leading-relaxed">
              On any step, toggle "Require Human Approval." The agent stops, sends you context —
              what it's doing, what it found, what it's about to do — and waits.
              You click Approve or Reject. That's it.
            </p>
            <ul className="space-y-3">
              {['One-click toggle on any workflow node', 'Full execution context sent to approver', 'Approve via in-app, email, or Slack', 'Timeout escalation if nobody responds'].map(f => (
                <li key={f} className="flex items-start gap-2 text-sm text-zinc-300"><Check size={16} className="text-emerald-400 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Feature 3 — Cost Control */}
      <section className="py-20 border-t border-white/5">
        <div className="max-w-6xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <div className="w-12 h-12 bg-gradient-to-br from-emerald-500 to-cyan-600 rounded-xl flex items-center justify-center mb-6">
              <DollarSign size={22} className="text-white" />
            </div>
            <h2 className="text-3xl font-bold mb-4">Cost Control</h2>
            <p className="text-zinc-400 mb-6 leading-relaxed">
              While you build, the cost meter updates live: "This workflow costs ~$0.08 per run."
              Set a budget cap — if a run exceeds it, the agent auto-pauses and asks you instead of burning money.
              See every dollar, every token, every model.
            </p>
            <ul className="space-y-3">
              {['Real-time cost estimate on the canvas as you build', 'Per-run budget caps with auto-pause', 'Monthly spend limits with alerts', 'Breakdown by workflow, model, and day'].map(f => (
                <li key={f} className="flex items-start gap-2 text-sm text-zinc-300"><Check size={16} className="text-emerald-400 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
          <div className="bg-zinc-900/50 border border-white/10 rounded-2xl p-6">
            <div className="flex items-center gap-2 mb-4"><DollarSign size={14} className="text-emerald-400" /><span className="text-sm font-semibold text-white">This Month</span></div>
            <p className="text-3xl font-bold text-white mb-1">$47.23</p>
            <p className="text-xs text-zinc-500 mb-4">of $100.00 budget</p>
            <div className="h-3 bg-zinc-800 rounded-full overflow-hidden mb-4"><div className="h-full w-[47%] bg-gradient-to-r from-violet-500 to-indigo-500 rounded-full" /></div>
            <div className="space-y-2">
              {[{ name: 'Customer Refund Agent', cost: '$28.41', runs: '142 runs' }, { name: 'Content Moderation', cost: '$12.87', runs: '89 runs' }, { name: 'Lead Qualification', cost: '$5.95', runs: '34 runs' }].map(w => (
                <div key={w.name} className="flex items-center justify-between text-sm py-2 border-b border-white/5 last:border-0">
                  <div><p className="text-zinc-200">{w.name}</p><p className="text-[10px] text-zinc-600">{w.runs}</p></div>
                  <span className="font-mono text-zinc-400">{w.cost}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-white/5 py-12 text-center text-xs text-zinc-700">
        &copy; 2025 Stryda Inc.
      </footer>
    </div>
  );
}
