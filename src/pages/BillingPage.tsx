import { useState, useEffect, useCallback } from 'react';
import {
  CreditCard, Check, X, Loader2, Crown, Mail, Zap, BarChart3, Users,
  AlertTriangle, Download, FileText, Calendar, TrendingUp, Shield, RefreshCw,
  ChevronDown, ChevronUp, ExternalLink, Clock,
} from 'lucide-react';
import { waitForAuth } from '../lib/authedFetch';
import { usePageTitle } from '../hooks/usePageTitle';
import { SPA_PLANS } from '../lib/pricing';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Progress } from '../components/ui/progress';
import { cn } from '../lib/utils';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// Source of truth: src/lib/pricing.ts (mirrors marketing pricing.ts).
// Prices and features live there so a single edit keeps the SPA
// Settings → Billing upgrade grid, marketing pricing page, and the
// Stripe price-sync script all pointed at the same ladder.
const UPGRADE_PLANS = SPA_PLANS.map((p) => ({
  name: p.name,
  planKey: p.key,
  monthlyPrice: p.monthlyPrice,
  annualPrice: p.annualPrice,
  desc: p.desc,
  features: p.features,
  highlight: p.highlight,
  ctaNote: p.ctaNote || '',
}));

const STAT_ICONS = [Zap, Users, BarChart3];

const PLAN_LIMITS: Record<string, { agents: number; members: number; auditDays: number }> = {
  free: { agents: 0, members: 1, auditDays: 0 },
  starter: { agents: 5, members: 1, auditDays: 30 },
  governance: { agents: 0, members: 10, auditDays: 365 }, // 0 = unlimited
  compliance: { agents: 0, members: 0, auditDays: 1095 },
};

