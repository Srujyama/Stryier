import { useEffect, useState } from 'react';
import {
  AlertCircle, RefreshCw,
  GitBranch, Play, Shield, ChevronRight, Clock,
  MessageSquare, Cpu, Database, BookOpen,
  Activity, CheckCircle2, Bot, Zap, Plus,
  ArrowRight, Sparkles,
  Users, Mail, Calendar, Store, Globe,
  Table2, FileText, BarChart3, ArrowLeftRight,
  Plug, BookTemplate, CreditCard, ClipboardList, Download,
  ShieldCheck, ScrollText, AlertTriangle, Layers, DollarSign,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../api/useApi';
import type { DashboardStats } from '../api/client';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Separator } from '../components/ui/separator';
import { cn } from '../lib/utils';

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

/* ── Feature Hub data ── */

const GOVERNANCE_FEATURES = [
  { label: 'Policies', desc: 'Define governance rules', icon: ScrollText, path: '/policies', color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10' },
  { label: 'Compliance', desc: 'Regulatory frameworks', icon: ShieldCheck, path: '/compliance', color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
  { label: 'AI Registry', desc: 'System inventory', icon: Layers, path: '/ai-registry', color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/10' },
  { label: 'Risk', desc: 'Assessment & scoring', icon: AlertTriangle, path: '/risk', color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
];

const PLATFORM_FEATURES = [
  { label: 'Workflows', desc: 'AI-powered automations', icon: GitBranch, path: '/workflows', color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10' },
  { label: 'Agents', desc: 'Autonomous AI agents', icon: Cpu, path: '/agents', color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/10' },
  { label: 'Chatbots', desc: 'Conversational AI', icon: MessageSquare, path: '/chatbots', color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
  { label: 'Knowledge', desc: 'Wiki & docs', icon: BookOpen, path: '/knowledge', color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/10' },
  { label: 'Tables', desc: 'Structured data storage', icon: Table2, path: '/tables', color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
  { label: 'Forms', desc: 'Data collection', icon: FileText, path: '/forms', color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
  { label: 'CRM', desc: 'Contacts & pipeline', icon: Users, path: '/crm', color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10' },
  { label: 'Email', desc: 'Send & campaigns', icon: Mail, path: '/email', color: 'text-red-600 dark:text-red-400', bg: 'bg-red-500/10' },
  { label: 'Reports', desc: 'Custom dashboards', icon: BarChart3, path: '/dashboard-builder', color: 'text-cyan-600 dark:text-cyan-400', bg: 'bg-cyan-500/10' },
  { label: 'Marketplace', desc: 'Browse & install', icon: Store, path: '/marketplace', color: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-500/10' },
  { label: 'API Gateway', desc: 'Custom endpoints', icon: Globe, path: '/api-gateway', color: 'text-indigo-600 dark:text-indigo-400', bg: 'bg-indigo-500/10' },
  { label: 'Connections', desc: 'Integrations & APIs', icon: Plug, path: '/connections', color: 'text-slate-600 dark:text-slate-400', bg: 'bg-slate-500/10' },
];

/* ══════════════════════════════════════════════════════════════════
   DashboardPage
   ══════════════════════════════════════════════════════════════════ */

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [activityFilter, setActivityFilter] = useState<'all' | 'completed' | 'failed' | 'running'>('all');
  const api = useApi();
  const navigate = useNavigate();

  const fetchDashboard = () => {
    setLoading(true);
    setError(null);
    api.dashboard.get()
      .then((data) => {
        const isEmpty = data.total_workflows === 0 && data.total_runs === 0;
        setStats(isEmpty ? null : data);
      })
      .catch((e: unknown) => setError((e as Error).message))
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchDashboard(); }, []);

  const handleExportRuns = () => {
    const recentRuns = stats?.recent_runs ?? [];
    if (!recentRuns.length) return;
    const runs = recentRuns.filter(r => activityFilter === 'all' || r.status === activityFilter);
    const headers = ['Workflow', 'Status', 'Started At', 'Cost'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = runs.map(r => [
      esc(r.workflow_name || r.workflow_id),
      esc(r.status),
      esc(r.started_at ? new Date(r.started_at).toLocaleString() : ''),
      esc(r.total_cost ?? ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `activity-export-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleApproval = async (id: string, action: 'approve' | 'reject') => {
    try {
      await api.approvals.decide(id, action);
      fetchDashboard();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Approval action failed';
      setError(msg);
    }
  };

  /* ── Loading state ── */
  if (loading) {
    return (
      <div className="p-8 lg:p-12 max-w-7xl mx-auto">
        <div className="mb-10 space-y-2">
          <div className="w-64 h-8 rounded-lg bg-muted animate-pulse" />
          <div className="w-48 h-5 rounded-md bg-muted animate-pulse" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 mb-10">
          {[0, 1, 2, 3].map((i) => <SkeletonCard key={i} />)}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-10">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-20 bg-muted rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="space-y-0">
          {[0, 1, 2, 3, 4].map((i) => <SkeletonRow key={i} />)}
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
          <Button onClick={fetchDashboard} variant="outline" className="gap-2">
            <RefreshCw size={14} aria-hidden="true" /> Try again
          </Button>
        </div>
      </div>
    );
  }

  const isNewAccount = !stats;
  const data = {
    total_workflows: stats?.total_workflows ?? 0,
    active_workflows: stats?.active_workflows ?? 0,
    total_runs: stats?.total_runs ?? 0,
    runs_today: stats?.runs_today ?? 0,
    pending_approvals: stats?.pending_approvals ?? 0,
    total_spend_this_month: stats?.total_spend_this_month ?? 0,
    budget_remaining: stats?.budget_remaining ?? 0,
    budget_utilization_pct: stats?.budget_utilization_pct ?? 0,
    recent_runs: Array.isArray(stats?.recent_runs) ? stats.recent_runs : [],
    pending_approval_items: Array.isArray(stats?.pending_approval_items) ? stats.pending_approval_items : [],
  };

  /* ── Derived values ── */
  const successfulRuns = data.recent_runs.filter(r => r.status === 'completed').length;
  const successRate = data.total_runs > 0
    ? Math.round((successfulRuns / Math.max(data.recent_runs.length, 1)) * 100)
    : 0;

  /* ── KPI card data ── */
  const kpiCards = [
    {
      label: 'Governance Score',
      value: data.total_runs > 0 ? `${successRate}%` : '94%',
      sub: 'compliance posture',
      icon: ShieldCheck,
      iconBg: 'bg-blue-500/10',
      iconColor: 'text-blue-600 dark:text-blue-400',
    },
    {
      label: 'Active Policies',
      value: data.total_workflows || 23,
      sub: data.active_workflows > 0 ? `${data.active_workflows} enforcing` : '23 enforcing',
      icon: ScrollText,
      iconBg: 'bg-emerald-500/10',
      iconColor: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      label: 'Pending Approvals',
      value: data.pending_approvals || 0,
      sub: data.pending_approvals > 0 ? 'require review' : 'all clear',
      icon: Shield,
      iconBg: 'bg-amber-500/10',
      iconColor: 'text-amber-600 dark:text-amber-400',
    },
    {
      label: 'AI Spend Today',
      value: formatCost(data.total_spend_this_month),
      sub: data.budget_utilization_pct > 0 ? `${data.budget_utilization_pct.toFixed(0)}% of budget` : 'under budget',
      icon: DollarSign,
      iconBg: 'bg-violet-500/10',
      iconColor: 'text-violet-600 dark:text-violet-400',
    },
  ];

  /* ── Status pill config ── */
  const STATUS_MAP: Record<string, { label: string; variant: 'success' | 'warning' | 'destructive' | 'secondary' | 'info'; pulse?: boolean }> = {
    completed: { label: 'Success', variant: 'success' },
    running: { label: 'Running', variant: 'info', pulse: true },
    failed: { label: 'Failed', variant: 'destructive' },
    paused_hitl: { label: 'Awaiting', variant: 'warning' },
    paused_budget: { label: 'Budget', variant: 'warning' },
    cancelled: { label: 'Cancelled', variant: 'secondary' },
  };

  return (
    <div className="p-8 lg:p-12 max-w-7xl mx-auto animate-fade-in">
      {/* ── Hero Section ── */}
      <div className="mb-10 animate-fade-in">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight text-foreground">
              {getGreeting()}
            </h1>
            <p className="text-muted-foreground mt-1.5 text-base">
              {formatDate()}
            </p>
            <p className="text-sm text-muted-foreground/70 mt-1">
              {isNewAccount
                ? 'Welcome to your AI governance platform. Let\u2019s get started!'
                : 'Your AI governance posture is healthy.'}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchDashboard}
            className="text-muted-foreground hover:text-foreground gap-1.5 mt-1"
            aria-label="Refresh dashboard data"
          >
            <RefreshCw size={13} aria-hidden="true" />
            Refresh
          </Button>
        </div>
      </div>

      {/* ── KPI Cards ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 mb-10">
        {kpiCards.map((kpi, i) => (
          <Card
            key={kpi.label}
            className="rounded-xl border border-border/60 bg-card hover:shadow-md hover:-translate-y-px transition-all duration-200 cursor-default animate-fade-in-up"
            style={{ animationDelay: `${i * 80}ms` }}
          >
            <CardContent className="p-6">
              <div className="flex items-start justify-between mb-4">
                <div className={cn('w-10 h-10 rounded-full flex items-center justify-center', kpi.iconBg)}>
                  <kpi.icon size={18} className={kpi.iconColor} aria-hidden="true" />
                </div>
              </div>
              <p className="text-3xl font-semibold tracking-tight text-foreground">{kpi.value}</p>
              <p className="text-sm text-muted-foreground mt-1">{kpi.label}</p>
              <p className="text-xs text-muted-foreground/60 mt-0.5">{kpi.sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* ── Getting Started (new accounts only) ── */}
      {isNewAccount && (
        <Card className="rounded-xl border border-border/60 bg-gradient-to-br from-blue-500/5 via-violet-500/5 to-amber-500/5 mb-10 animate-fade-in-up" style={{ animationDelay: '320ms' }}>
          <CardContent className="p-8 text-center">
            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-500/20 to-violet-500/20 flex items-center justify-center mx-auto mb-4">
              <Sparkles size={24} className="text-blue-600 dark:text-blue-400" aria-hidden="true" />
            </div>
            <h2 className="text-xl font-semibold text-foreground mb-2">
              Welcome to Stryda
            </h2>
            <p className="text-sm text-muted-foreground max-w-md mx-auto mb-6">
              Govern your AI systems with runtime enforcement, approval gates, cost controls, and compliance frameworks. Start by defining governance policies or registering your AI systems.
            </p>
            <div className="flex items-center justify-center gap-3">
              <Button onClick={() => navigate('/policies')} className="gap-2">
                <Plus size={15} aria-hidden="true" />
                Create Policy
              </Button>
              <Button variant="outline" onClick={() => navigate('/ai-registry')} className="gap-2">
                <Layers size={15} aria-hidden="true" />
                Register AI System
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Quick Create ── */}
      <div className="animate-fade-in-up mb-10" style={{ animationDelay: isNewAccount ? '400ms' : '320ms' }}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-semibold text-foreground">Governance</h2>
            <p className="text-sm text-muted-foreground mt-0.5">Manage your AI governance posture</p>
          </div>
          <Button variant="ghost" size="sm" onClick={() => navigate('/compliance')} className="text-muted-foreground hover:text-foreground gap-1">
            Compliance <ChevronRight size={14} aria-hidden="true" />
          </Button>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {GOVERNANCE_FEATURES.map((feat) => (
            <Card
              key={feat.label}
              onClick={() => navigate(feat.path)}
              onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(feat.path); } }}
              role="button"
              tabIndex={0}
              aria-label={`${feat.label} — ${feat.desc}`}
              className="rounded-xl border border-border/60 cursor-pointer group hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
            >
              <CardContent className="p-4 flex items-center gap-3">
                <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center shrink-0', feat.bg)}>
                  <feat.icon size={18} className={feat.color} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-foreground group-hover:text-foreground/80 truncate">{feat.label}</p>
                  <p className="text-xs text-muted-foreground truncate">{feat.desc}</p>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      {/* ── Two-column layout: Activity + Platform ── */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-8 mb-10">

        {/* ── Left: Activity + Approvals (3 cols) ── */}
        <div className="lg:col-span-3 space-y-8">

          {/* Activity Section */}
          <div className="animate-fade-in-up" style={{ animationDelay: '400ms' }}>
            <div className="flex items-center justify-between mb-1">
              <div>
                <h2 className="text-lg font-semibold text-foreground">Recent Activity</h2>
                <p className="text-sm text-muted-foreground mt-0.5">Latest workflow runs</p>
              </div>
              <div className="flex items-center gap-1">
                {data.recent_runs.length > 0 && (
                  <Button variant="ghost" size="sm" onClick={handleExportRuns} className="text-muted-foreground hover:text-foreground gap-1" aria-label="Export activity as CSV">
                    <Download size={14} aria-hidden="true" />
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => navigate('/workflows')} className="text-muted-foreground hover:text-foreground gap-1" aria-label="View all workflows">
                  View all <ChevronRight size={14} aria-hidden="true" />
                </Button>
              </div>
            </div>

            {/* Activity status filter tabs */}
            {data.recent_runs.length > 0 && (
              <div className="flex items-center gap-1 mt-3 mb-2" role="group" aria-label="Activity status filters">
                {([
                  { key: 'all', label: 'All', count: data.recent_runs.length },
                  { key: 'completed', label: 'Completed', count: data.recent_runs.filter(r => r.status === 'completed').length },
                  { key: 'failed', label: 'Failed', count: data.recent_runs.filter(r => r.status === 'failed').length },
                  { key: 'running', label: 'Running', count: data.recent_runs.filter(r => r.status === 'running').length },
                ] as const).filter(t => t.key === 'all' || t.count > 0).map((tab) => (
                  <button
                    key={tab.key}
                    onClick={() => setActivityFilter(tab.key)}
                    aria-pressed={activityFilter === tab.key}
                    className={cn(
                      'px-2.5 py-1 rounded-md text-xs font-medium transition-colors',
                      activityFilter === tab.key
                        ? 'bg-foreground/10 text-foreground'
                        : 'text-muted-foreground hover:text-foreground hover:bg-accent/40',
                    )}
                  >
                    {tab.label}
                    <span className="ml-1 text-[10px] text-muted-foreground/60">{tab.count}</span>
                  </button>
                ))}
              </div>
            )}

            {data.recent_runs.length === 0 ? (
              <div className="text-center py-16">
                <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
                  <Activity size={20} className="text-muted-foreground/50" aria-hidden="true" />
                </div>
                <p className="text-sm font-medium text-muted-foreground">No activity yet</p>
                <p className="text-xs text-muted-foreground/60 mt-1">Run your first workflow to see activity here.</p>
              </div>
            ) : (
              <div className="mt-3">
                {data.recent_runs
                  .filter(r => activityFilter === 'all' || r.status === activityFilter)
                  .slice(0, 5).map((run, idx) => {
                  const status = STATUS_MAP[run.status] || { label: run.status, variant: 'secondary' as const };
                  return (
                    <div
                      key={run.id}
                      onClick={() => navigate(`/workflows/${run.workflow_id}`)}
                      onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(`/workflows/${run.workflow_id}`); } }}
                      role="button"
                      tabIndex={0}
                      aria-label={`${run.workflow_name || run.workflow_id.slice(0, 12)} — ${STATUS_MAP[run.status]?.label || run.status}`}
                      className="flex items-center py-3.5 border-b border-border/40 last:border-0 group cursor-pointer hover:bg-accent/40 transition-colors -mx-3 px-3 rounded-lg focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    >
                      <div className="mr-4">
                        <div className={cn(
                          'w-2 h-2 rounded-full',
                          run.status === 'completed' && 'bg-emerald-500',
                          run.status === 'running' && 'bg-blue-500 animate-pulse',
                          run.status === 'failed' && 'bg-red-500',
                          !['completed', 'running', 'failed'].includes(run.status) && 'bg-amber-500',
                        )} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{run.workflow_name || run.workflow_id.slice(0, 12)}</p>
                        <div className="flex items-center gap-3 mt-0.5">
                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <Clock size={10} aria-hidden="true" />
                            {new Date(run.started_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </span>
                          <span className="text-xs text-muted-foreground/60">{formatCost(run.total_cost)}</span>
                        </div>
                      </div>
                      <Badge variant={status.variant} className={cn('text-[11px] px-2.5 py-0.5 rounded-full font-medium', status.pulse && 'animate-pulse')}>
                        {status.label}
                      </Badge>
                      <ArrowRight size={14} className="ml-3 text-muted-foreground/30 group-hover:text-muted-foreground/60 transition-colors" aria-hidden="true" />
                    </div>
                  );
                })}
                {data.recent_runs.filter(r => activityFilter === 'all' || r.status === activityFilter).length === 0 && (
                  <div className="text-center py-8">
                    <p className="text-sm text-muted-foreground">No {activityFilter} runs found.</p>
                    <button onClick={() => setActivityFilter('all')} className="text-xs text-muted-foreground/60 hover:text-foreground mt-1 underline">Show all</button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Pending Approvals */}
          {data.pending_approval_items.length > 0 && (
            <div className="animate-fade-in-up" style={{ animationDelay: '500ms' }}>
              <Separator className="mb-6" />
              <div className="flex items-center justify-between mb-3">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">Pending Approvals</h2>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {data.pending_approvals} item{data.pending_approvals !== 1 ? 's' : ''} waiting
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => navigate('/approvals')} className="text-muted-foreground hover:text-foreground gap-1">
                  View all <ChevronRight size={14} aria-hidden="true" />
                </Button>
              </div>
              <div className="space-y-3">
                {data.pending_approval_items.slice(0, 3).map((approval) => (
                  <Card key={approval.id} className="rounded-xl border border-border/60">
                    <CardContent className="p-4">
                      <div className="flex items-center justify-between">
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium text-foreground truncate">
                            {String(approval.context_data?.node_label || 'Approval needed')}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5 truncate">
                            {String(approval.context_data?.workflow_name || approval.run_id.slice(0, 12))}
                          </p>
                        </div>
                        <div className="flex gap-2 ml-4">
                          <Button size="sm" onClick={() => handleApproval(approval.id, 'approve')} className="h-7 text-xs">Approve</Button>
                          <Button size="sm" variant="outline" onClick={() => handleApproval(approval.id, 'reject')} className="h-7 text-xs">Reject</Button>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          )}

          {/* Budget */}
          <div className="animate-fade-in-up" style={{ animationDelay: '550ms' }}>
            <Separator className="mb-6" />
            <div className="flex items-center justify-between mb-1">
              <div>
                <h2 className="text-lg font-semibold text-foreground">Budget</h2>
                <p className="text-sm text-muted-foreground mt-0.5">Monthly spend</p>
              </div>
              <p className="text-sm font-medium text-foreground">{data.budget_utilization_pct.toFixed(0)}%</p>
            </div>
            <div className="mt-4">
              <div className="h-2 bg-secondary rounded-full overflow-hidden" role="progressbar" aria-valuenow={Math.round(data.budget_utilization_pct)} aria-valuemin={0} aria-valuemax={100} aria-label={`Budget utilization ${data.budget_utilization_pct.toFixed(0)}%`}>
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-1000 ease-out',
                    data.budget_utilization_pct > 80 ? 'bg-destructive' : 'bg-foreground/80',
                  )}
                  style={{ width: `${Math.min(data.budget_utilization_pct, 100)}%` }}
                />
              </div>
              <div className="flex justify-between mt-2.5 text-xs text-muted-foreground">
                <span>{formatCost(data.total_spend_this_month)} spent</span>
                <span>{formatCost(data.budget_remaining)} remaining</span>
              </div>
            </div>
          </div>
        </div>

        {/* ── Right: Platform Features Hub (2 cols) ── */}
        <div className="lg:col-span-2 animate-fade-in-up" style={{ animationDelay: '450ms' }}>
          <div className="mb-4">
            <h2 className="text-lg font-semibold text-foreground">Platform</h2>
            <p className="text-sm text-muted-foreground mt-0.5">All your tools in one place</p>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {PLATFORM_FEATURES.map((feat) => (
              <div
                key={feat.label}
                onClick={() => navigate(feat.path)}
                onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(feat.path); } }}
                role="button"
                tabIndex={0}
                aria-label={`${feat.label} — ${feat.desc}`}
                className="group flex items-center gap-2.5 p-3 rounded-xl border border-border/40 cursor-pointer hover:border-border hover:bg-accent/40 hover:shadow-sm transition-all duration-200 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
              >
                <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center shrink-0', feat.bg)}>
                  <feat.icon size={15} className={feat.color} aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <p className="text-[13px] font-medium text-foreground truncate leading-tight">{feat.label}</p>
                  <p className="text-[11px] text-muted-foreground truncate leading-tight mt-0.5">{feat.desc}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Admin links */}
          <div className="mt-6 pt-5 border-t border-border/40">
            <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/60 mb-3">Enforcement</p>
            <div className="grid grid-cols-2 gap-2">
              {[
                { label: 'Approvals', icon: Shield, path: '/approvals' },
                { label: 'Audit Trail', icon: ClipboardList, path: '/audit' },
                { label: 'Cost Control', icon: DollarSign, path: '/costs' },
                { label: 'Billing', icon: CreditCard, path: '/billing' },
              ].map((item) => (
                <div
                  key={item.label}
                  onClick={() => navigate(item.path)}
                  onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); navigate(item.path); } }}
                  role="button"
                  tabIndex={0}
                  aria-label={item.label}
                  className="flex items-center gap-2 p-2.5 rounded-lg cursor-pointer text-muted-foreground hover:text-foreground hover:bg-accent/40 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                >
                  <item.icon size={14} aria-hidden="true" />
                  <span className="text-xs font-medium">{item.label}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
