import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  User, Key, Users, CreditCard, AlertTriangle,
  Eye, EyeOff, Save, TestTube, ExternalLink, Trash2, Download,
  Mail, Crown, Check, X, Plus, Loader2,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { useAuthStore } from '../stores/authStore';
import { useApi } from '../api/useApi';
import {
  updateProfile as firebaseUpdateProfile,
  updatePassword as firebaseUpdatePassword,
  reauthenticateWithCredential,
  EmailAuthProvider,
  deleteUser as firebaseDeleteUser,
} from 'firebase/auth';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Separator } from '../components/ui/separator';
import { cn } from '../lib/utils';

type Tab = 'profile' | 'apikeys' | 'team' | 'billing' | 'danger';

const TABS: { key: Tab; label: string; icon: typeof User }[] = [
  { key: 'profile', label: 'Profile', icon: User },
  { key: 'apikeys', label: 'API Keys', icon: Key },
  { key: 'team', label: 'Team', icon: Users },
  { key: 'billing', label: 'Billing', icon: CreditCard },
  { key: 'danger', label: 'Danger Zone', icon: AlertTriangle },
];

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

function TeamTab({ showToast, user }: { showToast: (type: 'success' | 'error', message: string) => void; user: { uid: string; email: string | null; name: string | null; photoURL: string | null; isGuest: boolean } | null }) {
  const api = useApi();
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviting, setInviting] = useState(false);
  const [invitedEmails, setInvitedEmails] = useState<string[]>([]);

  // Load persisted invitations on mount
  useEffect(() => {
    api.settings.getTeamInvites?.()
      .then(setInvitedEmails)
      .catch(() => { showToast('error', 'Failed to load data'); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleInvite = async () => {
    if (!guardDemo('send team invites')) return;
    if (!inviteEmail.trim() || !inviteEmail.includes('@')) {
      showToast('error', 'Please enter a valid email address');
      return;
    }
    if (invitedEmails.includes(inviteEmail)) {
      showToast('error', 'This email has already been invited');
      return;
    }
    setInviting(true);
    try {
      await api.settings.sendTeamInvite(inviteEmail);
      setInvitedEmails(prev => [...prev, inviteEmail]);
      showToast('success', `Invitation sent to ${inviteEmail}`);
      setInviteEmail('');
    } catch (e) {
      showToast('error', (e as Error).message || 'Failed to send invitation');
    } finally {
      setInviting(false);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader><CardTitle>Invite Team Members</CardTitle><CardDescription>Add colleagues to your workspace</CardDescription></CardHeader>
        <CardContent>
          <div className="flex items-center gap-3">
            <Input
              placeholder="colleague@company.com"
              className="flex-1"
              type="email"
              value={inviteEmail}
              onChange={e => setInviteEmail(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && handleInvite()}
            />
            <Button onClick={handleInvite} disabled={inviting || !inviteEmail.trim()}>
              {inviting ? <><Loader2 size={14} className="animate-spin" /> Sending...</> : <><Plus size={14} /> Send invite</>}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground mt-2">Team members will receive an email invitation to join your workspace.</p>
        </CardContent>
      </Card>

      {/* Pending invitations */}
      {invitedEmails.length > 0 && (
        <Card>
          <CardHeader><CardTitle>Pending Invitations</CardTitle></CardHeader>
          <CardContent>
            <div className="space-y-2">
              {invitedEmails.map(email => (
                <div key={email} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center text-xs font-bold">
                      {email[0].toUpperCase()}
                    </div>
                    <div>
                      <p className="text-sm">{email}</p>
                      <p className="text-xs text-muted-foreground">Invited</p>
                    </div>
                  </div>
                  <Badge variant="warning">Pending</Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle>Your Account</CardTitle></CardHeader>
        <CardContent>
          <div className="flex items-center justify-between py-2">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-full bg-secondary flex items-center justify-center text-xs font-bold">
                {(user?.name || user?.email || 'U')[0].toUpperCase()}
              </div>
              <div>
                <p className="text-sm font-medium">{user?.name || 'You'}</p>
                <p className="text-xs text-muted-foreground">{user?.email}</p>
              </div>
            </div>
            <Badge variant="secondary">Owner</Badge>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

function PlatformApiKeysSection({ api, showToast }: { api: ReturnType<typeof useApi>; showToast: (type: 'success' | 'error', message: string) => void }) {
  const [keys, setKeys] = useState<{ id: string; name: string; key_prefix: string; raw_key?: string; last_used_at: string | null; created_at: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newRawKey, setNewRawKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);

  useEffect(() => {
    api.platformKeys.list().then(setKeys).catch(() => { /* Keys not configured */ }).finally(() => setLoading(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCreate = async () => {
    if (!guardDemo('create platform API keys')) return;
    setCreating(true);
    try {
      const key = await api.platformKeys.create(newKeyName || 'Default');
      setNewRawKey(key.raw_key || null);
      setKeys(prev => [key, ...prev]);
      setNewKeyName('');
      showToast('success', 'API key created');
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setCreating(false); }
  };

  const handleRevoke = async (id: string) => {
    if (!guardDemo('revoke platform API keys')) return;
    try {
      await api.platformKeys.revoke(id);
      setKeys(prev => prev.filter(k => k.id !== id));
      showToast('success', 'API key revoked');
    } catch (e) { showToast('error', (e as Error).message); }
  };

  const copyKey = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(true);
    setTimeout(() => setCopiedKey(false), 2000);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Platform API Keys</CardTitle>
        <CardDescription>Authenticate API calls to trigger workflows programmatically</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* New raw key display (only shown once after creation) */}
        {newRawKey && (
          <div className="bg-success/5 border border-success/20 rounded-lg p-4 space-y-2">
            <p className="text-xs font-medium text-success">New API key created — copy it now, it won't be shown again!</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 text-xs font-mono bg-card border border-border rounded px-2 py-1.5 break-all">{newRawKey}</code>
              <Button size="sm" variant="outline" onClick={() => copyKey(newRawKey)}>
                {copiedKey ? <><Check size={12} /> Copied</> : <>Copy</>}
              </Button>
            </div>
            <Button size="sm" variant="ghost" onClick={() => setNewRawKey(null)} className="text-xs">Dismiss</Button>
          </div>
        )}

        {/* Create new key */}
        <div className="flex items-center gap-3">
          <Input value={newKeyName} onChange={e => setNewKeyName(e.target.value)} placeholder="Key name (e.g. Production)" className="flex-1" />
          <Button onClick={handleCreate} disabled={creating}>
            {creating ? <><Loader2 size={14} className="animate-spin" /> Creating...</> : <><Key size={14} /> Create Key</>}
          </Button>
        </div>

        {/* List existing keys */}
        {loading ? (
          <div className="text-center py-4"><Loader2 size={16} className="animate-spin text-muted-foreground mx-auto" /></div>
        ) : keys.length === 0 && !newRawKey ? (
          <p className="text-xs text-muted-foreground text-center py-4">No API keys yet. Create one to trigger workflows via the REST API.</p>
        ) : (
          <div className="space-y-2">
            {keys.map(k => (
              <div key={k.id} className="flex items-center justify-between py-2 border-b border-border last:border-0">
                <div>
                  <p className="text-sm font-medium">{k.name}</p>
                  <p className="text-xs text-muted-foreground font-mono">{k.key_prefix}...</p>
                </div>
                <div className="flex items-center gap-2">
                  {k.last_used_at && <span className="text-[10px] text-muted-foreground">Used {new Date(k.last_used_at).toLocaleDateString()}</span>}
                  <Button variant="ghost" size="sm" onClick={() => handleRevoke(k.id)} className="text-muted-foreground hover:text-destructive">
                    <Trash2 size={12} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function BillingTab({ showToast }: { showToast: (type: 'success' | 'error', message: string) => void }) {
  const api = useApi();
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [loadingAddon, setLoadingAddon] = useState<string | null>(null);
  const [usageStats, setUsageStats] = useState<{ workflows: number; runsThisMonth: number } | null>(null);
  const [subscription, setSubscription] = useState<{ plan: string; status: string; current_period_end: string | null; cancel_at_period_end: boolean } | null>(null);
  const [activeAddons, setActiveAddons] = useState<{ addon_key: string; status: string; cancel_at_period_end: boolean; current_period_end: string | null }[]>([]);
  const [annual, setAnnual] = useState(true);

  useEffect(() => {
    api.dashboard.get().then(stats => {
      setUsageStats({ workflows: stats.total_workflows, runsThisMonth: stats.total_runs });
    }).catch(() => {});

    const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';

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
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';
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
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';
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
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';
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
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';
      const { auth } = await import('../lib/firebase');
      const token = await auth.currentUser?.getIdToken();
      const res = await fetch(`${backendUrl}/api/billing/portal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ return_url: window.location.origin + '/settings?tab=billing' }),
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
              <Button variant="outline" size="sm" onClick={handleManageBilling}>
                Manage billing
              </Button>
            )}
          </div>
          <div className="grid grid-cols-4 gap-4">
            {[
              { label: 'Tasks used', value: `${usageStats?.runsThisMonth ?? '—'}`, limit: currentPlan === 'free' ? '100' : 'Unlimited' },
              { label: 'Workflows', value: `${usageStats?.workflows ?? '—'}`, limit: currentPlan === 'free' ? '5' : 'Unlimited' },
              { label: 'Team members', value: '1', limit: currentPlan === 'free' ? '1' : activeAddonKeys.includes('team_collab') ? '25' : '1' },
              { label: 'AI models', value: currentPlan === 'free' ? '3' : '22', limit: currentPlan === 'free' ? '3' : '22' },
            ].map(s => (
              <div key={s.label}>
                <p className="text-xs text-muted-foreground uppercase tracking-widest mb-1">{s.label}</p>
                <p className="text-lg font-semibold">{s.value} <span className="text-xs text-muted-foreground font-normal">/ {s.limit}</span></p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Upgrade options — only for free users */}
      {currentPlan === 'free' && (
      <div>
        <div className="flex items-center justify-between mb-6">
          <div>
            <h3 className="text-lg font-semibold mb-1">Upgrade your plan</h3>
            <p className="text-sm text-muted-foreground">Unlock unlimited workflows, AI models, and more</p>
          </div>
          <div className="flex items-center gap-2 bg-muted rounded-full p-1">
            <button onClick={() => setAnnual(false)} className={cn('px-3 py-1.5 text-xs rounded-full transition-all', !annual ? 'bg-foreground text-background font-medium' : 'text-muted-foreground')}>Monthly</button>
            <button onClick={() => setAnnual(true)} className={cn('px-3 py-1.5 text-xs rounded-full transition-all flex items-center gap-1', annual ? 'bg-foreground text-background font-medium' : 'text-muted-foreground')}>Annual <span className="text-[10px] text-emerald-400">-20%</span></button>
          </div>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {UPGRADE_PLANS.map(plan => {
            const price = annual ? Math.round(plan.price * 0.8) : plan.price;
            return (
            <Card key={plan.name} className={cn(
              'relative transition-all',
              plan.highlight && 'border-violet-500/40 shadow-lg shadow-violet-500/5',
            )}>
              {plan.highlight && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <Badge className="bg-violet-600 text-white">Recommended</Badge>
                </div>
              )}
              <CardContent className="p-5">
                <h4 className="font-semibold text-lg">{plan.name}</h4>
                <p className="text-xs text-muted-foreground mb-3">{plan.desc}</p>
                <div className="mb-4">
                  <span className="text-3xl font-bold">${price}</span>
                  <span className="text-sm text-muted-foreground">/mo</span>
                  {annual && <span className="text-[10px] text-muted-foreground ml-1">billed annually</span>}
                </div>
                <ul className="space-y-2 mb-5">
                  {plan.features.map(f => (
                    <li key={f} className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Check size={12} className="text-emerald-400 shrink-0" /> {f}
                    </li>
                  ))}
                </ul>
                <Button
                  className={cn("w-full", plan.highlight && "bg-violet-600 hover:bg-violet-700 text-white")}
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
              <Card key={addon.key} className={cn('transition-all', isActive && 'border-emerald-500/40')}>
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
                        <Button variant="outline" size="sm" className="text-xs h-7" onClick={() => handleCancelAddon(addon.key)}>
                          Cancel
                        </Button>
                      )
                    ) : (
                      <Button size="sm" className="text-xs h-7" onClick={() => handleAddonCheckout(addon.key)} disabled={loadingAddon === addon.key}>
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
          <div className="overflow-hidden">
            <div className="grid grid-cols-5 gap-2 text-[11px] text-muted-foreground uppercase tracking-widest font-medium pb-2 border-b border-border">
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
            ].map(r => (
              <div key={r.feature} className="grid grid-cols-5 gap-2 py-2.5 border-b border-border text-sm">
                <div className="col-span-2">{r.feature}</div>
                {[r.free, r.cloud, r.self].map((v, i) => (
                  <div key={i} className="text-center text-xs">
                    {typeof v === 'boolean' ? (
                      v ? <Check size={14} className={cn('mx-auto', i === 1 ? 'text-success' : 'text-muted-foreground')} /> : <X size={14} className="mx-auto text-border" />
                    ) : (
                      <span className={cn(i === 1 && 'font-semibold text-foreground')}>{v}</span>
                    )}
                  </div>
                ))}
              </div>
            ))}
            <p className="text-xs text-muted-foreground mt-3">Semantic search, extended audit trail, advanced analytics, and team collaboration are available as add-ons on any paid plan.</p>
          </div>
        </CardContent>
      </Card>

      {/* Enterprise */}
      <Card>
        <CardContent className="p-5 flex items-center justify-between">
          <div>
            <p className="font-medium">Need Enterprise?</p>
            <p className="text-sm text-muted-foreground">Managed hosting, SSO, SLA, white-label, dedicated support</p>
          </div>
          <a href="mailto:info@stryda.ai?subject=Enterprise%20Plan">
            <Button variant="outline"><Mail size={14} /> Contact Sales</Button>
          </a>
        </CardContent>
      </Card>
    </div>
  );
}

export default function SettingsPage() {
  const user = useAuthStore((s) => s.user);
  const firebaseUser = useAuthStore((s) => s.firebaseUser);
  const api = useApi();
  const [searchParams] = useSearchParams();
  const tabFromUrl = searchParams.get('tab') as Tab | null;
  const [activeTab, setActiveTab] = useState<Tab>(tabFromUrl && TABS.some(t => t.key === tabFromUrl) ? tabFromUrl : 'profile');

  // Sync tab from URL changes
  useEffect(() => {
    if (tabFromUrl && TABS.some(t => t.key === tabFromUrl)) {
      setActiveTab(tabFromUrl);
    }
  }, [tabFromUrl]);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const showToast = (type: 'success' | 'error', message: string) => { setToast({ type, message }); setTimeout(() => setToast(null), 3000); };

  // Profile
  const [profileName, setProfileName] = useState(user?.name || '');
  const [profileEmail, setProfileEmail] = useState(user?.email || '');
  const [profileSaving, setProfileSaving] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);

  // API Keys
  const [anthropicKey, setAnthropicKey] = useState('');
  const [openaiKey, setOpenaiKey] = useState('');
  const [googleKey, setGoogleKey] = useState('');
  const [anthropicSaved, setAnthropicSaved] = useState(false);
  const [openaiSaved, setOpenaiSaved] = useState(false);
  const [googleSaved, setGoogleSaved] = useState(false);
  const [showAnthropic, setShowAnthropic] = useState(false);
  const [showOpenai, setShowOpenai] = useState(false);
  const [showGoogle, setShowGoogle] = useState(false);
  const [anthropicTesting, setAnthropicTesting] = useState(false);
  const [openaiTesting, setOpenaiTesting] = useState(false);
  const [googleTesting, setGoogleTesting] = useState(false);

  // Load saved provider keys on mount
  useEffect(() => {
    api.settings.getProviderKeys?.().then(keys => {
      const anthKey = keys?.find((k: { provider: string }) => k.provider === 'anthropic');
      const oaiKey = keys?.find((k: { provider: string }) => k.provider === 'openai');
      const gKey = keys?.find((k: { provider: string }) => k.provider === 'google');
      if (anthKey) { setAnthropicKey(anthKey.key_prefix); setAnthropicSaved(true); }
      if (oaiKey) { setOpenaiKey(oaiKey.key_prefix); setOpenaiSaved(true); }
      if (gKey) { setGoogleKey(gKey.key_prefix); setGoogleSaved(true); }
    }).catch(() => { /* Keys not configured */ });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Danger
  const [confirmDelete, setConfirmDelete] = useState('');
  const [exportingData, setExportingData] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const handleProfileSave = async () => {
    if (!guardDemo('update settings')) return;
    setProfileSaving(true);
    try {
      if (firebaseUser && profileName !== firebaseUser.displayName) await firebaseUpdateProfile(firebaseUser, { displayName: profileName });
      await api.settings.updateProfile({ name: profileName, email: profileEmail });
      showToast('success', 'Profile updated');
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setProfileSaving(false); }
  };

  const handlePasswordChange = async () => {
    if (!guardDemo('update settings')) return;
    if (!newPassword || newPassword.length < 8) { showToast('error', 'Password must be at least 8 characters'); return; }
    if (newPassword !== confirmPassword) { showToast('error', 'Passwords do not match'); return; }
    if (!firebaseUser?.email) { showToast('error', 'Password change requires an email account'); return; }
    setPasswordSaving(true);
    try {
      const credential = EmailAuthProvider.credential(firebaseUser.email, currentPassword);
      await reauthenticateWithCredential(firebaseUser, credential);
      await firebaseUpdatePassword(firebaseUser, newPassword);
      setCurrentPassword(''); setNewPassword(''); setConfirmPassword(''); setChangingPassword(false);
      showToast('success', 'Password updated');
    } catch (e) {
      const msg = (e as Error).message;
      showToast('error', msg.includes('wrong-password') || msg.includes('invalid-credential') ? 'Current password is incorrect' : msg);
    } finally { setPasswordSaving(false); }
  };

  const handleKeySave = async (provider: 'anthropic' | 'openai' | 'google') => {
    if (!guardDemo('save API keys')) return;
    const key = provider === 'anthropic' ? anthropicKey : provider === 'openai' ? openaiKey : googleKey;
    if (!key) return;
    if (provider === 'anthropic' && anthropicSaved && key.includes('...')) return;
    if (provider === 'openai' && openaiSaved && key.includes('...')) return;
    if (provider === 'google' && googleSaved && key.includes('...')) return;
    try {
      await api.settings.setProviderKey(provider, key);
      if (provider === 'anthropic') setAnthropicSaved(true);
      else if (provider === 'openai') setOpenaiSaved(true);
      else setGoogleSaved(true);
      showToast('success', `${provider} key saved`);
    }
    catch (e) { showToast('error', (e as Error).message); }
  };

  const handleKeyTest = async (provider: 'anthropic' | 'openai' | 'google') => {
    const setTesting = provider === 'anthropic' ? setAnthropicTesting : provider === 'openai' ? setOpenaiTesting : setGoogleTesting;
    setTesting(true);
    try {
      const result = await api.settings.testProviderKey(provider);
      showToast(result.valid ? 'success' : 'error', result.valid ? `${provider} key is valid` : `Key test failed: ${result.error || 'invalid'}`);
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setTesting(false); }
  };

  const handleExportData = async () => {
    setExportingData(true);
    try {
      const data = await api.settings.exportData();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a'); a.href = url; a.download = `stryda-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
      showToast('success', 'Data exported');
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setExportingData(false); }
  };

  const handleDeleteAccount = async () => {
    if (!guardDemo('delete account')) return;
    if (confirmDelete !== 'delete my account') return;
    setDeletingAccount(true);
    try {
      await api.settings.deleteAccount();
      if (firebaseUser) await firebaseDeleteUser(firebaseUser);
    } catch (e) { showToast('error', (e as Error).message); }
    finally { setDeletingAccount(false); }
  };

  return (
    <div className="p-8 lg:p-12 max-w-4xl mx-auto animate-fade-in">
      {/* Toast */}
      {toast && (
        <div className={cn(
          'fixed top-4 right-4 z-50 flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium shadow-lg animate-fade-in',
          toast.type === 'success' ? 'bg-card border border-success/20 text-success' : 'bg-card border border-destructive/20 text-destructive',
        )}>
          {toast.type === 'success' ? <Check size={14} /> : <X size={14} />}
          {toast.message}
        </div>
      )}

      {/* Header */}
      <div className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight">Settings</h1>
        <p className="text-muted-foreground mt-1">Manage your account, API keys, team, and billing</p>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b border-border mb-8">
        {TABS.map(tab => (
          <button key={tab.key} onClick={() => setActiveTab(tab.key)}
            className={cn('flex items-center gap-2 px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors',
              activeTab === tab.key ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}>
            <tab.icon size={14} /> {tab.label}
          </button>
        ))}
      </div>

      {/* ── Profile ── */}
      {activeTab === 'profile' && (
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Profile Information</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center gap-4 mb-4">
                <div className="w-16 h-16 rounded-full bg-secondary flex items-center justify-center text-xl font-bold">
                  {(profileName || 'U')[0].toUpperCase()}
                </div>
                <div>
                  <p className="font-medium">{profileName || 'User'}</p>
                  <p className="text-sm text-muted-foreground">{profileEmail}</p>
                  {user?.isGuest && <Badge variant="warning" className="mt-1">Guest</Badge>}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Display Name</label>
                  <Input value={profileName} onChange={e => setProfileName(e.target.value)} />
                </div>
                <div>
                  <label className="text-xs text-muted-foreground mb-1 block">Email Address</label>
                  <Input type="email" value={profileEmail} onChange={e => setProfileEmail(e.target.value)} />
                </div>
              </div>
              <Button onClick={handleProfileSave} disabled={profileSaving}>
                {profileSaving ? <><Loader2 size={14} className="animate-spin" /> Saving...</> : <><Save size={14} /> Save Changes</>}
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <CardTitle>Change Password</CardTitle>
                <Button variant="ghost" size="sm" onClick={() => setChangingPassword(!changingPassword)}>
                  {changingPassword ? 'Cancel' : 'Change'}
                </Button>
              </div>
            </CardHeader>
            {changingPassword && (
              <CardContent className="space-y-3">
                <Input type="password" value={currentPassword} onChange={e => setCurrentPassword(e.target.value)} placeholder="Current password" />
                <div className="grid grid-cols-2 gap-3">
                  <Input type="password" value={newPassword} onChange={e => setNewPassword(e.target.value)} placeholder="New password (min 8)" />
                  <Input type="password" value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} placeholder="Confirm password" />
                </div>
                <Button onClick={handlePasswordChange} disabled={passwordSaving}>
                  {passwordSaving ? <><Loader2 size={14} className="animate-spin" /> Updating...</> : <><Save size={14} /> Update Password</>}
                </Button>
              </CardContent>
            )}
          </Card>
        </div>
      )}

      {/* ── API Keys ── */}
      {activeTab === 'apikeys' && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Anthropic API Key</CardTitle>
              <CardDescription>Powers Claude models (Opus, Sonnet, Haiku)</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative">
                <Input type={showAnthropic ? 'text' : 'password'} value={anthropicKey} onChange={e => { setAnthropicKey(e.target.value); setAnthropicSaved(false); }} placeholder="sk-ant-api03-..." className="pr-10 font-mono" />
                {anthropicSaved && <p className="text-[10px] text-success mt-1">Key saved and encrypted on server</p>}
                <button onClick={() => setShowAnthropic(!showAnthropic)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showAnthropic ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => handleKeySave('anthropic')} disabled={!anthropicKey}><Save size={14} /> Save</Button>
                <Button variant="outline" onClick={() => handleKeyTest('anthropic')} disabled={!anthropicKey || anthropicTesting}>
                  {anthropicTesting ? <><Loader2 size={14} className="animate-spin" /> Testing...</> : <><TestTube size={14} /> Test</>}
                </Button>
              </div>
              <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1">
                Get your API key <ExternalLink size={10} />
              </a>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>OpenAI API Key</CardTitle>
              <CardDescription>Powers GPT-4.1, GPT-4o, o3, o4-mini</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative">
                <Input type={showOpenai ? 'text' : 'password'} value={openaiKey} onChange={e => { setOpenaiKey(e.target.value); setOpenaiSaved(false); }} placeholder="sk-proj-..." className="pr-10 font-mono" />
                {openaiSaved && <p className="text-[10px] text-success mt-1">Key saved and encrypted on server</p>}
                <button onClick={() => setShowOpenai(!showOpenai)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showOpenai ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => handleKeySave('openai')} disabled={!openaiKey}><Save size={14} /> Save</Button>
                <Button variant="outline" onClick={() => handleKeyTest('openai')} disabled={!openaiKey || openaiTesting}>
                  {openaiTesting ? <><Loader2 size={14} className="animate-spin" /> Testing...</> : <><TestTube size={14} /> Test</>}
                </Button>
              </div>
              <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1">
                Get your API key <ExternalLink size={10} />
              </a>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Google Gemini API Key</CardTitle>
              <CardDescription>Powers Gemini 2.5 Pro, Flash, and Flash Lite</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="relative">
                <Input type={showGoogle ? 'text' : 'password'} value={googleKey} onChange={e => { setGoogleKey(e.target.value); setGoogleSaved(false); }} placeholder="AIza..." className="pr-10 font-mono" />
                {googleSaved && <p className="text-[10px] text-success mt-1">Key saved and encrypted on server</p>}
                <button onClick={() => setShowGoogle(!showGoogle)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                  {showGoogle ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
              <div className="flex gap-2">
                <Button onClick={() => handleKeySave('google')} disabled={!googleKey}><Save size={14} /> Save</Button>
                <Button variant="outline" onClick={() => handleKeyTest('google')} disabled={!googleKey || googleTesting}>
                  {googleTesting ? <><Loader2 size={14} className="animate-spin" /> Testing...</> : <><TestTube size={14} /> Test</>}
                </Button>
              </div>
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="text-xs text-muted-foreground hover:text-foreground flex items-center gap-1">
                Get your API key <ExternalLink size={10} />
              </a>
            </CardContent>
          </Card>

          <Separator />

          {/* Platform API Keys for workflow triggering */}
          <PlatformApiKeysSection api={api} showToast={showToast} />
        </div>
      )}

      {/* ── Team ── */}
      {activeTab === 'team' && (
        <TeamTab showToast={showToast} user={user} />
      )}

      {/* ── Billing ── */}
      {activeTab === 'billing' && (
        <BillingTab showToast={showToast} />
      )}

      {/* ── Danger ── */}
      {activeTab === 'danger' && (
        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Export Data</CardTitle><CardDescription>Download all your workflows, runs, and settings as JSON</CardDescription></CardHeader>
            <CardContent>
              <Button variant="outline" onClick={handleExportData} disabled={exportingData}>
                {exportingData ? <><Loader2 size={14} className="animate-spin" /> Preparing...</> : <><Download size={14} /> Export Data</>}
              </Button>
            </CardContent>
          </Card>

          <Card className="border-destructive/20">
            <CardHeader>
              <CardTitle className="text-destructive">Delete Account</CardTitle>
              <CardDescription>Permanently delete your account and all data. This cannot be undone.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div>
                <p className="text-xs text-muted-foreground mb-1">Type <code className="font-mono text-destructive">delete my account</code> to confirm:</p>
                <Input value={confirmDelete} onChange={e => setConfirmDelete(e.target.value)} placeholder="delete my account" className="font-mono" />
              </div>
              <Button variant="destructive" onClick={handleDeleteAccount} disabled={confirmDelete !== 'delete my account' || deletingAccount}>
                {deletingAccount ? <><Loader2 size={14} className="animate-spin" /> Deleting...</> : <><Trash2 size={14} /> Delete Account</>}
              </Button>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
