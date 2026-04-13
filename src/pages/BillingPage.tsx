import { useState, useEffect, useCallback } from 'react';
import {
  CreditCard, Check, X, Plus, Loader2, Crown, Mail, Zap, BarChart3, Users, Cpu,
  AlertTriangle, Download, FileText, Calendar, TrendingUp, Shield, RefreshCw,
  ChevronDown, ChevronUp, ExternalLink, Clock, DollarSign, Activity,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { useApi } from '../api/useApi';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Progress } from '../components/ui/progress';
import { Separator } from '../components/ui/separator';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';
import {
  Dialog, DialogContent, DialogHeader, DialogFooter, DialogTitle, DialogDescription,
} from '../components/ui/dialog';
import { cn } from '../lib/utils';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const UPGRADE_PLANS = [
  {
    name: 'Cloud', planKey: 'cloud', price: 5, desc: 'Pay per task',
    features: ['$0.01 per task', 'Unlimited workflows', '22 AI models', 'Unlimited chatbots & agents', 'Unlimited tables & forms', '$5/mo minimum'],
    highlight: true,
  },
  {
    name: 'Self-Hosted', planKey: 'self_hosted', price: 10, desc: 'Your servers',
    features: ['Unlimited tasks', 'Full source access', 'Docker deploy', 'Your infrastructure', 'Bring your own AI keys', 'Community support'],
    highlight: false,
  },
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

const PLAN_LIMITS: Record<string, { tasks: number; workflows: number; members: number; models: number }> = {
  free: { tasks: 100, workflows: 5, members: 1, models: 3 },
  cloud: { tasks: 0, workflows: 0, members: 1, models: 22 }, // 0 = unlimited
  self_hosted: { tasks: 0, workflows: 0, members: 1, models: 22 },
};

const COMPARISON_FEATURES = [
  { feature: 'Workflows', free: '5', cloud: 'Unlimited', self: 'Unlimited', enterprise: 'Unlimited' },
  { feature: 'Tasks / month', free: '100', cloud: '$0.01/task', self: 'Unlimited', enterprise: 'Unlimited' },
  { feature: 'AI models', free: '3', cloud: '22', self: '22 (BYOK)', enterprise: '22+ custom' },
  { feature: 'Chatbots & agents', free: '1 each', cloud: 'Unlimited', self: 'Unlimited', enterprise: 'Unlimited' },
  { feature: 'Tables & forms', free: '3 each', cloud: 'Unlimited', self: 'Unlimited', enterprise: 'Unlimited' },
  { feature: 'Visual builder', free: true, cloud: true, self: true, enterprise: true },
  { feature: 'Human approval', free: true, cloud: true, self: true, enterprise: true },
  { feature: 'Cost tracking', free: 'Basic', cloud: 'Basic', self: 'Basic', enterprise: 'Advanced' },
  { feature: 'Memory entries', free: '50', cloud: '200', self: 'Unlimited', enterprise: 'Unlimited' },
  { feature: 'Semantic search', free: false, cloud: false, self: false, enterprise: true },
  { feature: 'SSO / SAML', free: false, cloud: false, self: false, enterprise: true },
  { feature: 'SLA guarantee', free: false, cloud: false, self: false, enterprise: true },
  { feature: 'Dedicated support', free: false, cloud: false, self: false, enterprise: true },
  { feature: 'Custom integrations', free: false, cloud: false, self: true, enterprise: true },
];

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Subscription {
  plan: string;
  status: string;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
}

interface ActiveAddon {
  addon_key: string;
  status: string;
  cancel_at_period_end: boolean;
  current_period_end: string | null;
}

interface Invoice {
  id: string;
  date: string;
  amount: number;
  status: 'paid' | 'pending' | 'failed' | 'draft';
  description: string;
  pdf_url?: string;
}

type FetchError = { source: string; message: string };

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function getBackendUrl() {
  return import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
}

async function getAuthToken(): Promise<string | undefined> {
  const { auth } = await import('../lib/firebase');
  // Wait for Firebase auth to be ready if currentUser is not yet set
  if (!auth.currentUser) {
    await new Promise<void>((resolve) => {
      const unsub = auth.onAuthStateChanged(() => { unsub(); resolve(); });
      // Don't wait forever — resolve after 3s even if no user
      setTimeout(() => resolve(), 3000);
    });
  }
  return auth.currentUser?.getIdToken();
}

function authHeaders(token?: string): Record<string, string> {
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function formatCurrency(cents: number | undefined | null): string {
  return `$${((cents ?? 0) / 100).toFixed(2)}`;
}

function formatDate(iso: string | undefined | null): string {
  if (!iso) return '--';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '--';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function paymentStatusConfig(status: string) {
  switch (status) {
    case 'active':
      return { label: 'Active', color: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/20', icon: Check, desc: 'Your subscription is active and in good standing.' };
    case 'trialing':
      return { label: 'Trial', color: 'bg-blue-500/15 text-blue-600 dark:text-blue-400 border-blue-500/20', icon: Clock, desc: 'You are currently on a free trial.' };
    case 'past_due':
      return { label: 'Past Due', color: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/20', icon: AlertTriangle, desc: 'Your payment is past due. Please update your payment method to avoid service interruption.' };
    case 'canceled':
    case 'cancelled':
      return { label: 'Cancelled', color: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/20', icon: X, desc: 'Your subscription has been cancelled.' };
    case 'unpaid':
      return { label: 'Unpaid', color: 'bg-red-500/15 text-red-600 dark:text-red-400 border-red-500/20', icon: AlertTriangle, desc: 'Payment failed. Please update your payment method immediately.' };
    default:
      return { label: 'Free', color: 'bg-stone-500/15 text-stone-600 dark:text-stone-400 border-stone-500/20', icon: Shield, desc: 'You are on the free tier.' };
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function BillingPage() {
  const api = useApi();

  // Loading / error state
  const [pageReady, setPageReady] = useState(false);
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [loadingAddon, setLoadingAddon] = useState<string | null>(null);
  const [fetchErrors, setFetchErrors] = useState<FetchError[]>([]);

  // Data
  const [usageStats, setUsageStats] = useState<{ workflows: number; runsThisMonth: number; teamMembers?: number } | null>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [activeAddons, setActiveAddons] = useState<ActiveAddon[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(true);

  // UI state
  const [annual, setAnnual] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [cancelDialog, setCancelDialog] = useState<string | null>(null);
  const [showAllInvoices, setShowAllInvoices] = useState(false);

  // ------- Toast -------
  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  }, []);

  const addFetchError = useCallback((source: string, err: unknown) => {
    const message = err instanceof Error ? err.message : 'An unexpected error occurred';
    if (import.meta.env.DEV) console.error(`[BillingPage] ${source}:`, err);
    setFetchErrors(prev => {
      if (prev.some(e => e.source === source)) return prev;
      return [...prev, { source, message }];
    });
  }, []);

  // ------- Data fetching -------
  useEffect(() => {
    const backendUrl = getBackendUrl();

    // Dashboard stats
    api.dashboard.get().then(stats => {
      setUsageStats({ workflows: stats.total_workflows, runsThisMonth: stats.total_runs, teamMembers: 1 });
    }).catch((err) => {
      addFetchError('usage', err);
    });

    // Subscription
    const fetchSub = async () => {
      try {
        const token = await getAuthToken();
        const res = await fetch(`${backendUrl}/api/billing/subscription`, {
          headers: authHeaders(token),
        });
        if (res.ok) {
          setSubscription(await res.json());
        } else {
          addFetchError('subscription', new Error(`HTTP ${res.status}`));
        }
      } catch (err) {
        addFetchError('subscription', err);
      }
    };

    // Add-ons
    const fetchAddons = async () => {
      try {
        const token = await getAuthToken();
        const res = await fetch(`${backendUrl}/api/billing/addons`, {
          headers: authHeaders(token),
        });
        if (res.ok) {
          const data = await res.json();
          setActiveAddons(Array.isArray(data) ? data : data.addons ?? []);
        } else {
          addFetchError('addons', new Error(`HTTP ${res.status}`));
        }
      } catch (err) {
        addFetchError('addons', err);
      }
    };

    // Invoices
    const fetchInvoices = async () => {
      setInvoicesLoading(true);
      try {
        const token = await getAuthToken();
        const res = await fetch(`${backendUrl}/api/billing/invoices`, {
          headers: authHeaders(token),
        });
        if (res.ok) {
          const data = await res.json();
          setInvoices(Array.isArray(data) ? data : data.items ?? data.invoices ?? []);
        } else {
          // Invoices endpoint might not exist yet -- degrade gracefully
          if (import.meta.env.DEV) console.warn('[BillingPage] invoices endpoint returned', res.status);
        }
      } catch (err) {
        if (import.meta.env.DEV) console.warn('[BillingPage] invoices fetch failed:', err);
      } finally {
        setInvoicesLoading(false);
      }
    };

    Promise.allSettled([fetchSub(), fetchAddons(), fetchInvoices()]).finally(() => setPageReady(true));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ------- Handlers -------

  const handleUpgrade = async (planKey: string) => {
    if (!guardDemo('upgrade plans')) return;
    setLoadingPlan(planKey);
    try {
      const backendUrl = getBackendUrl();
      const token = await getAuthToken();
      const res = await fetch(`${backendUrl}/api/billing/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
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
      const backendUrl = getBackendUrl();
      const token = await getAuthToken();
      const res = await fetch(`${backendUrl}/api/billing/addons/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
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
    setCancelDialog(null);
    try {
      const backendUrl = getBackendUrl();
      const token = await getAuthToken();
      const res = await fetch(`${backendUrl}/api/billing/addons/${addonKey}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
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
      const backendUrl = getBackendUrl();
      const token = await getAuthToken();
      const res = await fetch(`${backendUrl}/api/billing/portal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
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

  const handleExportInvoices = useCallback(() => {
    if (invoices.length === 0) return;
    const header = 'Description,Date,Amount,Status';
    const rows = invoices.map(inv => {
      const desc = inv.description.replace(/"/g, '""');
      return `"${desc}","${inv.date}","${(inv.amount / 100).toFixed(2)}","${inv.status}"`;
    });
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `invoices-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('success', `Exported ${invoices.length} invoice(s) to CSV.`);
  }, [invoices, showToast]);

  // ------- Derived -------

  const currentPlan = subscription?.plan || 'free';
  const activeAddonKeys = activeAddons.map(a => a.addon_key);
  const limits = PLAN_LIMITS[currentPlan] || PLAN_LIMITS.free;
  const statusConfig = paymentStatusConfig(subscription?.status || 'free');
  const StatusIcon = statusConfig.icon;

  // Cost projection
  const planBaseCost = currentPlan === 'cloud' ? 500 : currentPlan === 'self_hosted' ? 1000 : 0; // in cents
  const perTaskCost = currentPlan === 'cloud' ? 1 : 0; // 1 cent
  const taskCost = (usageStats?.runsThisMonth ?? 0) * perTaskCost;
  const addonsCost = activeAddons.filter(a => !a.cancel_at_period_end).reduce((sum, a) => {
    const addon = AVAILABLE_ADDONS.find(av => av.key === a.addon_key);
    return sum + (addon ? addon.price * 100 : 0);
  }, 0);
  const projectedTotal = planBaseCost + taskCost + addonsCost;

  const visibleInvoices = showAllInvoices ? invoices : invoices.slice(0, 5);

  // ------- Render -------

  if (!pageReady) {
    return (
      <div className="p-6 max-w-[1400px] mx-auto animate-fade-in">
        <div className="mb-8">
          <div className="flex items-center gap-3 mb-1">
            <div className="w-10 h-10 rounded-xl bg-muted animate-pulse" />
            <div className="space-y-2">
              <div className="h-6 w-24 bg-muted rounded-lg animate-pulse" />
              <div className="h-4 w-56 bg-muted rounded animate-pulse" />
            </div>
          </div>
        </div>
        <div className="space-y-6">
          <div className="h-64 bg-muted rounded-xl animate-pulse" />
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[1, 2, 3].map(i => <div key={i} className="h-48 bg-muted rounded-xl animate-pulse" />)}
          </div>
          <div className="h-40 bg-muted rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-[1400px] mx-auto animate-fade-in">
      {/* Toast */}
      {toast && (
        <div role="alert" className={cn(
          'fixed top-4 right-4 z-50 flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-medium shadow-lg animate-fade-in border',
          toast.type === 'error'
            ? 'bg-card border-destructive/20 text-destructive'
            : 'bg-card border-emerald-500/20 text-emerald-600 dark:text-emerald-400',
        )}>
          {toast.type === 'error' ? <X size={14} aria-hidden="true" /> : <Check size={14} aria-hidden="true" />}
          {toast.message}
        </div>
      )}

      {/* Cancel Add-on Confirmation Dialog */}
      <Dialog open={!!cancelDialog} onOpenChange={(open) => !open && setCancelDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel add-on?</DialogTitle>
            <DialogDescription>
              The add-on will remain active until the end of your current billing period. After that, it will not renew and you will lose access to its features.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelDialog(null)}>Keep add-on</Button>
            <Button variant="destructive" onClick={() => cancelDialog && handleCancelAddon(cancelDialog)}>
              Confirm cancellation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Page header */}
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-1">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <CreditCard size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Billing</h1>
            <p className="text-sm text-muted-foreground">Manage your subscription, add-ons, and usage</p>
          </div>
        </div>
      </div>

      {/* Fetch error banner */}
      {fetchErrors.length > 0 && (
        <div role="alert" className="mb-6 p-4 rounded-xl border border-amber-500/30 bg-amber-500/5">
          <div className="flex items-start gap-2">
            <AlertTriangle size={16} className="text-amber-500 mt-0.5 shrink-0" aria-hidden="true" />
            <div className="text-sm">
              <p className="font-medium text-amber-600 dark:text-amber-400 mb-1">Some data could not be loaded</p>
              <ul className="space-y-0.5 text-muted-foreground text-xs">
                {fetchErrors.map(e => (
                  <li key={e.source}>Failed to load {e.source}: {e.message}</li>
                ))}
              </ul>
              <button
                onClick={() => window.location.reload()}
                aria-label="Retry loading billing data"
                className="mt-2 text-xs font-medium text-amber-600 dark:text-amber-400 hover:underline flex items-center gap-1"
              >
                <RefreshCw size={10} aria-hidden="true" /> Retry
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="space-y-8">

        {/* ========================================================= */}
        {/* Payment Status + Current Plan                              */}
        {/* ========================================================= */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <CardTitle>Current Plan</CardTitle>
              {currentPlan !== 'free' && (
                <Button variant="outline" size="sm" onClick={handleManageBilling} className="transition-colors">
                  <ExternalLink size={12} aria-hidden="true" /> Manage in Stripe
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent>
            {/* Payment status indicator */}
            <div className={cn('flex items-center gap-3 p-3 rounded-lg border mb-6', statusConfig.color)}>
              <StatusIcon size={16} aria-hidden="true" />
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-semibold">{statusConfig.label}</span>
                  <span className="text-xs opacity-80 capitalize">{currentPlan === 'self_hosted' ? 'Self-Hosted' : currentPlan} plan</span>
                </div>
                <p className="text-xs opacity-70 mt-0.5">{statusConfig.desc}</p>
              </div>
              {subscription?.cancel_at_period_end && (
                <Badge variant="warning">Cancels at period end</Badge>
              )}
            </div>

            {subscription?.current_period_end && (
              <p className="text-xs text-muted-foreground mb-4 flex items-center gap-1">
                <Calendar size={10} aria-hidden="true" />
                {subscription.cancel_at_period_end ? 'Access ends' : 'Renews'} {formatDate(subscription.current_period_end)}
              </p>
            )}

            {/* Usage metrics dashboard */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {[
                {
                  label: 'Tasks used',
                  value: usageStats?.runsThisMonth ?? 0,
                  displayValue: `${usageStats?.runsThisMonth ?? '\u2014'}`,
                  limit: limits.tasks,
                  limitLabel: limits.tasks === 0 ? 'Unlimited' : `${limits.tasks}`,
                },
                {
                  label: 'Workflows',
                  value: usageStats?.workflows ?? 0,
                  displayValue: `${usageStats?.workflows ?? '\u2014'}`,
                  limit: limits.workflows,
                  limitLabel: limits.workflows === 0 ? 'Unlimited' : `${limits.workflows}`,
                },
                {
                  label: 'Team members',
                  value: usageStats?.teamMembers ?? 1,
                  displayValue: `${usageStats?.teamMembers ?? 1}`,
                  limit: activeAddonKeys.includes('team_collab') ? 25 : limits.members,
                  limitLabel: activeAddonKeys.includes('team_collab') ? '25' : `${limits.members}`,
                },
                {
                  label: 'AI models',
                  value: limits.models,
                  displayValue: `${limits.models}`,
                  limit: limits.models,
                  limitLabel: `${limits.models}`,
                },
              ].map((s, i) => {
                const Icon = STAT_ICONS[i];
                const pct = s.limit > 0 ? Math.min((s.value / s.limit) * 100, 100) : 0;
                const isNearLimit = pct > 80;
                const isAtLimit = pct >= 100;
                return (
                  <div key={s.label} className="bg-muted/30 rounded-xl p-4 border border-border/50 hover:shadow-sm transition-shadow">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Icon size={12} className="text-muted-foreground" aria-hidden="true" />
                      <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">{s.label}</p>
                    </div>
                    <p className="text-lg font-bold tracking-tight">
                      {s.displayValue}{' '}
                      <span className="text-xs text-muted-foreground font-normal">/ {s.limitLabel}</span>
                    </p>
                    {s.limit > 0 && (
                      <div className="mt-2 space-y-1">
                        <Progress
                          value={pct}
                          aria-label={`${s.label}: ${s.displayValue} of ${s.limitLabel}`}
                          className={cn('h-1.5', isAtLimit && '[&>div]:bg-red-500', isNearLimit && !isAtLimit && '[&>div]:bg-amber-500')}
                        />
                        {isNearLimit && (
                          <p className={cn('text-[10px] font-medium', isAtLimit ? 'text-red-500' : 'text-amber-500')}>
                            {isAtLimit ? 'Limit reached' : `${Math.round(pct)}% used`}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* ========================================================= */}
        {/* Cost Projection                                           */}
        {/* ========================================================= */}
        {currentPlan !== 'free' && (
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2">
                <TrendingUp size={16} className="text-primary" aria-hidden="true" />
                <CardTitle>Cost Projection</CardTitle>
              </div>
              <CardDescription>Estimated cost for the current billing period based on your usage so far</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-4 mb-4">
                <div className="bg-muted/30 rounded-lg p-3 border border-border/50">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium mb-1">Base plan</p>
                  <p className="text-lg font-bold">{formatCurrency(planBaseCost)}</p>
                </div>
                {perTaskCost > 0 && (
                  <div className="bg-muted/30 rounded-lg p-3 border border-border/50">
                    <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium mb-1">Task usage</p>
                    <p className="text-lg font-bold">{formatCurrency(taskCost)}</p>
                    <p className="text-[10px] text-muted-foreground">{usageStats?.runsThisMonth ?? 0} tasks x $0.01</p>
                  </div>
                )}
                <div className="bg-muted/30 rounded-lg p-3 border border-border/50">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium mb-1">Add-ons</p>
                  <p className="text-lg font-bold">{formatCurrency(addonsCost)}</p>
                  <p className="text-[10px] text-muted-foreground">{activeAddons.filter(a => !a.cancel_at_period_end).length} active</p>
                </div>
                <div className="bg-primary/5 rounded-lg p-3 border border-primary/20">
                  <p className="text-[10px] text-primary uppercase tracking-widest font-medium mb-1">Projected total</p>
                  <p className="text-2xl font-bold text-primary">{formatCurrency(projectedTotal)}</p>
                  <p className="text-[10px] text-muted-foreground">this billing period</p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <Activity size={10} aria-hidden="true" />
                Based on current usage. Final amount may vary depending on usage for the remainder of the period.
              </p>
            </CardContent>
          </Card>
        )}

        {/* ========================================================= */}
        {/* Upgrade Options                                            */}
        {/* ========================================================= */}
        {currentPlan === 'free' && (
          <div>
            <div className="flex items-center justify-between mb-6">
              <div>
                <h3 className="text-lg font-semibold mb-1">Upgrade your plan</h3>
                <p className="text-sm text-muted-foreground">Unlock unlimited workflows, AI models, and more</p>
              </div>
              <div className="flex items-center gap-2 bg-muted rounded-full p-1" role="radiogroup" aria-label="Billing frequency">
                <button
                  role="radio"
                  aria-checked={!annual}
                  onClick={() => setAnnual(false)}
                  className={cn('px-3 py-1.5 text-xs rounded-full transition-all', !annual ? 'bg-foreground text-background font-medium' : 'text-muted-foreground hover:text-foreground')}
                >
                  Monthly
                </button>
                <button
                  role="radio"
                  aria-checked={annual}
                  onClick={() => setAnnual(true)}
                  className={cn('px-3 py-1.5 text-xs rounded-full transition-all flex items-center gap-1', annual ? 'bg-foreground text-background font-medium' : 'text-muted-foreground hover:text-foreground')}
                >
                  Annual <span className="text-[10px] text-emerald-600 dark:text-emerald-400">-20%</span>
                </button>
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
                      : 'hover:border-border',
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
                              <Check size={10} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                            </div>
                            {f}
                          </li>
                        ))}
                      </ul>
                      <Button
                        className={cn(
                          'w-full transition-colors',
                          plan.highlight && 'bg-primary hover:bg-primary/90 text-primary-foreground',
                        )}
                        variant={plan.highlight ? 'default' : 'outline'}
                        onClick={() => handleUpgrade(plan.planKey)}
                        disabled={!!loadingPlan}
                      >
                        {loadingPlan === plan.planKey ? (
                          <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Redirecting...</>
                        ) : (
                          <><Crown size={14} aria-hidden="true" /> Upgrade to {plan.name}</>
                        )}
                      </Button>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )}

        {/* ========================================================= */}
        {/* Add-ons (enhanced)                                         */}
        {/* ========================================================= */}
        <div>
          <h3 className="text-lg font-semibold mb-1">Add-ons</h3>
          <p className="text-sm text-muted-foreground mb-4">Enhance your plan with premium features. Each add-on is billed separately.</p>

          <Tabs defaultValue="all" className="w-full">
            <TabsList className="mb-4">
              <TabsTrigger value="all">All add-ons</TabsTrigger>
              {activeAddonKeys.length > 0 && <TabsTrigger value="active">Active ({activeAddonKeys.length})</TabsTrigger>}
            </TabsList>

            <TabsContent value="all">
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {AVAILABLE_ADDONS.map(addon => {
                  const isActive = activeAddonKeys.includes(addon.key);
                  const addonData = activeAddons.find(a => a.addon_key === addon.key);
                  const isCanceling = addonData?.cancel_at_period_end;
                  return (
                    <Card key={addon.key} className={cn(
                      'transition-all hover:shadow-md hover:border-border',
                      isActive && 'border-primary/40 bg-primary/[0.02]',
                    )}>
                      <CardContent className="p-4">
                        <div className="flex items-start justify-between mb-2">
                          <h4 className="font-medium text-sm">{addon.name}</h4>
                          {isActive && (
                            <Badge variant={isCanceling ? 'warning' : 'success'} className="text-[10px]">
                              {isCanceling ? 'Canceling' : 'Active'}
                            </Badge>
                          )}
                        </div>
                        <p className="text-xs text-muted-foreground mb-3">{addon.desc}</p>

                        {/* Renewal info for active add-ons */}
                        {isActive && addonData?.current_period_end && (
                          <div className="flex items-center gap-1 text-[10px] text-muted-foreground mb-3">
                            <Calendar size={9} aria-hidden="true" />
                            {isCanceling ? 'Access until' : 'Renews'} {formatDate(addonData.current_period_end)}
                          </div>
                        )}

                        <Separator className="mb-3" />
                        <div className="flex items-center justify-between">
                          <p className="text-sm font-semibold">
                            ${addon.price}<span className="text-xs font-normal text-muted-foreground">/mo</span>
                          </p>
                          {isActive ? (
                            !isCanceling && (
                              <Button
                                variant="outline"
                                size="sm"
                                className="text-xs h-7 transition-colors text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/20"
                                onClick={() => setCancelDialog(addon.key)}
                              >
                                Cancel
                              </Button>
                            )
                          ) : (
                            <Button
                              size="sm"
                              className="text-xs h-7 bg-primary hover:bg-primary/90 text-primary-foreground transition-colors"
                              onClick={() => handleAddonCheckout(addon.key)}
                              disabled={loadingAddon === addon.key}
                            >
                              {loadingAddon === addon.key ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Plus size={12} aria-hidden="true" />} Add
                            </Button>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  );
                })}
              </div>
            </TabsContent>

            {activeAddonKeys.length > 0 && (
              <TabsContent value="active">
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {AVAILABLE_ADDONS.filter(a => activeAddonKeys.includes(a.key)).map(addon => {
                    const addonData = activeAddons.find(a => a.addon_key === addon.key);
                    const isCanceling = addonData?.cancel_at_period_end;
                    return (
                      <Card key={addon.key} className="border-primary/40 bg-primary/[0.02] transition-all hover:shadow-md">
                        <CardContent className="p-4">
                          <div className="flex items-start justify-between mb-2">
                            <h4 className="font-medium text-sm">{addon.name}</h4>
                            <Badge variant={isCanceling ? 'warning' : 'success'} className="text-[10px]">
                              {isCanceling ? 'Canceling' : 'Active'}
                            </Badge>
                          </div>
                          <p className="text-xs text-muted-foreground mb-3">{addon.desc}</p>
                          {addonData?.current_period_end && (
                            <div className="flex items-center gap-1 text-[10px] text-muted-foreground mb-3">
                              <Calendar size={9} aria-hidden="true" />
                              {isCanceling ? 'Access until' : 'Renews'} {formatDate(addonData.current_period_end)}
                            </div>
                          )}
                          <Separator className="mb-3" />
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-semibold">
                              ${addon.price}<span className="text-xs font-normal text-muted-foreground">/mo</span>
                            </p>
                            <p className="text-xs text-muted-foreground">
                              {formatCurrency(addon.price * 100)}/mo
                            </p>
                          </div>
                          {!isCanceling && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="w-full mt-3 text-xs h-7 transition-colors text-destructive hover:text-destructive hover:bg-destructive/10 border-destructive/20"
                              onClick={() => setCancelDialog(addon.key)}
                            >
                              Cancel add-on
                            </Button>
                          )}
                        </CardContent>
                      </Card>
                    );
                  })}
                </div>
              </TabsContent>
            )}
          </Tabs>
        </div>

        {/* ========================================================= */}
        {/* Billing History                                            */}
        {/* ========================================================= */}
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText size={16} className="text-primary" aria-hidden="true" />
                <CardTitle>Billing History</CardTitle>
              </div>
              {invoices.length > 0 && (
                <div className="flex items-center gap-2">
                  <Button variant="outline" size="sm" onClick={handleExportInvoices} className="transition-colors" aria-label="Export invoices as CSV">
                    <Download size={12} aria-hidden="true" /> Export CSV
                  </Button>
                  <Button variant="outline" size="sm" onClick={handleManageBilling} className="transition-colors" aria-label="View all invoices in Stripe">
                    <ExternalLink size={12} aria-hidden="true" /> View all in Stripe
                  </Button>
                </div>
              )}
            </div>
            <CardDescription>Recent invoices and payment history</CardDescription>
          </CardHeader>
          <CardContent>
            {invoicesLoading ? (
              <div className="flex items-center justify-center py-8 text-muted-foreground">
                <Loader2 size={16} className="animate-spin mr-2" aria-hidden="true" />
                Loading invoices...
              </div>
            ) : invoices.length === 0 ? (
              <div className="text-center py-8">
                <FileText size={24} className="mx-auto text-muted-foreground/40 mb-2" aria-hidden="true" />
                <p className="text-sm text-muted-foreground">No invoices yet</p>
                <p className="text-xs text-muted-foreground/60 mt-1">Invoices will appear here after your first payment.</p>
              </div>
            ) : (
              <>
                <div className="overflow-hidden rounded-lg border border-border" role="table" aria-label="Billing history">
                  {/* Table header */}
                  <div className="grid grid-cols-12 gap-2 text-[10px] text-muted-foreground uppercase tracking-widest font-medium px-4 py-2.5 bg-muted/50" role="row">
                    <div className="col-span-4" role="columnheader">Description</div>
                    <div className="col-span-2" role="columnheader">Date</div>
                    <div className="col-span-2 text-right" role="columnheader">Amount</div>
                    <div className="col-span-2 text-center" role="columnheader">Status</div>
                    <div className="col-span-2 text-right" role="columnheader">Invoice</div>
                  </div>
                  {visibleInvoices.map((inv, idx) => (
                    <div
                      key={inv.id}
                      className={cn(
                        'grid grid-cols-12 gap-2 py-2.5 px-4 border-b border-border text-sm items-center',
                        idx % 2 === 0 && 'bg-muted/20',
                      )}
                    >
                      <div className="col-span-4 font-medium text-foreground truncate text-xs">{inv.description}</div>
                      <div className="col-span-2 text-xs text-muted-foreground">{formatDate(inv.date)}</div>
                      <div className="col-span-2 text-right text-xs font-semibold">{formatCurrency(inv.amount)}</div>
                      <div className="col-span-2 text-center">
                        <Badge
                          variant={inv.status === 'paid' ? 'success' : inv.status === 'pending' ? 'warning' : inv.status === 'failed' ? 'destructive' : 'secondary'}
                          className="text-[10px]"
                        >
                          {inv.status}
                        </Badge>
                      </div>
                      <div className="col-span-2 text-right">
                        {inv.pdf_url ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-6 text-xs text-muted-foreground hover:text-foreground"
                            asChild
                          >
                            <a href={inv.pdf_url} target="_blank" rel="noopener noreferrer">
                              <Download size={10} aria-hidden="true" /> PDF
                            </a>
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground/40">&mdash;</span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
                {invoices.length > 5 && (
                  <button
                    onClick={() => setShowAllInvoices(!showAllInvoices)}
                    aria-expanded={showAllInvoices}
                    aria-label={showAllInvoices ? 'Show fewer invoices' : `Show all ${invoices.length} invoices`}
                    className="mt-3 text-xs font-medium text-primary hover:underline flex items-center gap-1 mx-auto"
                  >
                    {showAllInvoices ? <><ChevronUp size={12} aria-hidden="true" /> Show less</> : <><ChevronDown size={12} aria-hidden="true" /> Show all {invoices.length} invoices</>}
                  </button>
                )}
              </>
            )}
          </CardContent>
        </Card>

        {/* ========================================================= */}
        {/* Feature Comparison                                         */}
        {/* ========================================================= */}
        <Card>
          <CardHeader>
            <CardTitle>Feature Comparison</CardTitle>
            <CardDescription>What&apos;s included in each plan</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-hidden rounded-lg border border-border" role="table" aria-label="Feature comparison across plans">
              {/* Column headers */}
              <div className="grid grid-cols-12 gap-2 text-[11px] text-muted-foreground uppercase tracking-widest font-medium px-4 py-3 bg-muted/50" role="row">
                <div className="col-span-4" role="columnheader">Feature</div>
                <div className="col-span-2 text-center">Free</div>
                <div className="col-span-2 text-center font-bold text-foreground">Cloud</div>
                <div className="col-span-2 text-center">Self-Hosted</div>
                <div className="col-span-2 text-center">
                  <span className="flex items-center justify-center gap-1">
                    <Crown size={10} className="text-amber-500" aria-hidden="true" /> Enterprise
                  </span>
                </div>
              </div>
              {COMPARISON_FEATURES.map((r, idx) => (
                <div
                  key={r.feature}
                  className={cn(
                    'grid grid-cols-12 gap-2 py-2.5 px-4 border-b border-border text-sm',
                    idx % 2 === 0 && 'bg-muted/30',
                  )}
                >
                  <div className="col-span-4 font-medium text-foreground text-xs">{r.feature}</div>
                  {[r.free, r.cloud, r.self, r.enterprise].map((v, i) => (
                    <div key={i} className="col-span-2 text-center text-xs flex items-center justify-center">
                      {typeof v === 'boolean' ? (
                        v ? (
                          <Check
                            size={14}
                            aria-hidden="true"
                            className={cn(
                              'mx-auto',
                              i === 1 ? 'text-emerald-600 dark:text-emerald-400' : i === 3 ? 'text-amber-500' : 'text-muted-foreground',
                            )}
                          />
                        ) : (
                          <X size={14} className="mx-auto text-muted-foreground/40" aria-hidden="true" />
                        )
                      ) : (
                        <span className={cn(
                          i === 1 && 'font-semibold text-foreground',
                          i === 3 && 'font-semibold text-amber-600 dark:text-amber-400',
                        )}>
                          {v}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground mt-3">Semantic search, extended audit trail, advanced analytics, and team collaboration are available as add-ons on any paid plan.</p>
          </CardContent>
        </Card>

        {/* ========================================================= */}
        {/* Enterprise CTA                                             */}
        {/* ========================================================= */}
        <Card className="bg-gradient-to-r from-amber-500/5 via-muted/50 to-muted/30 border-amber-500/20">
          <CardContent className="p-6">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center">
                    <Crown size={16} className="text-amber-500" aria-hidden="true" />
                  </div>
                  <p className="font-semibold text-lg">Enterprise Plan</p>
                </div>
                <p className="text-sm text-muted-foreground mb-3">
                  For organizations that need advanced security, compliance, and dedicated support.
                </p>
                <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
                  {['Managed hosting', 'SSO / SAML', '99.9% SLA', 'White-label', 'Dedicated account manager', 'Custom integrations'].map(f => (
                    <span key={f} className="flex items-center gap-1">
                      <Check size={10} className="text-amber-500" aria-hidden="true" /> {f}
                    </span>
                  ))}
                </div>
              </div>
              <div className="flex flex-col items-end gap-2 shrink-0">
                <div className="text-right mb-1">
                  <p className="text-2xl font-bold text-foreground">Custom</p>
                  <p className="text-xs text-muted-foreground">pricing</p>
                </div>
                <a href="mailto:info@stryda.ai?subject=Enterprise%20Plan%20Inquiry">
                  <Button className="bg-amber-500 hover:bg-amber-600 text-white transition-colors">
                    <Mail size={14} aria-hidden="true" /> Contact Sales
                  </Button>
                </a>
              </div>
            </div>
          </CardContent>
        </Card>

      </div>
    </div>
  );
}