const COMPARISON_FEATURES = [
  { feature: 'Connected agents', starter: '5', governance: 'Unlimited', compliance: 'Unlimited' },
  { feature: 'Authorization scopes', starter: true, governance: true, compliance: true },
  { feature: 'Audit log retention', starter: '30 days', governance: '1 year', compliance: '3 years' },
  { feature: 'PDF compliance export', starter: false, governance: true, compliance: true },
  { feature: 'Slack escalations', starter: false, governance: true, compliance: true },
  { feature: 'Email escalations', starter: true, governance: true, compliance: true },
  { feature: 'Cost caps', starter: 'Basic', governance: 'Full', compliance: 'Full' },
  { feature: 'Bring your own API key', starter: false, governance: true, compliance: true },
  { feature: 'Scope certificates', starter: false, governance: true, compliance: true },
  { feature: 'Team members', starter: '1', governance: '10', compliance: 'Unlimited' },
  { feature: 'SOC 2-ready export format', starter: false, governance: false, compliance: true },
  { feature: 'Agent identity registry', starter: false, governance: false, compliance: true },
  { feature: 'Multi-approver escalations (2+ reviewers)', starter: false, governance: false, compliance: true },
  { feature: 'Priority support', starter: false, governance: false, compliance: true },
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
  await waitForAuth();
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

function trialDaysLeft(periodEnd: string | null | undefined): number | null {
  if (!periodEnd) return null;
  const end = new Date(periodEnd).getTime();
  if (isNaN(end)) return null;
  const diff = end - Date.now();
  if (diff <= 0) return 0;
  return Math.ceil(diff / 86400000);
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
      return { label: 'Free', color: 'bg-stone-500/15 text-stone-600 dark:text-stone-400 border-stone-500/20', icon: Shield, desc: 'You are not subscribed to a plan.' };
  }
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function BillingPage() {
  usePageTitle('Billing');

  // Loading / error state
  const [pageReady, setPageReady] = useState(false);
  const [loadingPlan, setLoadingPlan] = useState<string | null>(null);
  const [fetchErrors, setFetchErrors] = useState<FetchError[]>([]);

  // Data — usage widget reads from the real governance billing/usage endpoint.
  // tool_calls_mtd and mcp_clients_count are the post-pivot billing units;
  // "workflows"/"runs" counts from the old firestoreDashboard are gone.
  const [usageStats, setUsageStats] = useState<{
    tool_calls_mtd: number;
    mcp_clients: number;
    mcp_clients_limit: number;
    audit_retention_days: number;
  } | null>(null);
  const [subscription, setSubscription] = useState<Subscription | null>(null);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [invoicesLoading, setInvoicesLoading] = useState(true);

  // UI state
  const [annual, setAnnual] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showAllInvoices, setShowAllInvoices] = useState(false);
  const [showEnterprise, setShowEnterprise] = useState(false);
  const [enterpriseSubmitted, setEnterpriseSubmitted] = useState(false);

  // ------- Toast -------
  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  }, []);

  // Stripe checkout returns to /billing?session_id=... on success or
  // /billing?canceled=true on cancel. Surface a toast and strip the
  // query string so a refresh doesn't re-fire it.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('session_id');
    const canceled = params.get('canceled');
    const addonSuccess = params.get('addon_success');
    const addonCanceled = params.get('addon_canceled');
    if (sessionId) {
      showToast('success', 'Subscription confirmed. It may take a few seconds to reflect here.');
    } else if (canceled) {
      showToast('error', 'Checkout cancelled. Your plan was not changed.');
    } else if (addonSuccess) {
      showToast('success', `Add-on "${addonSuccess}" activated.`);
    } else if (addonCanceled) {
      showToast('error', 'Add-on activation cancelled.');
    } else {
      return;
    }
    window.history.replaceState({}, '', window.location.pathname);
  }, [showToast]);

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

    // Governance usage — tool calls MTD, MCP clients, audit retention.
    const fetchUsage = async () => {
      try {
        const token = await getAuthToken();
        const res = await fetch(`${backendUrl}/api/governance/billing/usage`, {
          headers: authHeaders(token),
        });
        if (!res.ok) {
          addFetchError('usage', new Error(`HTTP ${res.status}`));
          return;
        }
        const data = await res.json();
        setUsageStats({
          tool_calls_mtd: data?.tool_calls_mtd ?? 0,
          mcp_clients: data?.mcp_clients?.used ?? 0,
          mcp_clients_limit: data?.mcp_clients?.unlimited ? 0 : (data?.mcp_clients?.limit ?? 0),
          audit_retention_days: data?.audit_retention_days ?? 0,
        });
      } catch (err) {
        addFetchError('usage', err);
      }
    };
    fetchUsage();

    // Subscription
    const fetchSub = async () => {
      try {
        const token = await getAuthToken();
        const res = await fetch(`${backendUrl}/api/governance/billing/subscription`, {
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

    Promise.allSettled([fetchSub(), fetchInvoices()]).finally(() => setPageReady(true));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ------- Handlers -------

  // /api/billing/checkout is the canonical 2026-04-23 ladder
  // (starter/governance/compliance at $79/$399/$899 annual, $99/$499/$1,129
  // monthly). The legacy /api/governance/billing/checkout resolves the old
  // $49/$199/$499 price IDs and is kept alive only for existing
  // subscribers' portal management.
  const handleUpgrade = async (planKey: string) => {
    setLoadingPlan(planKey);
    try {
      const backendUrl = getBackendUrl();
      const token = await getAuthToken();
      const res = await fetch(`${backendUrl}/api/billing/checkout`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify({
          plan: planKey,
          interval: annual ? 'annual' : 'monthly',
          base_url: window.location.origin,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || 'Checkout failed');
      }
      const { url } = await res.json();
      if (url) window.location.assign(url);
      else showToast('error', 'Unable to start checkout.');
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setLoadingPlan(null);
    }
  };


  const handleManageBilling = async () => {
    try {
      const backendUrl = getBackendUrl();
      const token = await getAuthToken();
      const res = await fetch(`${backendUrl}/api/governance/billing/portal`, {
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

  const rawPlan = subscription?.plan || 'free';
  // Tolerate legacy/mis-synced rows where plan is stored as "starter_annual" instead of "starter"
  const currentPlan = rawPlan.replace(/_(monthly|annual)$/i, '');
  const planInterval: 'monthly' | 'annual' = /_annual$/i.test(rawPlan) ? 'annual' : 'monthly';
  const limits = PLAN_LIMITS[currentPlan] || PLAN_LIMITS.free;
  const statusConfig = paymentStatusConfig(subscription?.status || 'free');
  const StatusIcon = statusConfig.icon;

  // Cost projection — monthly equivalent for the active plan+interval. Matches UPGRADE_PLANS above.
  const planPriceMap: Record<string, { monthly: number; annual: number }> = {
    starter: { monthly: 4900, annual: 3900 },
    governance: { monthly: 19900, annual: 15900 },
    compliance: { monthly: 49900, annual: 39900 },
  };
  const planBaseCost = planPriceMap[currentPlan]?.[planInterval] ?? 0; // cents per month
  const projectedTotal = planBaseCost;

  const visibleInvoices = showAllInvoices ? invoices : invoices.slice(0, 5);

  // ------- Render -------

  if (!pageReady) {
    return (
      <div className="p-4 sm:p-6 max-w-[1400px] mx-auto animate-fade-in">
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
    <div className="p-4 sm:p-6 max-w-[1400px] mx-auto animate-fade-in">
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

      {/* Page header */}
      <div className="mb-10">
        <div className="page-eyebrow mb-2">Settings</div>
        <h1 className="page-title">Billing</h1>
        <p className="page-subtitle mt-3">
          Subscription, add-ons, and usage. Upgrades take effect immediately; downgrades at the end of the current period.
        </p>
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
                  <span className="text-xs opacity-80 capitalize">{currentPlan} plan</span>
                </div>
                <p className="text-xs opacity-70 mt-0.5">{statusConfig.desc}</p>
              </div>
              {subscription?.cancel_at_period_end && (
                <Badge variant="warning">Cancels at period end</Badge>
              )}
            </div>

            {/* Trial countdown */}
            {subscription?.status === 'trialing' && (() => {
              const days = trialDaysLeft(subscription.current_period_end);
              if (days === null) return null;
              const pct = Math.max(0, Math.min(100, ((14 - days) / 14) * 100));
              return (
                <div className="mb-6 p-4 rounded-xl border border-blue-500/20 bg-blue-500/5">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Clock size={14} className="text-blue-500" aria-hidden="true" />
                      <span className="text-sm font-semibold text-blue-600 dark:text-blue-400">
                        {days === 0 ? 'Trial ends today' : days === 1 ? '1 day left in trial' : `${days} days left in trial`}
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      Ends {formatDate(subscription.current_period_end)}
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-blue-500/10 overflow-hidden">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all',
                        days <= 3 ? 'bg-red-500' : days <= 7 ? 'bg-amber-500' : 'bg-blue-500',
                      )}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <p className="text-xs text-muted-foreground mt-2">
                    {days <= 3
                      ? 'Add a payment method to keep your access after the trial ends.'
                      : 'You have full access to all Starter features during your trial.'}
                  </p>
                </div>
              );
            })()}

            {subscription?.current_period_end && subscription?.status !== 'trialing' && (
              <p className="text-xs text-muted-foreground mb-4 flex items-center gap-1">
                <Calendar size={10} aria-hidden="true" />
                {subscription.cancel_at_period_end ? 'Access ends' : 'Renews'} {formatDate(subscription.current_period_end)}
              </p>
            )}

            {/* Usage metrics \u2014 post-pivot units: tool calls MTD, MCP clients,
                audit retention. Reads /api/governance/billing/usage. */}
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {(() => {
                // Per-plan tool-call ceiling. Starter = 10k/mo; Governance &
                // Compliance = unlimited. A 0 limit here means "unlimited" for
                // the progress-bar renderer below.
                const plan = (subscription?.plan || 'starter').toLowerCase();
                const toolCallLimit =
                  plan === 'starter' ? 10_000 :
                  plan === 'governance' ? 0 :
                  plan === 'compliance' ? 0 :
                  10_000;
                const retentionDays = usageStats?.audit_retention_days ?? limits.auditDays;
                const retentionLabel =
                  retentionDays === 0 ? '\u2014' :
                  retentionDays >= 730 ? `${Math.round(retentionDays / 365)} years` :
                  retentionDays >= 365 ? '1 year' :
                  `${retentionDays} days`;
                const mcpLimit = usageStats?.mcp_clients_limit ?? (limits.agents || 0);
                return [
                  {
                    label: 'Tool calls this month',
                    value: usageStats?.tool_calls_mtd ?? 0,
                    displayValue: `${(usageStats?.tool_calls_mtd ?? 0).toLocaleString()}`,
                    limit: toolCallLimit,
                    limitLabel: toolCallLimit === 0 ? 'Unlimited' : toolCallLimit.toLocaleString(),
                  },
                  {
                    label: 'MCP clients',
                    value: usageStats?.mcp_clients ?? 0,
                    displayValue: `${usageStats?.mcp_clients ?? 0}`,
                    limit: mcpLimit,
                    limitLabel: mcpLimit === 0 ? 'Unlimited' : `${mcpLimit}`,
                  },
                  {
                    label: 'Audit retention',
                    value: 0,
                    displayValue: retentionLabel,
                    limit: 0,
                    limitLabel: '',
                  },
                ];
              })().map((s, i) => {
                const Icon = STAT_ICONS[i];
                const pct = s.limit > 0 ? Math.min((s.value / s.limit) * 100, 100) : 0;
                const isNearLimit = pct >= 80 && s.value < s.limit;
                const isOverLimit = s.limit > 0 && s.value > s.limit;
                return (
                  <div key={s.label} className="bg-muted/30 rounded-xl p-4 border border-border/50 hover:shadow-sm transition-shadow">
                    <div className="flex items-center gap-1.5 mb-2">
                      <Icon size={12} className="text-muted-foreground" aria-hidden="true" />
                      <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">{s.label}</p>
                    </div>
                    <p className="text-lg font-bold tracking-tight">
                      {s.displayValue}
                      {s.limitLabel ? (
                        <span className="text-xs text-muted-foreground font-normal"> / {s.limitLabel}</span>
                      ) : null}
                    </p>
                    {s.limit > 0 && (
                      <div className="mt-2 space-y-1">
                        <Progress
                          value={pct}
                          aria-label={`${s.label}: ${s.displayValue} of ${s.limitLabel}`}
                          className={cn('h-1.5', isOverLimit && '[&>div]:bg-red-500', isNearLimit && '[&>div]:bg-amber-500')}
                        />
                        {(isNearLimit || isOverLimit) && (
                          <p className={cn('text-[10px] font-medium', isOverLimit ? 'text-red-500' : 'text-amber-500')}>
                            {isOverLimit ? 'Over plan limit' : `${Math.round(pct)}% used`}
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
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                <div className="bg-muted/30 rounded-lg p-3 border border-border/50">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium mb-1">Plan</p>
                  <p className="text-lg font-bold capitalize">{currentPlan}</p>
                </div>
                <div className="bg-primary/5 rounded-lg p-3 border border-primary/20">
                  <p className="text-[10px] text-primary uppercase tracking-widest font-medium mb-1">Monthly cost</p>
                  <p className="text-2xl font-bold text-primary">{formatCurrency(projectedTotal)}</p>
                  <p className="text-[10px] text-muted-foreground">this billing period</p>
                </div>
              </div>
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
                <h3 className="text-lg font-semibold mb-1">Choose your plan</h3>
                <p className="text-sm text-muted-foreground">Governance for every stage. Start simple, scale when your agents do.</p>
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
                  Annual <span className="text-[10px] text-emerald-600 dark:text-emerald-400">Save 20%</span>
                </button>
              </div>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {UPGRADE_PLANS.map(plan => {
                const price = annual ? plan.annualPrice : plan.monthlyPrice;
                return (
                  <Card key={plan.name} className={cn(
                    'relative transition-all hover:shadow-md',
                    plan.highlight
                      ? 'border-primary/40 shadow-lg shadow-primary/5 ring-1 ring-primary/20'
                      : 'hover:border-border',
                  )}>
                    {plan.highlight && (
                      <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                        <Badge className="bg-primary text-primary-foreground shadow-sm">Most Popular</Badge>
                      </div>
                    )}
                    <CardContent className="p-6">
                      <h4 className="font-semibold text-lg">{plan.name}</h4>
                      <p className="text-xs text-muted-foreground mb-4">{plan.desc}</p>
                      <div className="mb-1">
                        <span className="text-4xl font-bold tracking-tight">${price}</span>
                        <span className="text-sm text-muted-foreground">/mo</span>
                      </div>
                      {annual && <p className="text-[10px] text-muted-foreground mb-4">billed annually</p>}
                      {!annual && <div className="mb-4" />}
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
                          plan.planKey === 'starter'
                            ? <>Start free trial</>
                            : <><Crown size={14} aria-hidden="true" /> Get started</>
                        )}
                      </Button>
                      {plan.ctaNote && (
                        <p className="text-[10px] text-muted-foreground text-center mt-2">{plan.ctaNote}</p>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          </div>
        )}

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
              <div className="space-y-0 rounded-lg border border-border overflow-hidden">
                <div className="grid grid-cols-12 gap-2 px-4 py-2.5 bg-muted/50">
                  <div className="col-span-4 h-3 w-16 bg-muted animate-pulse rounded" />
                  <div className="col-span-2 h-3 w-10 bg-muted animate-pulse rounded" />
                  <div className="col-span-2 h-3 w-12 bg-muted animate-pulse rounded ml-auto" />
                  <div className="col-span-2 h-3 w-10 bg-muted animate-pulse rounded mx-auto" />
                  <div className="col-span-2 h-3 w-10 bg-muted animate-pulse rounded ml-auto" />
                </div>
                {[0, 1, 2].map(i => (
                  <div key={i} className="grid grid-cols-12 gap-2 px-4 py-3 border-t border-border">
                    <div className="col-span-4 h-4 bg-muted animate-pulse rounded" style={{ animationDelay: `${i * 100}ms` }} />
                    <div className="col-span-2 h-4 w-16 bg-muted animate-pulse rounded" style={{ animationDelay: `${i * 100 + 50}ms` }} />
                    <div className="col-span-2 h-4 w-14 bg-muted animate-pulse rounded ml-auto" style={{ animationDelay: `${i * 100 + 100}ms` }} />
                    <div className="col-span-2 h-5 w-12 bg-muted animate-pulse rounded-full mx-auto" style={{ animationDelay: `${i * 100 + 150}ms` }} />
                    <div className="col-span-2 h-4 w-16 bg-muted animate-pulse rounded ml-auto" style={{ animationDelay: `${i * 100 + 200}ms` }} />
                  </div>
                ))}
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
                <div className="col-span-3" role="columnheader">Feature</div>
                <div className="col-span-3 text-center">Starter</div>
                <div className="col-span-3 text-center font-bold text-foreground">Governance</div>
                <div className="col-span-3 text-center">Compliance</div>
              </div>
              {COMPARISON_FEATURES.map((r, idx) => (
                <div
                  key={r.feature}
                  className={cn(
                    'grid grid-cols-12 gap-2 py-2.5 px-4 border-b border-border text-sm',
                    idx % 2 === 0 && 'bg-muted/30',
                  )}
                >
                  <div className="col-span-3 font-medium text-foreground text-xs">{r.feature}</div>
                  {[r.starter, r.governance, r.compliance].map((v, i) => (
                    <div key={i} className="col-span-3 text-center text-xs flex items-center justify-center">
                      {typeof v === 'boolean' ? (
                        v ? (
                          <Check
                            size={14}
                            aria-hidden="true"
                            className={cn(
                              'mx-auto',
                              i === 1 ? 'text-emerald-600 dark:text-emerald-400' : i === 2 ? 'text-amber-500' : 'text-muted-foreground',
                            )}
                          />
                        ) : (
                          <X size={14} className="mx-auto text-muted-foreground/40" aria-hidden="true" />
                        )
                      ) : (
                        <span className={cn(
                          i === 1 && 'font-semibold text-foreground',
                          i === 2 && 'font-semibold text-amber-600 dark:text-amber-400',
                        )}>
                          {v}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* ========================================================= */}
        {/* Contact Sales CTA                                          */}
        {/* ========================================================= */}
        <Card className="bg-gradient-to-r from-amber-500/5 via-muted/50 to-muted/30 border-amber-500/20">
          <CardContent className="p-6">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 mb-2">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center">
                    <Shield size={16} className="text-amber-500" aria-hidden="true" />
                  </div>
                  <p className="font-semibold text-lg">Need something custom?</p>
                </div>
                <p className="text-sm text-muted-foreground mb-3">
                  Volume pricing, custom retention policies, dedicated onboarding, or specific compliance requirements — let's talk.
                </p>
              </div>
              <div className="flex flex-col items-end gap-2 shrink-0">
                <Button className="bg-amber-500 hover:bg-amber-600 text-white transition-colors" onClick={() => setShowEnterprise(true)}>
                  <Mail size={14} aria-hidden="true" /> Contact Sales
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

      {/* Enterprise contact form */}
      {showEnterprise && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" role="dialog" aria-modal="true" aria-labelledby="enterprise-title" onClick={() => setShowEnterprise(false)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4 p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-4">
              <Crown size={16} className="text-amber-500" aria-hidden="true" />
              <h2 id="enterprise-title" className="font-semibold">Contact Sales</h2>
            </div>
            {enterpriseSubmitted ? (
              <div className="text-center py-6">
                <div className="w-12 h-12 rounded-full bg-emerald-500/10 flex items-center justify-center mx-auto mb-3">
                  <Check size={20} className="text-emerald-500" aria-hidden="true" />
                </div>
                <p className="font-medium mb-1">We'll be in touch</p>
                <p className="text-sm text-muted-foreground mb-4">Our sales team will reach out within 1 business day.</p>
                <Button variant="outline" onClick={() => { setShowEnterprise(false); setEnterpriseSubmitted(false); }}>Close</Button>
              </div>
            ) : (
              <>
                <p className="text-sm text-muted-foreground mb-4">Tell us about your needs and we'll follow up with a custom quote.</p>
                <div className="space-y-3">
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Company name</label>
                    <input className="flex h-9 w-full rounded-md border border-border bg-background px-3 py-1 text-sm shadow-sm transition-colors focus:outline-none focus:ring-1 focus:ring-ring" placeholder="Acme Corp" />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Team size</label>
                    <select className="flex h-9 w-full rounded-md border border-border bg-background px-3 py-1 text-sm shadow-sm">
                      <option>1-10</option><option>11-50</option><option>51-200</option><option>200+</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Anything specific you need?</label>
                    <textarea className="flex w-full rounded-md border border-border bg-background px-3 py-2 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring resize-none" rows={3} placeholder="SSO, custom integrations, compliance requirements..." />
                  </div>
                </div>
                <div className="flex gap-2 mt-5">
                  <Button className="flex-1 bg-amber-500 hover:bg-amber-600 text-white" onClick={() => setEnterpriseSubmitted(true)}>
                    <Mail size={14} aria-hidden="true" /> Submit Request
                  </Button>
                  <Button variant="outline" className="flex-1" onClick={() => setShowEnterprise(false)}>Cancel</Button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      </div>
    </div>
  );
}
