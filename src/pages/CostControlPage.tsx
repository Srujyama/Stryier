import { useEffect, useState } from 'react';
import { DollarSign, AlertTriangle, TrendingUp, Settings, BarChart3 } from 'lucide-react';
import { useApi } from '../api/useApi';
import type { SpendSummary, BudgetConfigOut } from '../api/client';
import clsx from 'clsx';

export default function CostControlPage() {
  const [spend, setSpend] = useState<SpendSummary | null>(null);
  const [config, setConfig] = useState<BudgetConfigOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [editBudget, setEditBudget] = useState(false);
  const [newBudget, setNewBudget] = useState(100);
  const [newThreshold, setNewThreshold] = useState(80);

  const api = useApi();

  useEffect(() => {
    Promise.all([api.budget.spend(), api.budget.get()])
      .then(([s, c]) => { setSpend(s); setConfig(c); setNewBudget(c.global_monthly_budget); setNewThreshold(c.alert_threshold_pct); })
      .finally(() => setLoading(false));
  }, []);

  const saveBudget = async () => {
    const updated = await api.budget.update({ global_monthly_budget: newBudget, alert_threshold_pct: newThreshold });
    setConfig(updated);
    setEditBudget(false);
    const s = await api.budget.spend();
    setSpend(s);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!spend || !config) return null;

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-8 animate-fade-in">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-gradient-to-br from-emerald-500 to-cyan-600 rounded-xl flex items-center justify-center shadow-lg shadow-emerald-600/20">
            <DollarSign size={16} className="text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white">Cost Control</h1>
            <p className="text-sm text-zinc-500">Monitor spend, set budgets, and control agent costs</p>
          </div>
        </div>
        <button
          onClick={() => setEditBudget(!editBudget)}
          className="flex items-center gap-1.5 px-4 py-2 text-sm bg-zinc-800 text-zinc-300 rounded-xl hover:bg-zinc-700 border border-white/5 font-medium transition-colors"
        >
          <Settings size={14} /> Budget Settings
        </button>
      </div>

      {/* Alert */}
      {spend.alert_triggered && (
        <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-4 mb-6 flex items-center gap-3 animate-fade-in">
          <div className="w-10 h-10 bg-amber-500/20 rounded-xl flex items-center justify-center shrink-0">
            <AlertTriangle size={18} className="text-amber-400" />
          </div>
          <div>
            <p className="text-sm font-semibold text-amber-300">Budget Alert</p>
            <p className="text-xs text-amber-400/70">{spend.utilization_pct.toFixed(0)}% of ${spend.budget_limit.toFixed(2)} monthly budget consumed</p>
          </div>
        </div>
      )}

      {/* Settings panel */}
      {editBudget && (
        <div className="bg-zinc-900/50 border border-white/10 rounded-2xl p-6 mb-6 animate-scale-in">
          <h3 className="font-semibold text-white mb-4">Budget Settings</h3>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">Monthly Budget ($)</label>
              <input type="number" value={newBudget} onChange={(e) => setNewBudget(Number(e.target.value))}
                className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white focus:ring-2 focus:ring-violet-500 outline-none" min={1} />
            </div>
            <div>
              <label className="block text-sm font-medium text-zinc-400 mb-1.5">Alert Threshold (%)</label>
              <input type="number" value={newThreshold} onChange={(e) => setNewThreshold(Number(e.target.value))}
                className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white focus:ring-2 focus:ring-violet-500 outline-none" min={10} max={100} />
            </div>
          </div>
          <button onClick={saveBudget} className="mt-4 bg-gradient-to-r from-violet-600 to-indigo-600 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all">
            Save Settings
          </button>
        </div>
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-4 gap-4 mb-8">
        {[
          { label: 'Month Spend', value: `$${spend.total_month_spend.toFixed(2)}`, gradient: 'from-indigo-500/20 to-violet-500/20', borderColor: 'border-indigo-500/10' },
          { label: 'Remaining', value: `$${spend.budget_remaining.toFixed(2)}`, gradient: spend.budget_remaining < 0 ? 'from-red-500/20 to-orange-500/20' : 'from-emerald-500/20 to-teal-500/20', borderColor: spend.budget_remaining < 0 ? 'border-red-500/10' : 'border-emerald-500/10' },
          { label: 'Utilization', value: `${spend.utilization_pct.toFixed(1)}%`, gradient: spend.utilization_pct > 80 ? 'from-amber-500/20 to-orange-500/20' : 'from-zinc-500/10 to-zinc-500/10', borderColor: spend.utilization_pct > 80 ? 'border-amber-500/10' : 'border-zinc-800' },
          { label: 'Budget Cap', value: `$${spend.budget_limit.toFixed(2)}`, gradient: 'from-zinc-500/10 to-zinc-500/10', borderColor: 'border-zinc-800' },
        ].map((card, i) => (
          <div key={card.label} className={clsx('relative overflow-hidden bg-zinc-900/50 border rounded-2xl p-5 animate-fade-in-up', card.borderColor)} style={{ animationDelay: `${i * 80}ms` }}>
            <div className={clsx('absolute inset-0 bg-gradient-to-br opacity-50', card.gradient)} />
            <div className="relative">
              <span className="text-xs text-zinc-500 font-medium uppercase tracking-wider">{card.label}</span>
              <p className="text-2xl font-bold text-white mt-2">{card.value}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Budget bar */}
      <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-5 mb-8 animate-fade-in-up delay-300">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <BarChart3 size={16} className="text-violet-400" />
            <span className="text-sm font-semibold text-white">Monthly Budget</span>
          </div>
          <span className="text-sm font-mono text-zinc-400">${spend.total_month_spend.toFixed(2)} / ${spend.budget_limit.toFixed(2)}</span>
        </div>
        <div className="h-3 bg-zinc-800 rounded-full overflow-hidden">
          <div
            className={clsx('h-full rounded-full transition-all duration-1000',
              spend.utilization_pct > 90 ? 'bg-gradient-to-r from-red-500 to-orange-500' :
              spend.utilization_pct > 70 ? 'bg-gradient-to-r from-amber-500 to-orange-500' :
              'bg-gradient-to-r from-violet-500 to-indigo-500'
            )}
            style={{ width: `${Math.min(spend.utilization_pct, 100)}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* Per workflow */}
        <div className="bg-zinc-900/50 border border-white/5 rounded-2xl overflow-hidden animate-fade-in-up delay-400">
          <div className="p-5 border-b border-white/5">
            <h2 className="font-semibold text-white flex items-center gap-2 text-sm">
              <TrendingUp size={14} className="text-indigo-400" /> Spend by Workflow
            </h2>
          </div>
          <div className="divide-y divide-white/5">
            {spend.per_workflow.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-600">No spend data yet</div>
            ) : spend.per_workflow.map((w) => (
              <div key={w.workflow_id} className="p-4 flex items-center justify-between hover:bg-white/[0.02] transition-colors">
                <div>
                  <p className="text-sm font-medium text-zinc-200">{w.workflow_name}</p>
                  <p className="text-[10px] text-zinc-600">{w.run_count} runs</p>
                </div>
                <span className="text-sm font-bold font-mono text-white">${w.spend.toFixed(4)}</span>
              </div>
            ))}
          </div>
        </div>

        {/* Per model */}
        <div className="bg-zinc-900/50 border border-white/5 rounded-2xl overflow-hidden animate-fade-in-up delay-500">
          <div className="p-5 border-b border-white/5">
            <h2 className="font-semibold text-white flex items-center gap-2 text-sm">
              <DollarSign size={14} className="text-emerald-400" /> Spend by Model
            </h2>
          </div>
          <div className="divide-y divide-white/5">
            {spend.per_model.length === 0 ? (
              <div className="p-10 text-center text-sm text-zinc-600">No spend data yet</div>
            ) : spend.per_model.map((m) => (
              <div key={`${m.provider}-${m.model}`} className="p-4 flex items-center justify-between hover:bg-white/[0.02] transition-colors">
                <div>
                  <p className="text-sm font-medium text-zinc-200">{m.model}</p>
                  <p className="text-[10px] text-zinc-600">{m.provider} · {(m.input_tokens + m.output_tokens).toLocaleString()} tokens</p>
                </div>
                <span className="text-sm font-bold font-mono text-white">${m.spend.toFixed(4)}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Daily spend */}
      {spend.daily_spend.length > 0 && (
        <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-5 mt-6 animate-fade-in-up delay-500">
          <h2 className="font-semibold text-white mb-4 text-sm flex items-center gap-2">
            <BarChart3 size={14} className="text-violet-400" /> Daily Spend
          </h2>
          <div className="flex items-end gap-1.5 h-32">
            {spend.daily_spend.map((d) => {
              const maxSpend = Math.max(...spend.daily_spend.map((x) => x.spend), 0.01);
              const height = (d.spend / maxSpend) * 100;
              return (
                <div key={d.date} className="flex-1 flex flex-col items-center gap-1 group">
                  <span className="text-[9px] text-zinc-600 font-mono opacity-0 group-hover:opacity-100 transition-opacity">${d.spend.toFixed(3)}</span>
                  <div
                    className="w-full bg-gradient-to-t from-violet-600 to-indigo-500 rounded-t min-h-[2px] group-hover:from-violet-500 group-hover:to-indigo-400 transition-colors"
                    style={{ height: `${height}%` }}
                  />
                  <span className="text-[9px] text-zinc-700">{d.date.slice(5)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
