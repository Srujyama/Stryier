import { GitBranch, Shield, DollarSign, Check, Bot, Zap, Clock, Webhook, Layers, ArrowRight } from 'lucide-react';
import LandingNav from './LandingNav';

export default function FeaturesPage() {
  return (
    <div className="min-h-screen bg-white text-slate-900">
      <LandingNav />

      <section className="pt-20 pb-12 text-center max-w-4xl mx-auto px-6">
        <h1 className="text-4xl md:text-5xl font-bold tracking-tight mb-6">Everything your AI agents need</h1>
        <p className="text-xl text-slate-500 max-w-2xl mx-auto">Build what they do. Control what they decide. Limit what they spend.</p>
      </section>

      {/* Feature 1 */}
      <section className="py-20 px-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <div className="w-12 h-12 bg-blue-100 text-blue-600 rounded-xl flex items-center justify-center mb-6"><GitBranch size={22} /></div>
            <h2 className="text-3xl font-bold mb-4">Visual Workflow Builder</h2>
            <p className="text-slate-500 mb-6 leading-relaxed">
              Drag boxes onto a canvas. Each box is a step. Connect them with arrows.
              That's your agent workflow. No code. Anyone can do it.
            </p>
            <ul className="space-y-3">
              {['8 node types: trigger, AI, decision, condition, output, webhook, delay, transform',
                'Choose Claude or GPT per node — see cost before you run',
                'Webhook triggers, cron schedules, or manual runs',
                'Deploy in minutes, iterate in seconds'].map(f => (
                <li key={f} className="flex items-start gap-2 text-sm text-slate-600"><Check size={16} className="text-emerald-500 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-8">
            <div className="space-y-4">
              {[
                { icon: Zap, label: 'Webhook received', color: 'bg-amber-50 border-amber-200 text-amber-700' },
                { icon: Bot, label: 'Claude classifies intent', color: 'bg-blue-50 border-blue-200 text-blue-700' },
                { icon: GitBranch, label: 'Route by urgency', color: 'bg-violet-50 border-violet-200 text-violet-700' },
                { icon: ArrowRight, label: 'Send response', color: 'bg-emerald-50 border-emerald-200 text-emerald-700' },
              ].map((n, i) => (
                <div key={i}>
                  {i > 0 && <div className="w-px h-3 bg-slate-300 mx-auto mb-4" />}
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
      <section className="py-20 px-6 bg-slate-50">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div className="order-2 lg:order-1 bg-white border border-slate-200 rounded-2xl p-8">
            <div className="bg-violet-50 border border-violet-200 rounded-xl p-5">
              <div className="flex items-center gap-2 mb-3"><Shield size={16} className="text-violet-600" /><span className="text-sm font-bold text-violet-900">Approval Required</span></div>
              <p className="text-sm text-slate-600 mb-4">Your agent wants to process a $289 refund for Acme Corp. Product defect reported within warranty period.</p>
              <div className="flex gap-3">
                <div className="flex-1 bg-emerald-500 text-white text-center py-2.5 rounded-lg text-sm font-semibold">Approve</div>
                <div className="flex-1 bg-white text-slate-700 border border-slate-200 text-center py-2.5 rounded-lg text-sm font-semibold">Reject</div>
              </div>
            </div>
          </div>
          <div className="order-1 lg:order-2">
            <div className="w-12 h-12 bg-violet-100 text-violet-600 rounded-xl flex items-center justify-center mb-6"><Shield size={22} /></div>
            <h2 className="text-3xl font-bold mb-4">Human-in-the-Loop</h2>
            <p className="text-slate-500 mb-6 leading-relaxed">
              Toggle approval on any node. The agent stops, sends you full context, and waits.
              You decide. It continues or stops.
            </p>
            <ul className="space-y-3">
              {['One-click toggle on any workflow step', 'Full execution context for the approver', 'Notify via in-app, Slack, or email', 'Automatic timeout and escalation rules'].map(f => (
                <li key={f} className="flex items-start gap-2 text-sm text-slate-600"><Check size={16} className="text-emerald-500 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Feature 3 */}
      <section className="py-20 px-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-2 gap-16 items-center">
          <div>
            <div className="w-12 h-12 bg-emerald-100 text-emerald-600 rounded-xl flex items-center justify-center mb-6"><DollarSign size={22} /></div>
            <h2 className="text-3xl font-bold mb-4">Cost Control</h2>
            <p className="text-slate-500 mb-6 leading-relaxed">
              See what every workflow costs as you build it. Set per-run budgets.
              If a run gets expensive, it pauses and asks a human instead of burning money.
            </p>
            <ul className="space-y-3">
              {['Live cost estimate on the canvas while you build', 'Per-run budget caps that auto-pause workflows', 'Monthly spend limits with alerts at any threshold', 'Breakdown by workflow, model, and day'].map(f => (
                <li key={f} className="flex items-start gap-2 text-sm text-slate-600"><Check size={16} className="text-emerald-500 shrink-0 mt-0.5" />{f}</li>
              ))}
            </ul>
          </div>
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-8">
            <p className="text-sm text-slate-500 mb-1">This month's spend</p>
            <p className="text-3xl font-bold text-slate-900 mb-1">$47.23</p>
            <p className="text-sm text-slate-400 mb-4">of $100.00 budget</p>
            <div className="h-2 bg-slate-200 rounded-full mb-6"><div className="h-full w-[47%] bg-emerald-500 rounded-full" /></div>
            {[{ name: 'Customer Refund Agent', cost: '$28.41', runs: '142 runs' }, { name: 'Content Moderation', cost: '$12.87', runs: '89 runs' }, { name: 'Lead Qualification', cost: '$5.95', runs: '34 runs' }].map(w => (
              <div key={w.name} className="flex items-center justify-between py-2.5 border-t border-slate-100">
                <div><p className="text-sm font-medium text-slate-900">{w.name}</p><p className="text-xs text-slate-400">{w.runs}</p></div>
                <span className="text-sm font-mono text-slate-600">{w.cost}</span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="py-12 px-6 border-t border-slate-100 text-center text-sm text-slate-400">&copy; 2025 Stryda Inc.</footer>
    </div>
  );
}
