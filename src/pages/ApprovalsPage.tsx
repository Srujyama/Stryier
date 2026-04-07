import { useEffect, useState } from 'react';
import { Shield, Clock, Loader2, CheckCircle2, XCircle, DollarSign } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { useApi } from '../api/useApi';
import type { ApprovalOut } from '../api/client';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';

import { cn } from '../lib/utils';

export default function ApprovalsPage() {
  const [pending, setPending] = useState<ApprovalOut[]>([]);
  const [history, setHistory] = useState<ApprovalOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'pending' | 'history'>('pending');
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const api = useApi();

  const [loadError, setLoadError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [p, all] = await Promise.all([api.approvals.listPending(), api.approvals.listAll()]);
      setPending(p);
      setHistory(all.filter(a => a.status !== 'pending'));
    } catch (e) {
      setLoadError((e as Error).message || 'Failed to load approvals');
    } finally { setLoading(false); }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const handleDecision = async (id: string, action: 'approve' | 'reject') => {
    if (!guardDemo('approve requests')) return;
    setDecidingId(id);
    try {
      await api.approvals.decide(id, action);
      load();
    } catch (e) {
      if (import.meta.env.DEV) console.error('Approval decision failed:', e);
    } finally { setDecidingId(null); }
  };

  const items = tab === 'pending' ? pending : history;

  return (
    <div className="p-8 lg:p-12 max-w-5xl mx-auto animate-fade-in">
      <div className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight">Approvals</h1>
        <p className="text-muted-foreground mt-1">Review and approve agent actions before they execute</p>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-1 border-b border-border mb-8">
        {[
          { key: 'pending' as const, label: 'Pending', count: pending.length },
          { key: 'history' as const, label: 'History', count: history.length },
        ].map(t => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={cn(
              'px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors',
              tab === t.key ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {t.label} <span className="text-muted-foreground ml-1">{t.count}</span>
          </button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
      ) : loadError ? (
        <div className="text-center py-20">
          <Shield size={28} className="text-destructive/30 mx-auto mb-4" />
          <h3 className="text-lg font-semibold mb-2">Failed to load</h3>
          <p className="text-sm text-muted-foreground mb-4">{loadError}</p>
          <Button onClick={load}>Try again</Button>
        </div>
      ) : items.length === 0 ? (
        <div className="text-center py-20">
          <Shield size={28} className="text-muted-foreground/30 mx-auto mb-4" />
          <h3 className="text-lg font-semibold mb-2">{tab === 'pending' ? 'No pending approvals' : 'No history yet'}</h3>
          <p className="text-sm text-muted-foreground">{tab === 'pending' ? 'Your agents are running smoothly' : 'Decisions will appear here'}</p>
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((a, i) => {
            const isPending = a.status === 'pending';
            const isBudget = a.reason === 'budget_exceeded';
            return (
              <Card key={a.id} className="animate-fade-in" style={{ animationDelay: `${i * 40}ms` }}>
                <CardContent className="p-5">
                  <div className="flex items-start justify-between mb-3">
                    <div>
                      <div className="flex items-center gap-2 mb-1">
                        {isBudget ? <DollarSign size={14} className="text-warning" /> : <Shield size={14} className="text-muted-foreground" />}
                        <p className="text-sm font-medium">{String(a.context_data?.node_label || 'Approval required')}</p>
                      </div>
                      <p className="text-xs text-muted-foreground">{String(a.context_data?.workflow_name || a.run_id.slice(0, 12))}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {!isPending && (
                        <Badge variant={a.status === 'approved' ? 'success' : a.status === 'rejected' ? 'destructive' : 'secondary'}>
                          {a.status === 'approved' ? <><CheckCircle2 size={10} /> Approved</> : a.status === 'rejected' ? <><XCircle size={10} /> Rejected</> : a.status}
                        </Badge>
                      )}
                      <Badge variant={isBudget ? 'warning' : 'secondary'}>{isBudget ? 'Budget' : 'Review'}</Badge>
                    </div>
                  </div>

                  {/* Context preview */}
                  {isBudget && a.context_data?.projected_total != null && (
                    <p className="text-xs text-muted-foreground mb-3">
                      Projected cost: ${Number(a.context_data.projected_total).toFixed(2)} / ${Number(a.context_data.budget_limit).toFixed(2)} limit
                    </p>
                  )}
                  {!isBudget && a.context_data && 'approval_message' in a.context_data && (
                    <p className="text-xs text-muted-foreground mb-3">{String(a.context_data.approval_message)}</p>
                  )}

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-muted-foreground flex items-center gap-1">
                      <Clock size={10} /> {new Date(a.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                    </span>
                    {isPending && (
                      <div className="flex gap-2">
                        <Button size="sm" onClick={() => handleDecision(a.id, 'approve')} disabled={decidingId === a.id}>
                          {decidingId === a.id ? <Loader2 size={12} className="animate-spin" /> : 'Approve'}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => handleDecision(a.id, 'reject')} disabled={decidingId === a.id}>
                          Reject
                        </Button>
                      </div>
                    )}
                    {!isPending && a.decided_by && (
                      <span className="text-xs text-muted-foreground">by {a.decided_by}</span>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
