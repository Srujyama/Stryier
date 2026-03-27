import { useNavigate } from 'react-router-dom';
import { Shield, CheckCircle, ArrowRight } from 'lucide-react';
import type { ApprovalOut } from '../../api/client';
import clsx from 'clsx';

interface PendingApprovalsPanelProps {
  approvals: ApprovalOut[];
  onDecision: (id: string, action: 'approve' | 'reject') => void;
}

export default function PendingApprovalsPanel({ approvals, onDecision }: PendingApprovalsPanelProps) {
  const navigate = useNavigate();

  return (
    <div className="bg-zinc-900/50 border border-white/5 rounded-2xl overflow-hidden animate-fade-in-up delay-400">
      <div className="flex items-center justify-between p-5 border-b border-white/5">
        <h2 className="font-semibold text-white flex items-center gap-2 text-sm">
          <Shield size={14} className="text-amber-400" />
          Pending Approvals
        </h2>
        <button
          onClick={() => navigate('/approvals')}
          className="text-xs text-violet-400 hover:text-violet-300 flex items-center gap-1"
        >
          View all <ArrowRight size={10} />
        </button>
      </div>
      <div className="divide-y divide-white/5">
        {approvals.length === 0 ? (
          <div className="p-10 text-center">
            <CheckCircle size={32} className="text-emerald-500/30 mx-auto mb-3" />
            <p className="text-sm text-zinc-500">All clear</p>
          </div>
        ) : (
          approvals.map((a: ApprovalOut) => (
            <div key={a.id} className="p-4 hover:bg-white/[0.02] transition-colors">
              <div className="flex items-start justify-between">
                <div className="flex-1 min-w-0">
                  <span
                    className={clsx(
                      'text-[10px] font-semibold px-1.5 py-0.5 rounded-full',
                      a.reason === 'hitl_gate' ? 'bg-amber-500/10 text-amber-400' : 'bg-red-500/10 text-red-400',
                    )}
                  >
                    {a.reason === 'hitl_gate' ? 'HITL' : 'BUDGET'}
                  </span>
                  <p className="text-sm font-medium text-zinc-200 mt-1">
                    {(a.context_data as Record<string, string>).node_label || a.node_id}
                  </p>
                  <p className="text-[11px] text-zinc-600">
                    {(a.context_data as Record<string, string>).workflow_name}
                  </p>
                </div>
                <div className="flex gap-1.5 ml-3 shrink-0">
                  <button
                    onClick={() => onDecision(a.id, 'approve')}
                    className="px-3 py-1.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs rounded-lg hover:bg-emerald-500/20 font-medium"
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => onDecision(a.id, 'reject')}
                    className="px-3 py-1.5 bg-red-500/10 text-red-400 border border-red-500/20 text-xs rounded-lg hover:bg-red-500/20 font-medium"
                  >
                    Reject
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
