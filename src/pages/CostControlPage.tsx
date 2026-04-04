import { useEffect, useState } from 'react';
import { DollarSign, Settings, Loader2, Save } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { useApi } from '../api/useApi';
import type { SpendSummary, BudgetConfigOut } from '../api/client';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardContent } from '../components/ui/card';
import { Separator } from '../components/ui/separator';
import { cn } from '../lib/utils';

export default function CostControlPage() {
  const [spend, setSpend] = useState<SpendSummary | null>(null);
  const [config, setConfig] = useState<BudgetConfigOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [editBudget, setEditBudget] = useState(false);
  const [saving, setSaving] = useState(false);
  const [newBudget, setNewBudget] = useState(100);
  const [newThreshold, setNewThreshold] = useState(80);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const api = useApi();

  const loadData = () => {
    setLoading(true);
    setError(null);
    Promise.all([api.budget.spend(), api.budget.get()])
      .then(([s, c]) => { setSpend(s); setConfig(c); setNewBudget(c.global_monthly_budget); setNewThreshold(c.alert_threshold_pct); })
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

  const f = (n: number) => `$${n.toFixed(2)}`;
  const isNewUser = spend.total_month_spend === 0 && spend.per_workflow.length === 0;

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

          {/* Budget settings inline for new users */}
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
    <div className="p-8 lg:p-12 max-w-5xl mx-auto animate-fade-in">
      <div className="flex items-center justify-between mb-10">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Cost Control</h1>
          <p className="text-muted-foreground mt-1">Monitor spend, set budgets, control agent costs</p>
        </div>
        <Button variant="outline" onClick={() => setEditBudget(!editBudget)}>
          <Settings size={14} /> Budget settings
        </Button>
      </div>

      {/* Budget alert */}
      {spend.alert_triggered && (
        <div className="bg-destructive/5 border border-destructive/20 rounded-lg p-4 mb-8 text-sm text-destructive">
          Budget alert: you have used {spend.utilization_pct.toFixed(0)}% of your monthly budget.
        </div>
      )}

      {/* Budget settings */}
      {editBudget && (
        <Card className="mb-8">
          <CardContent className="p-5">
            <h3 className="text-sm font-semibold mb-4">Budget settings</h3>
            <div className="grid grid-cols-2 gap-4 mb-4">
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
            <Button onClick={saveBudget} disabled={saving} size="sm">
              {saving ? <><Loader2 size={12} className="animate-spin" /> Saving...</> : <><Save size={12} /> Save</>}
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Top numbers */}
      <div className="grid grid-cols-3 gap-8 mb-10">
        <div>
          <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium mb-1">This month</p>
          <p className="text-3xl font-semibold tracking-tight">{f(spend.total_month_spend)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium mb-1">Budget</p>
          <p className="text-3xl font-semibold tracking-tight">{f(spend.budget_limit)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium mb-1">Remaining</p>
          <p className="text-3xl font-semibold tracking-tight">{f(spend.budget_remaining)}</p>
        </div>
      </div>

      {/* Budget bar */}
      <div className="mb-10">
        <div className="flex justify-between mb-2 text-xs text-muted-foreground">
          <span>{spend.utilization_pct.toFixed(0)}% used</span>
          <span>{f(spend.budget_remaining)} left</span>
        </div>
        <div className="h-1.5 bg-secondary rounded-full overflow-hidden">
          <div className={cn('h-full rounded-full transition-all duration-700', spend.utilization_pct > 80 ? 'bg-destructive' : 'bg-foreground')}
            style={{ width: `${Math.min(spend.utilization_pct, 100)}%` }} />
        </div>
      </div>

      <Separator className="mb-10" />

      {/* Spend by workflow + model side by side */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-12 mb-10">
        <div>
          <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-widest mb-4">By workflow</h3>
          {spend.per_workflow.map(w => (
            <div key={w.workflow_id} className="flex items-center justify-between py-3 border-b border-border last:border-0">
              <div>
                <p className="text-sm font-medium">{w.workflow_name}</p>
                <p className="text-xs text-muted-foreground">{w.run_count} runs</p>
              </div>
              <span className="text-sm font-mono">{f(w.spend)}</span>
            </div>
          ))}
        </div>
        <div>
          <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-widest mb-4">By model</h3>
          {spend.per_model.map(m => (
            <div key={m.model} className="flex items-center justify-between py-3 border-b border-border last:border-0">
              <div>
                <p className="text-sm font-medium">{m.model}</p>
                <p className="text-xs text-muted-foreground">{(m.input_tokens + m.output_tokens).toLocaleString()} tokens</p>
              </div>
              <span className="text-sm font-mono">{f(m.spend)}</span>
            </div>
          ))}
        </div>
      </div>

      <Separator className="mb-10" />

      {/* Daily spend */}
      <div>
        <h3 className="text-sm font-medium text-muted-foreground uppercase tracking-widest mb-4">Daily spend</h3>
        <div className="flex items-end gap-1 h-32">
          {spend.daily_spend.map(d => {
            const max = Math.max(...spend.daily_spend.map(x => x.spend), 1);
            const pct = (d.spend / max) * 100;
            return (
              <div key={d.date} className="flex-1 flex flex-col items-center gap-1">
                <span className="text-[10px] text-muted-foreground font-mono">{f(d.spend)}</span>
                <div className="w-full bg-foreground/10 rounded-sm overflow-hidden" style={{ height: '80px' }}>
                  <div className="w-full bg-foreground rounded-sm transition-all duration-500" style={{ height: `${pct}%`, marginTop: `${100 - pct}%` }} />
                </div>
                <span className="text-[10px] text-muted-foreground">{new Date(d.date).toLocaleDateString(undefined, { weekday: 'short' })}</span>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
