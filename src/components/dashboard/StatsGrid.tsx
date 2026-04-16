import { GitBranch, Zap, Shield, DollarSign } from 'lucide-react';
import type { DashboardStats } from '../../api/client';
import clsx from 'clsx';

interface StatsGridProps {
  stats: DashboardStats;
}

export default function StatsGrid({ stats }: StatsGridProps) {
  const cards = [
    {
      label: 'Workflows',
      value: stats.total_workflows,
      sub: `${stats.active_workflows} active`,
      icon: GitBranch,
      gradient: 'from-violet-500/10 to-violet-500/5',
      iconColor: 'text-violet-400',
      border: 'border-violet-500/10',
    },
    {
      label: 'Runs Today',
      value: stats.runs_today,
      sub: `${stats.total_runs} total`,
      icon: Zap,
      gradient: 'from-blue-500/10 to-blue-500/5',
      iconColor: 'text-blue-400',
      border: 'border-blue-500/10',
    },
    {
      label: 'Pending Approvals',
      value: stats.pending_approvals,
      sub: 'waiting for you',
      icon: Shield,
      gradient: stats.pending_approvals > 0 ? 'from-amber-500/10 to-amber-500/5' : 'from-zinc-500/10 to-zinc-500/10',
      iconColor: stats.pending_approvals > 0 ? 'text-amber-400' : 'text-zinc-500',
      border: stats.pending_approvals > 0 ? 'border-amber-500/10' : 'border-border',
    },
    {
      label: 'Month Spend',
      value: `$${(stats.total_spend_this_month ?? 0).toFixed(2)}`,
      sub: `$${(stats.budget_remaining ?? 0).toFixed(2)} remaining`,
      icon: DollarSign,
      gradient: 'from-emerald-500/10 to-emerald-500/5',
      iconColor: 'text-emerald-400',
      border: 'border-emerald-500/10',
    },
  ];

  return (
    <div className="grid grid-cols-4 gap-4 mb-8">
      {cards.map((card, i) => (
        <div
          key={card.label}
          className={clsx('relative overflow-hidden bg-background/50 border rounded-2xl p-5 animate-fade-in-up', card.border)}
          style={{ animationDelay: `${i * 80}ms` }}
        >
          <div className={clsx('absolute inset-0 bg-gradient-to-br opacity-50', card.gradient)} />
          <div className="relative">
            <div className="flex items-center justify-between mb-4">
              <span className="text-xs text-zinc-500 font-medium uppercase tracking-wider">{card.label}</span>
              <card.icon size={16} className={card.iconColor} />
            </div>
            <p className="text-2xl font-bold text-foreground">{card.value}</p>
            <p className="text-xs text-zinc-500 mt-1">{card.sub}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
