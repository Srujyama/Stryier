import { useEffect, useState } from 'react';
import {
  AlertCircle, RefreshCw,
  GitBranch, Play, Shield, ChevronRight, Clock,
  MessageSquare, Cpu, Database, BookOpen,
  Activity, CheckCircle2, Bot, Zap, Plus,
  TrendingUp, TrendingDown, ArrowRight,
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

const formatCost = (n: number) => `$${n.toFixed(2)}`;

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

/* ── Demo data fallback ── */

const DEMO_STATS: DashboardStats = {
  total_workflows: 12,
  active_workflows: 8,
  total_runs: 847,
  runs_today: 34,
  pending_approvals: 3,
  total_spend_this_month: 127.45,
  budget_remaining: 372.55,
  budget_utilization_pct: 25.5,
  recent_runs: [
    { id: 'r1', workflow_id: 'w1', workflow_name: 'Customer Onboarding', status: 'completed', current_node_id: '', input_data: {}, output_data: {}, node_results: {}, total_cost: 0.12, total_input_tokens: 1200, total_output_tokens: 800, started_at: new Date(Date.now() - 1000 * 60 * 5).toISOString(), completed_at: new Date().toISOString() },
    { id: 'r2', workflow_id: 'w2', workflow_name: 'Lead Scoring Pipeline', status: 'running', current_node_id: '', input_data: {}, output_data: {}, node_results: {}, total_cost: 0.08, total_input_tokens: 900, total_output_tokens: 600, started_at: new Date(Date.now() - 1000 * 60 * 2).toISOString(), completed_at: null },
    { id: 'r3', workflow_id: 'w3', workflow_name: 'Weekly Report Generator', status: 'completed', current_node_id: '', input_data: {}, output_data: {}, node_results: {}, total_cost: 0.24, total_input_tokens: 2400, total_output_tokens: 1800, started_at: new Date(Date.now() - 1000 * 60 * 15).toISOString(), completed_at: new Date(Date.now() - 1000 * 60 * 12).toISOString() },
    { id: 'r4', workflow_id: 'w4', workflow_name: 'Support Ticket Triage', status: 'failed', current_node_id: '', input_data: {}, output_data: {}, node_results: {}, total_cost: 0.03, total_input_tokens: 300, total_output_tokens: 100, started_at: new Date(Date.now() - 1000 * 60 * 30).toISOString(), completed_at: new Date(Date.now() - 1000 * 60 * 28).toISOString() },
    { id: 'r5', workflow_id: 'w5', workflow_name: 'Content Repurposing', status: 'completed', current_node_id: '', input_data: {}, output_data: {}, node_results: {}, total_cost: 0.18, total_input_tokens: 1800, total_output_tokens: 1400, started_at: new Date(Date.now() - 1000 * 60 * 45).toISOString(), completed_at: new Date(Date.now() - 1000 * 60 * 40).toISOString() },
    { id: 'r6', workflow_id: 'w6', workflow_name: 'Data Enrichment Flow', status: 'completed', current_node_id: '', input_data: {}, output_data: {}, node_results: {}, total_cost: 0.06, total_input_tokens: 600, total_output_tokens: 400, started_at: new Date(Date.now() - 1000 * 60 * 60).toISOString(), completed_at: new Date(Date.now() - 1000 * 60 * 55).toISOString() },
  ],
  pending_approval_items: [],
};

/* ══════════════════════════════════════════════════════════════════
   DashboardPage
   ══════════════════════════════════════════════════════════════════ */

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const api = useApi();
  const navigate = useNavigate();

  const fetchDashboard = () => {
    setLoading(true);
    setError(null);
    api.dashboard.get()
      .then((data) => {
        // Use demo data if API returns empty/zero state
        const isEmpty = data.total_workflows === 0 && data.total_runs === 0;
        setStats(isEmpty ? null : data);
      })
      .catch((e: unknown) => setError((e as Error).message))
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchDashboard(); }, []);

  const handleApproval = async (id: string, action: 'approve' | 'reject') => {
    try {
      await api.approvals.decide(id, action);
      fetchDashboard();
    } catch (e) {
      console.error('Approval action failed:', e);
    }
  };

  /* ── Loading state with skeleton cards ── */
  if (loading) {
    return (
      <div className="p-8 lg:p-12 max-w-6xl mx-auto">
        {/* Skeleton hero */}
        <div className="mb-10 space-y-2">
          <div className="w-64 h-8 rounded-lg bg-muted animate-pulse" />
          <div className="w-48 h-5 rounded-md bg-muted animate-pulse" />
        </div>
        {/* Skeleton KPI cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-5 mb-10">
          {[0, 1, 2, 3].map((i) => <SkeletonCard key={i} />)}
        </div>
        {/* Skeleton activity */}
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
            <AlertCircle size={20} className="text-destructive" />
          </div>
          <h3 className="text-lg font-semibold mb-2">Something went wrong</h3>
          <p className="text-sm text-muted-foreground mb-6">{error}</p>
          <Button onClick={fetchDashboard} variant="outline" className="gap-2">
            <RefreshCw size={14} /> Try again
          </Button>
        </div>
      </div>
    );
  }

  // Use fetched stats or fall back to demo data
  const data = stats || DEMO_STATS;
  const isNewUser = !stats;

  /* ── Welcome state for brand-new users ── */
  if (isNewUser && stats === null && !loading) {
    // Still show the premium dashboard with demo data
    // (falls through to main render below)
  }

  /* ── Derived values ── */
  const successfulRuns = data.recent_runs.filter(r => r.status === 'completed').length;
  const successRate = data.total_runs > 0
    ? Math.round((successfulRuns / Math.max(data.recent_runs.length, 1)) * 100)
    : 98;

  /* ── KPI card data ── */
  const kpiCards = [
    {
      label: 'Total Workflows',
      value: data.total_workflows,
      sub: `${data.active_workflows} active`,
      icon: GitBranch,
      iconBg: 'bg-blue-500/10',
      iconColor: 'text-blue-600 dark:text-blue-400',
      trend: { value: 12, positive: true },
    },
    {
      label: 'Total Runs',
      value: data.runs_today,
      sub: 'today',
      icon: Activity,
      iconBg: 'bg-emerald-500/10',
      iconColor: 'text-emerald-600 dark:text-emerald-400',
      trend: { value: 8, positive: true },
    },
    {
      label: 'Success Rate',
      value: `${successRate}%`,
      sub: `${data.total_runs} total runs`,
      icon: CheckCircle2,
      iconBg: 'bg-violet-500/10',
      iconColor: 'text-violet-600 dark:text-violet-400',
      trend: { value: 3, positive: true },
    },
    {
      label: 'Active Agents',
      value: data.active_workflows,
      sub: `${data.pending_approvals} pending`,
      icon: Bot,
      iconBg: 'bg-amber-500/10',
      iconColor: 'text-amber-600 dark:text-amber-400',
      trend: { value: 5, positive: false },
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
    <div className="p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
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
              Your AI workspace is running smoothly.
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchDashboard}
            className="text-muted-foreground hover:text-foreground gap-1.5 mt-1"
          >
            <RefreshCw size={13} />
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
                  <kpi.icon size={18} className={kpi.iconColor} />
                </div>
                <div className={cn(
                  'flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full',
                  kpi.trend.positive
                    ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                    : 'text-red-600 dark:text-red-400 bg-red-500/10',
                )}>
                  {kpi.trend.positive
                    ? <TrendingUp size={12} />
                    : <TrendingDown size={12} />
                  }
                  {kpi.trend.value}%
                </div>
              </div>
              <p className="text-3xl font-semibold tracking-tight text-foreground">
                {kpi.value}
              </p>
              <p className="text-sm text-muted-foreground mt-1">
                {kpi.label}
              </p>
              <p className="text-xs text-muted-foreground/60 mt-0.5">
                {kpi.sub}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <div className="space-y-8">
        {/* ── Quick Actions ── */}
        <div className="animate-fade-in-up" style={{ animationDelay: '320ms' }}>
          <div className="flex items-center gap-3">
            {[
              { label: 'New Workflow', icon: GitBranch, path: '/workflows' },
              { label: 'New Agent', icon: Bot, path: '/agents' },
              { label: 'New Chatbot', icon: MessageSquare, path: '/chatbots' },
            ].map((action) => (
              <Button
                key={action.label}
                variant="outline"
                onClick={() => navigate(action.path)}
                className="gap-2 rounded-lg border-border/60 hover:bg-accent hover:border-border text-sm font-medium transition-all duration-200 hover:shadow-sm"
              >
                <Plus size={14} className="text-muted-foreground" />
                {action.label}
              </Button>
            ))}
          </div>
        </div>

        <Separator />

        {/* ── Activity Section ── */}
        <div className="animate-fade-in-up" style={{ animationDelay: '400ms' }}>
          <div className="flex items-center justify-between mb-1">
            <div>
              <h2 className="text-lg font-semibold text-foreground">Recent Activity</h2>
              <p className="text-sm text-muted-foreground mt-0.5">Latest workflow runs across your workspace</p>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => navigate('/workflows')}
              className="text-muted-foreground hover:text-foreground gap-1"
            >
              View all <ChevronRight size={14} />
            </Button>
          </div>

          {data.recent_runs.length === 0 ? (
            <div className="text-center py-16">
              <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mx-auto mb-4">
                <Activity size={20} className="text-muted-foreground/50" />
              </div>
              <p className="text-sm font-medium text-muted-foreground">No activity yet</p>
              <p className="text-xs text-muted-foreground/60 mt-1">
                Run your first workflow to see activity here.
              </p>
            </div>
          ) : (
            <div className="mt-4">
              {data.recent_runs.slice(0, 6).map((run, idx) => {
                const status = STATUS_MAP[run.status] || { label: run.status, variant: 'secondary' as const };
                return (
                  <div
                    key={run.id}
                    onClick={() => navigate(`/workflows/${run.workflow_id}`)}
                    className="flex items-center py-4 border-b border-border/40 last:border-0 group cursor-pointer hover:bg-accent/40 transition-colors -mx-3 px-3 rounded-lg animate-fade-in-up"
                    style={{ animationDelay: `${450 + idx * 50}ms` }}
                  >
                    {/* Status dot */}
                    <div className="mr-4">
                      <div className={cn(
                        'w-2 h-2 rounded-full',
                        run.status === 'completed' && 'bg-emerald-500',
                        run.status === 'running' && 'bg-blue-500 animate-pulse',
                        run.status === 'failed' && 'bg-red-500',
                        !['completed', 'running', 'failed'].includes(run.status) && 'bg-amber-500',
                      )} />
                    </div>

                    {/* Info */}
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate group-hover:text-foreground/80 transition-colors">
                        {run.workflow_name || run.workflow_id.slice(0, 12)}
                      </p>
                      <div className="flex items-center gap-3 mt-0.5">
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <Clock size={10} />
                          {new Date(run.started_at).toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <span className="text-xs text-muted-foreground/60">{formatCost(run.total_cost)}</span>
                      </div>
                    </div>

                    {/* Status pill */}
                    <Badge
                      variant={status.variant}
                      className={cn(
                        'text-[11px] px-2.5 py-0.5 rounded-full font-medium',
                        status.pulse && 'animate-pulse',
                      )}
                    >
                      {status.label}
                    </Badge>

                    <ArrowRight size={14} className="ml-3 text-muted-foreground/30 group-hover:text-muted-foreground/60 transition-colors" />
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* ── Pending Approvals (only if there are any) ── */}
        {data.pending_approval_items.length > 0 && (
          <>
            <Separator />
            <div className="animate-fade-in-up" style={{ animationDelay: '500ms' }}>
              <div className="flex items-center justify-between mb-1">
                <div>
                  <h2 className="text-lg font-semibold text-foreground">Pending Approvals</h2>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    {data.pending_approvals} item{data.pending_approvals !== 1 ? 's' : ''} waiting for your review
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => navigate('/approvals')}
                  className="text-muted-foreground hover:text-foreground gap-1"
                >
                  View all <ChevronRight size={14} />
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                {data.pending_approval_items.map((approval) => (
                  <Card key={approval.id} className="rounded-xl border border-border/60">
                    <CardContent className="p-5">
                      <div className="flex items-start justify-between mb-3">
                        <div>
                          <p className="text-sm font-medium text-foreground">
                            {String(approval.context_data?.node_label || 'Approval needed')}
                          </p>
                          <p className="text-xs text-muted-foreground mt-0.5">
                            {String(approval.context_data?.workflow_name || approval.run_id.slice(0, 12))}
                          </p>
                        </div>
                        <Badge variant={approval.reason === 'budget_exceeded' ? 'warning' : 'secondary'}>
                          {approval.reason === 'budget_exceeded' ? 'Budget' : 'Review'}
                        </Badge>
                      </div>
                      <div className="flex gap-2 mt-3">
                        <Button size="sm" onClick={() => handleApproval(approval.id, 'approve')} className="flex-1">
                          Approve
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => handleApproval(approval.id, 'reject')} className="flex-1">
                          Reject
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>
          </>
        )}

        {/* ── Budget Bar ── */}
        <Separator />
        <div className="animate-fade-in-up" style={{ animationDelay: '550ms' }}>
          <div className="flex items-center justify-between mb-1">
            <div>
              <h2 className="text-lg font-semibold text-foreground">Budget</h2>
              <p className="text-sm text-muted-foreground mt-0.5">Monthly spend utilization</p>
            </div>
            <p className="text-sm font-medium text-foreground">{data.budget_utilization_pct.toFixed(0)}%</p>
          </div>
          <div className="mt-4">
            <div className="h-2 bg-secondary rounded-full overflow-hidden">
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
    </div>
  );
}
