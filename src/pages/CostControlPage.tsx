import { useEffect, useState } from 'react';
import { DollarSign, Settings } from 'lucide-react';
import { useApi } from '../api/useApi';
import type { SpendSummary, BudgetConfigOut } from '../api/client';
import {
  BudgetSummaryCards,
  BudgetBar,
  BudgetAlert,
  BudgetSettingsPanel,
  SpendByWorkflow,
  SpendByModel,
  DailySpendChart,
} from '../components/budget';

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

      <BudgetAlert spend={spend} />

      {editBudget && (
        <BudgetSettingsPanel
          newBudget={newBudget}
          newThreshold={newThreshold}
          onBudgetChange={setNewBudget}
          onThresholdChange={setNewThreshold}
          onSave={saveBudget}
        />
      )}

      <BudgetSummaryCards spend={spend} />
      <BudgetBar spend={spend} />

      <div className="grid grid-cols-2 gap-6">
        <SpendByWorkflow perWorkflow={spend.per_workflow} />
        <SpendByModel perModel={spend.per_model} />
      </div>

      <DailySpendChart dailySpend={spend.daily_spend} />
    </div>
  );
}
