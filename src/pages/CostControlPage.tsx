import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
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
  Shield,
  ShieldAlert,
  Mail,
  MessageSquare,
  Gauge,
  FileText,
  Award,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { authedFetch as apiFetch } from '../lib/authedFetch';
import { useApi } from '../api/useApi';
import type { SpendSummary, BudgetConfigOut, AnalyticsData, EnforcementAction, PerRunDefaults } from '../api/types';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardContent } from '../components/ui/card';
import { Separator } from '../components/ui/separator';
import { Badge } from '../components/ui/badge';
import { Tabs, TabsList, TabsTrigger } from '../components/ui/tabs';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../components/ui/tooltip';
import { cn } from '../lib/utils';

// ── Types ──

type PeriodKey = '7d' | '30d' | '90d' | 'mtd';

interface AlertConfig {
  id: string;
  type: 'email' | 'slack';
  threshold_pct: number;
  enabled: boolean;
  last_triggered: string | null;
}

// ── Helpers ──

const f = (n: number | null | undefined) => `$${(n ?? 0).toFixed(2)}`;
const pct = (n: number | null | undefined) => { const v = n ?? 0; return `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`; };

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

function periodLabel(key: PeriodKey): string {
  switch (key) {
    case '7d': return 'Last 7 days';
    case '30d': return 'Last 30 days';
    case '90d': return 'Last 90 days';
    case 'mtd': return 'Month to date';
  }
}

