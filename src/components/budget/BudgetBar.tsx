import { BarChart3 } from 'lucide-react';
import type { SpendSummary } from '../../api/client';
import clsx from 'clsx';

interface BudgetBarProps {
  spend: SpendSummary;
}

export default function BudgetBar({ spend }: BudgetBarProps) {
  return (
    <div className="bg-background/50 border border-border rounded-2xl p-5 mb-8 animate-fade-in-up delay-300">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <BarChart3 size={16} className="text-zinc-400" />
          <span className="text-sm font-semibold text-foreground">Monthly Budget</span>
        </div>
        <span className="text-sm font-mono text-zinc-400">
          ${(spend.total_month_spend ?? 0).toFixed(2)} / ${(spend.budget_limit ?? 0).toFixed(2)}
        </span>
      </div>
      <div className="h-3 bg-muted rounded-full overflow-hidden">
        <div
          className={clsx(
            'h-full rounded-full transition-all duration-1000',
            (spend.utilization_pct ?? 0) > 90
              ? 'bg-gradient-to-r from-red-500 to-red-400'
              : (spend.utilization_pct ?? 0) > 70
                ? 'bg-gradient-to-r from-amber-500 to-amber-400'
                : 'bg-gradient-to-r from-emerald-500 to-emerald-400',
          )}
          style={{ width: `${Math.min(spend.utilization_pct ?? 0, 100)}%` }}
        />
      </div>
    </div>
  );
}
