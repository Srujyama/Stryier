import { TrendingUp } from 'lucide-react';
import type { SpendSummary } from '../../api/client';

interface SpendByWorkflowProps {
  perWorkflow: SpendSummary['per_workflow'];
}

export default function SpendByWorkflow({ perWorkflow }: SpendByWorkflowProps) {
  return (
    <div className="bg-background/50 border border-border rounded-2xl overflow-hidden animate-fade-in-up delay-400">
      <div className="p-5 border-b border-border">
        <h2 className="font-semibold text-foreground flex items-center gap-2 text-sm">
          <TrendingUp size={14} className="text-zinc-400" /> Spend by Workflow
        </h2>
      </div>
      <div className="divide-y divide-white/5">
        {perWorkflow.length === 0 ? (
          <div className="p-10 text-center text-sm text-zinc-600">No spend data yet</div>
        ) : (
          perWorkflow.map((w) => (
            <div key={w.workflow_id} className="p-4 flex items-center justify-between hover:bg-white/[0.02] transition-colors">
              <div>
                <p className="text-sm font-medium text-zinc-200">{w.workflow_name}</p>
                <p className="text-[10px] text-zinc-600">{w.run_count} runs</p>
              </div>
              <span className="text-sm font-bold font-mono text-foreground">${(w.spend ?? 0).toFixed(4)}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
