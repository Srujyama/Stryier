import { useState } from 'react';
import { Check } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import LandingNav from './LandingNav';
import clsx from 'clsx';

const plans = [
  { name: 'Starter', monthly: 29, desc: 'For individuals', features: ['5 workflows', '1 user', '1,000 runs/mo', 'All node types', 'HITL approvals', 'Cost dashboard', 'Email support'], highlight: false },
  { name: 'Pro', monthly: 79, desc: 'For teams', features: ['Unlimited workflows', '5 users', '10,000 runs/mo', 'Advanced HITL', 'Full cost analytics', 'Template library', 'Managed AI tokens', 'Priority support'], highlight: true },
  { name: 'Team', monthly: 199, desc: 'For scaling', features: ['Unlimited everything', '20 users', 'Unlimited runs', 'Analytics add-on', 'White-label', 'Preview environments', 'Compliance logs', 'Dedicated Slack'], highlight: false },
  { name: 'Enterprise', monthly: null, desc: 'Custom', features: ['Unlimited everything', 'SSO / SAML', 'SLA guarantee', 'Dedicated support', 'On-prem option', 'Audit + compliance', 'Custom integrations', 'Agency program'], highlight: false },
];

const addons = [
  { name: 'Priority Support', price: '$99/mo', desc: '2-hour SLA, dedicated Slack' },
  { name: 'Compliance & Audit', price: '$49/mo', desc: 'Tamper-proof logs, SOC 2 docs' },
  { name: 'Analytics', price: '$39/mo', desc: 'A/B test workflows, optimization' },
  { name: 'White-label', price: '$49/mo', desc: 'Remove Stryda branding' },
  { name: 'Preview Environments', price: '$29/mo', desc: 'Shareable test URLs' },
  { name: 'Template Marketplace', price: '30% rev share', desc: 'Sell your workflow templates' },
];

