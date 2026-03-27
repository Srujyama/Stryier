import { useEffect, useState } from 'react';
import { Shield } from 'lucide-react';
import { useApi } from '../api/useApi';
import type { ApprovalOut } from '../api/client';
import { ApprovalCard, ApprovalTabs, EmptyApprovals } from '../components/approvals';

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

      <ApprovalTabs
        tab={tab}
        onTabChange={setTab}
        pendingCount={pending.length}
        historyCount={history.length}
      />

      {loading && (
        <div className="flex items-center justify-center h-48">
          <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {!loading && tab === 'pending' && pending.length === 0 && <EmptyApprovals />}

      {!loading && (
        <div className="space-y-3">
          {(tab === 'pending' ? pending : history).map((a, i) => (
            <ApprovalCard
              key={a.id}
              approval={a}
              index={i}
              onDecision={handleDecision}
            />
          ))}
        </div>
      )}
    </div>
  );
}
