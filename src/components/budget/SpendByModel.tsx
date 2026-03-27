import { DollarSign } from 'lucide-react';
import type { SpendSummary } from '../../api/client';

interface SpendByModelProps {
  perModel: SpendSummary['per_model'];
}

export default function SpendByModel({ perModel }: SpendByModelProps) {
  return (
    <div className="bg-zinc-900/50 border border-white/5 rounded-2xl overflow-hidden animate-fade-in-up delay-500">
      <div className="p-5 border-b border-white/5">
        <h2 className="font-semibold text-white flex items-center gap-2 text-sm">
          <DollarSign size={14} className="text-emerald-400" /> Spend by Model
        </h2>
      </div>
      <div className="divide-y divide-white/5">
        {perModel.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-600">No spend data yet</div>
        ) : (
          perModel.map((m) => (
            <div key={`${m.provider}-${m.model}`} className="p-4 flex items-center justify-between hover:bg-white/[0.02] transition-colors">
              <div>
                <p className="text-sm font-medium text-zinc-200">{m.model}</p>
                <p className="text-[10px] text-zinc-600">
                  {m.provider} · {(m.input_tokens + m.output_tokens).toLocaleString()} tokens
                </p>
              </div>
              <span className="text-sm font-bold font-mono text-white">${m.spend.toFixed(4)}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