export default function PricingPage() {
  const [annual, setAnnual] = useState(true);
  const { guestLogin } = useAuthStore();

  return (
    <div className="min-h-screen bg-[#050508] text-zinc-200">
      <LandingNav />

      <section className="pt-20 pb-12 text-center max-w-4xl mx-auto px-6">
        <p className="text-xs text-violet-400 uppercase tracking-[0.25em] font-medium mb-4">Pricing</p>
        <h1 className="text-4xl md:text-5xl font-bold tracking-tight mb-4 text-white">Simple, flat pricing</h1>
        <p className="text-xl text-zinc-500 mb-8" style={{ fontWeight: 300 }}>No per-task fees. No surprise bills.</p>
        <div className="inline-flex bg-white/[0.04] border border-white/[0.06] rounded-full p-1">
          <button onClick={() => setAnnual(false)} className={clsx('px-4 py-2 rounded-full text-sm font-medium transition-all duration-300', !annual ? 'bg-white text-black' : 'text-zinc-500 hover:text-zinc-300')}>Monthly</button>
          <button onClick={() => setAnnual(true)} className={clsx('px-4 py-2 rounded-full text-sm font-medium transition-all duration-300', annual ? 'bg-white text-black' : 'text-zinc-500 hover:text-zinc-300')}>Annual <span className="text-emerald-400 text-xs ml-1">-20%</span></button>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-6 pb-20">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-5">
          {plans.map(plan => {
            const price = plan.monthly ? (annual ? Math.round(plan.monthly * 0.8) : plan.monthly) : null;
            return (
              <div key={plan.name} className={clsx(
                'border rounded-2xl p-6 relative transition-all duration-500',
                plan.highlight ? 'border-violet-500/40 bg-violet-500/[0.04] shadow-[0_0_40px_rgba(124,58,237,0.08)]' : 'border-white/[0.06] bg-white/[0.02] hover:border-white/[0.12]'
              )}>
                {plan.highlight && <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-violet-600 text-white text-xs font-bold px-3 py-1 rounded-full">Most popular</div>}
                <h3 className="text-lg font-bold mb-0.5 text-white">{plan.name}</h3>
                <p className="text-sm text-zinc-500 mb-4" style={{ fontWeight: 300 }}>{plan.desc}</p>
                <div className="mb-5">{price ? <><span className="text-3xl font-bold text-white">${price}</span><span className="text-zinc-500 text-sm">/mo</span></> : <span className="text-3xl font-bold text-white">Custom</span>}</div>
                {plan.monthly ? (
                  <button onClick={() => guestLogin()} className={clsx(
                    'w-full py-2.5 rounded-full font-medium text-sm mb-5 transition-all duration-300',
                    plan.highlight ? 'bg-white text-black hover:bg-zinc-200' : 'bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1] border border-white/10'
                  )}>
                    Start free trial
                  </button>
                ) : (
                  <a href="mailto:sales@stryda.ai?subject=Enterprise%20Plan%20Inquiry" className="block w-full py-2.5 rounded-full font-medium text-sm mb-5 transition-all duration-300 text-center bg-white/[0.06] text-zinc-300 hover:bg-white/[0.1] border border-white/10">
                    Contact sales
                  </a>
                )}
                <ul className="space-y-2">{plan.features.map(f => <li key={f} className="flex items-center gap-2 text-xs text-zinc-400"><Check size={12} className="text-emerald-400 shrink-0" />{f}</li>)}</ul>
              </div>
            );
          })}
        </div>
      </section>

      {/* Overages */}
      <section className="py-16 px-6" style={{ background: 'linear-gradient(180deg, rgba(124,58,237,0.03) 0%, transparent 100%)' }}>
        <div className="max-w-4xl mx-auto text-center">
          <h2 className="text-2xl font-bold mb-4 text-white">Transparent overages</h2>
          <p className="text-zinc-500 mb-8" style={{ fontWeight: 300 }}>Go over your plan limit? No surprise shutoffs. Just $0.01 per additional run.</p>
          <div className="inline-flex items-baseline gap-1">
            <span className="text-4xl font-bold text-white">$0.01</span>
            <span className="text-zinc-500">/run over limit</span>
          </div>
        </div>
      </section>

      {/* Add-ons */}
      <section className="py-20 px-6">
        <div className="max-w-5xl mx-auto">
          <h2 className="text-2xl font-bold text-center mb-4 text-white">Add-ons</h2>
          <p className="text-zinc-500 text-center mb-10" style={{ fontWeight: 300 }}>Customize your plan</p>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
            {addons.map(a => (
              <div key={a.name} className="border border-white/[0.06] bg-white/[0.02] rounded-xl p-5 hover:border-white/[0.12] transition-colors duration-500">
                <div className="flex items-center justify-between mb-2">
                  <h3 className="font-semibold text-sm text-white">{a.name}</h3>
                  <span className="text-xs text-zinc-500 font-mono">{a.price}</span>
                </div>
                <p className="text-xs text-zinc-500" style={{ fontWeight: 300 }}>{a.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* vs Zapier */}
      <section className="py-20 px-6">
        <div className="max-w-3xl mx-auto text-center">
          <h2 className="text-2xl font-bold mb-8 text-white">Stryda vs. Zapier</h2>
          <div className="grid grid-cols-2 gap-6">
            <div className="border border-white/[0.06] bg-white/[0.02] rounded-2xl p-6 text-left">
              <p className="text-sm text-zinc-500 mb-2">Zapier</p>
              <p className="text-2xl font-bold text-zinc-600 mb-1">$299+/mo</p>
              <p className="text-xs text-zinc-600" style={{ fontWeight: 300 }}>Per-task fees. No cost control. No built-in HITL.</p>
            </div>
            <div className="border-2 border-violet-500/40 bg-violet-500/[0.04] rounded-2xl p-6 text-left">
              <p className="text-sm text-violet-400 font-medium mb-2">Stryda</p>
              <p className="text-2xl font-bold text-white mb-1">$29/mo</p>
              <p className="text-xs text-zinc-400" style={{ fontWeight: 300 }}>Flat. Workflow + HITL + Cost Control included.</p>
            </div>
          </div>
        </div>
      </section>

      <footer className="py-12 px-6 border-t border-white/[0.04] text-center text-sm text-zinc-600">&copy; 2025 Stryda Inc.</footer>
    </div>
  );
}
