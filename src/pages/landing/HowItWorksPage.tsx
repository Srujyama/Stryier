import { ArrowRight, Play } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import LandingNav from './LandingNav';
import clsx from 'clsx';

const steps = [
  { num: '01', title: 'Open the canvas', desc: 'Drag trigger, AI, decision, and output nodes onto a visual whiteboard. Connect them with arrows. Your workflow is alive.', color: 'from-violet-500 to-indigo-500' },
  { num: '02', title: 'Toggle approval gates', desc: 'Click any node. Toggle "Require Human Approval." Set who gets notified and what context they see. One click. Done.', color: 'from-amber-500 to-orange-500' },
  { num: '03', title: 'Set the budget', desc: 'The cost meter updates live as you add nodes. Drag the budget slider. If a run exceeds it — it auto-pauses and asks a human.', color: 'from-emerald-500 to-cyan-500' },
  { num: '04', title: 'Hit deploy', desc: "That's it. Your agent is live, controlled, and budgeted. Watch it work from the unified dashboard. 5 minutes, start to finish.", color: 'from-pink-500 to-violet-500' },
];

const useCases = [
  { title: 'Marketing Agency', desc: 'AI writes and sends client reports. Stryda makes sure the AI asks before sending anything to a client.' },
  { title: 'Sales Startup', desc: 'AI qualifies leads automatically. Stryda caps how much it spends and shows which leads it\'s working on.' },
  { title: 'Operations Team', desc: 'AI processes invoices. Stryda makes sure a human approves any payment above $500 before the AI processes it.' },
];

export default function HowItWorksPage() {
  const { guestLogin, loading } = useAuthStore();

  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      <LandingNav />

      <section className="pt-20 pb-16 text-center max-w-4xl mx-auto px-6">
        <h1 className="text-4xl md:text-6xl font-bold tracking-tight mb-6">
          From zero to deployed<br />in 5 minutes
        </h1>
        <p className="text-lg text-zinc-400">Not 5 hours. Not 5 sprints. Five minutes. Here's how.</p>
      </section>

      {/* Steps */}
      <section className="max-w-3xl mx-auto px-6 pb-20">
        {steps.map((s, i) => (
          <div key={s.num} className="flex gap-8 items-start py-10 group">
            <div className="shrink-0 w-20 text-center">
              <span className={clsx('text-4xl font-black bg-gradient-to-b bg-clip-text text-transparent', s.color)}>{s.num}</span>
              {i < steps.length - 1 && <div className="w-px h-16 bg-zinc-800 mx-auto mt-3" />}
            </div>
            <div>
              <h3 className="text-2xl font-bold text-white mb-3 group-hover:text-violet-300 transition-colors">{s.title}</h3>
              <p className="text-zinc-400 leading-relaxed text-lg">{s.desc}</p>
            </div>
          </div>
        ))}
      </section>

      {/* The analogy */}
      <section className="py-20 border-t border-white/5 bg-gradient-to-b from-transparent via-violet-950/5 to-transparent">
        <div className="max-w-3xl mx-auto px-6 text-center">
          <h2 className="text-3xl font-bold mb-8">Think of it like hiring an employee</h2>
          <div className="grid grid-cols-3 gap-6 text-left">
            {[
              { title: 'Job Description', desc: 'You tell them what to do. That\'s the workflow builder.', color: 'border-indigo-500/30' },
              { title: 'Decision Authority', desc: 'You tell them what needs your approval. That\'s HITL.', color: 'border-amber-500/30' },
              { title: 'Spending Limit', desc: 'You give them a budget. That\'s cost control.', color: 'border-emerald-500/30' },
            ].map(a => (
              <div key={a.title} className={`bg-zinc-900/50 border ${a.color} rounded-2xl p-5`}>
                <h3 className="font-bold text-white mb-2">{a.title}</h3>
                <p className="text-sm text-zinc-400">{a.desc}</p>
              </div>
            ))}
          </div>
          <p className="text-zinc-500 mt-8 text-sm">You do all three at the same time when you hire someone. Stryda does all three at the same time for AI agents.</p>
        </div>
      </section>

      {/* Use cases */}
      <section className="py-20 border-t border-white/5">
        <div className="max-w-5xl mx-auto px-6">
          <h2 className="text-3xl font-bold text-center mb-12">Who uses Stryda</h2>
          <div className="grid grid-cols-3 gap-6">
            {useCases.map(u => (
              <div key={u.title} className="bg-zinc-900/50 border border-white/5 rounded-2xl p-6">
                <h3 className="font-bold text-white mb-3">{u.title}</h3>
                <p className="text-sm text-zinc-400 leading-relaxed">{u.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 border-t border-white/5 text-center">
        <h2 className="text-3xl font-bold mb-4">See it for yourself</h2>
        <p className="text-zinc-400 mb-8">Jump into the demo. Pre-loaded with real workflows, approvals, and cost data.</p>
        <button
          onClick={async () => { await guestLogin(); }}
          disabled={loading}
          className="inline-flex items-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white font-semibold px-8 py-4 rounded-xl text-lg hover:shadow-lg hover:shadow-violet-600/25 transition-all disabled:opacity-50"
        >
          <Play size={18} /> {loading ? 'Loading...' : 'Try the live demo'} <ArrowRight size={16} />
        </button>
      </section>

      <footer className="border-t border-white/5 py-12 text-center text-xs text-zinc-700">&copy; 2025 Stryda Inc.</footer>
    </div>
  );
}
