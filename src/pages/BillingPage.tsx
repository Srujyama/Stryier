import { useState, useEffect } from 'react';
import { CreditCard, Check, X, Plus, Loader2, Crown, Mail, Zap, BarChart3, Users, Cpu } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { useApi } from '../api/useApi';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { cn } from '../lib/utils';

const UPGRADE_PLANS = [
  { name: 'Cloud', planKey: 'cloud', price: 5, desc: 'Pay per task', features: ['$0.01 per task', 'Unlimited workflows', '22 AI models', 'Unlimited chatbots & agents', 'Unlimited tables & forms', '$5/mo minimum'], highlight: true },
  { name: 'Self-Hosted', planKey: 'self_hosted', price: 10, desc: 'Your servers', features: ['Unlimited tasks', 'Full source access', 'Docker deploy', 'Your infrastructure', 'Bring your own AI keys', 'Community support'], highlight: false },
];

const AVAILABLE_ADDONS = [
  { key: 'advanced_memory', name: 'Advanced Memory', price: 19, desc: 'Pinecone semantic search, unlimited memory storage' },
  { key: 'audit_compliance', name: 'Audit Trail & Compliance', price: 29, desc: '365-day retention, compliance export, anomaly detection' },
  { key: 'advanced_analytics', name: 'Advanced Analytics', price: 19, desc: 'Cost breakdowns by model, ROI tracking, forecasting' },
  { key: 'priority_support', name: 'Priority Support', price: 49, desc: '2-hour response SLA, dedicated Slack channel' },
  { key: 'white_label', name: 'White-label', price: 29, desc: 'Remove branding, custom domain for embeds' },
  { key: 'team_collab', name: 'Team & Collaboration', price: 19, desc: 'Up to 25 members, role-based access, shared workflows' },
];

const STAT_ICONS = [Zap, BarChart3, Users, Cpu];

