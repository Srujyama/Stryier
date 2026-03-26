import { useEffect, useState } from 'react';
import { Shield, CheckCircle, XCircle, Clock, DollarSign } from 'lucide-react';
import { useApi } from '../api/useApi';
import type { ApprovalOut } from '../api/client';
import clsx from 'clsx';

export default function ApprovalsPage() {
  const [pending, setPending] = useState<ApprovalOut[]>([]);
  const [history, setHistory] = useState<ApprovalOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'pending' | 'history'>('pending');

  const api = useApi();

  const load = async () => {
    setLoading(true);
    try {
      const [p, all] = await Promise.all([api.approvals.listPending(), api.approvals.listAll()]);
      setPending(p);
      setHistory(all.filter((a) => a.status !== 'pending'));
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const handleDecision = async (id: string, action: 'approve' | 'reject') => {
    await api.approvals.decide(id, action);
    load();
  };

  return (
    <div className="p-8 max-w-5xl mx-auto">
      <div className="flex items-center gap-3 mb-8 animate-fade-in">
        <div className="w-9 h-9 bg-gradient-to-br from-amber-500 to-orange-600 rounded-xl flex items-center justify-center shadow-lg shadow-amber-600/20">
          <Shield size={16} className="text-white" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-white">Approvals</h1>
          <p className="text-sm text-zinc-500">Human-in-the-loop: review and approve agent actions</p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 bg-zinc-900/50 border border-white/5 rounded-xl p-1 mb-6 w-fit animate-fade-in">
        <button
          onClick={() => setTab('pending')}
          className={clsx(
            'px-4 py-2 text-sm font-medium rounded-lg transition-all',
            tab === 'pending' ? 'bg-violet-600 text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-300'
          )}
        >
          Pending ({pending.length})
        </button>
        <button
          onClick={() => setTab('history')}
          className={clsx(
            'px-4 py-2 text-sm font-medium rounded-lg transition-all',
            tab === 'history' ? 'bg-violet-600 text-white shadow-sm' : 'text-zinc-500 hover:text-zinc-300'
          )}
        >
          History ({history.length})
        </button>
      </div>

      {loading && (
        <div className="flex items-center justify-center h-48">
          <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {!loading && tab === 'pending' && pending.length === 0 && (
        <div className="text-center py-20 animate-fade-in">
          <div className="w-16 h-16 bg-emerald-500/10 rounded-2xl flex items-center justify-center mx-auto mb-4">
            <CheckCircle size={28} className="text-emerald-500" />
          </div>
          <h3 className="text-lg font-semibold text-white mb-2">All clear</h3>
          <p className="text-sm text-zinc-500">No pending approvals right now</p>
        </div>
      )}

      {!loading && (
        <div className="space-y-3">
          {(tab === 'pending' ? pending : history).map((a, i) => {
            const ctx = a.context_data as Record<string, string | number | Record<string, string>>;
            return (
              <div
                key={a.id}
                className="bg-zinc-900/50 border border-white/5 rounded-2xl p-5 hover:border-white/10 transition-all animate-fade-in-up"
                style={{ animationDelay: `${i * 50}ms` }}
              >
                <div className="flex items-start justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-2">
                      {a.reason === 'hitl_gate' ? (
                        <span className="flex items-center gap-1 text-[10px] font-semibold text-amber-400 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">
                          <Shield size={10} /> HITL GATE
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-[10px] font-semibold text-red-400 bg-red-500/10 border border-red-500/20 px-2 py-0.5 rounded-full">
                          <DollarSign size={10} /> BUDGET
                        </span>
                      )}
                      <span className={clsx(
                        'text-[10px] px-2 py-0.5 rounded-full font-semibold border',
                        a.status === 'pending' ? 'bg-amber-500/10 text-amber-400 border-amber-500/20' :
                        a.status === 'approved' ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' :
                        'bg-red-500/10 text-red-400 border-red-500/20'
                      )}>
                        {a.status}
                      </span>
                    </div>

                    <h3 className="text-sm font-semibold text-white mb-1">
                      {(ctx.node_label as string) || (ctx.workflow_name as string) || a.node_id}
                    </h3>

                    {a.reason === 'budget_exceeded' && (
                      <div className="flex items-center gap-4 text-xs text-zinc-500 mb-2 font-mono">
                        <span>Cost: ${Number(ctx.current_cost || 0).toFixed(4)}</span>
                        <span>+${Number(ctx.estimated_additional || 0).toFixed(4)}</span>
                        <span className="text-red-400">Limit: ${Number(ctx.budget_limit || 0).toFixed(2)}</span>
                      </div>
                    )}

                    <div className="flex items-center gap-2 text-[11px] text-zinc-600">
                      <Clock size={10} />
                      {new Date(a.created_at).toLocaleString()}
                      {a.decided_by && <span>· by {a.decided_by}</span>}
                    </div>
                  </div>

                  {a.status === 'pending' && (
                    <div className="flex gap-2 ml-4 shrink-0">
                      <button
                        onClick={() => handleDecision(a.id, 'approve')}
                        className="flex items-center gap-1.5 px-4 py-2 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs rounded-xl hover:bg-emerald-500/20 font-semibold transition-colors"
                      >
                        <CheckCircle size={13} /> Approve
                      </button>
                      <button
                        onClick={() => handleDecision(a.id, 'reject')}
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
          })}
        </div>
      )}
    </div>
  );
}
