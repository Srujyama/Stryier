import { BarChart3 } from 'lucide-react';
import type { SpendSummary } from '../../api/client';

interface DailySpendChartProps {
  dailySpend: SpendSummary['daily_spend'];
}

export default function DailySpendChart({ dailySpend }: DailySpendChartProps) {
  if (dailySpend.length === 0) return null;

  const maxSpend = Math.max(...dailySpend.map((x) => x.spend), 0.01);

  return (
    <div className="bg-background/50 border border-border rounded-2xl p-5 mt-6 animate-fade-in-up delay-500">
      <h2 className="font-semibold text-foreground mb-4 text-sm flex items-center gap-2">
        <BarChart3 size={14} className="text-zinc-400" /> Daily Spend
      </h2>
      <div className="flex items-end gap-1.5 h-32">
        {dailySpend.map((d) => {
          const height = (d.spend / maxSpend) * 100;
          return (
            <div key={d.date} className="flex-1 flex flex-col items-center gap-1 group">
              <span className="text-[9px] text-zinc-600 font-mono opacity-0 group-hover:opacity-100 transition-opacity">
                ${(d.spend ?? 0).toFixed(3)}
              </span>
              <div
                className="w-full bg-gradient-to-t from-zinc-600 to-zinc-500 rounded-t min-h-[2px] group-hover:from-zinc-500 group-hover:to-zinc-400 transition-colors"
                style={{ height: `${height}%` }}
              />
              <span className="text-[9px] text-zinc-700">{d.date.slice(5)}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
