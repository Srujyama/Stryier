import { ArrowRight, Play } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import LandingNav from './LandingNav';

const steps = [
  { num: '1', title: 'Open the canvas', desc: 'Drag trigger, AI, decision, and output nodes onto a visual editor. Connect them with arrows. Your workflow takes shape in seconds.' },
  { num: '2', title: 'Set approval gates', desc: 'Click any node. Toggle "Require Human Approval." Choose who gets notified and what context they see. One click.' },
  { num: '3', title: 'Set the budget', desc: 'The cost meter updates live as you add nodes. Set a per-run cap. If a run exceeds it, the agent pauses and asks a human.' },
  { num: '4', title: 'Deploy', desc: 'Hit deploy. Your agent is live, controlled, and budgeted. Watch it work from the unified dashboard.' },
];

const useCases = [
  { title: 'Customer support', desc: 'AI triages tickets, drafts responses, and escalates to humans for complex issues. Stryda makes sure it asks before sending anything to a customer.' },
  { title: 'Sales ops', desc: 'AI qualifies leads, enriches data, and drafts outreach. Stryda caps spend and requires approval before sending emails.' },
  { title: 'Content moderation', desc: 'AI reviews user-generated content and flags violations. Stryda ensures borderline cases go to a human reviewer.' },
  { title: 'Invoice processing', desc: 'AI reads invoices and routes payments. Stryda requires human approval for anything over $500.' },
  { title: 'Employee onboarding', desc: 'AI generates personalized onboarding plans. Stryda lets HR review before sending to new hires.' },
  { title: 'Data enrichment', desc: 'AI researches companies and contacts. Stryda tracks API costs per record and pauses if spend spikes.' },
];

export default function HowItWorksPage() {
  const { guestLogin, loading } = useAuthStore();

  return (
    <div className="min-h-screen bg-[#050508] text-zinc-200">
      <LandingNav />

      <section className="pt-20 pb-12 text-center max-w-4xl mx-auto px-6">
        <p className="text-xs text-violet-400 uppercase tracking-[0.25em] font-medium mb-4">How It Works</p>
        <h1 className="text-4xl md:text-5xl font-bold tracking-tight mb-6 text-white">From zero to deployed in 5 minutes</h1>
        <p className="text-xl text-zinc-500" style={{ fontWeight: 300 }}>Not 5 hours. Not 5 sprints. Here's how it works.</p>
      </section>

      <section className="max-w-3xl mx-auto px-6 pb-20">
        {steps.map((s) => (
          <div key={s.num} className="flex gap-6 items-start py-10 border-b border-white/[0.04] last:border-0">
            <div className="w-10 h-10 rounded-full bg-violet-600 text-white flex items-center justify-center text-sm font-bold shrink-0">{s.num}</div>
            <div>
              <h3 className="text-xl font-bold mb-2 text-white">{s.title}</h3>
              <p className="text-zinc-400 leading-relaxed" style={{ fontWeight: 300 }}>{s.desc}</p>
            </div>
          </div>
        ))}
      </section>

      {/* Analogy */}
      <section className="py-20 px-6" style={{ background: 'linear-gradient(180deg, rgba(124,58,237,0.03) 0%, transparent 100%)' }}>
        <div className="max-w-3xl mx-auto text-center mb-12">
          <h2 className="text-3xl font-bold mb-4 text-white">Think of it like hiring an employee</h2>
          <p className="text-zinc-500" style={{ fontWeight: 300 }}>You do all three at the same time. Stryda does all three for your AI agents.</p>
        </div>
        <div className="max-w-4xl mx-auto grid grid-cols-3 gap-6">
          {[
            { title: 'Job description', desc: "You tell them what to do. That's the workflow builder.", color: 'border-blue-500/20 bg-blue-500/[0.05]' },
            { title: 'Decision authority', desc: "You tell them what needs your approval. That's HITL.", color: 'border-violet-500/20 bg-violet-500/[0.05]' },
            { title: 'Spending limit', desc: "You give them a budget. That's cost control.", color: 'border-emerald-500/20 bg-emerald-500/[0.05]' },
          ].map(a => (
            <div key={a.title} className={`rounded-2xl p-6 border ${a.color}`}>
              <h3 className="font-bold mb-2 text-white">{a.title}</h3>
              <p className="text-sm text-zinc-400" style={{ fontWeight: 300 }}>{a.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Use cases */}
      <section className="py-20 px-6">
        <div className="max-w-6xl mx-auto">
          <h2 className="text-3xl font-bold text-center mb-12 text-white">Built for real work</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {useCases.map(u => (
              <div key={u.title} className="border border-white/[0.06] bg-white/[0.02] rounded-2xl p-6 hover:border-white/[0.12] transition-colors duration-500">
                <h3 className="font-bold mb-2 text-white">{u.title}</h3>
                <p className="text-sm text-zinc-500 leading-relaxed" style={{ fontWeight: 300 }}>{u.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 px-6 text-center relative overflow-hidden">
        <div className="absolute inset-0" style={{ background: 'radial-gradient(ellipse 60% 50% at 50% 100%, rgba(124,58,237,0.08), transparent)' }} />
        <div className="relative z-10">
          <h2 className="text-3xl font-bold mb-4 text-white">See it for yourself</h2>
          <p className="text-zinc-500 mb-8" style={{ fontWeight: 300 }}>Pre-loaded with real workflows, approvals, and cost data.</p>
          <button onClick={() => guestLogin()} disabled={loading}
            className="inline-flex items-center gap-2 bg-white text-black font-semibold px-7 py-3.5 rounded-full hover:bg-zinc-100 transition-all duration-300 disabled:opacity-50">
            <Play size={16} /> {loading ? 'Loading...' : 'Try the demo'} <ArrowRight size={16} />
          </button>
        </div>
      </section>

      <footer className="py-12 px-6 border-t border-white/[0.04] text-center text-sm text-zinc-600">&copy; 2025 Stryda Inc.</footer>
    </div>
  );
}
