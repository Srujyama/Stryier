import { Shield, DollarSign, CheckCircle, XCircle, Clock, Lock } from 'lucide-react';
import type { ApprovalOut } from '../../api/client';
import clsx from 'clsx';

interface ApprovalCardProps {
  approval: ApprovalOut;
  index: number;
  onDecision: (id: string, action: 'approve' | 'reject') => void;
}

export default function ApprovalCard({ approval, index, onDecision }: ApprovalCardProps) {
  const ctx = (approval.context_data || {}) as Record<string, string | number | boolean | Record<string, string>>;
  // hard_stop budget pauses set `approvable: false`; the Approve button
  // is disabled in that case so the human can't bypass the cap by clicking.
  // (Reject is still allowed — it cancels the run.)
  const isBudget = approval.reason === 'budget_exceeded';
  const approvable = !isBudget || ctx.approvable !== false;

  return (
    <div
      className="bg-background/50 border border-border rounded-2xl p-5 hover:border-border transition-all animate-fade-in-up"
      style={{ animationDelay: `${index * 50}ms` }}
    >
      <div className="flex items-start justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-2 mb-2">
            {approval.reason === 'hitl_gate' ? (
              <span className="flex items-center gap-1 text-[10px] font-semibold text-zinc-400 bg-zinc-500/10 border border-zinc-500/20 px-2 py-0.5 rounded-full">
                <Shield size={10} /> HITL GATE
              </span>
            ) : (
              <span className="flex items-center gap-1 text-[10px] font-semibold text-zinc-400 bg-zinc-500/10 border border-zinc-500/20 px-2 py-0.5 rounded-full">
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

          <h3 className="text-sm font-semibold text-foreground mb-1">
            {(ctx.node_label as string) || (ctx.workflow_name as string) || approval.node_id}
          </h3>

          {isBudget && (
            <div className="flex items-center gap-4 text-xs text-zinc-500 mb-2 font-mono">
              <span>Cost: ${Number(ctx.current_cost || 0).toFixed(4)}</span>
              <span>+${Number(ctx.estimated_additional || 0).toFixed(4)}</span>
              <span className="text-zinc-400">Limit: ${Number(ctx.budget_limit || 0).toFixed(2)}</span>
              {!approvable && (
                <span className="flex items-center gap-1 text-[10px] text-red-400 bg-red-500/10 border border-red-500/20 px-1.5 py-0.5 rounded-full">
                  <Lock size={9} /> Hard stop
                </span>
              )}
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
              onClick={() => { if (approvable) onDecision(approval.id, 'approve'); }}
              disabled={!approvable}
              title={approvable ? 'Approve and resume the run' : 'Hard-stop budgets cannot be approved. Raise the cap in Cost Control, or reject.'}
              className={clsx(
                'flex items-center gap-1.5 px-4 py-2 text-xs rounded-xl font-semibold transition-colors',
                approvable
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 hover:bg-emerald-500/20'
                  : 'bg-muted text-muted-foreground border border-border cursor-not-allowed opacity-60',
              )}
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
          <pre className="mt-2 bg-muted border border-border p-3 rounded-xl overflow-auto text-zinc-400 max-h-48 font-mono text-[11px]">
            {JSON.stringify(ctx.accumulated_context, null, 2)}
          </pre>
        </details>
      )}
    </div>
  );
}
