import { DollarSign, AlertTriangle } from 'lucide-react';
import clsx from 'clsx';
import type { CanvasNode } from '../../api/client';

interface Props {
  nodes: CanvasNode[];
  budgetLimit: number;
  onBudgetChange: (budget: number) => void;
}

// Rough cost estimates per model per call
const MODEL_COSTS: Record<string, number> = {
  'claude-sonnet-4-20250514': 0.015,
  'claude-3-5-sonnet-20241022': 0.015,
  'claude-3-haiku-20240307': 0.002,
  'gpt-4o': 0.012,
  'gpt-4o-mini': 0.001,
};

export default function CostMeter({ nodes, budgetLimit, onBudgetChange }: Props) {
  const aiNodes = nodes.filter((n) =>
    ['ai_action', 'ai_decision', 'ai_transform'].includes(n.data.type)
  );

  const estimatedCost = aiNodes.reduce((sum, n) => {
    const model = n.data.model || 'claude-sonnet-4-20250514';
    return sum + (MODEL_COSTS[model] || 0.015);
  }, 0);

  const overBudget = estimatedCost > budgetLimit;
  const utilization = budgetLimit > 0 ? (estimatedCost / budgetLimit) * 100 : 0;

  return (
    <div className="absolute top-4 right-4 z-10 bg-white rounded-xl shadow-lg border border-slate-200 p-4 w-64">
      <div className="flex items-center gap-2 mb-3">
        <DollarSign size={16} className="text-emerald-600" />
        <p className="text-sm font-semibold text-slate-900">Cost Estimate</p>
      </div>

      {/* Estimated cost per run */}
      <div className="mb-3">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs text-slate-500">Per run estimate</span>
          <span className={clsx('text-sm font-bold', overBudget ? 'text-red-600' : 'text-emerald-600')}>
            ${estimatedCost.toFixed(3)}
          </span>
        </div>
        <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
          <div
            className={clsx('h-full rounded-full transition-all', overBudget ? 'bg-red-500' : 'bg-emerald-500')}
            style={{ width: `${Math.min(utilization, 100)}%` }}
          />
        </div>
      </div>

      {/* Budget limit */}
      <div>
        <label className="flex items-center justify-between text-xs text-slate-500 mb-1">
          <span>Budget cap per run</span>
          <span className="font-mono">${budgetLimit.toFixed(2)}</span>
        </label>
        <input
          type="range"
          min={0.05}
          max={5}
          step={0.05}
          value={budgetLimit}
          onChange={(e) => onBudgetChange(Number(e.target.value))}
          className="w-full accent-indigo-600"
        />
        <div className="flex justify-between text-[10px] text-slate-400">
          <span>$0.05</span>
          <span>$5.00</span>
        </div>
      </div>

      {/* Warning */}
      {overBudget && (
        <div className="mt-2 flex items-center gap-1.5 text-xs text-red-600 bg-red-50 px-2 py-1.5 rounded-lg">
          <AlertTriangle size={12} />
          Exceeds budget — will pause for approval
        </div>
      )}

      {/* Node cost breakdown */}
      {aiNodes.length > 0 && (
        <div className="mt-3 pt-3 border-t border-slate-100">
          <p className="text-xs text-slate-500 mb-1.5">AI Nodes ({aiNodes.length})</p>
          {aiNodes.map((n) => {
            const model = n.data.model || 'claude-sonnet-4-20250514';
            const cost = MODEL_COSTS[model] || 0.015;
            return (
              <div key={n.id} className="flex items-center justify-between text-xs py-0.5">
                <span className="text-slate-600 truncate max-w-[140px]">{n.data.label}</span>
                <span className="text-slate-500 font-mono">${cost.toFixed(3)}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
