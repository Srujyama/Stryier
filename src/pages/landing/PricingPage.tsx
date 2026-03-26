import { useState } from 'react';
import { Check, Zap, ArrowRight } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import LandingNav from './LandingNav';
import clsx from 'clsx';

const plans = [
  { name: 'Starter', monthly: 29, desc: 'For individuals getting started', features: ['5 workflows', '1 user', '1,000 runs/mo', 'All node types', 'HITL approvals', 'Cost dashboard', '$0.01/run overage', 'Email support'], highlight: false },
  { name: 'Pro', monthly: 79, desc: 'For growing teams', features: ['Unlimited workflows', '5 users', '10,000 runs/mo', 'Advanced HITL', 'Full cost analytics', 'Template library', 'Managed AI tokens', 'Priority support'], highlight: true },
  { name: 'Team', monthly: 199, desc: 'For scaling operations', features: ['Unlimited everything', '20 users', 'Unlimited runs', 'Analytics add-on', 'White-label option', 'Preview environments', 'Compliance logs', 'Dedicated Slack channel'], highlight: false },
  { name: 'Enterprise', monthly: null, desc: 'Custom for large orgs', features: ['Unlimited everything', 'SSO / SAML', 'SLA guarantee', 'Dedicated support', 'On-prem option', 'Audit + compliance', 'Custom integrations', 'Agency program'], highlight: false },
];

const addons = [
  { name: 'Priority Support', price: '$99/mo', desc: '2-hour SLA, dedicated Slack channel' },
  { name: 'Compliance & Audit', price: '$49/mo', desc: 'Tamper-proof logs, SOC 2 ready docs' },
  { name: 'Analytics', price: '$39/mo', desc: 'A/B test workflows, cost optimization' },
  { name: 'White-label', price: '$49/mo', desc: 'Remove Stryda branding from embeds' },
  { name: 'Preview Environments', price: '$29/mo', desc: 'Shareable preview URLs for testing' },
  { name: 'Template Marketplace', price: '30% rev share', desc: 'Sell your workflow templates' },
];

export default function PricingPage() {
  const [annual, setAnnual] = useState(true);
  const { guestLogin } = useAuthStore();

  return (
    <div className="min-h-screen bg-[#0a0a0f] text-white">
      <LandingNav />

      <section className="pt-20 pb-12 text-center max-w-4xl mx-auto px-6">
        <h1 className="text-4xl md:text-6xl font-bold tracking-tight mb-4">Simple, flat pricing</h1>
        <p className="text-lg text-zinc-400 mb-8">No per-task fees. No surprise bills. Start free, upgrade when ready.</p>
        <div className="inline-flex bg-zinc-900 rounded-lg p-1 border border-white/10">
          <button onClick={() => setAnnual(false)} className={clsx('px-4 py-2 rounded-md text-sm font-medium transition-colors', !annual ? 'bg-white text-black' : 'text-zinc-400 hover:text-white')}>Monthly</button>
          <button onClick={() => setAnnual(true)} className={clsx('px-4 py-2 rounded-md text-sm font-medium transition-colors', annual ? 'bg-white text-black' : 'text-zinc-400 hover:text-white')}>Annual <span className="text-emerald-400 text-xs ml-1">-20%</span></button>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-6 pb-20">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
          {plans.map(plan => {
            const price = plan.monthly ? (annual ? Math.round(plan.monthly * 0.8) : plan.monthly) : null;
            return (
              <div key={plan.name} className={clsx('border rounded-2xl p-6 transition-all relative', plan.highlight ? 'bg-gradient-to-b from-violet-950/50 to-zinc-900/50 border-violet-500/30 shadow-lg shadow-violet-600/10' : 'bg-zinc-900/30 border-white/10')}>
                {plan.highlight && <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-gradient-to-r from-violet-500 to-indigo-500 text-white text-xs font-bold px-4 py-1 rounded-full">Most Popular</div>}
                <h3 className="text-lg font-bold text-white mb-1">{plan.name}</h3>
                <p className="text-xs text-zinc-500 mb-4">{plan.desc}</p>
                <div className="mb-5">{price ? <><span className="text-3xl font-bold text-white">${price}</span><span className="text-zinc-500 text-sm">/mo</span></> : <span className="text-3xl font-bold text-white">Custom</span>}</div>
                <button onClick={async () => { await guestLogin(); }} className={clsx('w-full py-2.5 rounded-xl font-semibold text-sm transition-colors mb-5', plan.highlight ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white' : 'bg-white/5 text-white border border-white/10 hover:bg-white/10')}>
                  {plan.monthly ? 'Start free trial' : 'Talk to sales'}
                </button>
                <ul className="space-y-2">{plan.features.map(f => <li key={f} className="flex items-center gap-2 text-xs text-zinc-400"><Check size={12} className="text-violet-400 shrink-0" />{f}</li>)}</ul>
              </div>
            );
          })}
        </div>
      </section>

      {/* Add-ons */}
      <section className="py-20 border-t border-white/5">
        <div className="max-w-5xl mx-auto px-6">
          <h2 className="text-3xl font-bold text-center mb-4">Add-ons & Marketplace</h2>
          <p className="text-zinc-400 text-center mb-12">Customize your plan with powerful add-ons</p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {addons.map(a => (
              <div key={a.name} className="bg-zinc-900/50 border border-white/5 rounded-2xl p-5 hover:border-violet-500/20 transition-colors">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-semibold text-white text-sm">{a.name}</h3>
                  <span className="text-xs text-violet-400 font-mono">{a.price}</span>
                </div>
                <p className="text-xs text-zinc-500">{a.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Comparison */}
      <section className="py-20 border-t border-white/5 bg-gradient-to-b from-transparent via-indigo-950/5 to-transparent">
        <div className="max-w-3xl mx-auto px-6 text-center">
          <h2 className="text-3xl font-bold mb-4">Why it's cheaper than Zapier</h2>
          <p className="text-zinc-400 mb-8">Zapier charges $299/mo and bills per task. The more your agents run, the more you pay. Stryda is flat.</p>
          <div className="grid grid-cols-2 gap-6">
            <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-6 text-left">
              <p className="text-sm text-zinc-500 mb-2">Zapier</p>
              <p className="text-2xl font-bold text-red-400 mb-1">$299+/mo</p>
              <p className="text-xs text-zinc-600">+ per-task fees. No cost control. No HITL.</p>
            </div>
            <div className="bg-violet-500/5 border border-violet-500/20 rounded-2xl p-6 text-left">
              <p className="text-sm text-violet-400 mb-2">Stryda</p>
              <p className="text-2xl font-bold text-white mb-1">$29/mo</p>
              <p className="text-xs text-zinc-400">Flat. Workflow + HITL + Cost Control. All included.</p>
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-white/5 py-12 text-center text-xs text-zinc-700">&copy; 2025 Stryda Inc.</footer>
    </div>
  );
}
