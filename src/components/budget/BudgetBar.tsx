import { BarChart3 } from 'lucide-react';
import type { SpendSummary } from '../../api/client';
import clsx from 'clsx';

interface BudgetBarProps {
  spend: SpendSummary;
}

export default function BudgetBar({ spend }: BudgetBarProps) {
  return (
    <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-5 mb-8 animate-fade-in-up delay-300">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <BarChart3 size={16} className="text-violet-400" />
          <span className="text-sm font-semibold text-white">Monthly Budget</span>
        </div>
        <span className="text-sm font-mono text-zinc-400">
          ${spend.total_month_spend.toFixed(2)} / ${spend.budget_limit.toFixed(2)}
        </span>
      </div>
      <div className="h-3 bg-zinc-800 rounded-full overflow-hidden">
        <div
          className={clsx(
            'h-full rounded-full transition-all duration-1000',
            spend.utilization_pct > 90
              ? 'bg-gradient-to-r from-red-500 to-orange-500'
              : spend.utilization_pct > 70
                ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                : 'bg-gradient-to-r from-violet-500 to-indigo-500',
          )}
          style={{ width: `${Math.min(spend.utilization_pct, 100)}%` }}
        />
      </div>
    </div>
  );
}
