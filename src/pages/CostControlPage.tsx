import { useEffect, useState } from 'react';
import { DollarSign, AlertTriangle, TrendingUp, Settings } from 'lucide-react';
import { budget as budgetApi, type SpendSummary, type BudgetConfigOut } from '../api/client';
import clsx from 'clsx';

export default function CostControlPage() {
  const [spend, setSpend] = useState<SpendSummary | null>(null);
  const [config, setConfig] = useState<BudgetConfigOut | null>(null);
  const [loading, setLoading] = useState(true);
  const [editBudget, setEditBudget] = useState(false);
  const [newBudget, setNewBudget] = useState(100);
  const [newThreshold, setNewThreshold] = useState(80);

  useEffect(() => {
    Promise.all([budgetApi.spend(), budgetApi.get()])
      .then(([s, c]) => {
        setSpend(s);
        setConfig(c);
        setNewBudget(c.global_monthly_budget);
        setNewThreshold(c.alert_threshold_pct);
      })
      .finally(() => setLoading(false));
  }, []);

  const saveBudget = async () => {
    const updated = await budgetApi.update({
      global_monthly_budget: newBudget,
      alert_threshold_pct: newThreshold,
    });
    setConfig(updated);
    setEditBudget(false);
    const s = await budgetApi.spend();
    setSpend(s);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="animate-spin w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!spend || !config) return null;

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-emerald-100 rounded-lg">
            <DollarSign size={20} className="text-emerald-600" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Cost Control</h1>
            <p className="text-sm text-slate-500">Monitor spend, set budgets, and control agent costs</p>
          </div>
        </div>
        <button
          onClick={() => setEditBudget(!editBudget)}
          className="flex items-center gap-1.5 px-4 py-2 text-sm bg-slate-100 text-slate-700 rounded-lg hover:bg-slate-200 font-medium"
        >
          <Settings size={14} />
          Budget Settings
        </button>
      </div>

      {/* Alert */}
      {spend.alert_triggered && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-6 flex items-center gap-3">
          <AlertTriangle size={20} className="text-amber-600" />
          <div>
            <p className="text-sm font-medium text-amber-800">Budget Alert</p>
            <p className="text-xs text-amber-600">
              You've used {spend.utilization_pct.toFixed(0)}% of your ${spend.budget_limit.toFixed(2)} monthly budget
            </p>
          </div>
        </div>
      )}

      {/* Budget settings panel */}
      {editBudget && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 mb-6">
          <h3 className="font-semibold text-slate-900 mb-4">Budget Settings</h3>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Monthly Budget ($)</label>
              <input
                type="number"
                value={newBudget}
                onChange={(e) => setNewBudget(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                min={1}
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Alert Threshold (%)</label>
              <input
                type="number"
                value={newThreshold}
                onChange={(e) => setNewThreshold(Number(e.target.value))}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm"
                min={10}
                max={100}
              />
            </div>
          </div>
          <button
            onClick={saveBudget}
            className="mt-4 bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700"
          >
            Save Settings
          </button>
        </div>
      )}

      {/* Summary cards */}
      <div className="grid grid-cols-4 gap-4 mb-8">
        {[
          {
            label: 'Month Spend',
            value: `$${spend.total_month_spend.toFixed(2)}`,
            color: 'text-indigo-600 bg-indigo-100',
          },
          {
            label: 'Budget Remaining',
            value: `$${spend.budget_remaining.toFixed(2)}`,
            color: spend.budget_remaining < 0 ? 'text-red-600 bg-red-100' : 'text-emerald-600 bg-emerald-100',
          },
          {
            label: 'Utilization',
            value: `${spend.utilization_pct.toFixed(1)}%`,
            color: spend.utilization_pct > 80 ? 'text-amber-600 bg-amber-100' : 'text-slate-600 bg-slate-100',
          },
          {
            label: 'Budget Cap',
            value: `$${spend.budget_limit.toFixed(2)}`,
            color: 'text-slate-600 bg-slate-100',
          },
        ].map((card) => (
          <div key={card.label} className="bg-white rounded-xl border border-slate-200 p-5">
            <span className="text-sm text-slate-500">{card.label}</span>
            <p className="text-2xl font-bold text-slate-900 mt-1">{card.value}</p>
          </div>
        ))}
      </div>

      {/* Budget utilization bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 mb-8">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-slate-700">Monthly Budget</span>
          <span className="text-sm font-mono">
            ${spend.total_month_spend.toFixed(2)} / ${spend.budget_limit.toFixed(2)}
          </span>
        </div>
        <div className="h-4 bg-slate-100 rounded-full overflow-hidden">
          <div
            className={clsx(
              'h-full rounded-full transition-all',
              spend.utilization_pct > 90 ? 'bg-red-500' :
              spend.utilization_pct > 70 ? 'bg-amber-500' : 'bg-emerald-500'
            )}
            style={{ width: `${Math.min(spend.utilization_pct, 100)}%` }}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* Spend by workflow */}
        <div className="bg-white rounded-xl border border-slate-200">
          <div className="p-4 border-b border-slate-100">
            <h2 className="font-semibold text-slate-900 flex items-center gap-2">
              <TrendingUp size={16} className="text-indigo-600" />
              Spend by Workflow
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {spend.per_workflow.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">No spend data yet</div>
            ) : (
              spend.per_workflow.map((w) => (
                <div key={w.workflow_id} className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{w.workflow_name}</p>
                    <p className="text-xs text-slate-500">{w.run_count} runs</p>
                  </div>
                  <span className="text-sm font-bold font-mono text-slate-700">${w.spend.toFixed(4)}</span>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Spend by model */}
        <div className="bg-white rounded-xl border border-slate-200">
          <div className="p-4 border-b border-slate-100">
            <h2 className="font-semibold text-slate-900 flex items-center gap-2">
              <DollarSign size={16} className="text-emerald-600" />
              Spend by Model
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {spend.per_model.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">No spend data yet</div>
            ) : (
              spend.per_model.map((m) => (
                <div key={`${m.provider}-${m.model}`} className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{m.model}</p>
                    <p className="text-xs text-slate-500">
                      {m.provider} · {(m.input_tokens + m.output_tokens).toLocaleString()} tokens
                    </p>
                  </div>
                  <span className="text-sm font-bold font-mono text-slate-700">${m.spend.toFixed(4)}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Daily spend chart (simple bar representation) */}
      {spend.daily_spend.length > 0 && (
        <div className="bg-white rounded-xl border border-slate-200 p-5 mt-6">
          <h2 className="font-semibold text-slate-900 mb-4">Daily Spend</h2>
          <div className="flex items-end gap-1 h-32">
            {spend.daily_spend.map((d) => {
              const maxSpend = Math.max(...spend.daily_spend.map((x) => x.spend), 0.01);
              const height = (d.spend / maxSpend) * 100;
              return (
                <div key={d.date} className="flex-1 flex flex-col items-center gap-1">
                  <span className="text-[9px] text-slate-500 font-mono">${d.spend.toFixed(3)}</span>
                  <div
                    className="w-full bg-indigo-500 rounded-t-sm min-h-[2px]"
                    style={{ height: `${height}%` }}
                  />
                  <span className="text-[9px] text-slate-400">{d.date.slice(5)}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
