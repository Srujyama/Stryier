import { useEffect, useState, useMemo } from 'react';
import {
  DollarSign,
  Settings,
  Loader2,
  Save,
  TrendingUp,
  TrendingDown,
  AlertTriangle,
  ArrowUpRight,
  ArrowDownRight,
  Pause,
  Bell,
  Activity,
  Wallet,
  Target,
  BarChart3,
  Download,
  Lock,
  Sparkles,
  ChevronUp,
  ChevronDown,
  Zap,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { useApi } from '../api/useApi';
import type { SpendSummary, BudgetConfigOut, AnalyticsData } from '../api/client';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardContent } from '../components/ui/card';
import { Separator } from '../components/ui/separator';
import { cn } from '../lib/utils';

// ── Helpers ──

const f = (n: number) => `$${n.toFixed(2)}`;
const pct = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`;

function gaugeColor(utilization: number): string {
  if (utilization > 80) return 'stroke-red-500';
  if (utilization > 60) return 'stroke-amber-500';
  return 'stroke-emerald-500';
}

function gaugeTextColor(utilization: number): string {
  if (utilization > 80) return 'text-red-500';
  if (utilization > 60) return 'text-amber-500';
  return 'text-emerald-500';
}

// ── Sortable Table Hook ──

type SortDir = 'asc' | 'desc';

function useSortable<T>(data: T[], defaultKey: keyof T, defaultDir: SortDir = 'desc') {
  const [sortKey, setSortKey] = useState<keyof T>(defaultKey);
  const [sortDir, setSortDir] = useState<SortDir>(defaultDir);

  const sorted = useMemo(() => {
    return [...data].sort((a, b) => {
      const av = a[sortKey], bv = b[sortKey];
      if (typeof av === 'number' && typeof bv === 'number') return sortDir === 'asc' ? av - bv : bv - av;
      return sortDir === 'asc'
        ? String(av).localeCompare(String(bv))
        : String(bv).localeCompare(String(av));
    });
  }, [data, sortKey, sortDir]);

  const toggle = (key: keyof T) => {
    if (sortKey === key) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortKey(key); setSortDir('desc'); }
  };

  return { sorted, sortKey, sortDir, toggle };
}

// ── Upsell Overlay ──

function AnalyticsUpsell() {
  return (
    <div className="relative">
      {/* Blurred teaser content */}
      <div className="blur-sm pointer-events-none select-none opacity-60">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-6">
          <Card><CardContent className="p-5 h-48" /></Card>
          <Card><CardContent className="p-5 h-48" /></Card>
        </div>
        <Card><CardContent className="p-5 h-64" /></Card>
      </div>
      {/* CTA overlay */}
      <div className="absolute inset-0 flex items-center justify-center z-10">
        <Card className="border-primary/30 bg-card shadow-xl max-w-md mx-4">
          <CardContent className="p-8 text-center">
            <div className="w-14 h-14 bg-primary/10 border border-primary/20 rounded-xl flex items-center justify-center mx-auto mb-5">
              <Sparkles size={24} className="text-primary" />
            </div>
            <h3 className="text-xl font-semibold mb-2">Unlock Advanced Analytics</h3>
            <p className="text-sm text-muted-foreground mb-6">
              Get AI cost forecasting, model efficiency comparisons, workflow ROI tracking, and CSV exports. Built for teams that need Datadog-level observability for their AI spend.
            </p>
            <div className="flex items-center justify-center gap-2 mb-6">
              <span className="text-3xl font-bold">$19</span>
              <span className="text-muted-foreground text-sm">/month</span>
            </div>
            <ul className="text-sm text-left space-y-2 mb-6 max-w-xs mx-auto">
              <li className="flex items-center gap-2"><Zap size={14} className="text-primary shrink-0" /> Spend forecasting with projections</li>
              <li className="flex items-center gap-2"><BarChart3 size={14} className="text-primary shrink-0" /> Model cost efficiency comparison</li>
              <li className="flex items-center gap-2"><Target size={14} className="text-primary shrink-0" /> Workflow ROI tracking</li>
              <li className="flex items-center gap-2"><Download size={14} className="text-primary shrink-0" /> CSV/JSON data exports</li>
            </ul>
            <Button className="w-full" onClick={() => { if (!guardDemo('upgrade plan')) return; }}>
              <Lock size={14} /> Upgrade to Unlock
            </Button>
            <p className="text-[10px] text-muted-foreground mt-3">Also included with Enterprise plan</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// ── Main Component ──

export default function CostControlPage() {
  const [spend, setSpend] = useState<SpendSummary | null>(null);
  const [config, setConfig] = useState<BudgetConfigOut | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsData | null>(null);
  const [hasAddon, setHasAddon] = useState(true); // optimistic; will show upsell if analytics call fails/returns null
  const [loading, setLoading] = useState(true);
  const [editBudget, setEditBudget] = useState(false);
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [newBudget, setNewBudget] = useState(100);
  const [newThreshold, setNewThreshold] = useState(80);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pauseConfirm, setPauseConfirm] = useState(false);
  const api = useApi();

  const loadData = () => {
    setLoading(true);
    setError(null);
    Promise.all([
      api.budget.spend(),
      api.budget.get(),
      api.budget.analytics().catch(() => { setHasAddon(false); return null; }),
    ])
      .then(([s, c, a]) => {
        setSpend(s);
        setConfig(c);
        setNewBudget(c.global_monthly_budget);
        setNewThreshold(c.alert_threshold_pct);
        if (a) { setAnalytics(a); setHasAddon(true); }
      })
      .catch((e) => setError((e as Error).message || 'Failed to load cost data'))
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { loadData(); }, []);

  const saveBudget = async () => {
    if (!guardDemo('update budget settings')) return;
    if (newBudget < 0) { setSaveError('Budget cannot be negative'); return; }
    if (newThreshold < 0 || newThreshold > 100) { setSaveError('Threshold must be between 0 and 100'); return; }
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await api.budget.update({ global_monthly_budget: newBudget, alert_threshold_pct: newThreshold });
      setConfig(updated);
      setEditBudget(false);
      const s = await api.budget.spend();
      setSpend(s);
    } catch (e) {
      setSaveError((e as Error).message || 'Failed to save budget');
    } finally { setSaving(false); }
  };

  const handleExport = async () => {
    if (!guardDemo('export cost data')) return;
    setExporting(true);
    try {
      const csvData = await api.budget.exportCsv(30);
      const blob = new Blob([csvData], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stryda-costs-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // silently fail
    } finally { setExporting(false); }
  };

  if (loading) return <div className="flex justify-center py-32"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>;

  if (error) {
    return (
      <div className="flex items-center justify-center py-32">
        <div className="text-center max-w-sm">
          <DollarSign size={24} className="text-destructive mx-auto mb-4" />
          <h3 className="text-lg font-semibold mb-2">Failed to load</h3>
          <p className="text-sm text-muted-foreground mb-6">{error}</p>
          <Button onClick={loadData}>Try again</Button>
        </div>
      </div>
    );
  }

  if (!spend || !config) return null;

  const isNewUser = spend.total_month_spend === 0 && spend.per_workflow.length === 0;

  // Compute cost trend from daily spend
  const dailySpend = spend.daily_spend || [];
  const recentDays = dailySpend.slice(-7);
  const prevDays = dailySpend.slice(-14, -7);
  const recentAvg = recentDays.length > 0 ? recentDays.reduce((s, d) => s + d.spend, 0) / recentDays.length : 0;
  const prevAvg = prevDays.length > 0 ? prevDays.reduce((s, d) => s + d.spend, 0) / prevDays.length : 0;
  const trendPct = prevAvg > 0 ? ((recentAvg - prevAvg) / prevAvg) * 100 : 0;
  const trendUp = trendPct > 0;

  // Estimated monthly projection
  const daysInMonth = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
  const currentDay = new Date().getDate();
  const dailyRate = currentDay > 0 ? spend.total_month_spend / currentDay : 0;
  const projectedMonthly = dailyRate * daysInMonth;
  const daysRemaining = daysInMonth - currentDay;

  // Max spend for workflow bars
  const maxWorkflowSpend = Math.max(...spend.per_workflow.map(w => w.spend), 1);
  const maxModelSpend = Math.max(...spend.per_model.map(m => m.spend), 1);

  // ── Welcome state for users with no spend data ──
  if (isNewUser) {
    return (
      <div className="p-8 lg:p-12 max-w-3xl mx-auto animate-fade-in">
        <div className="text-center py-16">
          <div className="w-14 h-14 bg-primary/10 border border-primary/20 rounded-xl flex items-center justify-center mx-auto mb-5">
            <DollarSign size={24} className="text-primary" />
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground mb-2">Cost Control</h1>
          <p className="text-sm text-muted-foreground max-w-md mx-auto mb-8">
            No spend data yet. Once you run workflows, you'll see a breakdown of costs by workflow, model, and day. Set budgets to auto-pause agents that exceed limits.
          </p>
          <div className="flex gap-3 justify-center mb-8">
            <Button variant="outline" onClick={() => setEditBudget(true)}>
              <Settings size={14} /> Set your budget
            </Button>
          </div>

          {editBudget && (
            <Card className="max-w-sm mx-auto text-left">
              <CardContent className="p-5">
                <h3 className="text-sm font-semibold mb-4">Budget settings</h3>
                <div className="space-y-4 mb-4">
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Monthly budget ($)</label>
                    <Input type="number" value={newBudget} onChange={e => setNewBudget(Number(e.target.value))} />
                  </div>
                  <div>
                    <label className="text-xs text-muted-foreground mb-1 block">Alert at (%)</label>
                    <Input type="number" value={newThreshold} onChange={e => setNewThreshold(Number(e.target.value))} min={0} max={100} />
                  </div>
                </div>
                {saveError && <p className="text-xs text-destructive mb-2">{saveError}</p>}
                <Button onClick={saveBudget} disabled={saving} size="sm" className="w-full">
                  {saving ? <><Loader2 size={12} className="animate-spin" /> Saving...</> : <><Save size={12} /> Save budget</>}
                </Button>
              </CardContent>
            </Card>
          )}

          <div className="grid grid-cols-3 gap-6 mt-10 text-left max-w-lg mx-auto">
            <div className="text-center">
              <p className="text-2xl font-semibold text-foreground">{f(config.global_monthly_budget)}</p>
              <p className="text-xs text-muted-foreground mt-1">Monthly budget</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-semibold text-foreground">{config.alert_threshold_pct}%</p>
              <p className="text-xs text-muted-foreground mt-1">Alert threshold</p>
            </div>
            <div className="text-center">
              <p className="text-2xl font-semibold text-foreground">$0.00</p>
              <p className="text-xs text-muted-foreground mt-1">Spent this month</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between mb-10">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Cost Control</h1>
          <p className="text-muted-foreground mt-1">Monitor spend, set budgets, control agent costs</p>
        </div>
        <Button variant="outline" onClick={() => setEditBudget(!editBudget)} className="transition-colors">
          <Settings size={14} /> Budget settings
        </Button>
      </div>

      {/* Budget alert */}
      {spend.alert_triggered && (
        <div className="bg-destructive/5 border border-destructive/20 rounded-lg p-4 mb-8 text-sm text-destructive flex items-center gap-3">
          <AlertTriangle size={16} />
          <span>Budget alert: you have used {spend.utilization_pct.toFixed(0)}% of your monthly budget.</span>
        </div>
      )}

      {/* Budget settings panel */}
      {editBudget && (
        <Card className="mb-8">
          <CardContent className="p-6">
            <div className="flex items-center gap-2 mb-5">
              <Settings size={16} className="text-muted-foreground" />
              <h3 className="text-sm font-semibold">Budget Settings</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 mb-5">
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Monthly budget</label>
                <div className="relative">
                  <DollarSign size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input type="number" value={newBudget} onChange={e => setNewBudget(Number(e.target.value))} className="pl-8" />
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">Workflows pause when this limit is reached</p>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Alert threshold</label>
                <div className="relative">
                  <Bell size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <Input type="number" value={newThreshold} onChange={e => setNewThreshold(Number(e.target.value))} min={0} max={100} className="pl-8" />
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">Get notified at this % of your budget</p>
              </div>
            </div>
            {saveError && <p className="text-xs text-destructive mb-3">{saveError}</p>}
            <div className="flex gap-2">
              <Button onClick={saveBudget} disabled={saving} size="sm" className="transition-colors">
                {saving ? <><Loader2 size={12} className="animate-spin" /> Saving...</> : <><Save size={12} /> Save changes</>}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setEditBudget(false)} className="transition-colors">Cancel</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Top stats row ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <Wallet size={18} className="text-primary" />
              </div>
              <div>
                <p className="text-2xl font-semibold tracking-tight">{f(spend.total_month_spend)}</p>
                <div className="flex items-center gap-1.5">
                  <p className="text-xs text-muted-foreground">Spent this month</p>
                  {analytics && (
                    <span className={cn('text-[10px] font-medium flex items-center gap-0.5',
                      analytics.trends.direction === 'up' ? 'text-red-500' : analytics.trends.direction === 'down' ? 'text-emerald-500' : 'text-muted-foreground',
                    )}>
                      {analytics.trends.direction === 'up' ? <ArrowUpRight size={10} /> : analytics.trends.direction === 'down' ? <ArrowDownRight size={10} /> : null}
                      {analytics.trends.week_over_week_change !== 0 ? pct(analytics.trends.week_over_week_change) : ''}
                    </span>
                  )}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-emerald-500/10 flex items-center justify-center">
                <Target size={18} className="text-emerald-500" />
              </div>
              <div>
                <p className="text-2xl font-semibold tracking-tight">{f(spend.budget_remaining)}</p>
                <p className="text-xs text-muted-foreground">Remaining</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center', trendUp ? 'bg-red-500/10' : 'bg-emerald-500/10')}>
                {trendUp ? <TrendingUp size={18} className="text-red-500" /> : <TrendingDown size={18} className="text-emerald-500" />}
              </div>
              <div>
                <p className="text-2xl font-semibold tracking-tight">
                  {trendPct !== 0 ? `${trendUp ? '+' : ''}${trendPct.toFixed(0)}%` : '--'}
                </p>
                <p className="text-xs text-muted-foreground">Cost trend (7d)</p>
              </div>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center',
                projectedMonthly > spend.budget_limit ? 'bg-red-500/10' : 'bg-blue-500/10',
              )}>
                <Activity size={18} className={projectedMonthly > spend.budget_limit ? 'text-red-500' : 'text-blue-500'} />
              </div>
              <div>
                <p className={cn('text-2xl font-semibold tracking-tight', projectedMonthly > spend.budget_limit && 'text-red-500')}>
                  {f(projectedMonthly)}
                </p>
                <p className="text-xs text-muted-foreground">Projected monthly</p>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ── Budget Gauge (semi-circle) ── */}
      <Card className="mb-8">
        <CardContent className="p-6">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold">Budget Utilization</h3>
            <span className="text-sm font-mono text-muted-foreground">{f(spend.total_month_spend)} / {f(spend.budget_limit)}</span>
          </div>
          <div className="flex items-center gap-8">
            {/* Semi-circular gauge */}
            <div className="relative w-40 h-24 shrink-0">
              <svg className="w-full h-full" viewBox="0 0 160 90" overflow="visible">
                {/* Background arc */}
                <path
                  d="M 10 80 A 70 70 0 0 1 150 80"
                  fill="none"
                  strokeWidth="12"
                  strokeLinecap="round"
                  className="stroke-muted"
                />
                {/* Filled arc */}
                <path
                  d="M 10 80 A 70 70 0 0 1 150 80"
                  fill="none"
                  strokeWidth="12"
                  strokeLinecap="round"
                  className={cn('transition-all duration-1000', gaugeColor(spend.utilization_pct))}
                  strokeDasharray={`${(Math.min(spend.utilization_pct, 100) / 100) * 220} 220`}
                />
              </svg>
              <div className="absolute inset-0 flex items-end justify-center pb-0">
                <div className="text-center">
                  <span className={cn('text-3xl font-bold', gaugeTextColor(spend.utilization_pct))}>
                    {spend.utilization_pct.toFixed(0)}%
                  </span>
                  <p className="text-[10px] text-muted-foreground">{daysRemaining}d remaining</p>
                </div>
              </div>
            </div>
            {/* Gauge details */}
            <div className="flex-1 space-y-2.5">
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Monthly budget</span>
                <span className="font-medium">{f(spend.budget_limit)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Spent</span>
                <span className="font-medium">{f(spend.total_month_spend)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Remaining</span>
                <span className="font-medium text-emerald-500">{f(spend.budget_remaining)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Alert threshold</span>
                <span className="font-medium">{config.alert_threshold_pct}%</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Projected end-of-month</span>
                <span className={cn('font-medium', projectedMonthly > spend.budget_limit ? 'text-red-500' : 'text-foreground')}>
                  {f(projectedMonthly)}
                  {projectedMonthly > spend.budget_limit && (
                    <AlertTriangle size={12} className="inline ml-1 mb-0.5" />
                  )}
                </span>
              </div>
              {analytics && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Forecast confidence</span>
                  <span className="font-medium">{(analytics.forecast.confidence * 100).toFixed(0)}%</span>
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Quick Actions Bar ── */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 mb-8">
        <Button variant="outline" className="justify-start gap-2 h-auto py-3 transition-colors" onClick={() => { setEditBudget(true); setNewBudget(Math.round(config.global_monthly_budget * 1.5)); }}>
          <ArrowUpRight size={14} className="text-emerald-500" />
          <div className="text-left">
            <p className="text-sm font-medium">Increase Budget</p>
            <p className="text-[10px] text-muted-foreground">Raise your monthly limit</p>
          </div>
        </Button>
        <Button variant="outline" className="justify-start gap-2 h-auto py-3 transition-colors" onClick={() => { setEditBudget(true); }}>
          <Bell size={14} className="text-amber-500" />
          <div className="text-left">
            <p className="text-sm font-medium">Set Alert</p>
            <p className="text-[10px] text-muted-foreground">Configure spending alerts</p>
          </div>
        </Button>
        <Button
          variant="outline"
          className="justify-start gap-2 h-auto py-3 transition-colors"
          onClick={handleExport}
          disabled={exporting || !hasAddon}
        >
          <Download size={14} className="text-blue-500" />
          <div className="text-left">
            <p className="text-sm font-medium">Export CSV</p>
            <p className="text-[10px] text-muted-foreground">
              {exporting ? 'Downloading...' : hasAddon ? 'Download cost data' : 'Requires add-on'}
            </p>
          </div>
        </Button>
        <Button
          variant="outline"
          className={cn('justify-start gap-2 h-auto py-3 transition-colors', pauseConfirm && 'border-red-500/50')}
          onClick={() => {
            if (!pauseConfirm) { setPauseConfirm(true); return; }
            if (!guardDemo('pause workflows')) return;
            setPauseConfirm(false);
          }}
        >
          <Pause size={14} className="text-red-500" />
          <div className="text-left">
            <p className="text-sm font-medium">{pauseConfirm ? 'Confirm Pause?' : 'Pause All'}</p>
            <p className="text-[10px] text-muted-foreground">{pauseConfirm ? 'Click again to confirm' : 'Temporarily stop all spending'}</p>
          </div>
        </Button>
      </div>

      <Separator className="mb-8" />

      {/* ── Spend by workflow + model side by side ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-2 mb-5">
              <BarChart3 size={14} className="text-muted-foreground" />
              <h3 className="text-sm font-semibold">By Workflow</h3>
            </div>
            {spend.per_workflow.map(w => (
              <div key={w.workflow_id} className="mb-3 last:mb-0">
                <div className="flex items-center justify-between mb-1">
                  <p className="text-sm font-medium truncate flex-1 mr-2">{w.workflow_name}</p>
                  <span className="text-sm font-mono shrink-0">{f(w.spend)}</span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                    <div
                      className="h-full bg-primary rounded-full transition-all duration-500"
                      style={{ width: `${(w.spend / maxWorkflowSpend) * 100}%` }}
                    />
                  </div>
                  <span className="text-[10px] text-muted-foreground w-14 text-right">{w.run_count} runs</span>
                </div>
              </div>
            ))}
            {spend.per_workflow.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">No workflow data yet</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-2 mb-5">
              <Activity size={14} className="text-muted-foreground" />
              <h3 className="text-sm font-semibold">By Model</h3>
            </div>
            {spend.per_model.map(m => {
              const totalTokens = m.input_tokens + m.output_tokens;
              return (
                <div key={m.model} className="mb-3 last:mb-0">
                  <div className="flex items-center justify-between mb-1">
                    <p className="text-sm font-medium truncate flex-1 mr-2">{m.model}</p>
                    <span className="text-sm font-mono shrink-0">{f(m.spend)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-violet-500 rounded-full transition-all duration-500"
                        style={{ width: `${(m.spend / maxModelSpend) * 100}%` }}
                      />
                    </div>
                    <span className="text-[10px] text-muted-foreground w-20 text-right">{totalTokens.toLocaleString()} tok</span>
                  </div>
                </div>
              );
            })}
            {spend.per_model.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">No model data yet</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Separator className="mb-8" />

      {/* ── Daily Spend Chart (improved) ── */}
      <Card className="mb-8">
        <CardContent className="p-5">
          <div className="flex items-center justify-between mb-5">
            <div className="flex items-center gap-2">
              <BarChart3 size={14} className="text-muted-foreground" />
              <h3 className="text-sm font-semibold">Daily Spend</h3>
            </div>
            {dailySpend.length > 0 && (
              <div className="flex items-center gap-3">
                <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-primary/30 inline-block" /> Daily
                </span>
                <span className="text-xs text-muted-foreground flex items-center gap-1.5">
                  <span className="w-6 h-[2px] bg-amber-500 inline-block" /> Avg: {f(dailySpend.reduce((s, d) => s + d.spend, 0) / dailySpend.length)}/day
                </span>
              </div>
            )}
          </div>
          <div className="relative">
            <div className="flex items-end gap-1.5 h-40">
              {dailySpend.map((d, idx) => {
                const max = Math.max(...dailySpend.map(x => x.spend), 0.01);
                const pctH = (d.spend / max) * 100;
                const isToday = idx === dailySpend.length - 1;
                const dayOfWeek = new Date(d.date).getDay();
                const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
                return (
                  <div key={d.date} className="flex-1 flex flex-col items-center gap-1 group relative">
                    {/* Tooltip */}
                    <div className="absolute bottom-full mb-2 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-10">
                      <div className="bg-foreground text-background text-[10px] font-mono px-2 py-1 rounded shadow-lg whitespace-nowrap">
                        <div>{f(d.spend)}</div>
                        <div className="text-muted-foreground/70">{new Date(d.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</div>
                      </div>
                    </div>
                    <div className="w-full rounded-t-sm overflow-hidden" style={{ height: '120px' }}>
                      <div
                        className={cn(
                          'w-full rounded-t-sm transition-all duration-500',
                          isToday
                            ? 'bg-primary'
                            : isWeekend
                              ? 'bg-primary/20 group-hover:bg-primary/50'
                              : 'bg-primary/40 group-hover:bg-primary/70',
                        )}
                        style={{ height: `${Math.max(pctH, 2)}%`, marginTop: `${100 - Math.max(pctH, 2)}%` }}
                      />
                    </div>
                    <span className={cn('text-[10px]', isToday ? 'text-foreground font-medium' : isWeekend ? 'text-muted-foreground/50' : 'text-muted-foreground')}>
                      {new Date(d.date).toLocaleDateString(undefined, { weekday: 'short' })}
                    </span>
                  </div>
                );
              })}
            </div>
            {/* Average line */}
            {dailySpend.length > 0 && (() => {
              const avg = dailySpend.reduce((s, d) => s + d.spend, 0) / dailySpend.length;
              const max = Math.max(...dailySpend.map(x => x.spend), 0.01);
              const avgPct = (avg / max) * 100;
              return (
                <div
                  className="absolute left-0 right-0 border-t-2 border-dashed border-amber-500/50 pointer-events-none"
                  style={{ bottom: `${20 + (avgPct / 100) * 120}px` }}
                />
              );
            })()}
          </div>
        </CardContent>
      </Card>

      <Separator className="mb-8" />

      {/* ── ADVANCED ANALYTICS SECTION ── */}
      {!hasAddon ? (
        <AnalyticsUpsell />
      ) : analytics ? (
        <AdvancedAnalyticsSection analytics={analytics} totalSpend={spend.total_month_spend} />
      ) : null}

      {/* Cost Alerts History */}
      {spend.alert_triggered && (
        <>
          <Separator className="my-8" />
          <Card>
            <CardContent className="p-5">
              <div className="flex items-center gap-2 mb-4">
                <AlertTriangle size={14} className="text-amber-500" />
                <h3 className="text-sm font-semibold">Recent Alerts</h3>
              </div>
              <div className="space-y-3">
                <div className="flex items-center gap-3 p-3 bg-muted rounded-lg">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/10 flex items-center justify-center shrink-0">
                    <AlertTriangle size={14} className="text-amber-500" />
                  </div>
                  <div className="flex-1">
                    <p className="text-sm font-medium">Budget threshold reached</p>
                    <p className="text-xs text-muted-foreground">
                      Spending hit {spend.utilization_pct.toFixed(0)}% of {f(spend.budget_limit)} monthly budget
                    </p>
                  </div>
                  <span className="text-xs text-muted-foreground">Today</span>
                </div>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// ── Advanced Analytics Sub-section ──
// ══════════════════════════════════════════════════════════════

function AdvancedAnalyticsSection({ analytics, totalSpend }: { analytics: AnalyticsData; totalSpend: number }) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-6">
        <Sparkles size={16} className="text-primary" />
        <h2 className="text-lg font-semibold">Advanced Analytics</h2>
        <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-medium">PRO</span>
      </div>

      {/* ── Top Cost Drivers ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
        {analytics.top_cost_drivers.map((driver, i) => (
          <Card key={i}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between mb-2">
                <span className={cn(
                  'text-[10px] font-medium px-1.5 py-0.5 rounded',
                  driver.type === 'workflow' ? 'bg-blue-500/10 text-blue-500' : 'bg-violet-500/10 text-violet-500',
                )}>
                  {driver.type}
                </span>
                <span className="text-xs font-mono text-muted-foreground">{driver.pct_of_total}%</span>
              </div>
              <p className="text-sm font-medium truncate mb-2" title={driver.name}>{driver.name}</p>
              <p className="text-lg font-semibold">${driver.spend.toFixed(2)}</p>
              <div className="mt-2 h-1.5 bg-muted rounded-full overflow-hidden">
                <div
                  className={cn('h-full rounded-full transition-all duration-500', driver.type === 'workflow' ? 'bg-blue-500' : 'bg-violet-500')}
                  style={{ width: `${driver.pct_of_total}%` }}
                />
              </div>
            </CardContent>
          </Card>
        ))}
        {analytics.top_cost_drivers.length === 0 && (
          <div className="col-span-full text-center py-6 text-sm text-muted-foreground">No cost drivers to display</div>
        )}
      </div>

      {/* ── Model Cost Comparison ── */}
      <Card className="mb-8">
        <CardContent className="p-5">
          <div className="flex items-center gap-2 mb-5">
            <BarChart3 size={14} className="text-muted-foreground" />
            <h3 className="text-sm font-semibold">Model Cost Comparison</h3>
          </div>
          {analytics.model_comparison.length > 0 ? (
            <div className="space-y-4">
              {analytics.model_comparison.map((m) => {
                const maxSpend = Math.max(...analytics.model_comparison.map(x => x.total_spend), 1);
                const barPct = (m.total_spend / maxSpend) * 100;
                return (
                  <div key={m.model}>
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium">{m.model}</p>
                        <span className="text-[10px] text-muted-foreground">{m.total_runs} runs</span>
                      </div>
                      <div className="flex items-center gap-4">
                        <span className="text-[10px] text-muted-foreground">${m.avg_cost_per_run.toFixed(4)}/run</span>
                        <span className="text-[10px] text-muted-foreground">{m.cost_efficiency.toLocaleString()} tok/$</span>
                        <span className="text-sm font-mono font-medium">${m.total_spend.toFixed(2)}</span>
                      </div>
                    </div>
                    <div className="h-3 bg-muted rounded-full overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-violet-500 to-purple-500 rounded-full transition-all duration-700"
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground text-center py-6">No model comparison data yet</p>
          )}
        </CardContent>
      </Card>

      {/* ── Workflow ROI Table ── */}
      <WorkflowRoiTable data={analytics.workflow_roi} />
    </div>
  );
}

// ── Workflow ROI Table (sortable) ──

function WorkflowRoiTable({ data }: { data: AnalyticsData['workflow_roi'] }) {
  const { sorted, sortKey, sortDir, toggle } = useSortable(data, 'total_spend');

  const SortIcon = ({ field }: { field: keyof typeof data[0] }) => (
    <span className="inline-flex ml-1 opacity-50">
      {sortKey === field ? (sortDir === 'desc' ? <ChevronDown size={12} /> : <ChevronUp size={12} />) : <ChevronDown size={10} />}
    </span>
  );

  return (
    <Card className="mb-8">
      <CardContent className="p-5">
        <div className="flex items-center gap-2 mb-5">
          <Target size={14} className="text-muted-foreground" />
          <h3 className="text-sm font-semibold">Workflow ROI</h3>
        </div>
        {data.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className="pb-2 pr-4 font-medium text-muted-foreground cursor-pointer select-none" onClick={() => toggle('workflow_name')}>
                    Workflow<SortIcon field="workflow_name" />
                  </th>
                  <th className="pb-2 pr-4 font-medium text-muted-foreground text-right cursor-pointer select-none" onClick={() => toggle('total_runs')}>
                    Runs<SortIcon field="total_runs" />
                  </th>
                  <th className="pb-2 pr-4 font-medium text-muted-foreground text-right cursor-pointer select-none" onClick={() => toggle('total_spend')}>
                    Total Cost<SortIcon field="total_spend" />
                  </th>
                  <th className="pb-2 pr-4 font-medium text-muted-foreground text-right cursor-pointer select-none" onClick={() => toggle('avg_cost_per_run')}>
                    Avg/Run<SortIcon field="avg_cost_per_run" />
                  </th>
                  <th className="pb-2 pr-4 font-medium text-muted-foreground text-right cursor-pointer select-none" onClick={() => toggle('success_rate')}>
                    Success<SortIcon field="success_rate" />
                  </th>
                  <th className="pb-2 font-medium text-muted-foreground text-center">Trend</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((w) => {
                  const isExpensive = w.avg_cost_per_run > (data.reduce((s, x) => s + x.avg_cost_per_run, 0) / data.length) * 1.5;
                  const isEfficient = w.success_rate >= 0.9 && !isExpensive;
                  return (
                    <tr
                      key={w.workflow_id}
                      className={cn(
                        'border-b border-border/50 last:border-0 transition-colors',
                        isEfficient && 'bg-emerald-500/5',
                        isExpensive && 'bg-red-500/5',
                      )}
                    >
                      <td className="py-2.5 pr-4 font-medium truncate max-w-[200px]">{w.workflow_name}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">{w.total_runs}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">${w.total_spend.toFixed(2)}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">${w.avg_cost_per_run.toFixed(4)}</td>
                      <td className="py-2.5 pr-4 text-right">
                        <span className={cn(
                          'font-medium',
                          w.success_rate >= 0.9 ? 'text-emerald-500' : w.success_rate >= 0.7 ? 'text-amber-500' : 'text-red-500',
                        )}>
                          {(w.success_rate * 100).toFixed(0)}%
                        </span>
                      </td>
                      <td className="py-2.5 text-center">
                        {w.cost_trend === 'up' ? (
                          <ArrowUpRight size={14} className="text-red-500 inline" />
                        ) : w.cost_trend === 'down' ? (
                          <ArrowDownRight size={14} className="text-emerald-500 inline" />
                        ) : (
                          <span className="text-muted-foreground text-xs">--</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground text-center py-6">No workflow ROI data yet</p>
        )}
      </CardContent>
    </Card>
  );
}
