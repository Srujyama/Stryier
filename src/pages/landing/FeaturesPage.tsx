import { GitBranch, Shield, DollarSign, Check, Bot, Zap, ArrowRight } from 'lucide-react';
import LandingNav from './LandingNav';

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-[#050508] text-zinc-200">
      <LandingNav />

      <section className="pt-20 pb-12 text-center max-w-4xl mx-auto px-6">
        <p className="text-xs text-violet-400 uppercase tracking-[0.25em] font-medium mb-4">Features</p>
        <h1 className="text-4xl md:text-5xl font-bold tracking-tight mb-6 text-white">Everything your AI agents need</h1>
        <p className="text-xl text-zinc-500 max-w-2xl mx-auto" style={{ fontWeight: 300 }}>Build what they do. Control what they decide. Limit what they spend.</p>
      </section>

      {/* Feature 1 */}
      <section className="py-20 px-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <div className="w-12 h-12 bg-blue-500/10 text-blue-400 border border-blue-500/20 rounded-xl flex items-center justify-center mb-6"><GitBranch size={22} /></div>
            <h2 className="text-3xl font-bold mb-4 text-white">Visual Workflow Builder</h2>
            <p className="text-zinc-400 mb-6 leading-relaxed" style={{ fontWeight: 300 }}>
              Drag boxes onto a canvas. Each box is a step. Connect them with arrows.
              That's your agent workflow. No code. Anyone can do it.
            </p>
            <ul className="space-y-3">
              {['8 node types: trigger, AI, decision, condition, output, webhook, delay, transform',
                'Choose Claude or GPT per node — see cost before you run',
                'Webhook triggers, cron schedules, or manual runs',
                'Deploy in minutes, iterate in seconds'].map(f => (
                <li key={f} className="flex items-start gap-2 text-sm text-zinc-400"><Check size={16} className="text-emerald-400 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
          <div className="bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8">
            <div className="space-y-4">
              {[
                { icon: Zap, label: 'Webhook received', color: 'bg-amber-500/10 border-amber-500/20 text-amber-400' },
                { icon: Bot, label: 'Claude classifies intent', color: 'bg-blue-500/10 border-blue-500/20 text-blue-400' },
                { icon: GitBranch, label: 'Route by urgency', color: 'bg-violet-500/10 border-violet-500/20 text-violet-400' },
                { icon: ArrowRight, label: 'Send response', color: 'bg-emerald-500/10 border-emerald-500/20 text-emerald-400' },
              ].map((n, i) => (
                <div key={i}>
                  {i > 0 && <div className="w-px h-3 bg-white/10 mx-auto mb-4" />}
                  <div className={`flex items-center gap-3 px-4 py-3 rounded-xl border ${n.color}`}>
                    <n.icon size={16} /><span className="text-sm font-semibold">{n.label}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Feature 2 */}
      <section className="py-20 px-6" style={{ background: 'linear-gradient(180deg, rgba(124,58,237,0.03) 0%, transparent 100%)' }}>
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div className="order-2 lg:order-1 bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8">
            <div className="bg-violet-500/10 border border-violet-500/20 rounded-xl p-5">
              <div className="flex items-center gap-2 mb-3"><Shield size={16} className="text-violet-400" /><span className="text-sm font-bold text-violet-300">Approval Required</span></div>
              <p className="text-sm text-zinc-400 mb-4" style={{ fontWeight: 300 }}>Your agent wants to process a $289 refund for Acme Corp. Product defect reported within warranty period.</p>
              <div className="flex gap-3">
                <div className="flex-1 bg-emerald-600 text-white text-center py-2.5 rounded-lg text-sm font-semibold">Approve</div>
                <div className="flex-1 bg-white/[0.06] text-zinc-300 border border-white/10 text-center py-2.5 rounded-lg text-sm font-semibold">Reject</div>
              </div>
            </div>
          </div>
          <div className="order-1 lg:order-2">
            <div className="w-12 h-12 bg-violet-500/10 text-violet-400 border border-violet-500/20 rounded-xl flex items-center justify-center mb-6"><Shield size={22} /></div>
            <h2 className="text-3xl font-bold mb-4 text-white">Human-in-the-Loop</h2>
            <p className="text-zinc-400 mb-6 leading-relaxed" style={{ fontWeight: 300 }}>
              Toggle approval on any node. The agent stops, sends you full context, and waits.
              You decide. It continues or stops.
            </p>
            <ul className="space-y-3">
              {['One-click toggle on any workflow step', 'Full execution context for the approver', 'Notify via in-app, Slack, or email', 'Automatic timeout and escalation rules'].map(f => (
                <li key={f} className="flex items-start gap-2 text-sm text-zinc-400"><Check size={16} className="text-emerald-400 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Feature 3 */}
      <section className="py-20 px-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <div className="w-12 h-12 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 rounded-xl flex items-center justify-center mb-6"><DollarSign size={22} /></div>
            <h2 className="text-3xl font-bold mb-4 text-white">Cost Control</h2>
            <p className="text-zinc-400 mb-6 leading-relaxed" style={{ fontWeight: 300 }}>
              See what every workflow costs as you build it. Set per-run budgets.
              If a run gets expensive, it pauses and asks a human instead of burning money.
            </p>
            <ul className="space-y-3">
              {['Live cost estimate on the canvas while you build', 'Per-run budget caps that auto-pause workflows', 'Monthly spend limits with alerts at any threshold', 'Breakdown by workflow, model, and day'].map(f => (
                <li key={f} className="flex items-start gap-2 text-sm text-zinc-400"><Check size={16} className="text-emerald-400 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
          <div className="bg-white/[0.02] border border-white/[0.06] rounded-2xl p-8">
            <p className="text-sm text-zinc-500 mb-1">This month's spend</p>
            <p className="text-3xl font-bold text-white mb-1">$47.23</p>
            <p className="text-sm text-zinc-600 mb-4">of $100.00 budget</p>
            <div className="h-2 bg-zinc-800 rounded-full mb-6"><div className="h-full w-[47%] bg-gradient-to-r from-emerald-500 to-teal-500 rounded-full" /></div>
            {[{ name: 'Customer Refund Agent', cost: '$28.41', runs: '142 runs' }, { name: 'Content Moderation', cost: '$12.87', runs: '89 runs' }, { name: 'Lead Qualification', cost: '$5.95', runs: '34 runs' }].map(w => (
              <div key={w.name} className="flex items-center justify-between py-2.5 border-t border-white/5">
                <div><p className="text-sm font-medium text-zinc-200">{w.name}</p><p className="text-xs text-zinc-600">{w.runs}</p></div>
                <span className="text-sm font-mono text-zinc-400">{w.cost}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="py-12 px-6 border-t border-white/[0.04] text-center text-sm text-zinc-600">&copy; 2025 Stryda Inc.</footer>
    </div>
  );
}