function sliceDailyByPeriod(
  dailySpend: SpendSummary['daily_spend'],
  period: PeriodKey,
): SpendSummary['daily_spend'] {
  if (period === 'mtd') {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
    return dailySpend.filter(d => d.date >= monthStart);
  }
  const days = period === '7d' ? 7 : period === '30d' ? 30 : 90;
  return dailySpend.slice(-days);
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

// ── Mini Sparkline SVG ──

function Sparkline({ data, color = 'text-primary', className }: { data: number[]; color?: string; className?: string }) {
  if (data.length < 2) return null;
  const max = Math.max(...data, 0.01);
  const min = Math.min(...data, 0);
  const range = max - min || 1;
  const w = 60;
  const h = 20;
  const points = data.map((v, i) => {
    const x = (i / (data.length - 1)) * w;
    const y = h - ((v - min) / range) * h;
    return `${x},${y}`;
  }).join(' ');

  return (
    <svg width={w} height={h} className={cn('shrink-0', className)} viewBox={`0 0 ${w} ${h}`} role="img" aria-label="Spend trend sparkline">
      <polyline
        points={points}
        fill="none"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        className={cn('stroke-current', color)}
      />
    </svg>
  );
}

// ── Budget Enforcement Status ──

function BudgetEnforcementBadge({
  config,
  workflowCount,
  customizedCount,
}: {
  config: BudgetConfigOut;
  workflowCount: number;
  customizedCount: number;
}) {
  const accountEnforced = config.global_monthly_budget > 0;
  // Three possible states:
  //  - No account cap set → "Soft limit only"
  //  - Account cap set, no workflow overrides → "Enforced (account)"
  //  - Some workflows customized → "Enforced (N of M custom)"
  let label: string;
  let tooltip: string;
  let tone: 'on' | 'partial' | 'off';
  if (!accountEnforced) {
    tone = 'off';
    label = 'Soft limit only';
    tooltip = 'No account budget is set. Workflows will continue running regardless of spend. Set defaults below, then override per workflow as needed.';
  } else if (customizedCount === 0) {
    tone = 'on';
    label = 'Enforced (account)';
    tooltip = `All ${workflowCount} workflow${workflowCount === 1 ? '' : 's'} use the account default of ${f(config.global_monthly_budget)}/month. Customize per-workflow caps in the table below.`;
  } else {
    tone = 'partial';
    label = `Enforced · ${customizedCount} of ${workflowCount} custom`;
    tooltip = `${customizedCount} workflow${customizedCount === 1 ? '' : 's'} have their own monthly cap; the remaining ${Math.max(workflowCount - customizedCount, 0)} inherit the ${f(config.global_monthly_budget)} account default.`;
  }

  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <div className={cn(
            'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border cursor-default transition-colors',
            tone === 'on' && 'bg-emerald-500/10 text-emerald-500 border-emerald-500/20',
            tone === 'partial' && 'bg-primary/10 text-primary border-primary/20',
            tone === 'off' && 'bg-amber-500/10 text-amber-500 border-amber-500/20',
          )}>
            {tone === 'off' ? <ShieldAlert size={13} aria-hidden="true" /> : <Shield size={13} aria-hidden="true" />}
            {label}
          </div>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-xs">
          <p>{tooltip}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

// ── Forecasting Gauge Card ──

function ForecastingCard({
  projectedMonthly,
  budgetLimit,
  daysRemaining,
  confidence,
}: {
  projectedMonthly: number;
  budgetLimit: number;
  daysRemaining: number;
  confidence: number;
}) {
  const overBudget = budgetLimit > 0 && projectedMonthly > budgetLimit;
  const ratio = budgetLimit > 0 ? Math.min(projectedMonthly / budgetLimit, 2) : 0;
  const confidenceLow = projectedMonthly * (1 - (1 - confidence) * 0.5);
  const confidenceHigh = projectedMonthly * (1 + (1 - confidence) * 0.5);

  return (
    <Card className={cn(overBudget && 'border-red-500/30')}>
      <CardContent className="p-5">
        <div className="flex items-center gap-2 mb-4">
          <Gauge size={14} className="text-muted-foreground" aria-hidden="true" />
          <h3 className="text-sm font-semibold">Month-End Forecast</h3>
          {overBudget && (
            <Badge variant="destructive" className="text-[10px] h-5">Over budget</Badge>
          )}
        </div>

        <div className="flex items-start gap-6">
          {/* Circular gauge */}
          <div className="relative w-28 h-28 shrink-0">
            <svg className="w-full h-full -rotate-90" viewBox="0 0 120 120" role="img" aria-label={`Forecast gauge at ${(ratio * 100).toFixed(0)} percent of budget`}>
              <circle cx="60" cy="60" r="50" fill="none" strokeWidth="10" className="stroke-muted" />
              <circle
                cx="60" cy="60" r="50"
                fill="none"
                strokeWidth="10"
                strokeLinecap="round"
                className={cn(
                  'transition-all duration-1000',
                  overBudget ? 'stroke-red-500' : ratio > 0.7 ? 'stroke-amber-500' : 'stroke-emerald-500',
                )}
                strokeDasharray={`${Math.min(ratio, 1) * 314} 314`}
              />
            </svg>
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="text-center">
                <span className={cn('text-lg font-bold', overBudget ? 'text-red-500' : 'text-foreground')}>
                  {(ratio * 100).toFixed(0)}%
                </span>
              </div>
            </div>
          </div>

          {/* Details */}
          <div className="flex-1 space-y-3">
            <div>
              <p className="text-xs text-muted-foreground">Projected month-end spend</p>
              <p className={cn('text-2xl font-bold tracking-tight', overBudget && 'text-red-500')}>
                {f(projectedMonthly)}
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              <span>Low: {f(confidenceLow)}</span>
              <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden relative">
                <div
                  className={cn('absolute h-full rounded-full opacity-30', overBudget ? 'bg-red-500' : 'bg-emerald-500')}
                  style={{ left: `${budgetLimit > 0 ? Math.min((confidenceLow / (budgetLimit * 1.5)) * 100, 100) : 0}%`, width: `${budgetLimit > 0 ? Math.min(((confidenceHigh - confidenceLow) / (budgetLimit * 1.5)) * 100, 100) : 0}%` }}
                />
                <div
                  className={cn('absolute h-full w-0.5', overBudget ? 'bg-red-500' : 'bg-emerald-500')}
                  style={{ left: `${budgetLimit > 0 ? Math.min((projectedMonthly / (budgetLimit * 1.5)) * 100, 100) : 0}%` }}
                />
              </div>
              <span>High: {f(confidenceHigh)}</span>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="text-muted-foreground">{daysRemaining} days remaining</span>
              <span className="text-muted-foreground">Confidence: {(confidence * 100).toFixed(0)}%</span>
            </div>
            {overBudget && (
              <p className="text-xs text-red-400 flex items-center gap-1">
                <AlertTriangle size={11} aria-hidden="true" />
                At current rate, you will exceed your {f(budgetLimit)} budget by {f(projectedMonthly - budgetLimit)}
              </p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

// ── Budget Alerts Section ──

function BudgetAlertsSection({ config, spend, onAddAlert }: { config: BudgetConfigOut; spend: SpendSummary; onAddAlert?: () => void }) {
  // Simulated alert configs based on the real threshold
  const alerts: AlertConfig[] = useMemo(() => [
    {
      id: '1',
      type: 'email' as const,
      threshold_pct: config.alert_threshold_pct,
      enabled: true,
      last_triggered: spend.alert_triggered ? new Date().toISOString() : null,
    },
    {
      id: '2',
      type: 'slack' as const,
      threshold_pct: 95,
      enabled: false,
      last_triggered: null,
    },
  ], [config.alert_threshold_pct, spend.alert_triggered]);

  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <Bell size={14} className="text-muted-foreground" aria-hidden="true" />
            <h3 className="text-sm font-semibold">Budget Alerts</h3>
          </div>
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => { if (!guardDemo('configure alerts')) return; onAddAlert?.(); }} aria-label="Add budget alert">
            <Bell size={11} aria-hidden="true" /> Add Alert
          </Button>
        </div>

        <div className="space-y-3">
          {alerts.map((alert) => (
            <div
              key={alert.id}
              className={cn(
                'flex items-center gap-3 p-3 rounded-lg border transition-colors',
                alert.enabled ? 'bg-card border-border' : 'bg-muted/50 border-transparent opacity-60',
              )}
            >
              <div className={cn(
                'w-8 h-8 rounded-lg flex items-center justify-center shrink-0',
                alert.type === 'email' ? 'bg-blue-500/10' : 'bg-purple-500/10',
              )}>
                {alert.type === 'email' ? <Mail size={14} className="text-blue-500" aria-hidden="true" /> : <MessageSquare size={14} className="text-purple-500" aria-hidden="true" />}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium capitalize">{alert.type} notification</p>
                  {alert.enabled ? (
                    <Badge variant="success" className="text-[10px] h-4">Active</Badge>
                  ) : (
                    <Badge variant="secondary" className="text-[10px] h-4">Disabled</Badge>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">Triggers at {alert.threshold_pct}% of budget</p>
              </div>
              <div className="text-right shrink-0">
                {alert.last_triggered ? (
                  <div className="flex items-center gap-1 text-amber-500">
                    <AlertTriangle size={11} aria-hidden="true" />
                    <span className="text-xs">Triggered</span>
                  </div>
                ) : (
                  <span className="text-xs text-muted-foreground">Not triggered</span>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Recent alert triggers */}
        {spend.alert_triggered && (
          <div className="mt-4 pt-4 border-t border-border">
            <p className="text-xs font-medium text-muted-foreground mb-2">Recent triggers</p>
            <div className="flex items-center gap-3 p-2.5 bg-amber-500/5 rounded-lg">
              <AlertTriangle size={13} className="text-amber-500 shrink-0" aria-hidden="true" />
              <div className="flex-1">
                <p className="text-xs font-medium">Budget threshold reached ({(spend.utilization_pct ?? 0).toFixed(0)}%)</p>
                <p className="text-[10px] text-muted-foreground">Spending hit {f(spend.total_month_spend)} of {f(spend.budget_limit)}</p>
              </div>
              <span className="text-[10px] text-muted-foreground">Today</span>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

// ── Per-Workflow Budgets (inline-editable table) ──
//
// A proper column-aligned table: Workflow · Spend · Budget · Utilization · Action · (edit).
// Replaces the old "Top Cost Drivers" list. Each row measures spend
// against the workflow's OWN budget (with an account-default fallback).

type WorkflowBudgetRow = SpendSummary['per_workflow'][number];

const ACTION_LABEL: Record<EnforcementAction, string> = {
  alert_only: 'Alert only',
  pause_new_runs: 'Pause new runs',
  require_approval: 'Pause + approval',
  hard_stop: 'Hard stop',
};

// Section marker for the three budget levels (account → workflow → task).
// Keeps the hierarchy legible at a glance from the empty state onward.
function LevelHeader({ level, title, subtitle }: { level: 1 | 2 | 3; title: string; subtitle: string }) {
  return (
    <div className="flex items-baseline gap-3 mb-4">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground bg-muted px-2 py-0.5 rounded">
        Level {level}
      </span>
      <div className="min-w-0">
        <h2 className="text-base font-semibold tracking-tight">{title}</h2>
        <p className="text-xs text-muted-foreground">{subtitle}</p>
      </div>
    </div>
  );
}

function WorkflowBudgetsTable({
  workflows,
  accountBudget,
  saving,
  savingError,
  onSave,
  onRevert,
}: {
  workflows: WorkflowBudgetRow[];
  accountBudget: number;
  saving: string | null;
  savingError: string | null;
  onSave: (workflowId: string, patch: { amount: number; alert_threshold_pct: number; enforcement_action: EnforcementAction }) => Promise<void>;
  onRevert: (workflowId: string) => Promise<void>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftAmount, setDraftAmount] = useState<number>(0);
  const [draftThreshold, setDraftThreshold] = useState<number>(80);
  const [draftAction, setDraftAction] = useState<EnforcementAction>('alert_only');

  const ranked = useMemo(
    () => [...workflows].sort((a, b) => b.spend - a.spend),
    [workflows],
  );
  const customCount = ranked.filter(w => !w.budget_inherited).length;

  const startEdit = (w: WorkflowBudgetRow) => {
    setEditingId(w.workflow_id);
    setDraftAmount(w.budget_amount);
    setDraftThreshold(w.alert_threshold_pct);
    setDraftAction(w.enforcement_action);
  };
  const cancelEdit = () => setEditingId(null);
  const commitEdit = async (workflowId: string) => {
    if (isNaN(draftAmount) || draftAmount < 0) return;
    if (isNaN(draftThreshold) || draftThreshold < 1 || draftThreshold > 100) return;
    await onSave(workflowId, { amount: draftAmount, alert_threshold_pct: draftThreshold, enforcement_action: draftAction });
    setEditingId(null);
  };

  // Shared grid template keeps header + rows aligned:
  //   name | spend | budget | utilization bar+pct | action | edit button
  const GRID = 'grid grid-cols-[minmax(0,1.4fr)_88px_110px_minmax(140px,1fr)_128px_36px] items-center gap-4';

  return (
    <Card>
      <CardContent className="p-0">
        {/* ── Header ── */}
        <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-4">
          <div className="flex items-center gap-2 min-w-0">
            <TrendingUp size={14} className="text-muted-foreground shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold">Per-Workflow Budgets</h3>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground shrink-0">
            {customCount > 0 && (
              <Badge variant="secondary" className="h-5 text-[10px] font-medium">
                {customCount} custom
              </Badge>
            )}
            <span>Account default</span>
            <span className="font-mono font-medium text-foreground tabular-nums">{f(accountBudget)}/mo</span>
          </div>
        </div>

        {savingError && (
          <div role="alert" className="mx-5 mb-3 text-xs text-destructive bg-destructive/5 border border-destructive/20 rounded-md px-3 py-2">
            {savingError}
          </div>
        )}

        {ranked.length > 0 ? (
          <div>
            {/* ── Column header ── */}
            <div className={cn(GRID, 'px-5 pb-2 border-b border-border text-[10px] font-medium uppercase tracking-wide text-muted-foreground')}>
              <div>Workflow</div>
              <div className="text-right">Spend</div>
              <div className="text-right">Budget</div>
              <div>Utilization</div>
              <div>On exceed</div>
              <div />
            </div>

            {/* ── Rows ── */}
            <div className="divide-y divide-border">
              {ranked.map(w => {
                const utilization = w.utilization_pct ?? 0;
                const isEditing = editingId === w.workflow_id;
                const barTone = utilization >= 100
                  ? 'bg-red-500'
                  : utilization >= w.alert_threshold_pct
                    ? 'bg-amber-500'
                    : 'bg-emerald-500';
                const pctTone = utilization >= 100
                  ? 'text-red-500'
                  : utilization >= w.alert_threshold_pct
                    ? 'text-amber-500'
                    : 'text-muted-foreground';

                return (
                  <div
                    key={w.workflow_id}
                    className={cn(
                      'group',
                      w.alert_triggered && 'bg-amber-500/5',
                    )}
                  >
                    <div className={cn(GRID, 'px-5 py-3')}>
                      {/* Workflow name */}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium truncate">{w.workflow_name}</p>
                          {!w.budget_inherited && (
                            <Badge variant="secondary" className="h-4 text-[10px] shrink-0">custom</Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {w.run_count} run{w.run_count === 1 ? '' : 's'} · {f(w.run_count > 0 ? w.spend / w.run_count : 0)}/run
                        </p>
                      </div>

                      {/* Spend */}
                      <div className="text-right font-mono text-sm tabular-nums">{f(w.spend)}</div>

                      {/* Budget */}
                      <div className="text-right">
                        <div className="font-mono text-sm tabular-nums">{f(w.budget_amount)}</div>
                        {w.budget_inherited && (
                          <div className="text-[10px] text-muted-foreground">inherited</div>
                        )}
                      </div>

                      {/* Utilization */}
                      <div className="flex items-center gap-2.5">
                        <div className="flex-1 h-1.5 bg-muted rounded-full overflow-hidden">
                          <div
                            className={cn('h-full rounded-full transition-all duration-500', barTone)}
                            style={{ width: `${Math.min(utilization, 100)}%` }}
                          />
                        </div>
                        <span className={cn('text-xs font-mono tabular-nums w-9 text-right', pctTone)}>
                          {utilization.toFixed(0)}%
                        </span>
                      </div>

                      {/* Enforcement action */}
                      <div className="text-xs text-muted-foreground">{ACTION_LABEL[w.enforcement_action]}</div>

                      {/* Edit */}
                      <div className="flex justify-end">
                        {!isEditing && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 opacity-60 group-hover:opacity-100 transition-opacity"
                            onClick={() => { if (!guardDemo('edit workflow budget')) return; startEdit(w); }}
                            aria-label={`Edit budget for ${w.workflow_name}`}
                          >
                            <Settings size={13} aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {isEditing && (
                      <div className="px-5 py-4 bg-muted/30 border-t border-border">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                          <div>
                            <label className="text-[11px] font-medium text-muted-foreground mb-1 block">Monthly cap</label>
                            <div className="relative">
                              <DollarSign size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
                              <Input
                                type="number"
                                value={draftAmount}
                                onChange={e => setDraftAmount(Number(e.target.value))}
                                min={0}
                                step="0.01"
                                className="h-8 text-sm pl-7 font-mono tabular-nums"
                                aria-label="Monthly budget for this workflow"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-muted-foreground mb-1 block">Alert at</label>
                            <div className="relative">
                              <Input
                                type="number"
                                value={draftThreshold}
                                onChange={e => setDraftThreshold(Number(e.target.value))}
                                min={1}
                                max={100}
                                className="h-8 text-sm pr-7 font-mono tabular-nums"
                                aria-label="Alert threshold for this workflow"
                              />
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">%</span>
                            </div>
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-muted-foreground mb-1 block">On exceed</label>
                            <select
                              value={draftAction}
                              onChange={e => setDraftAction(e.target.value as EnforcementAction)}
                              className="h-8 text-sm w-full rounded-md border border-input bg-background px-2 focus:outline-none focus:ring-2 focus:ring-ring"
                              aria-label="Enforcement action for this workflow"
                            >
                              <option value="alert_only">Alert only</option>
                              <option value="pause_new_runs">Pause new runs</option>
                              <option value="require_approval">Pause + require approval</option>
                              <option value="hard_stop">Hard stop</option>
                            </select>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button
                            size="sm"
                            className="h-8"
                            disabled={saving === w.workflow_id}
                            onClick={() => commitEdit(w.workflow_id)}
                          >
                            {saving === w.workflow_id
                              ? <><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Saving</>
                              : <><Save size={12} aria-hidden="true" /> Save</>}
                          </Button>
                          <Button variant="ghost" size="sm" className="h-8" onClick={cancelEdit}>Cancel</Button>
                          <div className="flex-1" />
                          {!w.budget_inherited && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 text-xs text-muted-foreground hover:text-foreground"
                              disabled={saving === w.workflow_id}
                              onClick={async () => { if (!guardDemo('revert workflow budget')) return; await onRevert(w.workflow_id); setEditingId(null); }}
                              title="Delete this workflow's override and fall back to the account default"
                            >
                              Revert to default
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {/* ── Footer helper ── */}
            <div className="px-5 py-3 border-t border-border text-[11px] text-muted-foreground">
              Workflows without a custom budget inherit the account default ({f(accountBudget)}/mo).
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground text-center py-10 px-5">
            No workflows yet. Create a workflow to set a per-workflow cap — until then everything rolls up to the account cap above.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

// ── Per-Task (Per-Run) Budgets ──
//
// A third table below Per-Workflow Budgets. Each row is a workflow's
// default per-run cap — "the most a single execution is allowed to
// spend". Rows with `inherited: true` have no row of their own and fall
// through to whatever the workflow's monthly cap permits; the user can
// promote them to a custom per-run cap here.

function PerRunBudgetsTable({
  rows,
  saving,
  savingError,
  onSave,
  onRevert,
}: {
  rows: PerRunDefaults[];
  saving: string | null;
  savingError: string | null;
  onSave: (workflowId: string, patch: { amount: number; alert_threshold_pct: number; enforcement_action: EnforcementAction }) => Promise<void>;
  onRevert: (workflowId: string) => Promise<void>;
}) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftAmount, setDraftAmount] = useState<number>(0);
  const [draftThreshold, setDraftThreshold] = useState<number>(80);
  const [draftAction, setDraftAction] = useState<EnforcementAction>('alert_only');

  const ranked = useMemo(
    () => [...rows].sort((a, b) => b.max_run_cost - a.max_run_cost),
    [rows],
  );
  const customCount = ranked.filter(r => !r.inherited).length;

  const startEdit = (r: PerRunDefaults) => {
    setEditingId(r.workflow_id);
    setDraftAmount(r.amount || Math.max(r.max_run_cost * 2, 1));
    setDraftThreshold(r.alert_threshold_pct);
    setDraftAction(r.enforcement_action);
  };

  const commitEdit = async (workflowId: string) => {
    if (isNaN(draftAmount) || draftAmount < 0) return;
    if (isNaN(draftThreshold) || draftThreshold < 1 || draftThreshold > 100) return;
    await onSave(workflowId, { amount: draftAmount, alert_threshold_pct: draftThreshold, enforcement_action: draftAction });
    setEditingId(null);
  };

  const GRID = 'grid grid-cols-[minmax(0,1.4fr)_110px_110px_110px_128px_36px] items-center gap-4';

  return (
    <Card>
      <CardContent className="p-0">
        <div className="flex items-center justify-between gap-3 px-5 pt-5 pb-4">
          <div className="flex items-center gap-2 min-w-0">
            <Zap size={14} className="text-muted-foreground shrink-0" aria-hidden="true" />
            <h3 className="text-sm font-semibold">Per-Task Budgets</h3>
            <span className="text-[11px] text-muted-foreground ml-1">single-run caps</span>
          </div>
          {customCount > 0 && (
            <Badge variant="secondary" className="h-5 text-[10px] font-medium">
              {customCount} custom
            </Badge>
          )}
        </div>

        {savingError && (
          <div role="alert" className="mx-5 mb-3 text-xs text-destructive bg-destructive/5 border border-destructive/20 rounded-md px-3 py-2">
            {savingError}
          </div>
        )}

        {ranked.length > 0 ? (
          <div>
            <div className={cn(GRID, 'px-5 pb-2 border-b border-border text-[10px] font-medium uppercase tracking-wide text-muted-foreground')}>
              <div>Workflow</div>
              <div className="text-right">Avg / run</div>
              <div className="text-right">Max / run</div>
              <div className="text-right">Cap / run</div>
              <div>On exceed</div>
              <div />
            </div>

            <div className="divide-y divide-border">
              {ranked.map(r => {
                const isEditing = editingId === r.workflow_id;
                const over = r.amount > 0 && r.max_run_cost > r.amount;
                return (
                  <div key={r.workflow_id} className={cn('group', over && 'bg-red-500/5')}>
                    <div className={cn(GRID, 'px-5 py-3')}>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <p className="text-sm font-medium truncate">{r.workflow_name}</p>
                          {!r.inherited && (
                            <Badge variant="secondary" className="h-4 text-[10px] shrink-0">custom</Badge>
                          )}
                        </div>
                        <p className="text-[11px] text-muted-foreground mt-0.5">
                          {r.run_count} run{r.run_count === 1 ? '' : 's'} this month
                        </p>
                      </div>
                      <div className="text-right font-mono text-sm tabular-nums">{f(r.avg_run_cost)}</div>
                      <div className={cn('text-right font-mono text-sm tabular-nums', over && 'text-red-500')}>{f(r.max_run_cost)}</div>
                      <div className="text-right">
                        <div className="font-mono text-sm tabular-nums">{r.amount > 0 ? f(r.amount) : '—'}</div>
                        {r.inherited && (
                          <div className="text-[10px] text-muted-foreground">inherited</div>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">{ACTION_LABEL[r.enforcement_action]}</div>
                      <div className="flex justify-end">
                        {!isEditing && (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 w-7 p-0 opacity-60 group-hover:opacity-100 transition-opacity"
                            onClick={() => { if (!guardDemo('edit per-task budget')) return; startEdit(r); }}
                            aria-label={`Edit per-run budget for ${r.workflow_name}`}
                          >
                            <Settings size={13} aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </div>

                    {isEditing && (
                      <div className="px-5 py-4 bg-muted/30 border-t border-border">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                          <div>
                            <label className="text-[11px] font-medium text-muted-foreground mb-1 block">Per-run cap</label>
                            <div className="relative">
                              <DollarSign size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
                              <Input
                                type="number"
                                value={draftAmount}
                                onChange={e => setDraftAmount(Number(e.target.value))}
                                min={0}
                                step="0.01"
                                className="h-8 text-sm pl-7 font-mono tabular-nums"
                                aria-label="Per-run budget for this workflow"
                              />
                            </div>
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-muted-foreground mb-1 block">Alert at</label>
                            <div className="relative">
                              <Input
                                type="number"
                                value={draftThreshold}
                                onChange={e => setDraftThreshold(Number(e.target.value))}
                                min={1}
                                max={100}
                                className="h-8 text-sm pr-7 font-mono tabular-nums"
                                aria-label="Alert threshold for this workflow's per-run cap"
                              />
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-muted-foreground pointer-events-none">%</span>
                            </div>
                          </div>
                          <div>
                            <label className="text-[11px] font-medium text-muted-foreground mb-1 block">On exceed</label>
                            <select
                              value={draftAction}
                              onChange={e => setDraftAction(e.target.value as EnforcementAction)}
                              className="h-8 text-sm w-full rounded-md border border-input bg-background px-2 focus:outline-none focus:ring-2 focus:ring-ring"
                              aria-label="Enforcement action for this workflow's per-run cap"
                            >
                              <option value="alert_only">Alert only</option>
                              <option value="pause_new_runs">Pause new runs</option>
                              <option value="require_approval">Pause + require approval</option>
                              <option value="hard_stop">Hard stop</option>
                            </select>
                          </div>
                        </div>
                        <div className="flex items-center gap-2">
                          <Button size="sm" className="h-8" disabled={saving === r.workflow_id} onClick={() => commitEdit(r.workflow_id)}>
                            {saving === r.workflow_id
                              ? <><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Saving</>
                              : <><Save size={12} aria-hidden="true" /> Save</>}
                          </Button>
                          <Button variant="ghost" size="sm" className="h-8" onClick={() => setEditingId(null)}>Cancel</Button>
                          <div className="flex-1" />
                          {!r.inherited && (
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-8 text-xs text-muted-foreground hover:text-foreground"
                              disabled={saving === r.workflow_id}
                              onClick={async () => { if (!guardDemo('revert per-task budget')) return; await onRevert(r.workflow_id); setEditingId(null); }}
                            >
                              Remove per-run cap
                            </Button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="px-5 py-3 border-t border-border text-[11px] text-muted-foreground">
              Workflows without a per-run cap only hit the monthly caps above.
            </div>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground text-center py-10 px-5">
            No workflows yet. Per-task caps appear here once a workflow exists.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

// ── Model Efficiency Comparison ──

function ModelEfficiencyCard({ models, analyticsModels }: {
  models: SpendSummary['per_model'];
  analyticsModels: AnalyticsData['model_comparison'] | null;
}) {
  const enrichedModels = useMemo(() => {
    return (models || []).map(m => {
      const analyticsMatch = analyticsModels?.find(am => am.model === m.model);
      const totalTokens = m.input_tokens + m.output_tokens;
      const costPer1kTokens = totalTokens > 0 ? (m.spend / totalTokens) * 1000 : 0;
      return {
        ...m,
        totalTokens,
        costPer1kTokens,
        avgLatencyMs: analyticsMatch?.avg_latency_ms ?? 0,
        totalRuns: analyticsMatch?.total_runs ?? 0,
        costEfficiency: analyticsMatch?.cost_efficiency ?? (totalTokens > 0 ? totalTokens / m.spend : 0),
      };
    });
  }, [models, analyticsModels]);

  // The most efficient model is the one with the highest tokens per dollar
  const mostEfficient = useMemo(() => {
    if (enrichedModels.length === 0) return null;
    return enrichedModels.reduce((best, cur) =>
      cur.costEfficiency > best.costEfficiency ? cur : best,
    );
  }, [enrichedModels]);

  const maxSpend = Math.max(...enrichedModels.map(m => m.spend), 1);

  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center gap-2 mb-5">
          <Activity size={14} className="text-muted-foreground" aria-hidden="true" />
          <h3 className="text-sm font-semibold">Model Efficiency Comparison</h3>
        </div>

        {enrichedModels.length > 0 ? (
          <div className="space-y-4">
            {enrichedModels.map(m => {
              const isRecommended = mostEfficient && m.model === mostEfficient.model;
              const barPct = (m.spend / maxSpend) * 100;
              return (
                <div
                  key={m.model}
                  className={cn(
                    'p-3 rounded-lg border transition-colors',
                    isRecommended ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-border bg-card',
                  )}
                >
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium">{m.model}</p>
                      {isRecommended && (
                        <Badge variant="success" className="text-[10px] h-5 gap-1">
                          <Award size={10} aria-hidden="true" /> Recommended
                        </Badge>
                      )}
                    </div>
                    <span className="text-sm font-mono font-semibold">{f(m.spend)}</span>
                  </div>

                  <div className="grid grid-cols-4 gap-2 mb-2.5 text-xs">
                    <div>
                      <p className="text-muted-foreground">Cost/1K tokens</p>
                      <p className="font-mono font-medium">${(m.costPer1kTokens ?? 0).toFixed(4)}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Avg latency</p>
                      <p className="font-mono font-medium">{(m.avgLatencyMs ?? 0) > 0 ? `${(m.avgLatencyMs ?? 0).toFixed(0)}ms` : '--'}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Total tokens</p>
                      <p className="font-mono font-medium">{(m.totalTokens ?? 0).toLocaleString()}</p>
                    </div>
                    <div>
                      <p className="text-muted-foreground">Efficiency</p>
                      <p className="font-mono font-medium">{(m.costEfficiency ?? 0).toLocaleString()} tok/$</p>
                    </div>
                  </div>

                  <div className="h-2 bg-muted rounded-full overflow-hidden">
                    <div
                      className={cn(
                        'h-full rounded-full transition-all duration-700',
                        isRecommended
                          ? 'bg-gradient-to-r from-emerald-500 to-emerald-400'
                          : 'bg-gradient-to-r from-violet-500 to-purple-500',
                      )}
                      style={{ width: `${barPct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground text-center py-6">No model usage data yet. Costs by AI model will appear after your first workflow run.</p>
        )}
      </CardContent>
    </Card>
  );
}

// ── Daily Spend Chart with period support ──

function DailySpendChart({
  dailySpend,
  period,
}: {
  dailySpend: SpendSummary['daily_spend'];
  period: PeriodKey;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const sliced = sliceDailyByPeriod(dailySpend, period);

  if (sliced.length === 0) {
    return (
      <Card>
        <CardContent className="p-5">
          <div className="flex items-center gap-2 mb-5">
            <BarChart3 size={14} className="text-muted-foreground" aria-hidden="true" />
            <h3 className="text-sm font-semibold">Daily Spend</h3>
          </div>
          <p className="text-sm text-muted-foreground text-center py-10">No daily spend data for this period</p>
        </CardContent>
      </Card>
    );
  }

  const max = Math.max(...sliced.map(x => x.spend), 0.01);
  const avg = sliced.reduce((s, d) => s + d.spend, 0) / sliced.length;
  const avgPct = (avg / max) * 100;

  // Y-axis labels
  const yLabels = [0, max * 0.25, max * 0.5, max * 0.75, max];

  return (
    <Card>
      <CardContent className="p-5">
        <div className="flex items-center justify-between mb-5">
          <div className="flex items-center gap-2">
            <BarChart3 size={14} className="text-muted-foreground" aria-hidden="true" />
            <h3 className="text-sm font-semibold">Daily Spend</h3>
            <span className="text-xs text-muted-foreground">{periodLabel(period)}</span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-muted-foreground flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-primary/30 inline-block" /> Daily
            </span>
            <span className="text-xs text-muted-foreground flex items-center gap-1.5">
              <span className="w-6 h-[2px] bg-amber-500 inline-block" /> Avg: {f(avg)}/day
            </span>
          </div>
        </div>

        <div className="flex">
          {/* Y-axis */}
          <div className="flex flex-col justify-between h-40 pr-2 py-0 text-right shrink-0" style={{ width: '48px' }}>
            {yLabels.reverse().map((v, i) => (
              <span key={i} className="text-[9px] font-mono text-muted-foreground leading-none">
                {f(v)}
              </span>
            ))}
          </div>

          {/* Chart area */}
          <div className="flex-1 relative">
            {/* Grid lines */}
            <div className="absolute inset-0 flex flex-col justify-between pointer-events-none">
              {[0, 1, 2, 3, 4].map(i => (
                <div key={i} className="border-t border-border/30 w-full" />
              ))}
            </div>

            {/* Average line */}
            <div
              className="absolute left-0 right-0 border-t-2 border-dashed border-amber-500/50 pointer-events-none z-10"
              style={{ top: `${100 - avgPct}%` }}
            />

            {/* Bars */}
            <div className="flex items-end gap-[2px] h-40 relative z-20">
              {sliced.map((d, idx) => {
                const pctH = (d.spend / max) * 100;
                const isHovered = hoveredIdx === idx;
                const isToday = idx === sliced.length - 1;
                const parsed = new Date(d.date);
                const dayOfWeek = Number.isNaN(parsed.getTime()) ? 1 : parsed.getDay();
                const isWeekend = dayOfWeek === 0 || dayOfWeek === 6;
                return (
                  <div
                    key={d.date}
                    className="flex-1 flex flex-col items-center group relative cursor-crosshair"
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                  >
                    {/* Hover tooltip */}
                    {isHovered && (
                      <div className="absolute bottom-full mb-2 z-30 pointer-events-none">
                        <div className="bg-popover text-popover-foreground text-[10px] font-mono px-2.5 py-1.5 rounded-md shadow-lg border border-border whitespace-nowrap">
                          <div className="font-semibold text-xs">{f(d.spend)}</div>
                          <div className="text-muted-foreground">
                            {Number.isNaN(new Date(d.date).getTime()) ? d.date : new Date(d.date).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
                          </div>
                          {avg > 0 && (
                            <div className={cn(
                              'text-[9px] mt-0.5',
                              d.spend > avg ? 'text-red-400' : 'text-emerald-400',
                            )}>
                              {d.spend > avg ? '+' : ''}{avg > 0 ? ((d.spend - avg) / avg * 100).toFixed(0) : '0'}% vs avg
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                    <div className="w-full rounded-t-sm overflow-hidden" style={{ height: '100%' }}>
                      <div
                        className={cn(
                          'w-full rounded-t-sm transition-all duration-300',
                          isHovered
                            ? 'bg-primary'
                            : isToday
                              ? 'bg-primary'
                              : isWeekend
                                ? 'bg-primary/20 group-hover:bg-primary/50'
                                : 'bg-primary/40 group-hover:bg-primary/70',
                        )}
                        style={{ height: `${Math.max(pctH, 2)}%`, marginTop: `${100 - Math.max(pctH, 2)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            {/* X-axis labels */}
            <div className="flex gap-[2px] mt-1.5">
              {sliced.map((d, idx) => {
                const isToday = idx === sliced.length - 1;
                // Only show every Nth label to avoid overcrowding
                const showLabel = sliced.length <= 14 || idx % Math.ceil(sliced.length / 10) === 0 || isToday;
                return (
                  <div key={d.date} className="flex-1 text-center">
                    {showLabel ? (
                      <span className={cn(
                        'text-[9px]',
                        isToday ? 'text-foreground font-medium' : 'text-muted-foreground',
                      )}>
                        {Number.isNaN(new Date(d.date).getTime())
                          ? d.date
                          : sliced.length <= 14
                            ? new Date(d.date).toLocaleDateString(undefined, { weekday: 'short' })
                            : new Date(d.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
                      </span>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  );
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
              <Sparkles size={24} className="text-primary" aria-hidden="true" />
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
              <li className="flex items-center gap-2"><Zap size={14} className="text-primary shrink-0" aria-hidden="true" /> Spend forecasting with projections</li>
              <li className="flex items-center gap-2"><BarChart3 size={14} className="text-primary shrink-0" aria-hidden="true" /> Model cost efficiency comparison</li>
              <li className="flex items-center gap-2"><Target size={14} className="text-primary shrink-0" aria-hidden="true" /> Workflow ROI tracking</li>
              <li className="flex items-center gap-2"><Download size={14} className="text-primary shrink-0" aria-hidden="true" /> CSV/JSON data exports</li>
            </ul>
            <Button className="w-full" onClick={() => { if (!guardDemo('upgrade plan')) return; }}>
              <Lock size={14} aria-hidden="true" /> Upgrade to Unlock
            </Button>
            <p className="text-[10px] text-muted-foreground mt-3">Also included with Governance and Compliance plans</p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

// ── Main Component ──

export default function CostControlPage() {
  usePageTitle('Cost Control');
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
  const [newAccountAction, setNewAccountAction] = useState<EnforcementAction>('alert_only');
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pauseConfirm, setPauseConfirm] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [showAlertDialog, setShowAlertDialog] = useState(false);
  const [alertThresholdInput, setAlertThresholdInput] = useState(80);
  const [alertChannelEmail, setAlertChannelEmail] = useState(true);
  const [alertChannelSlack, setAlertChannelSlack] = useState(false);
  const [alertSaving, setAlertSaving] = useState(false);
  const [period, setPeriod] = useState<PeriodKey>('30d');
  const api = useApi();
  const mountedRef = useRef(true);
  useEffect(() => {
    // Re-arm on every mount. Under React 18 strict-mode dev double-mount,
    // the first cleanup flips this to false and a cleanup-only effect
    // would never reset it — which made every state setter a silent
    // no-op and left the page stuck on the loading skeleton.
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const loadData = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([
      api.budget.spend(),
      api.budget.get(),
      api.budget.analytics().catch(() => { if (mountedRef.current) setHasAddon(false); return null; }),
    ])
      .then(([s, c, a]) => {
        if (!mountedRef.current) return;
        setSpend(s);
        setConfig(c);
        setNewBudget(c.global_monthly_budget);
        setNewThreshold(c.alert_threshold_pct);
        if (s.account_budget?.enforcement_action) {
          setNewAccountAction(s.account_budget.enforcement_action);
        }
        if (a) { setAnalytics(a); setHasAddon(true); }
      })
      .catch((e) => { if (mountedRef.current) setError((e as Error).message || 'Failed to load cost data'); })
      .finally(() => { if (mountedRef.current) setLoading(false); });
  }, [api]);

  useEffect(() => { loadData(); }, [loadData]);

  const saveBudget = async () => {
    if (saving) return;
    if (!guardDemo('update budget settings')) return;
    if (isNaN(newBudget) || newBudget < 0) { setSaveError('Budget must be a valid non-negative number'); return; }
    if (isNaN(newThreshold) || newThreshold < 0 || newThreshold > 100) { setSaveError('Threshold must be between 0 and 100'); return; }
    setSaving(true);
    setSaveError(null);
    try {
      const updated = await api.budget.update({
        global_monthly_budget: newBudget,
        alert_threshold_pct: newThreshold,
        enforcement_action: newAccountAction,
      } as unknown as Parameters<typeof api.budget.update>[0]);
      if (!mountedRef.current) return;
      setConfig(updated);
      setEditBudget(false);
      toast({ title: 'Budget updated', description: `Monthly budget set to $${newBudget.toFixed(2)}`, variant: 'success' });
      const s = await api.budget.spend();
      if (!mountedRef.current) return;
      setSpend(s);
    } catch (e) {
      if (!mountedRef.current) return;
      setSaveError((e as Error).message || 'Failed to save budget');
      toast({ title: 'Failed to save budget', variant: 'destructive' });
    } finally { if (mountedRef.current) setSaving(false); }
  };

  const [exportError, setExportError] = useState<string | null>(null);

  // ── Per-workflow budget editing ──
  const [savingWorkflowId, setSavingWorkflowId] = useState<string | null>(null);
  const [workflowBudgetError, setWorkflowBudgetError] = useState<string | null>(null);

  const saveWorkflowBudget = useCallback(async (
    workflowId: string,
    patch: { amount: number; alert_threshold_pct: number; enforcement_action: EnforcementAction },
  ) => {
    if (!guardDemo('update workflow budget')) return;
    setSavingWorkflowId(workflowId);
    setWorkflowBudgetError(null);
    try {
      // Firestore-backed setter; no-ops the REST path. Guarded above so we
      // don't need a second demo check here.
      const setter = (api.budget as unknown as {
        setWorkflowBudget?: (id: string, p: { amount: number; alert_threshold_pct?: number; enforcement_action?: EnforcementAction }) => Promise<unknown>;
      }).setWorkflowBudget;
      if (!setter) throw new Error('Per-workflow budgets are not available in this environment');
      await setter(workflowId, patch);
      if (!mountedRef.current) return;
      const s = await api.budget.spend();
      if (!mountedRef.current) return;
      setSpend(s);
      toast({ title: 'Workflow budget updated', variant: 'success' });
    } catch (e) {
      if (!mountedRef.current) return;
      setWorkflowBudgetError((e as Error).message || 'Failed to update workflow budget');
      toast({ title: 'Failed to update workflow budget', variant: 'destructive' });
    } finally {
      if (mountedRef.current) setSavingWorkflowId(null);
    }
  }, [api]);

  const revertWorkflowBudget = useCallback(async (workflowId: string) => {
    if (!guardDemo('revert workflow budget')) return;
    setSavingWorkflowId(workflowId);
    setWorkflowBudgetError(null);
    try {
      const remover = (api.budget as unknown as {
        deleteWorkflowBudget?: (id: string) => Promise<void>;
      }).deleteWorkflowBudget;
      if (!remover) throw new Error('Per-workflow budgets are not available in this environment');
      await remover(workflowId);
      if (!mountedRef.current) return;
      const s = await api.budget.spend();
      if (!mountedRef.current) return;
      setSpend(s);
      toast({ title: 'Reverted to account default', variant: 'success' });
    } catch (e) {
      if (!mountedRef.current) return;
      setWorkflowBudgetError((e as Error).message || 'Failed to revert workflow budget');
      toast({ title: 'Failed to revert workflow budget', variant: 'destructive' });
    } finally {
      if (mountedRef.current) setSavingWorkflowId(null);
    }
  }, [api]);

  // ── Per-task (per-run) budget editing ──
  const [savingRunBudgetId, setSavingRunBudgetId] = useState<string | null>(null);
  const [runBudgetError, setRunBudgetError] = useState<string | null>(null);

  const saveRunBudget = useCallback(async (
    workflowId: string,
    patch: { amount: number; alert_threshold_pct: number; enforcement_action: EnforcementAction },
  ) => {
    if (!guardDemo('update per-task budget')) return;
    setSavingRunBudgetId(workflowId);
    setRunBudgetError(null);
    try {
      const setter = (api.budget as unknown as {
        setRunBudget?: (id: string, p: { amount: number; alert_threshold_pct?: number; enforcement_action?: EnforcementAction }) => Promise<unknown>;
      }).setRunBudget;
      if (!setter) throw new Error('Per-task budgets are not available in this environment');
      await setter(workflowId, patch);
      if (!mountedRef.current) return;
      const s = await api.budget.spend();
      if (!mountedRef.current) return;
      setSpend(s);
      toast({ title: 'Per-task budget updated', variant: 'success' });
    } catch (e) {
      if (!mountedRef.current) return;
      setRunBudgetError((e as Error).message || 'Failed to update per-task budget');
      toast({ title: 'Failed to update per-task budget', variant: 'destructive' });
    } finally {
      if (mountedRef.current) setSavingRunBudgetId(null);
    }
  }, [api]);

  const revertRunBudget = useCallback(async (workflowId: string) => {
    if (!guardDemo('remove per-task budget')) return;
    setSavingRunBudgetId(workflowId);
    setRunBudgetError(null);
    try {
      const remover = (api.budget as unknown as {
        deleteRunBudget?: (id: string) => Promise<void>;
      }).deleteRunBudget;
      if (!remover) throw new Error('Per-task budgets are not available in this environment');
      await remover(workflowId);
      if (!mountedRef.current) return;
      const s = await api.budget.spend();
      if (!mountedRef.current) return;
      setSpend(s);
      toast({ title: 'Per-task cap removed', variant: 'success' });
    } catch (e) {
      if (!mountedRef.current) return;
      setRunBudgetError((e as Error).message || 'Failed to remove per-task budget');
      toast({ title: 'Failed to remove per-task budget', variant: 'destructive' });
    } finally {
      if (mountedRef.current) setSavingRunBudgetId(null);
    }
  }, [api]);

  const handleExport = async () => {
    if (exporting) return;
    if (!guardDemo('export cost data')) return;
    setExporting(true);
    setExportError(null);
    try {
      const days = period === '7d' ? 7 : period === '30d' ? 30 : period === '90d' ? 90 : 30;
      const csvData = await api.budget.exportCsv(days);
      const blob = new Blob([csvData], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `stryda-costs-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast({ title: 'Cost data exported', variant: 'success' });
    } catch (e) {
      if (!mountedRef.current) return;
      const msg = (e as Error).message || 'Failed to export cost data';
      setExportError(msg);
      if (import.meta.env.DEV) console.error('Cost export failed:', e);
    } finally { if (mountedRef.current) setExporting(false); }
  };

  if (loading) return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-[1400px] mx-auto animate-fade-in">
      {/* Header skeleton */}
      <div className="flex items-center justify-between mb-8">
        <div className="space-y-2">
          <div className="h-8 w-48 bg-muted animate-pulse rounded" />
          <div className="h-4 w-72 bg-muted animate-pulse rounded" />
        </div>
        <div className="flex gap-2">
          <div className="h-8 w-32 bg-muted animate-pulse rounded-lg" />
          <div className="h-8 w-24 bg-muted animate-pulse rounded-lg" />
        </div>
      </div>
      {/* Stat cards skeleton */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
        {Array.from({ length: 4 }).map((_, i) => (
          <Card key={i} className="rounded-xl border p-5 space-y-3">
            <div className="h-3 w-20 bg-muted animate-pulse rounded" />
            <div className="h-7 w-24 bg-muted animate-pulse rounded" />
            <div className="h-1.5 w-full bg-muted animate-pulse rounded-full" />
          </Card>
        ))}
      </div>
      {/* Chart + table skeleton */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="rounded-xl border p-5 space-y-3">
          <div className="h-4 w-32 bg-muted animate-pulse rounded" />
          <div className="h-40 w-full bg-muted animate-pulse rounded" />
        </Card>
        <Card className="rounded-xl border p-5 space-y-3">
          <div className="h-4 w-40 bg-muted animate-pulse rounded" />
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3 py-2">
              <div className="h-3 w-1/3 bg-muted animate-pulse rounded" />
              <div className="h-3 w-16 bg-muted animate-pulse rounded ml-auto" />
            </div>
          ))}
        </Card>
      </div>
    </div>
  );

  if (error) {
    return (
      <div className="flex items-center justify-center py-32">
        <div className="text-center max-w-sm">
          <DollarSign size={24} className="text-destructive mx-auto mb-4" aria-hidden="true" />
          <h3 className="text-lg font-semibold mb-2">Failed to load</h3>
          <p className="text-sm text-muted-foreground mb-6" role="alert">{error}</p>
          <Button onClick={loadData}>Try again</Button>
        </div>
      </div>
    );
  }

  if (!spend || !config) return null;

  // Safely access array fields — API may return null
  const perWorkflow = Array.isArray(spend.per_workflow) ? spend.per_workflow : [];
  const perModel = Array.isArray(spend.per_model) ? spend.per_model : [];
  // Whether the user has any activity yet — used for contextual copy, not
  // to hide the three-level budget UI (they need to set caps before runs).
  const hasAnyActivity = spend.total_month_spend > 0 || perWorkflow.length > 0;

  // Compute cost trend from daily spend
  const dailySpend = Array.isArray(spend.daily_spend) ? spend.daily_spend : [];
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

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      {/* ── Header with enforcement badge & period selector ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-8">
        <div className="flex items-start gap-4">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <h1 className="text-3xl font-semibold tracking-tight">Cost Control</h1>
              <BudgetEnforcementBadge
                config={config}
                workflowCount={perWorkflow.length}
                customizedCount={perWorkflow.filter(w => !w.budget_inherited).length}
              />
            </div>
            <p className="text-muted-foreground">Monitor spend, set budgets, control agent costs</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          {/* Period selector */}
          <Tabs value={period} onValueChange={(v) => setPeriod(v as PeriodKey)}>
            <TabsList className="h-8">
              <TabsTrigger value="7d" className="text-xs h-6 px-2.5">7d</TabsTrigger>
              <TabsTrigger value="30d" className="text-xs h-6 px-2.5">30d</TabsTrigger>
              <TabsTrigger value="90d" className="text-xs h-6 px-2.5">90d</TabsTrigger>
              <TabsTrigger value="mtd" className="text-xs h-6 px-2.5">MTD</TabsTrigger>
            </TabsList>
          </Tabs>
          <Button variant="outline" size="sm" onClick={() => setEditBudget(!editBudget)} aria-expanded={editBudget} aria-label="Toggle budget settings" className="transition-colors">
            <Settings size={13} aria-hidden="true" /> Settings
          </Button>
        </div>
      </div>

      {/* Scope-aware alert strip: surfaces which levels are over threshold, plus
          the real action that will be applied (not a hardcoded "pause for approval"). */}
      {(() => {
        const accountAlert = spend.alert_triggered;
        const workflowAlerts = perWorkflow.filter(w => w.alert_triggered).length;
        const perRunRows = Array.isArray(spend.per_run) ? spend.per_run : [];
        const taskAlerts = perRunRows.filter(r => r.amount > 0 && r.max_run_cost >= r.amount).length;
        if (!accountAlert && !workflowAlerts && !taskAlerts) return null;
        const parts: string[] = [];
        if (accountAlert) parts.push(`account ${(spend.utilization_pct ?? 0).toFixed(0)}% used`);
        if (workflowAlerts) parts.push(`${workflowAlerts} workflow${workflowAlerts === 1 ? '' : 's'} over threshold`);
        if (taskAlerts) parts.push(`${taskAlerts} task cap${taskAlerts === 1 ? '' : 's'} hit`);
        const action = spend.account_budget?.enforcement_action ?? 'alert_only';
        return (
          <div role="alert" className="bg-destructive/5 border border-destructive/20 rounded-lg p-4 mb-8 text-sm text-destructive flex items-center gap-3">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>Budget alert: {parts.join(' · ')}.</span>
            <span className="ml-auto text-xs opacity-70">On exceed: {ACTION_LABEL[action]} (strictest across scopes wins)</span>
          </div>
        );
      })()}

      {/* Budget settings panel */}
      {editBudget && (
        <Card className="mb-8">
          <CardContent className="p-6">
            <div className="flex items-center gap-2 mb-5">
              <Settings size={16} className="text-muted-foreground" aria-hidden="true" />
              <h3 className="text-sm font-semibold">Budget Settings</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 mb-5">
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Monthly budget</label>
                <div className="relative">
                  <DollarSign size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input type="number" value={newBudget} onChange={e => setNewBudget(Number(e.target.value))} aria-label="Monthly budget amount in dollars" className="pl-8" />
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">Account-wide safety cap</p>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Alert threshold</label>
                <div className="relative">
                  <Bell size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                  <Input type="number" value={newThreshold} onChange={e => setNewThreshold(Number(e.target.value))} min={0} max={100} aria-label="Alert threshold percentage" className="pl-8" />
                </div>
                <p className="text-[10px] text-muted-foreground mt-1">Get notified at this % of your budget</p>
              </div>
              <div>
                <label className="text-xs font-medium text-muted-foreground mb-1.5 block">On exceed</label>
                <select
                  value={newAccountAction}
                  onChange={e => setNewAccountAction(e.target.value as EnforcementAction)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                  aria-label="Account-level enforcement action"
                >
                  <option value="alert_only">Alert only</option>
                  <option value="pause_new_runs">Pause new runs</option>
                  <option value="require_approval">Pause + require approval</option>
                  <option value="hard_stop">Hard stop</option>
                </select>
                <p className="text-[10px] text-muted-foreground mt-1">Strictest across scopes wins</p>
              </div>
            </div>
            {saveError && <p className="text-xs text-destructive mb-3">{saveError}</p>}
            <div className="flex gap-2">
              <Button onClick={saveBudget} disabled={saving} size="sm" className="transition-colors">
                {saving ? <><Loader2 size={12} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Save size={12} aria-hidden="true" /> Save changes</>}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => setEditBudget(false)} className="transition-colors">Cancel</Button>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Quick Actions Bar ── */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-8">
        <Button
          variant="outline"
          className="justify-start gap-2 h-auto py-3 transition-colors"
          onClick={() => { setEditBudget(true); }}
        >
          <Settings size={14} className="text-primary" aria-hidden="true" />
          <div className="text-left">
            <p className="text-sm font-medium">Adjust Budget</p>
            <p className="text-[10px] text-muted-foreground">Change limits & thresholds</p>
          </div>
        </Button>
        <Button
          variant="outline"
          className="justify-start gap-2 h-auto py-3 transition-colors"
          onClick={handleExport}
          disabled={exporting}
        >
          <FileText size={14} className="text-blue-500" aria-hidden="true" />
          <div className="text-left">
            <p className="text-sm font-medium">Export Report</p>
            <p className="text-[10px] text-muted-foreground">
              {exporting ? 'Downloading...' : `CSV (${period})`}
            </p>
          </div>
        </Button>
        <Button
          variant="outline"
          className="justify-start gap-2 h-auto py-3 transition-colors"
          onClick={() => { if (!guardDemo('configure alerts')) return; setShowAlertDialog(true); }}
        >
          <Bell size={14} className="text-amber-500" aria-hidden="true" />
          <div className="text-left">
            <p className="text-sm font-medium">Set Alert</p>
            <p className="text-[10px] text-muted-foreground">Email & Slack notifications</p>
          </div>
        </Button>
        <Button
          variant="outline"
          className={cn('justify-start gap-2 h-auto py-3 transition-colors', pauseConfirm && 'border-red-500/50')}
          disabled={pausing}
          onClick={async () => {
            if (!pauseConfirm) { setPauseConfirm(true); setTimeout(() => setPauseConfirm(false), 5000); return; }
            if (!guardDemo('pause workflows')) return;
            setPausing(true);
            try {
              await apiFetch('/api/budget/pause', { method: 'POST' });
              setPauseConfirm(false);
            } catch { /* ignore — demo will show guard */ }
            finally { setPausing(false); }
          }}
        >
          {pausing ? <Loader2 size={14} className="text-red-500 animate-spin" aria-hidden="true" /> : <Pause size={14} className="text-red-500" aria-hidden="true" />}
          <div className="text-left">
            <p className="text-sm font-medium">{pausing ? 'Pausing...' : pauseConfirm ? 'Confirm Pause?' : 'Pause All'}</p>
            <p className="text-[10px] text-muted-foreground">{pauseConfirm ? 'Click again to confirm' : 'Temporarily stop all spending'}</p>
          </div>
        </Button>
      </div>

      {/* Export error */}
      {exportError && (
        <div role="alert" className="bg-destructive/5 border border-destructive/20 rounded-lg p-3 mb-4 text-sm flex items-center gap-2">
          <AlertTriangle size={14} className="text-destructive shrink-0" aria-hidden="true" />
          <span className="text-destructive flex-1">{exportError}</span>
          <button onClick={() => setExportError(null)} className="text-muted-foreground hover:text-foreground" aria-label="Dismiss export error">
            <span className="sr-only">Dismiss</span>×
          </button>
        </div>
      )}

      {/* First-run context: explain the three-level model before users have any runs yet. */}
      {!hasAnyActivity && (
        <Card className="mb-8 border-primary/20 bg-primary/5">
          <CardContent className="p-5">
            <div className="flex items-start gap-3">
              <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                <DollarSign size={16} className="text-primary" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-semibold mb-1">Three levels of cost control</h3>
                <p className="text-xs text-muted-foreground mb-2">
                  Every cost event is checked against all three. The strictest limit wins.
                </p>
                <ul className="text-xs text-muted-foreground space-y-1 list-disc pl-4">
                  <li><span className="text-foreground font-medium">Account (aggregate)</span> — safety-net cap across everything. Always enforced.</li>
                  <li><span className="text-foreground font-medium">Per workflow</span> — optional monthly cap for a single workflow. Falls back to account default.</li>
                  <li><span className="text-foreground font-medium">Per task</span> — optional cap on what any one run of a workflow can cost.</li>
                </ul>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Level 1: Account (aggregate) ── */}
      <LevelHeader
        level={1}
        title="Account — aggregate"
        subtitle="Safety-net cap across all workflows. Always enforced."
      />

      {/* ── Top stats row ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center">
                <Wallet size={18} className="text-primary" aria-hidden="true" />
              </div>
              <div>
                <p className="text-2xl font-semibold tracking-tight">{f(spend.total_month_spend)}</p>
                <div className="flex items-center gap-1.5">
                  <p className="text-xs text-muted-foreground">Spent this month</p>
                  {analytics && (
                    <span className={cn('text-[10px] font-medium flex items-center gap-0.5',
                      analytics.trends.direction === 'up' ? 'text-red-500' : analytics.trends.direction === 'down' ? 'text-emerald-500' : 'text-muted-foreground',
                    )}>
                      {analytics.trends.direction === 'up' ? <ArrowUpRight size={10} aria-hidden="true" /> : analytics.trends.direction === 'down' ? <ArrowDownRight size={10} aria-hidden="true" /> : null}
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
                <Target size={18} className="text-emerald-500" aria-hidden="true" />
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
                {trendUp ? <TrendingUp size={18} className="text-red-500" aria-hidden="true" /> : <TrendingDown size={18} className="text-emerald-500" aria-hidden="true" />}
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
                <Activity size={18} className={projectedMonthly > spend.budget_limit ? 'text-red-500' : 'text-blue-500'} aria-hidden="true" />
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
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold">Budget Utilization</h3>
              <Badge
                variant={spend.utilization_pct > 80 ? 'destructive' : spend.utilization_pct > 60 ? 'warning' : 'success'}
                className="text-[10px] h-5"
              >
                {spend.utilization_pct > 90 ? 'Critical' : spend.utilization_pct > 60 ? 'Caution' : 'Healthy'}
              </Badge>
            </div>
            <span className="text-sm font-mono text-muted-foreground">{f(spend.total_month_spend)} / {f(spend.budget_limit)}</span>
          </div>
          <div className="flex items-center gap-8">
            {/* Semi-circular gauge */}
            <div className="relative w-40 h-24 shrink-0">
              <svg className="w-full h-full" viewBox="0 0 160 90" overflow="visible" role="img" aria-label={`Budget utilization gauge at ${(spend.utilization_pct ?? 0).toFixed(0)} percent`}>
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
                  <span className={cn('text-3xl font-bold', gaugeTextColor(spend.utilization_pct ?? 0))}>
                    {(spend.utilization_pct ?? 0).toFixed(0)}%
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
              {spend.reservations && (spend.reservations.held_usd > 0 || spend.reservations.settled_usd > 0) && (
                <>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Settled (reservations)</span>
                    <span className="font-medium">{f(spend.reservations.settled_usd)}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground" title="Estimated cost for in-flight requests; rolls into Settled once complete.">
                      Held (in-flight)
                    </span>
                    <span className="font-medium text-amber-500">{f(spend.reservations.held_usd)}</span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Remaining</span>
                <span className="font-medium text-emerald-500">{f(spend.budget_remaining)}</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Alert threshold</span>
                <span className="font-medium">{config.alert_threshold_pct}%</span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">On exceed (account)</span>
                <span className="font-medium flex items-center gap-1 text-xs">
                  <Pause size={10} aria-hidden="true" />
                  {ACTION_LABEL[spend.account_budget?.enforcement_action ?? 'alert_only']}
                </span>
              </div>
              {analytics && (
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">Forecast confidence</span>
                  <span className="font-medium">{((analytics.forecast?.confidence ?? 0.7) * 100).toFixed(0)}%</span>
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* ── Forecasting Card ── */}
      <div className="mb-8">
        <ForecastingCard
          projectedMonthly={analytics ? analytics.forecast.projected_month_end : projectedMonthly}
          budgetLimit={spend.budget_limit}
          daysRemaining={daysRemaining}
          confidence={analytics ? analytics.forecast.confidence : 0.7}
        />
      </div>

      <Separator className="mb-8" />

      {/* ── Daily Spend Chart ── */}
      <div className="mb-8">
        <DailySpendChart dailySpend={dailySpend} period={period} />
      </div>

      <Separator className="mb-8" />

      {/* ── Level 2: Per workflow ── */}
      <LevelHeader
        level={2}
        title="Per workflow"
        subtitle="Monthly cap per workflow. Overrides the account default; account cap still applies."
      />

      {/* ── Per-Workflow Budgets (monthly, per workflow) ── */}
      <div className="mb-8">
        <WorkflowBudgetsTable
          workflows={perWorkflow}
          accountBudget={config.global_monthly_budget}
          saving={savingWorkflowId}
          savingError={workflowBudgetError}
          onSave={saveWorkflowBudget}
          onRevert={revertWorkflowBudget}
        />
      </div>

      {/* ── Level 3: Per task (per-run) ── */}
      <LevelHeader
        level={3}
        title="Per task"
        subtitle="Cap on what any single run of a workflow can cost. Applies in-flight."
      />

      {/* ── Per-Task (per-run) Budgets ── */}
      <div className="mb-8">
        <PerRunBudgetsTable
          rows={Array.isArray(spend.per_run) ? spend.per_run : []}
          saving={savingRunBudgetId}
          savingError={runBudgetError}
          onSave={saveRunBudget}
          onRevert={revertRunBudget}
        />
      </div>

      {/* ── Budget Alerts ── */}
      <div className="mb-8">
        <BudgetAlertsSection config={config} spend={spend} onAddAlert={() => setShowAlertDialog(true)} />
      </div>

      <Separator className="mb-8" />

      {/* ── Model Efficiency Comparison ── */}
      <div className="mb-8">
        <ModelEfficiencyCard
          models={perModel}
          analyticsModels={analytics?.model_comparison ?? null}
        />
      </div>

      <Separator className="mb-8" />

      {/* ── Spend by workflow + model side by side (original sections) ── */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-8">
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-2 mb-5">
              <BarChart3 size={14} className="text-muted-foreground" aria-hidden="true" />
              <h3 className="text-sm font-semibold">By Workflow</h3>
            </div>
            {perWorkflow.map(w => {
              const maxWorkflowSpend = Math.max(...perWorkflow.map(wf => wf.spend), 1);
              return (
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
              );
            })}
            {perWorkflow.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">No workflow cost data yet. Run a workflow to see spending here.</p>
            )}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <div className="flex items-center gap-2 mb-5">
              <Activity size={14} className="text-muted-foreground" aria-hidden="true" />
              <h3 className="text-sm font-semibold">By Model</h3>
            </div>
            {perModel.map(m => {
              const maxModelSpend = Math.max(...perModel.map(md => md.spend), 1);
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
            {perModel.length === 0 && (
              <p className="text-sm text-muted-foreground text-center py-4">No model usage data yet. Model costs appear after running workflows.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Separator className="mb-8" />

      {/* ── ADVANCED ANALYTICS SECTION ── */}
      {!hasAddon ? (
        <AnalyticsUpsell />
      ) : analytics ? (
        <AdvancedAnalyticsSection analytics={analytics} totalSpend={spend.total_month_spend} />
      ) : null}

      {/* ── Alert Configuration Dialog ── */}
      {showAlertDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" role="dialog" aria-modal="true" aria-labelledby="alert-dialog-title" onClick={() => setShowAlertDialog(false)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4 p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-4">
              <Bell size={16} className="text-amber-500" aria-hidden="true" />
              <h2 id="alert-dialog-title" className="text-sm font-semibold">Configure Budget Alert</h2>
            </div>
            <div className="space-y-4">
              <div>
                <label className="text-xs text-muted-foreground block mb-1.5">Alert when spending reaches</label>
                <div className="flex items-center gap-2">
                  <Input
                    type="number"
                    min={10}
                    max={100}
                    value={alertThresholdInput}
                    onChange={e => setAlertThresholdInput(Number(e.target.value))}
                    className="w-24"
                    aria-label="Alert threshold percentage"
                  />
                  <span className="text-sm text-muted-foreground">% of monthly budget</span>
                </div>
              </div>
              <div>
                <label className="text-xs text-muted-foreground block mb-1.5">Notification channels</label>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={alertChannelEmail} onChange={e => setAlertChannelEmail(e.target.checked)} className="w-4 h-4 rounded border-border accent-primary" />
                    <span className="text-sm">Email notification</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={alertChannelSlack} onChange={e => setAlertChannelSlack(e.target.checked)} className="w-4 h-4 rounded border-border accent-primary" />
                    <span className="text-sm">Slack notification</span>
                  </label>
                </div>
              </div>
            </div>
            <div className="flex gap-2 mt-5">
              <Button
                className="flex-1"
                disabled={alertSaving || alertThresholdInput < 10 || alertThresholdInput > 100}
                onClick={async () => {
                  if (!guardDemo('configure alerts')) return;
                  setAlertSaving(true);
                  try {
                    await api.budget.update({ alert_threshold_pct: alertThresholdInput, global_monthly_budget: config?.global_monthly_budget ?? 100 });
                    setShowAlertDialog(false);
                    loadData();
                  } catch { /* handled by demo guard */ }
                  finally { setAlertSaving(false); }
                }}
              >
                {alertSaving ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Save size={14} aria-hidden="true" /> Save Alert</>}
              </Button>
              <Button variant="outline" onClick={() => setShowAlertDialog(false)} className="flex-1">Cancel</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ══════════════════════════════════════════════════════════════
// ── Advanced Analytics Sub-section ──
// ══════════════════════════════════════════════════════════════

function AdvancedAnalyticsSection({ analytics }: { analytics: AnalyticsData; totalSpend: number }) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-6">
        <Sparkles size={16} className="text-primary" aria-hidden="true" />
        <h2 className="text-lg font-semibold">Advanced Analytics</h2>
        <span className="text-[10px] bg-primary/10 text-primary px-2 py-0.5 rounded-full font-medium">PRO</span>
      </div>

      {/* ── Top Cost Drivers ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
        {(analytics.top_cost_drivers ?? []).map((driver, i) => (
          <Card key={`${driver.type}-${driver.name}`}>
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
              <p className="text-lg font-semibold">${(driver.spend ?? 0).toFixed(2)}</p>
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
            <BarChart3 size={14} className="text-muted-foreground" aria-hidden="true" />
            <h3 className="text-sm font-semibold">Model Cost Comparison</h3>
          </div>
          {(analytics.model_comparison ?? []).length > 0 ? (
            <div className="space-y-4">
              {(analytics.model_comparison ?? []).map((m) => {
                const maxSpend = Math.max(...(analytics.model_comparison ?? []).map(x => x.total_spend), 1);
                const barPct = (m.total_spend / maxSpend) * 100;
                return (
                  <div key={m.model}>
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="flex items-center gap-2">
                        <p className="text-sm font-medium">{m.model}</p>
                        <span className="text-[10px] text-muted-foreground">{m.total_runs} runs</span>
                      </div>
                      <div className="flex items-center gap-4">
                        <span className="text-[10px] text-muted-foreground">${(m.avg_cost_per_run ?? 0).toFixed(4)}/run</span>
                        <span className="text-[10px] text-muted-foreground">{(m.cost_efficiency ?? 0).toLocaleString()} tok/$</span>
                        <span className="text-sm font-mono font-medium">${(m.total_spend ?? 0).toFixed(2)}</span>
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
            <p className="text-sm text-muted-foreground text-center py-6">No model comparison data yet. Use multiple AI models across workflows to compare cost and quality here.</p>
          )}
        </CardContent>
      </Card>

      {/* ── Workflow ROI Table ── */}
      <WorkflowRoiTable data={analytics.workflow_roi} />
    </div>
  );
}

// ── Workflow ROI Table (sortable) ──

function SortIconIndicator({ active, dir }: { active: boolean; dir: SortDir }) {
  return (
    <span className="inline-flex ml-1 opacity-50">
      {active ? (dir === 'desc' ? <ChevronDown size={12} aria-hidden="true" /> : <ChevronUp size={12} aria-hidden="true" />) : <ChevronDown size={10} aria-hidden="true" />}
    </span>
  );
}

function WorkflowRoiTable({ data }: { data: AnalyticsData['workflow_roi'] }) {
  const { sorted, sortKey, sortDir, toggle } = useSortable(data, 'total_spend');

  return (
    <Card className="mb-8">
      <CardContent className="p-5">
        <div className="flex items-center gap-2 mb-5">
          <Target size={14} className="text-muted-foreground" aria-hidden="true" />
          <h3 className="text-sm font-semibold">Workflow ROI</h3>
        </div>
        {data.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm" role="table">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className="pb-2 pr-4 font-medium text-muted-foreground cursor-pointer select-none" onClick={() => toggle('workflow_name')} aria-sort={sortKey === 'workflow_name' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'} aria-label="Sort by workflow name">
                    Workflow<SortIconIndicator active={sortKey === 'workflow_name'} dir={sortDir} />
                  </th>
                  <th className="pb-2 pr-4 font-medium text-muted-foreground text-right cursor-pointer select-none" onClick={() => toggle('total_runs')} aria-sort={sortKey === 'total_runs' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'} aria-label="Sort by total runs">
                    Runs<SortIconIndicator active={sortKey === 'total_runs'} dir={sortDir} />
                  </th>
                  <th className="pb-2 pr-4 font-medium text-muted-foreground text-right cursor-pointer select-none" onClick={() => toggle('total_spend')} aria-sort={sortKey === 'total_spend' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'} aria-label="Sort by total cost">
                    Total Cost<SortIconIndicator active={sortKey === 'total_spend'} dir={sortDir} />
                  </th>
                  <th className="pb-2 pr-4 font-medium text-muted-foreground text-right cursor-pointer select-none" onClick={() => toggle('avg_cost_per_run')} aria-sort={sortKey === 'avg_cost_per_run' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'} aria-label="Sort by average cost per run">
                    Avg/Run<SortIconIndicator active={sortKey === 'avg_cost_per_run'} dir={sortDir} />
                  </th>
                  <th className="pb-2 pr-4 font-medium text-muted-foreground text-right cursor-pointer select-none" onClick={() => toggle('success_rate')} aria-sort={sortKey === 'success_rate' ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'} aria-label="Sort by success rate">
                    Success<SortIconIndicator active={sortKey === 'success_rate'} dir={sortDir} />
                  </th>
                  <th className="pb-2 font-medium text-muted-foreground text-center">Trend</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((w) => {
                  const avgCost = data.length > 0 ? data.reduce((s, x) => s + x.avg_cost_per_run, 0) / data.length : 0;
                  const isExpensive = w.avg_cost_per_run > avgCost * 1.5;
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
                      <td className="py-2.5 pr-4 text-right font-mono">${(w.total_spend ?? 0).toFixed(2)}</td>
                      <td className="py-2.5 pr-4 text-right font-mono">${(w.avg_cost_per_run ?? 0).toFixed(4)}</td>
                      <td className="py-2.5 pr-4 text-right">
                        <span className={cn(
                          'font-medium',
                          (w.success_rate ?? 0) >= 0.9 ? 'text-emerald-500' : (w.success_rate ?? 0) >= 0.7 ? 'text-amber-500' : 'text-red-500',
                        )}>
                          {((w.success_rate ?? 0) * 100).toFixed(0)}%
                        </span>
                      </td>
                      <td className="py-2.5 text-center">
                        {w.cost_trend === 'up' ? (
                          <ArrowUpRight size={14} className="text-red-500 inline" aria-hidden="true" />
                        ) : w.cost_trend === 'down' ? (
                          <ArrowDownRight size={14} className="text-emerald-500 inline" aria-hidden="true" />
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
          <p className="text-sm text-muted-foreground text-center py-6">No workflow ROI data yet. As workflows accumulate runs and costs, return-on-investment metrics will appear here.</p>
        )}
      </CardContent>
    </Card>
  );
}
