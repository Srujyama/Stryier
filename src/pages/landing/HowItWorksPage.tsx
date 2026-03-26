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
    <div className="min-h-screen bg-white text-slate-900">
      <LandingNav />

      <section className="pt-20 pb-12 text-center max-w-4xl mx-auto px-6">
        <h1 className="text-4xl md:text-5xl font-bold tracking-tight mb-6">From zero to deployed in 5 minutes</h1>
        <p className="text-xl text-slate-500">Not 5 hours. Not 5 sprints. Here's how it works.</p>
      </section>

      <section className="max-w-3xl mx-auto px-6 pb-20">
        {steps.map((s, i) => (
          <div key={s.num} className="flex gap-6 items-start py-10">
            <div className="w-10 h-10 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm font-bold shrink-0">{s.num}</div>
            <div>
              <h3 className="text-xl font-bold mb-2">{s.title}</h3>
              <p className="text-slate-500 leading-relaxed">{s.desc}</p>
            </div>
          </div>
        ))}
      </section>

      {/* Analogy */}
      <section className="py-20 px-6 bg-slate-50">
        <div className="max-w-3xl mx-auto text-center mb-12">
          <h2 className="text-3xl font-bold mb-4">Think of it like hiring an employee</h2>
          <p className="text-slate-500">You do all three at the same time. Stryda does all three for your AI agents.</p>
        </div>
        <div className="max-w-4xl mx-auto grid grid-cols-3 gap-6">
          {[
            { title: 'Job description', desc: "You tell them what to do. That's the workflow builder.", color: 'border-blue-200 bg-blue-50' },
            { title: 'Decision authority', desc: "You tell them what needs your approval. That's HITL.", color: 'border-violet-200 bg-violet-50' },
            { title: 'Spending limit', desc: "You give them a budget. That's cost control.", color: 'border-emerald-200 bg-emerald-50' },
          ].map(a => (
            <div key={a.title} className={`rounded-2xl p-6 border ${a.color}`}>
              <h3 className="font-bold mb-2">{a.title}</h3>
              <p className="text-sm text-slate-600">{a.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Use cases */}
      <section className="py-20 px-6">
        <div className="max-w-6xl mx-auto">
          <h2 className="text-3xl font-bold text-center mb-12">Built for real work</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {useCases.map(u => (
              <div key={u.title} className="border border-slate-200 rounded-2xl p-6">
                <h3 className="font-bold mb-2">{u.title}</h3>
                <p className="text-sm text-slate-500 leading-relaxed">{u.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 px-6 bg-slate-900 text-white text-center">
        <h2 className="text-3xl font-bold mb-4">See it for yourself</h2>
        <p className="text-slate-400 mb-8">Pre-loaded with real workflows, approvals, and cost data.</p>
        <button onClick={() => guestLogin()} disabled={loading}
          className="inline-flex items-center gap-2 bg-white text-slate-900 font-medium px-6 py-3 rounded-lg hover:bg-slate-100 transition-colors disabled:opacity-50">
          <Play size={16} /> {loading ? 'Loading...' : 'Try the demo'} <ArrowRight size={16} />
        </button>
      </section>

      <footer className="py-12 px-6 border-t border-slate-100 text-center text-sm text-slate-400">&copy; 2025 Stryda Inc.</footer>
    </div>
  );
}
