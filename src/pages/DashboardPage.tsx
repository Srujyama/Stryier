import { useEffect, useState, useCallback, useRef } from 'react';
import {
  AlertCircle, RefreshCw, ChevronRight, Clock,
  Bot, Zap, Plus, ArrowRight, Sparkles,
  Plug, ShieldCheck, ScrollText, AlertTriangle, DollarSign,
  Activity, Shield, ExternalLink,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { authedFetch as apiFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Separator } from '../components/ui/separator';
import { cn } from '../lib/utils';
import EscalationCard from '../components/governance/EscalationCard';
import type { Escalation } from '../components/governance/EscalationCard';
import ActivityTimeline from '../components/dashboard/ActivityTimeline';
import HelpTip from '../components/common/HelpTip';

/* ── Types ── */

interface GovernanceDashboard {
  governance_score: number;
  active_policies: number;
  total_violations: number;
  pending_approvals: number;
  total_ai_systems: number;
  high_risk_systems: number;
  compliance_summary: Record<string, unknown> | unknown[];
  recent_violations: Array<Record<string, unknown>>;
  budget_utilization: number | { utilization_pct?: number; current_spend?: number; monthly_budget?: number };
  risk_distribution: Record<string, number>;
}

interface ScoreBreakdown {
  overall: number;
  policy_coverage: number;
  guardrail_coverage: number;
  compliance_progress: number;
  approval_responsiveness: number;
  cost_governance: number;
}

interface LedgerEntry {
  id: string;
  agent_name: string;
  action_type: string;
  authorization_result: string;
  authorization_reason: string;
  result: string;
  cost: number;
  cost_usd: number;
  created_at: string;
  timestamp: string;
  duration_ms: number;
}

/* ── Helpers ── */

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

function formatDate(): string {
  return new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

const formatCost = (n: number | undefined | null) => `$${(n ?? 0).toFixed(2)}`;

function relativeTime(ts: string): string {
  const parsed = new Date(ts).getTime();
  if (!ts || isNaN(parsed)) return 'Unknown';
  const diffMs = Date.now() - parsed;
  const seconds = Math.floor(diffMs / 1000);
  if (seconds < 60) return `${seconds}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/* ── Skeleton for loading states ── */

function SkeletonCard() {
  return (
    <Card className="rounded-xl border border-border/60">
      <CardContent className="p-6">
        <div className="flex items-start justify-between">
          <div className="w-10 h-10 rounded-full bg-muted animate-pulse" />
          <div className="w-16 h-5 rounded-md bg-muted animate-pulse" />
        </div>
        <div className="mt-4 space-y-2">
          <div className="w-20 h-8 rounded-md bg-muted animate-pulse" />
          <div className="w-28 h-4 rounded-md bg-muted animate-pulse" />
        </div>
      </CardContent>
    </Card>
  );
}

function SkeletonRow() {
  return (
    <div className="flex items-center gap-4 py-4">
      <div className="w-2 h-2 rounded-full bg-muted animate-pulse" />
      <div className="flex-1 space-y-2">
        <div className="w-40 h-4 rounded bg-muted animate-pulse" />
        <div className="w-24 h-3 rounded bg-muted animate-pulse" />
      </div>
      <div className="w-20 h-6 rounded-full bg-muted animate-pulse" />
    </div>
  );
}

/* ── Governance Score Gauge ── */

function ScoreGauge({ score }: { score: number }) {
  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const progress = (score / 100) * circumference;

  const color =
    score < 50 ? 'text-red-500' :
    score < 80 ? 'text-amber-500' :
    'text-emerald-500';

  const strokeColor =
    score < 50 ? '#ef4444' :
    score < 80 ? '#f59e0b' :
    '#10b981';

  return (
    <div className="relative w-36 h-36 mx-auto">
      <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
        <circle
          cx="60" cy="60" r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="8"
          className="text-muted/30"
        />
        <circle
          cx="60" cy="60" r={radius}
          fill="none"
          stroke={strokeColor}
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference - progress}
          className="transition-all duration-1000 ease-out"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={cn('text-3xl font-bold', color)}>{score}</span>
        <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">Score</span>
      </div>
    </div>
  );
}

/* ── Score Breakdown Bar ── */

function BreakdownBar({ label, value }: { label: string; value: number }) {
  const color =
    value < 50 ? 'bg-red-500' :
    value < 80 ? 'bg-amber-500' :
    'bg-emerald-500';

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">{label}</span>
        <span className="text-xs font-medium text-foreground">{value}%</span>
      </div>
      <div className="h-1.5 bg-secondary rounded-full overflow-hidden">
        <div
          className={cn('h-full rounded-full transition-all duration-1000 ease-out', color)}
          style={{ width: `${Math.min(value, 100)}%` }}
        />
      </div>
    </div>
  );
}

/* ── Live Ledger Entry ── */

function LedgerRow({ entry, isNew }: { entry: LedgerEntry; isNew?: boolean }) {
  const resultVariant =
    entry.result === 'authorized' ? 'success' :
    entry.result === 'escalated' ? 'warning' :
    entry.result === 'denied' ? 'destructive' :
    'secondary';

  return (
    <div className={cn(
      'flex items-center py-3 border-b border-border/40 last:border-0 transition-all duration-500',
      isNew && 'animate-fade-in bg-accent/20',
    )}>
      <div className="mr-3">
        <div className={cn(
          'w-2 h-2 rounded-full',
          entry.result === 'authorized' && 'bg-emerald-500',
          entry.result === 'escalated' && 'bg-amber-500',
          entry.result === 'denied' && 'bg-red-500',
          !['authorized', 'escalated', 'denied'].includes(entry.result) && 'bg-muted-foreground',
        )} />
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-foreground truncate">{entry.agent_name}</p>
        <div className="flex items-center gap-2 mt-0.5">
          <span className="text-xs text-muted-foreground truncate">{entry.action_type}</span>
          <span className="text-xs text-muted-foreground/50">{formatCost(entry.cost)}</span>
        </div>
      </div>
      <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
        <Badge variant={resultVariant} className="text-[10px] px-1.5 sm:px-2 py-0.5 rounded-full font-medium">
          {entry.result === 'authorized' ? 'Allowed' : entry.result === 'denied' ? 'Blocked' : entry.result === 'escalated' ? 'Escalated' : entry.result.replace(/_/g, ' ')}
        </Badge>
        <span className="text-[10px] text-muted-foreground/50 w-10 sm:w-12 text-right hidden sm:inline">{relativeTime(entry.timestamp || entry.created_at)}</span>
      </div>
    </div>
  );
}

/* ── Quick Action cards ── */

const QUICK_ACTIONS = [
  { label: 'Connect Platform', desc: 'Set up integrations', icon: Plug, path: '/connections/setup', color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10' },
  { label: 'Create Policy', desc: 'Define governance rules', icon: ScrollText, path: '/policies', color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
  { label: 'View Compliance', desc: 'Regulatory frameworks', icon: ShieldCheck, path: '/compliance', color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/10' },
  { label: 'View Audit Trail', desc: 'Full action history', icon: Shield, path: '/audit', color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
];

/* ══════════════════════════════════════════════════════════════════
   DashboardPage -- Governance-First
   ══════════════════════════════════════════════════════════════════ */

export default function DashboardPage() {
  usePageTitle('Dashboard');
  const [dashboard, setDashboard] = useState<GovernanceDashboard | null>(null);
  const [scoreBreakdown, setScoreBreakdown] = useState<ScoreBreakdown | null>(null);
  const [ledger, setLedger] = useState<LedgerEntry[]>([]);
  const [escalations, setEscalations] = useState<Escalation[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newEntryIds, setNewEntryIds] = useState<Set<string>>(new Set());
  const [lastRefreshed, setLastRefreshed] = useState<Date | null>(null);
  const ledgerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const navigate = useNavigate();

  /* ── Data fetching ── */

  const fetchAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashData, scoreData, ledgerData, escData] = await Promise.allSettled([
        apiFetch<GovernanceDashboard>('/api/governance/dashboard'),
        apiFetch<ScoreBreakdown>('/api/governance/dashboard/score'),
        apiFetch<LedgerEntry[]>('/api/governance/ledger/live'),
        apiFetch<Escalation[]>('/api/governance/escalations'),
      ]);

      if (dashData.status === 'fulfilled') setDashboard(dashData.value);
      if (scoreData.status === 'fulfilled') setScoreBreakdown(scoreData.value);
      if (ledgerData.status === 'fulfilled') {
        const raw = ledgerData.value;
        const entries = Array.isArray(raw) ? raw : (raw as Record<string, unknown>)?.entries;
        setLedger((Array.isArray(entries) ? entries : []).map((e: LedgerEntry) => ({
          ...e,
          result: e.result ?? e.authorization_result ?? 'denied',
          cost: e.cost ?? e.cost_usd ?? 0,
          timestamp: e.timestamp ?? e.created_at ?? '',
        })));
      }
      if (escData.status === 'fulfilled') {
        const raw = escData.value;
        const escArray = Array.isArray(raw) ? raw : (raw as Record<string, unknown>)?.escalations;
        const pending = (Array.isArray(escArray) ? escArray : []).filter((e: Escalation) => e.status === 'pending');
        setEscalations(pending);
      }

      // Check if everything returned empty/zeros
      if (
        dashData.status === 'fulfilled' &&
        dashData.value &&
        dashData.value.total_ai_systems === 0 &&
        dashData.value.active_policies === 0 &&
        dashData.value.pending_approvals === 0
      ) {
        // Empty data state -- show welcome experience
      }
    } catch (e) {
      setError((e as Error).message ?? 'Failed to load dashboard');
    } finally {
      setLoading(false);
      setLastRefreshed(new Date());
    }
  }, []);

  const fetchLedgerLive = useCallback(async () => {
    try {
      const raw = await apiFetch<LedgerEntry[] | { entries: LedgerEntry[] }>('/api/governance/ledger/live');
      const rawData = Array.isArray(raw) ? raw : (raw as { entries: LedgerEntry[] })?.entries ?? [];
      const data = rawData.map((e: LedgerEntry) => ({
        ...e,
        result: e.result ?? e.authorization_result ?? 'denied',
        cost: e.cost ?? e.cost_usd ?? 0,
        timestamp: e.timestamp ?? e.created_at ?? '',
      }));
      if (data && data.length > 0) {
        setLedger((prev) => {
          const prevIds = new Set(prev.map(e => e.id));
          const incoming = data.filter(e => !prevIds.has(e.id));
          if (incoming.length > 0) {
            setNewEntryIds(new Set(incoming.map(e => e.id)));
            setTimeout(() => setNewEntryIds(new Set()), 2000);
          }
          // Merge and take latest 10
          const merged = [...incoming, ...prev];
          return merged.slice(0, 10);
        });
      }
    } catch {
      // Silently ignore polling errors
    }
  }, []);

  useEffect(() => {
    fetchAll();
    // Poll ledger every 10 seconds
    ledgerIntervalRef.current = setInterval(fetchLedgerLive, 10_000);
    return () => {
      if (ledgerIntervalRef.current) clearInterval(ledgerIntervalRef.current);
    };
  }, [fetchAll, fetchLedgerLive]);

  /* ── Escalation handlers ── */

  const handleApprove = async (id: string, notes: string) => {
    await apiFetch(`/api/governance/escalations/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ notes }),
    });
    setEscalations((prev) => prev.filter(e => e.id !== id));
    toast({ title: 'Escalation approved', variant: 'success' });
    try {
      const d = await apiFetch<GovernanceDashboard>('/api/governance/dashboard');
      if (d) setDashboard(d);
    } catch { /* ignore */ }
  };

  const handleReject = async (id: string, notes: string) => {
    await apiFetch(`/api/governance/escalations/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ notes }),
    });
    setEscalations((prev) => prev.filter(e => e.id !== id));
    toast({ title: 'Escalation rejected', variant: 'warning' });
    try {
      const d = await apiFetch<GovernanceDashboard>('/api/governance/dashboard');
      if (d) setDashboard(d);
    } catch { /* ignore */ }
  };

  /* ── Loading state ── */
  if (loading) {
    return (
      <div className="p-4 sm:p-6 lg:p-12 max-w-7xl mx-auto">
        <div className="mb-10 space-y-2">
          <div className="w-48 sm:w-64 h-8 rounded-lg bg-muted animate-pulse" />
          <div className="w-36 sm:w-48 h-5 rounded-md bg-muted animate-pulse" />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-10">
          {[0, 1, 2, 3].map((i) => <SkeletonCard key={i} />)}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8">
          <div className="lg:col-span-2 space-y-4">
            {[0, 1, 2, 3, 4].map((i) => <SkeletonRow key={i} />)}
          </div>
          <div className="space-y-4">
            <div className="h-48 bg-muted rounded-xl animate-pulse" />
            <div className="h-32 bg-muted rounded-xl animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  /* ── Error state ── */
  if (error) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center max-w-sm">
          <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
            <AlertCircle size={20} className="text-destructive" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-semibold mb-2">Something went wrong</h3>
          <p className="text-sm text-muted-foreground mb-6">{error}</p>
          <Button onClick={fetchAll} variant="outline" className="gap-2">
            <RefreshCw size={14} aria-hidden="true" /> Try again
          </Button>
        </div>
      </div>
    );
  }

  /* ── Derived hero values ── */
  const activeAgents = dashboard?.total_ai_systems ?? 0;
  const pendingEscalations = escalations.length;
  const todayStr = new Date().toDateString();
  const todayEntries = ledger.filter(e => {
    if (!e.timestamp) return false;
    const parsed = new Date(e.timestamp);
    if (isNaN(parsed.getTime())) return false;
    return parsed.toDateString() === todayStr;
  });
  const actionsToday = todayEntries.length;
  const costToday = todayEntries.reduce((sum, e) => sum + (e.cost ?? 0), 0);

  const isNewAccount = !dashboard || (activeAgents === 0 && (dashboard.active_policies ?? 0) === 0);

  const score = scoreBreakdown?.overall ?? dashboard?.governance_score ?? 0;

  /* ── KPI card data ── */
  const kpiCards = [
    {
      label: 'Active Agents',
      value: activeAgents,
      sub: dashboard?.high_risk_systems ? `${dashboard.high_risk_systems} high-risk` : 'discovered agents',
      icon: Bot,
      iconBg: 'bg-violet-500/10',
      iconColor: 'text-violet-600 dark:text-violet-400',
      alert: false,
      link: '/data-explorer?source=agent-runs',
    },
    {
      label: 'Pending Escalations',
      value: pendingEscalations,
      sub: pendingEscalations > 0 ? 'require review \u2192' : 'all clear',
      icon: AlertTriangle,
      iconBg: pendingEscalations > 5 ? 'bg-red-500/10' : pendingEscalations > 0 ? 'bg-amber-500/10' : 'bg-emerald-500/10',
      iconColor: pendingEscalations > 5 ? 'text-red-600 dark:text-red-400' : pendingEscalations > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400',
      alert: pendingEscalations > 0,
      link: '/data-explorer?source=escalations',
    },
    {
      label: 'Actions Today',
      value: actionsToday,
      sub: 'explore all data \u2192',
      icon: Activity,
      iconBg: 'bg-blue-500/10',
      iconColor: 'text-blue-600 dark:text-blue-400',
      alert: false,
      link: '/data-explorer?source=ledger',
    },
    {
      label: 'Cost Today',
      value: formatCost(costToday),
      sub: dashboard?.budget_utilization != null ? `${(typeof dashboard.budget_utilization === 'number' ? dashboard.budget_utilization : (dashboard.budget_utilization as { utilization_pct?: number })?.utilization_pct ?? 0).toFixed(0)}% of budget \u2192` : 'view cost details \u2192',
      icon: DollarSign,
      iconBg: 'bg-emerald-500/10',
      iconColor: 'text-emerald-600 dark:text-emerald-400',
      alert: false,
      link: '/costs',
    },
  ];

  return (
    <div className="p-4 sm:p-6 lg:p-12 max-w-7xl mx-auto animate-fade-in">
      {/* ── System Status Banner ── */}
      {!isNewAccount && (score < 50 || pendingEscalations > 5) && (
        <div className={cn(
          'flex items-center gap-3 px-4 py-3 rounded-xl mb-4 animate-fade-in text-sm',
          score < 50
            ? 'bg-red-500/10 border border-red-500/20 text-red-800 dark:text-red-200'
            : 'bg-amber-500/10 border border-amber-500/20 text-amber-800 dark:text-amber-200',
        )}>
          <AlertCircle size={16} className="shrink-0" aria-hidden="true" />
          <span className="flex-1">
            {score < 50
              ? 'Your governance score is below 50. Consider adding policies and connecting platforms to improve coverage.'
              : `You have ${pendingEscalations} pending escalations that need attention.`}
          </span>
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 text-xs"
            onClick={() => navigate(score < 50 ? '/policies' : '/approvals')}
          >
            {score < 50 ? 'Add Policies' : 'Review Now'}
          </Button>
        </div>
      )}

      {/* ── Hero Section ── */}
      <div className="mb-6 sm:mb-8 animate-fade-in">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">
              {getGreeting()}
            </h1>
            <p className="text-muted-foreground mt-1.5 text-sm sm:text-base">{formatDate()}</p>
            <p className="text-sm text-muted-foreground/70 mt-1">
              {isNewAccount
                ? 'Welcome to your AI governance platform. Let\u2019s get started!'
                : `Governance score: ${score}/100`}
              {lastRefreshed && !isNewAccount && (
                <span className="ml-2 text-xs text-muted-foreground/50">
                  Updated {lastRefreshed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </span>
              )}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0 mt-1">
            <kbd className="hidden lg:inline-flex items-center gap-1 px-2 py-1 text-[10px] text-muted-foreground bg-muted rounded-md font-mono border border-border/60">
              {navigator.platform?.includes('Mac') ? '\u2318' : 'Ctrl'}K
            </kbd>
            <Button
              variant="outline"
              size="sm"
              onClick={fetchAll}
              className="text-muted-foreground hover:text-foreground gap-1.5"
              aria-label="Refresh dashboard data"
            >
              <RefreshCw size={13} aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
          </div>
        </div>
      </div>

      {/* ── Hero KPI Cards ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mb-6 sm:mb-8">
        {kpiCards.map((kpi, i) => (
          <Card
            key={kpi.label}
            className={cn(
              'rounded-xl border bg-card hover:shadow-md hover:-translate-y-px transition-all duration-200 cursor-pointer animate-fade-in-up',
              kpi.alert && pendingEscalations > 5 ? 'border-red-500/50' :
              kpi.alert ? 'border-amber-500/50' :
              'border-border/60',
            )}
            style={{ animationDelay: `${i * 80}ms` }}
            onClick={() => kpi.link && navigate(kpi.link)}
          >
            <CardContent className="p-4 sm:p-5">
              <div className="flex items-start justify-between mb-3">
                <div className={cn('w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center', kpi.iconBg)}>
                  <kpi.icon size={18} className={kpi.iconColor} aria-hidden="true" />
                </div>
                {kpi.alert && (
                  <span className="relative flex h-2.5 w-2.5">
                    <span className={cn(
                      'animate-ping absolute inline-flex h-full w-full rounded-full opacity-75',
                      pendingEscalations > 5 ? 'bg-red-400' : 'bg-amber-400',
                    )} />
                    <span className={cn(
                      'relative inline-flex rounded-full h-2.5 w-2.5',
                      pendingEscalations > 5 ? 'bg-red-500' : 'bg-amber-500',
                    )} />
                  </span>
                )}
              </div>
              <p className="text-2xl sm:text-3xl font-semibold tracking-tight text-foreground">{kpi.value}</p>
              <p className="text-sm text-muted-foreground mt-1">{kpi.label}</p>
              <p className="text-xs text-muted-foreground/60 mt-0.5">{kpi.sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* ── Welcome Quick Start for new accounts ── */}
      {isNewAccount && (
        <Card className="rounded-xl border border-border/60 bg-gradient-to-br from-blue-500/5 via-violet-500/5 to-amber-500/5 mb-6 sm:mb-8 animate-fade-in-up" style={{ animationDelay: '320ms' }}>
          <CardContent className="p-5 sm:p-8">
            <div className="flex items-center gap-3 mb-5">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-blue-500/20 to-violet-500/20 flex items-center justify-center">
                <Sparkles size={18} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-foreground">Quick Start</h2>
                <p className="text-xs text-muted-foreground">Get governed in 3 steps</p>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {[
                {
                  step: '1',
                  title: 'Connect Platform',
                  desc: 'Link your Zapier, n8n, or Make account to start governing agents.',
                  icon: Plug,
                  path: '/connections/setup',
                  color: 'text-blue-600 dark:text-blue-400',
                  bg: 'bg-blue-500/10',
                },
                {
                  step: '2',
                  title: 'Create Policy',
                  desc: 'Define cost limits, approval gates, or content filters for your agents.',
                  icon: Shield,
                  path: '/policies',
                  color: 'text-emerald-600 dark:text-emerald-400',
                  bg: 'bg-emerald-500/10',
                },
                {
                  step: '3',
                  title: 'Track Compliance',
                  desc: 'Map your governance to EU AI Act, SOC 2, or other frameworks.',
                  icon: ShieldCheck,
                  path: '/compliance',
                  color: 'text-violet-600 dark:text-violet-400',
                  bg: 'bg-violet-500/10',
                },
              ].map((item) => (
                <button
                  key={item.step}
                  onClick={() => navigate(item.path)}
                  className="group flex items-start gap-3 p-4 rounded-xl border border-border/40 cursor-pointer hover:border-border hover:bg-accent/40 hover:shadow-sm transition-all duration-200 text-left"
                >
                  <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center shrink-0', item.bg)}>
                    <item.icon size={16} className={item.color} aria-hidden="true" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-muted-foreground">Step {item.step}</p>
                    <p className="text-sm font-semibold text-foreground mt-0.5">{item.title}</p>
                    <p className="text-xs text-muted-foreground/70 mt-1">{item.desc}</p>
                  </div>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Two-column layout ── */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 sm:gap-8 mb-6 sm:mb-8">

        {/* ── Left column: Ledger + Escalations (2/3) ── */}
        <div className="lg:col-span-2 space-y-8">

          {/* Live Ledger Feed */}
          <div className="animate-fade-in-up" style={{ animationDelay: '400ms' }}>
            <div className="flex items-center justify-between mb-1">
              <div>
                <h2 className="text-lg font-semibold text-foreground">Live Ledger</h2>
                <p className="text-sm text-muted-foreground mt-0.5">Last 10 actions in real-time</p>
              </div>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => navigate('/audit')}
                className="text-muted-foreground hover:text-foreground gap-1"
              >
                Full audit <ChevronRight size={14} aria-hidden="true" />
              </Button>
            </div>

            {ledger.length === 0 ? (
              <div className="text-center py-16">
                <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
                  <Activity size={20} className="text-muted-foreground/50" aria-hidden="true" />
                </div>
                <p className="text-sm font-medium text-muted-foreground">Waiting for your first agent action</p>
                <p className="text-xs text-muted-foreground/60 mt-1">
                  Connect a platform above to start seeing real-time governance data here.
                </p>
              </div>
            ) : (
              <div className="mt-3">
                {ledger.slice(0, 10).map((entry) => (
                  <LedgerRow
                    key={entry.id}
                    entry={entry}
                    isNew={newEntryIds.has(entry.id)}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Pending Escalations */}
          {escalations.length > 0 && (
            <div className="animate-fade-in-up" style={{ animationDelay: '500ms' }}>
              <Separator className="mb-6" />
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">Pending Escalations</h2>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {escalations.length} item{escalations.length !== 1 ? 's' : ''} awaiting decision
                  </p>
                </div>
              </div>
              <div className="space-y-4">
                {escalations.map((esc) => (
                  <EscalationCard
                    key={esc.id}
                    escalation={esc}
                    onApprove={handleApprove}
                    onReject={handleReject}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        {/* ── Right column: Score + Quick Actions (1/3) ── */}
        <div className="space-y-6 animate-fade-in-up" style={{ animationDelay: '450ms' }}>

          {/* Governance Score */}
          <Card className="rounded-xl border border-border/60">
            <CardContent className="p-6">
              <div className="flex items-center gap-1.5 mb-4">
                <h3 className="text-sm font-semibold text-foreground">Governance Score</h3>
                <HelpTip content="Your governance score reflects policy coverage, guardrail coverage, compliance progress, approval responsiveness, and cost governance. Higher is better." />
              </div>
              {isNewAccount ? (
                <div className="text-center py-6">
                  <div className="relative w-36 h-36 mx-auto mb-4">
                    <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120">
                      <circle cx="60" cy="60" r={54} fill="none" stroke="currentColor" strokeWidth="8" className="text-muted/30" />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center">
                      <span className="text-2xl font-bold text-muted-foreground">--</span>
                      <span className="text-[10px] text-muted-foreground uppercase tracking-wider font-medium">Score</span>
                    </div>
                  </div>
                  <p className="text-xs text-muted-foreground">Connect an agent to start tracking</p>
                  <Button variant="outline" size="sm" className="mt-3 gap-1.5" onClick={() => navigate('/connections/setup')}>
                    <Plug size={13} aria-hidden="true" /> Connect Platform
                  </Button>
                </div>
              ) : (
                <>
                  <ScoreGauge score={score} />
                  {scoreBreakdown && (
                    <div className="mt-6 space-y-3">
                      <BreakdownBar label="Policy Coverage" value={scoreBreakdown.policy_coverage} />
                      <BreakdownBar label="Guardrail Coverage" value={scoreBreakdown.guardrail_coverage} />
                      <BreakdownBar label="Compliance Progress" value={scoreBreakdown.compliance_progress} />
                      <BreakdownBar label="Approval Responsiveness" value={scoreBreakdown.approval_responsiveness} />
                      <BreakdownBar label="Cost Governance" value={scoreBreakdown.cost_governance} />
                    </div>
                  )}
                  {!scoreBreakdown && (
                    <p className="text-xs text-muted-foreground text-center mt-4">
                      Score breakdown unavailable
                    </p>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Activity Timeline */}
          {ledger.length > 0 && (
            <Card className="rounded-xl border border-border/60">
              <CardContent className="p-5">
                <h3 className="text-sm font-semibold text-foreground mb-3">Recent Activity</h3>
                <ActivityTimeline
                  events={ledger.slice(0, 8).map(e => ({
                    id: e.id,
                    type: e.result === 'authorized' ? 'authorized' as const
                      : e.result === 'denied' ? 'denied' as const
                      : e.result === 'escalated' ? 'escalated' as const
                      : 'authorized' as const,
                    agent_name: e.agent_name,
                    action: e.action_type,
                    cost: e.cost,
                    timestamp: e.timestamp || e.created_at,
                  }))}
                  maxVisible={5}
                />
              </CardContent>
            </Card>
          )}

          {/* Quick Actions */}
          <div>
            <h3 className="text-sm font-semibold text-foreground mb-3">Quick Actions</h3>
            <div className="space-y-2">
              {QUICK_ACTIONS.map((action) => (
                <div
                  key={action.label}
                  onClick={() => navigate(action.path)}
                  onKeyDown={(e: React.KeyboardEvent) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(action.path); }
                  }}
                  role="button"
                  tabIndex={0}
                  aria-label={`${action.label} - ${action.desc}`}
                  className="group flex items-center gap-3 p-3 rounded-xl border border-border/40 cursor-pointer hover:border-border hover:bg-accent/40 hover:shadow-sm transition-all duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <div className={cn('w-9 h-9 rounded-lg flex items-center justify-center shrink-0', action.bg)}>
                    <action.icon size={16} className={action.color} aria-hidden="true" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-foreground truncate">{action.label}</p>
                    <p className="text-[11px] text-muted-foreground truncate">{action.desc}</p>
                  </div>
                  <ArrowRight size={14} className="text-muted-foreground/30 group-hover:text-muted-foreground/60 transition-colors shrink-0" aria-hidden="true" />
                </div>
              ))}
            </div>
          </div>

          {/* Governance Checklist (for accounts that have some setup but not fully configured) */}
          {!isNewAccount && score < 80 && (
            <Card className="rounded-xl border border-border/60">
              <CardContent className="p-5">
                <h3 className="text-sm font-semibold text-foreground mb-3">Improve Your Score</h3>
                <div className="space-y-2.5">
                  {[
                    { done: (dashboard?.active_policies ?? 0) > 0, label: 'Create a governance policy', path: '/policies' },
                    { done: activeAgents > 0, label: 'Register an AI agent', path: '/agents/new' },
                    { done: (scoreBreakdown?.compliance_progress ?? 0) > 0, label: 'Start compliance tracking', path: '/compliance' },
                    { done: (scoreBreakdown?.cost_governance ?? 0) > 50, label: 'Set a budget cap', path: '/costs' },
                  ].map((item) => (
                    <button
                      key={item.label}
                      onClick={() => !item.done && navigate(item.path)}
                      className={cn(
                        'flex items-center gap-2.5 w-full text-left px-3 py-2 rounded-lg text-xs transition-colors',
                        item.done
                          ? 'text-muted-foreground/60 cursor-default'
                          : 'text-foreground hover:bg-accent/40 cursor-pointer',
                      )}
                    >
                      <div className={cn(
                        'w-4 h-4 rounded-full border flex items-center justify-center shrink-0',
                        item.done ? 'border-emerald-500 bg-emerald-500' : 'border-border',
                      )}>
                        {item.done && (
                          <svg width="8" height="8" viewBox="0 0 8 8" fill="none" aria-hidden="true">
                            <path d="M1.5 4L3.25 5.75L6.5 2.25" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                        )}
                      </div>
                      <span className={item.done ? 'line-through' : ''}>{item.label}</span>
                    </button>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Risk Distribution (if available) */}
          {dashboard?.risk_distribution && Object.keys(dashboard.risk_distribution).length > 0 && (
            <Card className="rounded-xl border border-border/60">
              <CardContent className="p-6">
                <h3 className="text-sm font-semibold text-foreground mb-4">Risk Distribution</h3>
                <div className="space-y-2.5">
                  {Object.entries(dashboard.risk_distribution).map(([level, count]) => (
                    <div key={level} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className={cn(
                          'w-2.5 h-2.5 rounded-full',
                          level.toLowerCase() === 'high' || level.toLowerCase() === 'critical' ? 'bg-red-500' :
                          level.toLowerCase() === 'medium' ? 'bg-amber-500' :
                          'bg-emerald-500',
                        )} />
                        <span className="text-xs text-muted-foreground capitalize">{level}</span>
                      </div>
                      <span className="text-sm font-medium text-foreground">{count}</span>
                    </div>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
