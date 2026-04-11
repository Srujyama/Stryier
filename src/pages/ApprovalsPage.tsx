import { useEffect, useState, useMemo } from 'react';
import {
  Shield,
  Clock,
  Loader2,
  CheckCircle2,
  XCircle,
  DollarSign,
  AlertTriangle,
  ArrowRight,
  Filter,
  ChevronDown,
  Workflow,
  Zap,
  Timer,
  BarChart3,
  Eye,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { useApi } from '../api/useApi';
import type { ApprovalOut } from '../api/client';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { cn } from '../lib/utils';

type PriorityLevel = 'high' | 'medium' | 'low';

function getPriority(a: ApprovalOut): PriorityLevel {
  if (a.reason === 'budget_exceeded') return 'high';
  if (a.context_data?.projected_total && Number(a.context_data.projected_total) > 50) return 'high';
  if (a.context_data?.projected_total && Number(a.context_data.projected_total) > 10) return 'medium';
  return 'low';
}

const priorityConfig: Record<PriorityLevel, { label: string; color: string; dotColor: string }> = {
  high: { label: 'High', color: 'text-red-500', dotColor: 'bg-red-500' },
  medium: { label: 'Medium', color: 'text-amber-500', dotColor: 'bg-amber-500' },
  low: { label: 'Low', color: 'text-emerald-500', dotColor: 'bg-emerald-500' },
};

export default function ApprovalsPage() {
  const [pending, setPending] = useState<ApprovalOut[]>([]);
  const [history, setHistory] = useState<ApprovalOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'pending' | 'history'>('pending');
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [batchDeciding, setBatchDeciding] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [filterType, setFilterType] = useState<'all' | 'budget' | 'review'>('all');
  const [showFilters, setShowFilters] = useState(false);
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
      setSelectedIds(prev => { const next = new Set(prev); next.delete(id); return next; });
      load();
    } catch (e) {
      if (import.meta.env.DEV) console.error('Approval decision failed:', e);
    } finally { setDecidingId(null); }
  };

  const handleBatchDecision = async (action: 'approve' | 'reject') => {
    if (!guardDemo('approve requests')) return;
    if (selectedIds.size === 0) return;
    setBatchDeciding(true);
    try {
      await Promise.all([...selectedIds].map(id => api.approvals.decide(id, action)));
      setSelectedIds(new Set());
      load();
    } catch (e) {
      if (import.meta.env.DEV) console.error('Batch decision failed:', e);
    } finally { setBatchDeciding(false); }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    if (selectedIds.size === filteredItems.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map(a => a.id)));
    }
  };

  const items = tab === 'pending' ? pending : history;

  const filteredItems = useMemo(() => {
    if (filterType === 'all') return items;
    return items.filter(a => filterType === 'budget' ? a.reason === 'budget_exceeded' : a.reason !== 'budget_exceeded');
  }, [items, filterType]);

  // Stats
  const approvedCount = history.filter(a => a.status === 'approved').length;
  const rejectedCount = history.filter(a => a.status === 'rejected').length;
  const avgResponseMs = history.length > 0
    ? history.reduce((sum, a) => {
        if (a.decided_at && a.created_at) {
          return sum + (new Date(a.decided_at).getTime() - new Date(a.created_at).getTime());
        }
        return sum;
      }, 0) / (history.filter(a => a.decided_at).length || 1)
    : 0;
  const avgResponseMin = Math.round(avgResponseMs / 60000);

  return (
    <div className="p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      <div className="mb-10">
        <h1 className="text-3xl font-semibold tracking-tight">Approvals</h1>
        <p className="text-muted-foreground mt-1">Review and approve agent actions before they execute</p>
      </div>

      {/* Stats Summary */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
        {[
          { icon: CheckCircle2, label: 'Approved', value: approvedCount, color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
          { icon: XCircle, label: 'Rejected', value: rejectedCount, color: 'text-red-500', bg: 'bg-red-500/10' },
          { icon: Timer, label: 'Avg Response', value: avgResponseMin > 0 ? `${avgResponseMin}m` : '--', color: 'text-blue-500', bg: 'bg-blue-500/10' },
          { icon: Clock, label: 'Pending', value: pending.length, color: 'text-amber-500', bg: 'bg-amber-500/10' },
        ].map(s => (
          <Card key={s.label}>
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center', s.bg)}>
                  <s.icon size={18} className={s.color} />
                </div>
                <div>
                  <p className="text-2xl font-semibold tracking-tight">{s.value}</p>
                  <p className="text-xs text-muted-foreground">{s.label}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Approval Process Flow */}
      <Card className="mb-10">
        <CardContent className="p-5">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-widest mb-4">Approval Lifecycle</h3>
          <div className="flex items-center justify-between gap-2 overflow-x-auto">
            {[
              { icon: Zap, label: 'Agent Action', desc: 'AI generates output' },
              { icon: Shield, label: 'Gate Triggered', desc: 'Approval required' },
              { icon: Eye, label: 'Review', desc: 'Human inspects' },
              { icon: CheckCircle2, label: 'Decision', desc: 'Approve or reject' },
              { icon: ArrowRight, label: 'Continue', desc: 'Workflow resumes' },
            ].map((step, i, arr) => (
              <div key={step.label} className="flex items-center gap-2 flex-1 min-w-0">
                <div className="flex flex-col items-center text-center flex-1 min-w-[80px]">
                  <div className="w-10 h-10 rounded-full bg-muted flex items-center justify-center mb-2">
                    <step.icon size={16} className="text-foreground" />
                  </div>
                  <p className="text-xs font-medium truncate">{step.label}</p>
                  <p className="text-[10px] text-muted-foreground truncate">{step.desc}</p>
                </div>
                {i < arr.length - 1 && (
                  <div className="w-8 h-px bg-border shrink-0" />
                )}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Tabs + Filters */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-1 border-b border-border">
          {[
            { key: 'pending' as const, label: 'Pending', count: pending.length },
            { key: 'history' as const, label: 'History', count: history.length },
          ].map(t => (
            <button
              key={t.key}
              onClick={() => { setTab(t.key); setSelectedIds(new Set()); }}
              className={cn(
                'px-4 py-2.5 text-sm font-medium border-b-2 -mb-px transition-colors',
                tab === t.key ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {t.label} <span className="text-muted-foreground ml-1">{t.count}</span>
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => setShowFilters(!showFilters)}>
            <Filter size={12} /> Filter <ChevronDown size={12} />
          </Button>
        </div>
      </div>

      {/* Filter bar */}
      {showFilters && (
        <div className="flex items-center gap-2 mb-6 animate-fade-in">
          {(['all', 'budget', 'review'] as const).map(f => (
            <button
              key={f}
              onClick={() => setFilterType(f)}
              className={cn(
                'px-3 py-1.5 text-xs font-medium rounded-full border transition-colors capitalize',
                filterType === f
                  ? 'bg-foreground text-background border-foreground'
                  : 'bg-transparent text-muted-foreground border-border hover:text-foreground hover:border-foreground',
              )}
            >
              {f === 'all' ? 'All types' : f}
            </button>
          ))}
        </div>
      )}

      {/* Batch Actions */}
      {tab === 'pending' && selectedIds.size > 0 && (
        <div className="flex items-center gap-3 mb-6 p-3 bg-muted rounded-lg animate-fade-in">
          <span className="text-sm font-medium">{selectedIds.size} selected</span>
          <div className="flex gap-2 ml-auto">
            <Button size="sm" onClick={() => handleBatchDecision('approve')} disabled={batchDeciding}>
              {batchDeciding ? <Loader2 size={12} className="animate-spin" /> : <><CheckCircle2 size={12} /> Approve all</>}
            </Button>
            <Button size="sm" variant="outline" onClick={() => handleBatchDecision('reject')} disabled={batchDeciding}>
              <XCircle size={12} /> Reject all
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>
              Clear
            </Button>
          </div>
        </div>
      )}

      {/* Select all (pending tab only) */}
      {tab === 'pending' && filteredItems.length > 1 && (
        <div className="flex items-center gap-2 mb-4">
          <button onClick={selectAll} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
            {selectedIds.size === filteredItems.length ? 'Deselect all' : 'Select all'}
          </button>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-20"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
      ) : loadError ? (
        <div className="text-center py-20">
          <Shield size={28} className="text-destructive/30 mx-auto mb-4" />
          <h3 className="text-lg font-semibold mb-2">Failed to load</h3>
          <p className="text-sm text-muted-foreground mb-4">{loadError}</p>
          <Button onClick={load}>Try again</Button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="text-center py-20 max-w-md mx-auto">
          <div className="w-16 h-16 bg-muted rounded-2xl flex items-center justify-center mx-auto mb-5">
            <Shield size={28} className="text-muted-foreground" />
          </div>
          <h3 className="text-lg font-semibold mb-2">{tab === 'pending' ? 'No pending approvals' : 'No history yet'}</h3>
          <p className="text-sm text-muted-foreground mb-6">
            {tab === 'pending'
              ? 'Your agents are running smoothly. When an AI action requires review, it will appear here for your approval.'
              : 'Decisions you make on pending approvals will appear in this history.'}
          </p>
          {tab === 'pending' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
              {[
                { icon: Shield, title: 'Review Gates', desc: 'Add approval gates to sensitive workflow nodes' },
                { icon: DollarSign, title: 'Budget Gates', desc: 'Auto-pause when projected cost exceeds limit' },
                { icon: BarChart3, title: 'Full Audit', desc: 'Every decision logged with reviewer and timestamp' },
              ].map(item => (
                <Card key={item.title}>
                  <CardContent className="p-4">
                    <item.icon size={16} className="text-muted-foreground mb-2" />
                    <p className="text-xs font-medium mb-1">{item.title}</p>
                    <p className="text-[10px] text-muted-foreground">{item.desc}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((a, i) => {
            const isPending = a.status === 'pending';
            const isBudget = a.reason === 'budget_exceeded';
            const priority = getPriority(a);
            const pCfg = priorityConfig[priority];
            const isSelected = selectedIds.has(a.id);

            return (
              <Card
                key={a.id}
                className={cn('animate-fade-in transition-colors', isSelected && 'ring-1 ring-primary')}
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <CardContent className="p-5">
                  <div className="flex items-start gap-4">
                    {/* Selection checkbox for pending */}
                    {tab === 'pending' && (
                      <button
                        onClick={() => toggleSelect(a.id)}
                        className={cn(
                          'w-5 h-5 rounded border flex items-center justify-center shrink-0 mt-0.5 transition-colors',
                          isSelected ? 'bg-primary border-primary text-primary-foreground' : 'border-border hover:border-foreground',
                        )}
                      >
                        {isSelected && <CheckCircle2 size={12} />}
                      </button>
                    )}

                    <div className="flex-1 min-w-0">
                      {/* Header row */}
                      <div className="flex items-start justify-between mb-2">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 mb-1 flex-wrap">
                            {isBudget ? <DollarSign size={14} className="text-amber-500" /> : <Shield size={14} className="text-muted-foreground" />}
                            <p className="text-sm font-medium truncate">{String(a.context_data?.node_label || 'Approval required')}</p>
                            {/* Priority indicator */}
                            {isPending && (
                              <span className={cn('flex items-center gap-1 text-[10px] font-medium', pCfg.color)}>
                                <span className={cn('w-1.5 h-1.5 rounded-full', pCfg.dotColor)} />
                                {pCfg.label}
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2 text-xs text-muted-foreground">
                            <Workflow size={10} />
                            <span>{String(a.context_data?.workflow_name || a.run_id.slice(0, 12))}</span>
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 ml-2">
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
                        <div className="bg-muted rounded-lg px-3 py-2 mb-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-muted-foreground">Projected cost</span>
                            <span className="text-xs font-mono font-medium">
                              ${Number(a.context_data.projected_total).toFixed(2)} / ${Number(a.context_data.budget_limit).toFixed(2)} limit
                            </span>
                          </div>
                          <div className="mt-1.5 h-1.5 bg-background rounded-full overflow-hidden">
                            <div
                              className={cn(
                                'h-full rounded-full transition-all',
                                Number(a.context_data.projected_total) / Number(a.context_data.budget_limit) > 0.8 ? 'bg-red-500' : 'bg-amber-500',
                              )}
                              style={{ width: `${Math.min((Number(a.context_data.projected_total) / Number(a.context_data.budget_limit)) * 100, 100)}%` }}
                            />
                          </div>
                        </div>
                      )}
                      {!isBudget && a.context_data && 'approval_message' in a.context_data && (
                        <div className="bg-muted rounded-lg px-3 py-2 mb-3">
                          <p className="text-xs text-muted-foreground">{String(a.context_data.approval_message)}</p>
                        </div>
                      )}

                      {/* AI preview if available */}
                      {a.context_data && 'ai_output_preview' in a.context_data && (
                        <div className="bg-muted rounded-lg px-3 py-2 mb-3 border-l-2 border-primary">
                          <p className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider mb-1">AI Output Preview</p>
                          <p className="text-xs text-foreground line-clamp-2">{String(a.context_data.ai_output_preview)}</p>
                        </div>
                      )}

                      {/* Footer */}
                      <div className="flex items-center justify-between mt-2">
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <Clock size={10} /> {new Date(a.created_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                        {isPending && (
                          <div className="flex gap-2">
                            <Button size="sm" onClick={() => handleDecision(a.id, 'approve')} disabled={decidingId === a.id} className="transition-colors">
                              {decidingId === a.id ? <Loader2 size={12} className="animate-spin" /> : <><CheckCircle2 size={12} /> Approve</>}
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => handleDecision(a.id, 'reject')} disabled={decidingId === a.id} className="transition-colors">
                              <XCircle size={12} /> Reject
                            </Button>
                          </div>
                        )}
                        {!isPending && a.decided_by && (
                          <span className="text-xs text-muted-foreground">by {a.decided_by}</span>
                        )}
                      </div>
                    </div>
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
