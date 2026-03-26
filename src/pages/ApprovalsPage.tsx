import { useEffect, useState } from 'react';
import { Shield, CheckCircle, XCircle, Clock, DollarSign } from 'lucide-react';
import { approvals as approvalsApi, type ApprovalOut } from '../api/client';
import clsx from 'clsx';

export default function ApprovalsPage() {
  const [pending, setPending] = useState<ApprovalOut[]>([]);
  const [history, setHistory] = useState<ApprovalOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'pending' | 'history'>('pending');

  const load = async () => {
    setLoading(true);
    try {
      const [p, all] = await Promise.all([approvalsApi.listPending(), approvalsApi.listAll()]);
      setPending(p);
      setHistory(all.filter((a) => a.status !== 'pending'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const handleDecision = async (id: string, action: 'approve' | 'reject') => {
    await approvalsApi.decide(id, action);
    load();
  };

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-3 mb-6">
        <div className="p-2 bg-amber-100 rounded-lg">
          <Shield size={20} className="text-amber-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Approvals</h1>
          <p className="text-sm text-slate-500">Human-in-the-loop: review and approve agent actions</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-4 border-b border-slate-200 mb-6">
        <button
          onClick={() => setTab('pending')}
          className={clsx(
            'px-4 py-2.5 text-sm font-medium border-b-2 transition-colors',
            tab === 'pending' ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-slate-500 hover:text-slate-700'
          )}
        >
          Pending ({pending.length})
        </button>
        <button
          onClick={() => setTab('history')}
          className={clsx(
            'px-4 py-2.5 text-sm font-medium border-b-2 transition-colors',
            tab === 'history' ? 'border-indigo-600 text-indigo-600' : 'border-transparent text-slate-500 hover:text-slate-700'
          )}
        >
          History ({history.length})
        </button>
      </div>

      {loading && (
        <div className="flex items-center justify-center h-48">
          <div className="animate-spin w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full" />
        </div>
      )}

      {!loading && tab === 'pending' && pending.length === 0 && (
        <div className="text-center py-16">
          <CheckCircle size={48} className="text-emerald-300 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-slate-700 mb-2">All clear</h3>
          <p className="text-sm text-slate-500">No pending approvals right now</p>
        </div>
      )}

      {!loading && (
        <div className="space-y-3">
          {(tab === 'pending' ? pending : history).map((a) => {
            const ctx = a.context_data as Record<string, string | number>;
            return (
              <div key={a.id} className="bg-white rounded-xl border border-slate-200 p-5">
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      {a.reason === 'hitl_gate' ? (
                        <span className="flex items-center gap-1.5 text-xs font-medium text-amber-700 bg-amber-100 px-2 py-1 rounded-full">
                          <Shield size={12} /> Human Approval
                        </span>
                      ) : (
                        <span className="flex items-center gap-1.5 text-xs font-medium text-red-700 bg-red-100 px-2 py-1 rounded-full">
                          <DollarSign size={12} /> Budget Exceeded
                        </span>
                      )}
                      <span className={clsx(
                        'text-xs px-2 py-1 rounded-full font-medium',
                        a.status === 'pending' ? 'bg-amber-50 text-amber-600' :
                        a.status === 'approved' ? 'bg-emerald-50 text-emerald-600' :
                        'bg-red-50 text-red-600'
                      )}>
                        {a.status}
                      </span>
                    </div>

                    <h3 className="font-semibold text-slate-900 mb-1">
                      {ctx.node_label || ctx.workflow_name || a.node_id}
                    </h3>

                    {a.reason === 'budget_exceeded' && (
                      <div className="flex items-center gap-4 text-xs text-slate-500 mb-2">
                        <span>Current cost: ${Number(ctx.current_cost || 0).toFixed(4)}</span>
                        <span>Estimated additional: ${Number(ctx.estimated_additional || 0).toFixed(4)}</span>
                        <span className="text-red-600 font-medium">
                          Budget: ${Number(ctx.budget_limit || 0).toFixed(2)}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <Clock size={12} />
                      {new Date(a.created_at).toLocaleString()}
                      {a.decided_by && (
                        <span>· decided by {a.decided_by}</span>
                      )}
                    </div>
                  </div>

                  {a.status === 'pending' && (
                    <div className="flex gap-2 ml-4">
                      <button
                        onClick={() => handleDecision(a.id, 'approve')}
                        className="flex items-center gap-1.5 px-4 py-2 bg-emerald-600 text-white text-sm rounded-lg hover:bg-emerald-700 font-medium"
                      >
                        <CheckCircle size={14} /> Approve
                      </button>
                      <button
                        onClick={() => handleDecision(a.id, 'reject')}
                        className="flex items-center gap-1.5 px-4 py-2 bg-red-100 text-red-700 text-sm rounded-lg hover:bg-red-200 font-medium"
                      >
                        <XCircle size={14} /> Reject
                      </button>
                    </div>
                  )}
                </div>

                {/* Context details */}
                {ctx.accumulated_context && (
                  <details className="mt-3 text-xs">
                    <summary className="text-slate-500 cursor-pointer hover:text-slate-700">
                      View execution context
                    </summary>
                    <pre className="mt-2 bg-slate-50 p-3 rounded-lg overflow-auto text-slate-600 max-h-48">
                      {JSON.stringify(ctx.accumulated_context, null, 2)}
                    </pre>
                  </details>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
