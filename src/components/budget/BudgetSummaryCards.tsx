import type { SpendSummary } from '../../api/client';
import clsx from 'clsx';

interface BudgetSummaryCardsProps {
  spend: SpendSummary;
}

export default function BudgetSummaryCards({ spend }: BudgetSummaryCardsProps) {
  const cards = [
    {
      label: 'Month Spend',
      value: `$${spend.total_month_spend.toFixed(2)}`,
      gradient: 'from-indigo-500/20 to-violet-500/20',
      borderColor: 'border-indigo-500/10',
    },
    {
      label: 'Remaining',
      value: `$${spend.budget_remaining.toFixed(2)}`,
      gradient: spend.budget_remaining < 0 ? 'from-red-500/20 to-orange-500/20' : 'from-emerald-500/20 to-teal-500/20',
      borderColor: spend.budget_remaining < 0 ? 'border-red-500/10' : 'border-emerald-500/10',
    },
    {
      label: 'Utilization',
      value: `${spend.utilization_pct.toFixed(1)}%`,
      gradient: spend.utilization_pct > 80 ? 'from-amber-500/20 to-orange-500/20' : 'from-zinc-500/10 to-zinc-500/10',
      borderColor: spend.utilization_pct > 80 ? 'border-amber-500/10' : 'border-zinc-800',
    },
    {
      label: 'Budget Cap',
      value: `$${spend.budget_limit.toFixed(2)}`,
      gradient: 'from-zinc-500/10 to-zinc-500/10',
      borderColor: 'border-zinc-800',
    },
  ];

  return (
    <div className="grid grid-cols-4 gap-4 mb-8">
      {cards.map((card, i) => (
        <div
          key={card.label}
          className={clsx('relative overflow-hidden bg-zinc-900/50 border rounded-2xl p-5 animate-fade-in-up', card.borderColor)}
          style={{ animationDelay: `${i * 80}ms` }}
        >
          <div className={clsx('absolute inset-0 bg-gradient-to-br opacity-50', card.gradient)} />
          <div className="relative">
            <span className="text-xs text-zinc-500 font-medium uppercase tracking-wider">{card.label}</span>
            <p className="text-2xl font-bold text-white mt-2">{card.value}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
