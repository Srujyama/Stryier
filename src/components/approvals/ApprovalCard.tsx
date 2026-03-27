import { Shield, DollarSign, CheckCircle, XCircle, Clock } from 'lucide-react';
import type { ApprovalOut } from '../../api/client';
import clsx from 'clsx';

interface ApprovalCardProps {
  approval: ApprovalOut;
  index: number;
  onDecision: (id: string, action: 'approve' | 'reject') => void;
}

export default function ApprovalCard({ approval, index, onDecision }: ApprovalCardProps) {
  const ctx = approval.context_data as Record<string, string | number | Record<string, string>>;

  return (
    <div
      className="bg-zinc-900/50 border border-white/5 rounded-2xl p-5 hover:border-white/10 transition-all animate-fade-in-up"
      style={{ animationDelay: `${index * 50}ms` }}
    >
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-2">
            {approval.reason === 'hitl_gate' ? (
              <span className="flex items-center gap-1 text-[10px] font-semibold text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">
                <Shield size={10} /> HITL GATE
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[10px] font-semibold text-red-400 bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded-full">
                <DollarSign size={10} /> BUDGET
              </span>
            )}
            <span
              className={clsx(
                'text-[10px] px-2 py-0.5 rounded-full font-semibold border',
                approval.status === 'pending'
                  ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                  : approval.status === 'approved'
                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                    : 'bg-red-500/10 text-red-400 border-red-500/20',
              )}
            >
              {approval.status}
            </span>
          </div>

          <h3 className="text-sm font-semibold text-white mb-1">
            {(ctx.node_label as string) || (ctx.workflow_name as string) || approval.node_id}
          </h3>

          {approval.reason === 'budget_exceeded' && (
            <div className="flex items-center gap-4 text-xs text-zinc-500 mb-2 font-mono">
              <span>Cost: ${Number(ctx.current_cost || 0).toFixed(4)}</span>
              <span>+${Number(ctx.estimated_additional || 0).toFixed(4)}</span>
              <span className="text-red-400">Limit: ${Number(ctx.budget_limit || 0).toFixed(2)}</span>
            </div>
          )}

          <div className="flex items-center gap-2 text-[11px] text-zinc-600">
            <Clock size={10} />
            {new Date(approval.created_at).toLocaleString()}
            {approval.decided_by && <span>· by {approval.decided_by}</span>}
          </div>
        </div>

        {approval.status === 'pending' && (
          <div className="flex gap-2 ml-4 shrink-0">
            <button
              onClick={() => onDecision(approval.id, 'approve')}
              className="flex items-center gap-1.5 px-4 py-2 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs rounded-xl hover:bg-emerald-500/20 font-semibold transition-colors"
            >
              <CheckCircle size={13} /> Approve
            </button>
            <button
              onClick={() => onDecision(approval.id, 'reject')}
              className="flex items-center gap-1.5 px-4 py-2 bg-red-500/10 text-red-400 border border-red-500/20 text-xs rounded-xl hover:bg-red-500/20 font-semibold transition-colors"
            >
              <XCircle size={13} /> Reject
            </button>
          </div>
        )}
      </div>

      {ctx.accumulated_context && (
        <details className="mt-3 text-xs">
          <summary className="text-zinc-600 cursor-pointer hover:text-zinc-400 transition-colors">
            View execution context
          </summary>
          <pre className="mt-2 bg-zinc-950 border border-white/5 p-3 rounded-xl overflow-auto text-zinc-400 max-h-48 font-mono text-[11px]">
            {JSON.stringify(ctx.accumulated_context, null, 2)}
          </pre>
        </details>
      )}
    </div>
  );
}
