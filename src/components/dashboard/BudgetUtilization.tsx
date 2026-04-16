import { TrendingUp, AlertTriangle } from 'lucide-react';
import type { DashboardStats } from '../../api/client';
import clsx from 'clsx';

interface BudgetUtilizationProps {
  stats: DashboardStats;
}

export default function BudgetUtilization({ stats }: BudgetUtilizationProps) {
  return (
    <div className="bg-background/50 border border-border rounded-2xl p-5 mb-8 animate-fade-in-up delay-300">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <TrendingUp size={16} className="text-zinc-400" />
          <span className="text-sm font-semibold text-foreground">Budget Utilization</span>
        </div>
        <span className="text-sm font-mono text-zinc-400">{(stats.budget_utilization_pct ?? 0).toFixed(1)}%</span>
      </div>
      <div className="h-2.5 bg-muted rounded-full overflow-hidden">
        <div
          className={clsx(
            'h-full rounded-full transition-all duration-1000',
            (stats.budget_utilization_pct ?? 0) > 90
              ? 'bg-gradient-to-r from-red-500 to-red-400'
              : (stats.budget_utilization_pct ?? 0) > 70
                ? 'bg-gradient-to-r from-amber-500 to-amber-400'
                : 'bg-gradient-to-r from-emerald-500 to-emerald-400',
          )}
          style={{ width: `${Math.min(stats.budget_utilization_pct ?? 0, 100)}%` }}
        />
      </div>
      {(stats.budget_utilization_pct ?? 0) > 80 && (
        <div className="flex items-center gap-1.5 text-xs text-amber-400 mt-2">
          <AlertTriangle size={12} />
          {(stats.budget_utilization_pct ?? 0).toFixed(0)}% of monthly budget consumed
        </div>
      )}
    </div>
  );
}
