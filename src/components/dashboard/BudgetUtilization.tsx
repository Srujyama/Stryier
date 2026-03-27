import { TrendingUp, AlertTriangle } from 'lucide-react';
import type { DashboardStats } from '../../api/client';
import clsx from 'clsx';

interface BudgetUtilizationProps {
  stats: DashboardStats;
}

export default function BudgetUtilization({ stats }: BudgetUtilizationProps) {
  return (
    <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-5 mb-8 animate-fade-in-up delay-300">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <TrendingUp size={16} className="text-violet-400" />
          <span className="text-sm font-semibold text-white">Budget Utilization</span>
        </div>
        <span className="text-sm font-mono text-zinc-400">{stats.budget_utilization_pct.toFixed(1)}%</span>
      </div>
      <div className="h-2.5 bg-zinc-800 rounded-full overflow-hidden">
        <div
          className={clsx(
            'h-full rounded-full transition-all duration-1000',
            stats.budget_utilization_pct > 90
              ? 'bg-gradient-to-r from-red-500 to-orange-500'
              : stats.budget_utilization_pct > 70
                ? 'bg-gradient-to-r from-amber-500 to-orange-500'
                : 'bg-gradient-to-r from-violet-500 to-indigo-500',
          )}
          style={{ width: `${Math.min(stats.budget_utilization_pct, 100)}%` }}
        />
      </div>
      {stats.budget_utilization_pct > 80 && (
        <div className="flex items-center gap-1.5 text-xs text-amber-400 mt-2">
          <AlertTriangle size={12} />
          {stats.budget_utilization_pct.toFixed(0)}% of monthly budget consumed
        </div>
      )}
    </div>
  );
}