export default function BillingPage() {
  const api = useApi();
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [loadingAddon, setLoadingAddon] = useState<string | null>(null);
  const [usageStats, setUsageStats] = useState<{ workflows: number; runsThisMonth: number } | null>(null);
  const [subscription, setSubscription] = useState<{ plan: string; status: string; current_period_end: string | null; cancel_at_period_end: boolean } | null>(null);
  const [activeAddons, setActiveAddons] = useState<{ addon_key: string; status: string; cancel_at_period_end: boolean; current_period_end: string | null }[]>([]);
  const [annual, setAnnual] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    api.dashboard.get().then(stats => {
      setUsageStats({ workflows: stats.total_workflows, runsThisMonth: stats.total_runs });
    }).catch(() => {});

    const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

    const fetchSub = async () => {
      try {
        const { auth } = await import('../lib/firebase');
        const token = await auth.currentUser?.getIdToken();
        const res = await fetch(`${backendUrl}/api/billing/subscription`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (res.ok) setSubscription(await res.json());
      } catch {}
    };

    const fetchAddons = async () => {
      try {
        const { auth } = await import('../lib/firebase');
        const token = await auth.currentUser?.getIdToken();
        const res = await fetch(`${backendUrl}/api/billing/addons`, {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (res.ok) setActiveAddons(await res.json());
      } catch {}
    };

    fetchSub();
    fetchAddons();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleUpgrade = async (planKey: string) => {
    if (!guardDemo('upgrade plans')) return;
    setLoadingPlan(planKey);
    try {
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const { auth } = await import('../lib/firebase');
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`${backendUrl}/api/billing/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ plan: planKey, interval: annual ? 'annual' : 'monthly', base_url: window.location.origin }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Checkout failed');
      }
      const { url } = await res.json();
      if (url) window.location.href = url;
      else showToast('error', 'Unable to start checkout.');
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setLoadingPlan(null);
    }
  };

  const handleAddonCheckout = async (addonKey: string) => {
    if (!guardDemo('purchase add-ons')) return;
    setLoadingAddon(addonKey);
    try {
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const { auth } = await import('../lib/firebase');
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`${backendUrl}/api/billing/addons/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ addon_key: addonKey, base_url: window.location.origin }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Checkout failed');
      }
      const { url } = await res.json();
      if (url) window.location.href = url;
      else showToast('error', 'Unable to start checkout.');
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setLoadingAddon(null);
    }
  };

  const handleCancelAddon = async (addonKey: string) => {
    if (!guardDemo('cancel add-ons')) return;
    try {
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const { auth } = await import('../lib/firebase');
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`${backendUrl}/api/billing/addons/${addonKey}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (res.ok) {
        setActiveAddons(prev => prev.map(a => a.addon_key === addonKey ? { ...a, cancel_at_period_end: true } : a));
        showToast('success', 'Add-on will be canceled at end of billing period.');
      } else {
        const data = await res.json().catch(() => ({}));
        showToast('error', data.detail || 'Failed to cancel add-on.');
      }
    } catch (e) {
      showToast('error', (e as Error).message);
    }
  };

  const handleManageBilling = async () => {
    try {
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const { auth } = await import('../lib/firebase');
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`${backendUrl}/api/billing/portal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ return_url: window.location.origin + '/billing' }),
      });
      if (res.ok) {
        const { url } = await res.json();
        if (url) window.location.href = url;
        else showToast('error', 'Could not open billing portal.');
      } else {
        const data = await res.json().catch(() => ({}));
        showToast('error', data.detail || 'Could not open billing portal.');
      }
    } catch (e) {
      showToast('error', (e as Error).message || 'Could not connect to billing service.');
    }
  };

  const currentPlan = subscription?.plan || 'free';
  const activeAddonKeys = activeAddons.map(a => a.addon_key);

  return (
    <div className="p-6 max-w-[1400px] mx-auto animate-fade-in">
      {/* Toast */}
      {toast && (
        <div className={cn(
          'fixed top-4 right-4 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium shadow-lg animate-fade-in border',
          toast.type === 'error'
            ? 'bg-card border-destructive/20 text-destructive'
            : 'bg-card border-emerald-500/20 text-emerald-600 dark:text-emerald-400',
        )}>
          {toast.type === 'error' ? <X size={14} /> : <Check size={14} />}
          {toast.message}
        </div>
      )}

      <div className="mb-8">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <CreditCard size={20} className="text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Billing</h1>
            <p className="text-sm text-muted-foreground">Manage your subscription, add-ons, and usage</p>
          </div>
        </div>
      </div>

      <div className="space-y-8">
        {/* Current plan */}
        <Card>
          <CardHeader><CardTitle>Current Plan</CardTitle></CardHeader>
          <CardContent>
            <div className="flex items-baseline justify-between mb-6">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-2xl font-semibold capitalize">{currentPlan === 'self_hosted' ? 'Self-Hosted' : currentPlan}</p>
                  <Badge variant={currentPlan === 'free' ? 'secondary' : 'info'}>{subscription?.status === 'active' ? 'Active' : subscription?.status === 'trialing' ? 'Trial' : 'Current'}</Badge>
                  {subscription?.cancel_at_period_end && <Badge variant="warning">Cancels at period end</Badge>}
                </div>
                <p className="text-sm text-muted-foreground mt-1">
                  {currentPlan === 'free' ? "You're on the free tier" : `Your plan is ${subscription?.status || 'active'}`}
                </p>
                {subscription?.current_period_end && (
                  <p className="text-xs text-muted-foreground mt-0.5">Renews {new Date(subscription.current_period_end).toLocaleDateString()}</p>
                )}
              </div>
              {currentPlan !== 'free' && (
                <Button variant="outline" size="sm" onClick={handleManageBilling} className="transition-colors">
                  Manage billing
                </Button>
              )}
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                { label: 'Tasks used', value: `${usageStats?.runsThisMonth ?? '—'}`, limit: currentPlan === 'free' ? '100' : 'Unlimited', numValue: usageStats?.runsThisMonth ?? 0, numLimit: currentPlan === 'free' ? 100 : 0 },
                { label: 'Workflows', value: `${usageStats?.workflows ?? '—'}`, limit: currentPlan === 'free' ? '5' : 'Unlimited', numValue: usageStats?.workflows ?? 0, numLimit: currentPlan === 'free' ? 5 : 0 },
                { label: 'Team members', value: '1', limit: currentPlan === 'free' ? '1' : activeAddonKeys.includes('team_collab') ? '25' : '1', numValue: 1, numLimit: currentPlan === 'free' ? 1 : 25 },
                { label: 'AI models', value: currentPlan === 'free' ? '3' : '22', limit: currentPlan === 'free' ? '3' : '22', numValue: currentPlan === 'free' ? 3 : 22, numLimit: currentPlan === 'free' ? 3 : 22 },
              ].map((s, i) => {
                const Icon = STAT_ICONS[i];
                const pct = s.numLimit > 0 ? Math.min((s.numValue / s.numLimit) * 100, 100) : 0;
                return (
                  <div key={s.label} className="bg-muted/30 rounded-xl p-4 border border-border/50 hover:shadow-sm transition-shadow">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Icon size={12} className="text-muted-foreground" />
                      <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">{s.label}</p>
                    </div>
                    <p className="text-lg font-bold tracking-tight">{s.value} <span className="text-xs text-muted-foreground font-normal">/ {s.limit}</span></p>
                    {s.numLimit > 0 && (
                      <div className="mt-2 h-1.5 bg-muted rounded-full overflow-hidden">
                        <div className={cn('h-full rounded-full transition-all duration-500', pct > 80 ? 'bg-amber-500' : 'bg-primary/60')} style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Upgrade options */}
        {currentPlan === 'free' && (
        <div>
          <div className="flex items-center justify-between mb-6">
            <div>
              <h3 className="text-lg font-semibold mb-1">Upgrade your plan</h3>
              <p className="text-sm text-muted-foreground">Unlock unlimited workflows, AI models, and more</p>
            </div>
            <div className="flex items-center gap-2 bg-muted rounded-full p-1">
              <button onClick={() => setAnnual(false)} className={cn('px-3 py-1.5 text-xs rounded-full transition-all', !annual ? 'bg-foreground text-background font-medium' : 'text-muted-foreground hover:text-foreground')}>Monthly</button>
              <button onClick={() => setAnnual(true)} className={cn('px-3 py-1.5 text-xs rounded-full transition-all flex items-center gap-1', annual ? 'bg-foreground text-background font-medium' : 'text-muted-foreground hover:text-foreground')}>Annual <span className="text-[10px] text-emerald-600 dark:text-emerald-400">-20%</span></button>
            </div>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {UPGRADE_PLANS.map(plan => {
              const price = annual ? Math.round(plan.price * 0.8) : plan.price;
              return (
              <Card key={plan.name} className={cn(
                'relative transition-all hover:shadow-md',
                plan.highlight
                  ? 'border-primary/40 shadow-lg shadow-primary/5 ring-1 ring-primary/20'
                  : 'hover:border-border'
              )}>
                {plan.highlight && (
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                    <Badge className="bg-primary text-primary-foreground shadow-sm">Recommended</Badge>
                  </div>
                )}
                <CardContent className="p-6">
                  <h4 className="font-semibold text-lg">{plan.name}</h4>
                  <p className="text-xs text-muted-foreground mb-4">{plan.desc}</p>
                  <div className="mb-5">
                    <span className="text-4xl font-bold tracking-tight">${price}</span>
                    <span className="text-sm text-muted-foreground">/mo</span>
                    {annual && <span className="text-[10px] text-muted-foreground ml-1">billed annually</span>}
                  </div>
                  <ul className="space-y-2.5 mb-6">
                    {plan.features.map(f => (
                      <li key={f} className="flex items-center gap-2 text-xs text-muted-foreground">
                        <div className="w-4 h-4 rounded-full bg-emerald-500/10 flex items-center justify-center shrink-0">
                          <Check size={10} className="text-emerald-600 dark:text-emerald-400" />
                        </div>
                        {f}
                      </li>
                    ))}
                  </ul>
                  <Button
                    className={cn(
                      "w-full transition-colors",
                      plan.highlight && "bg-primary hover:bg-primary/90 text-primary-foreground"
                    )}
                    variant={plan.highlight ? 'default' : 'outline'}
                    onClick={() => handleUpgrade(plan.planKey)}
                    disabled={!!loadingPlan}
                  >
                    {loadingPlan === plan.planKey ? (
                      <><Loader2 size={14} className="animate-spin" /> Redirecting...</>
                    ) : (
                      <><Crown size={14} /> Upgrade to {plan.name}</>
                    )}
                  </Button>
                </CardContent>
              </Card>
              );
            })}
          </div>
        </div>
        )}

        {/* Add-ons */}
        <div>
          <h3 className="text-lg font-semibold mb-1">Add-ons</h3>
          <p className="text-sm text-muted-foreground mb-4">Enhance your plan with premium features. Each add-on is billed separately.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {AVAILABLE_ADDONS.map(addon => {
              const isActive = activeAddonKeys.includes(addon.key);
              const addonData = activeAddons.find(a => a.addon_key === addon.key);
              const isCanceling = addonData?.cancel_at_period_end;
              return (
                <Card key={addon.key} className={cn(
                  'transition-all hover:shadow-md hover:border-border',
                  isActive && 'border-primary/40 bg-primary/[0.02]'
                )}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between mb-2">
                      <h4 className="font-medium text-sm">{addon.name}</h4>
                      {isActive && <Badge variant={isCanceling ? 'warning' : 'success'} className="text-[10px]">{isCanceling ? 'Canceling' : 'Active'}</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground mb-3">{addon.desc}</p>
                    <div className="flex items-center justify-between">
                      <p className="text-sm font-semibold">${addon.price}<span className="text-xs font-normal text-muted-foreground">/mo</span></p>
                      {isActive ? (
                        !isCanceling && (
                          <Button variant="outline" size="sm" className="text-xs h-7 transition-colors" onClick={() => handleCancelAddon(addon.key)}>
                            Cancel
                          </Button>
                        )
                      ) : (
                        <Button size="sm" className="text-xs h-7 bg-primary hover:bg-primary/90 text-primary-foreground transition-colors" onClick={() => handleAddonCheckout(addon.key)} disabled={loadingAddon === addon.key}>
                          {loadingAddon === addon.key ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />} Add
                        </Button>
                      )}
                    </div>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>

        {/* Feature comparison */}
        <Card>
          <CardHeader>
            <CardTitle>Feature Comparison</CardTitle>
            <CardDescription>What's included in each plan</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-hidden rounded-lg border border-border">
              <div className="grid grid-cols-5 gap-2 text-[11px] text-muted-foreground uppercase tracking-widest font-medium px-4 py-3 bg-muted/50">
                <div className="col-span-2">Feature</div>
                <div className="text-center">Free</div>
                <div className="text-center font-bold text-foreground">Cloud</div>
                <div className="text-center">Self-Hosted</div>
              </div>
              {[
                { feature: 'Workflows', free: '5', cloud: 'Unlimited', self: 'Unlimited' },
                { feature: 'Tasks / month', free: '100', cloud: '$0.01/task', self: 'Unlimited' },
                { feature: 'AI models', free: '3', cloud: '22', self: '22 (BYOK)' },
                { feature: 'Chatbots & agents', free: '1 each', cloud: 'Unlimited', self: 'Unlimited' },
                { feature: 'Tables & forms', free: '3 each', cloud: 'Unlimited', self: 'Unlimited' },
                { feature: 'Visual builder', free: true, cloud: true, self: true },
                { feature: 'Human approval', free: true, cloud: true, self: true },
                { feature: 'Cost tracking', free: 'Basic', cloud: 'Basic', self: 'Basic' },
                { feature: 'Memory entries', free: '50', cloud: '200', self: 'Unlimited' },
                { feature: 'Semantic search', free: false, cloud: false, self: false },
              ].map((r, idx) => (
                <div key={r.feature} className={cn(
                  'grid grid-cols-5 gap-2 py-2.5 px-4 border-b border-border text-sm',
                  idx % 2 === 0 && 'bg-muted/30'
                )}>
                  <div className="col-span-2 font-medium text-foreground">{r.feature}</div>
                  {[r.free, r.cloud, r.self].map((v, i) => (
                    <div key={i} className="text-center text-xs flex items-center justify-center">
                      {typeof v === 'boolean' ? (
                        v ? <Check size={14} className={cn('mx-auto', i === 1 ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground')} /> : <X size={14} className="mx-auto text-muted-foreground/40" />
                      ) : (
                        <span className={cn(i === 1 && 'font-semibold text-foreground')}>{v}</span>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground mt-3">Semantic search, extended audit trail, advanced analytics, and team collaboration are available as add-ons on any paid plan.</p>
          </CardContent>
        </Card>

        {/* Enterprise */}
        <Card className="bg-gradient-to-r from-muted/50 to-muted/30 border-border">
          <CardContent className="p-6 flex items-center justify-between">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <Crown size={16} className="text-primary" />
                <p className="font-semibold text-lg">Need Enterprise?</p>
              </div>
              <p className="text-sm text-muted-foreground">Managed hosting, SSO, SLA, white-label, dedicated support</p>
            </div>
            <a href="mailto:info@stryda.ai?subject=Enterprise%20Plan">
              <Button variant="outline" className="transition-colors"><Mail size={14} /> Contact Sales</Button>
            </a>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
