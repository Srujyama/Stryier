import { AlertTriangle } from 'lucide-react';
import type { SpendSummary } from '../../api/client';

interface BudgetAlertProps {
  spend: SpendSummary;
}

export default function BudgetAlert({ spend }: BudgetAlertProps) {
  if (!spend.alert_triggered) return null;

  return (
    <div className="bg-zinc-500/10 border border-zinc-500/20 rounded-2xl p-4 mb-6 flex items-center gap-3 animate-fade-in">
      <div className="w-10 h-10 bg-zinc-500/20 rounded-xl flex items-center justify-center shrink-0">
        <AlertTriangle size={18} className="text-zinc-400" />
      </div>
      <div>
        <p className="text-sm font-semibold text-zinc-300">Budget Alert</p>
        <p className="text-xs text-zinc-400/70">
          {(spend.utilization_pct ?? 0).toFixed(0)}% of ${(spend.budget_limit ?? 0).toFixed(2)} monthly budget consumed
        </p>
      </div>
    </div>
  );
}
