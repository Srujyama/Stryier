import { DollarSign, AlertTriangle } from 'lucide-react';
import clsx from 'clsx';
import type { CanvasNode } from '../../api/types';

interface Props {
  nodes: CanvasNode[];
  budgetLimit: number;
  onBudgetChange: (budget: number) => void;
}

const MODEL_COSTS: Record<string, number> = {
  // Anthropic
  'claude-sonnet-4-20250514': 0.015, 'claude-sonnet-4.5-20260301': 0.015,
  'claude-haiku-4.5-20260301': 0.005, 'claude-opus-4-20250514': 0.075,
  'claude-3-5-sonnet-20241022': 0.015, 'claude-3-5-haiku-20241022': 0.004,
  'claude-3-haiku-20240307': 0.002, 'claude-3-opus-20240229': 0.075,
  // OpenAI
  'gpt-4.1': 0.008, 'gpt-4.1-mini': 0.002, 'gpt-4.1-nano': 0.001,
  'gpt-4o': 0.012, 'gpt-4o-mini': 0.001,
  'o3': 0.008, 'o3-mini': 0.004, 'o4-mini': 0.004,
  // Gemini
  'gemini-2.5-pro': 0.010, 'gemini-2.5-flash': 0.002,
  'gemini-2.5-flash-lite': 0.001, 'gemini-2.0-flash': 0.001,
  'gemini-1.5-pro': 0.005, 'gemini-1.5-flash': 0.001,
};

const AI_TYPES = ['ai_action', 'ai_decision', 'ai_transform', 'ai_summarize', 'ai_classify', 'ai_extract', 'ai_generate_image', 'ai_sentiment'];

export default function CostMeter({ nodes, budgetLimit, onBudgetChange }: Props) {
  const aiNodes = nodes.filter((n) => AI_TYPES.includes(n.data.type));
  const estimatedCost = aiNodes.reduce((sum, n) => sum + (MODEL_COSTS[n.data.model || 'claude-sonnet-4-20250514'] || 0.015), 0);
  const overBudget = estimatedCost > budgetLimit;
  const utilization = budgetLimit > 0 ? (estimatedCost / budgetLimit) * 100 : 0;

  return (
    <div className="absolute top-4 right-4 z-10 bg-card rounded-2xl shadow-2xl border border-border p-4 w-60" role="region" aria-label="Cost estimate">
      <div className="flex items-center gap-2 mb-3">
        <DollarSign size={14} className="text-muted-foreground" aria-hidden="true" />
        <p className="text-xs font-semibold text-foreground">Cost Estimate</p>
      </div>

      <div className="mb-3">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-[10px] text-zinc-500">Per run estimate</span>
          <span className={clsx('text-sm font-bold font-mono', overBudget ? 'text-red-400' : 'text-emerald-400')}>
            ${estimatedCost.toFixed(3)}
          </span>
        </div>
        <div className="h-1.5 bg-muted rounded-full overflow-hidden">
          <div
            className={clsx('h-full rounded-full transition-all', overBudget ? 'bg-red-500' : 'bg-gradient-to-r from-emerald-500 to-emerald-400')}
            style={{ width: `${Math.min(utilization, 100)}%` }}
          />
        </div>
      </div>

      <div>
        <label className="flex items-center justify-between text-[10px] text-zinc-500 mb-1.5">
          <span>Budget cap/run</span>
          <span className="font-mono text-zinc-400">${budgetLimit.toFixed(2)}</span>
        </label>
        <input
          type="range" min={0.05} max={5} step={0.05} value={budgetLimit}
          onChange={(e) => onBudgetChange(Number(e.target.value))}
          aria-label={`Budget cap per run: $${budgetLimit.toFixed(2)}`}
          aria-valuemin={0.05} aria-valuemax={5} aria-valuenow={budgetLimit}
          className="w-full accent-violet-500"
        />
      </div>

      {overBudget && (
        <div className="mt-2 flex items-center gap-1.5 text-[10px] text-red-400 bg-red-500/10 border border-red-500/20 px-2 py-1.5 rounded-lg" role="alert">
          <AlertTriangle size={10} aria-hidden="true" /> Exceeds budget — auto-pauses for approval
        </div>
      )}

      {aiNodes.length > 0 && (
        <div className="mt-3 pt-3 border-t border-border/50">
          <p className="text-[10px] text-zinc-600 mb-1.5">AI Nodes ({aiNodes.length})</p>
          {aiNodes.map((n) => (
            <div key={n.id} className="flex items-center justify-between text-[10px] py-0.5">
              <span className="text-zinc-400 truncate max-w-[120px]">{n.data.label}</span>
              <span className="text-zinc-600 font-mono">${(MODEL_COSTS[n.data.model || ''] || 0.015).toFixed(3)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
