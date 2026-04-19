import { useEffect, useState, useMemo, useCallback, useRef } from 'react';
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
  ChevronRight,
  Workflow,
  Zap,
  Timer,
  BarChart3,
  Eye,
  Search,
  MessageSquare,
  User,
  TrendingUp,
  CircleCheck,
  Download,
  ChevronLeft,
  X,
  ArrowUpDown,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { useApi } from '../api/useApi';
import type { ApprovalOut } from '../api/types';
import { authedFetch } from '../lib/authedFetch';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { cn } from '../lib/utils';

// ── Priority System ──

type PriorityLevel = 'critical' | 'high' | 'normal';

function getPriority(a: ApprovalOut): PriorityLevel {
  if (a.reason === 'budget_exceeded') return 'critical';
  if (a.context_data?.projected_total && Number(a.context_data.projected_total) > 50) return 'critical';
  if (a.context_data?.projected_total && Number(a.context_data.projected_total) > 10) return 'high';
  if (a.reason === 'hitl_gate' && a.context_data?.projected_total && Number(a.context_data.projected_total) > 5) return 'high';
  return 'normal';
}

const priorityConfig: Record<PriorityLevel, { label: string; color: string; dotColor: string; badgeVariant: 'destructive' | 'warning' | 'info' }> = {
  critical: { label: 'Critical', color: 'text-red-500', dotColor: 'bg-red-500', badgeVariant: 'destructive' },
  high: { label: 'High', color: 'text-amber-500', dotColor: 'bg-amber-500', badgeVariant: 'warning' },
  normal: { label: 'Normal', color: 'text-blue-500', dotColor: 'bg-blue-500', badgeVariant: 'info' },
};

// ── SLA Timer ──

function getWaitTime(createdAt: string): { text: string; level: 'ok' | 'warning' | 'critical' } {
  const parsed = new Date(createdAt).getTime();
  const ms = Number.isNaN(parsed) ? 0 : Date.now() - parsed;
  const minutes = Math.floor(ms / 60000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);

  let text: string;
  if (days > 0) text = `${days}d ${hours % 24}h`;
  else if (hours > 0) text = `${hours}h ${minutes % 60}m`;
  else text = `${minutes}m`;

  let level: 'ok' | 'warning' | 'critical' = 'ok';
  if (hours >= 4) level = 'critical';
  else if (hours >= 1) level = 'warning';

  return { text, level };
}

const slaColors = {
  ok: 'text-muted-foreground',
  warning: 'text-amber-500',
  critical: 'text-red-500',
};

const slaBgColors = {
  ok: '',
  warning: 'bg-amber-500/10',
  critical: 'bg-red-500/10',
};

// ── Safe date formatter ──

function safeDate(d: string | null | undefined): Date | null {
  if (!d) return null;
  const parsed = new Date(d);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

// ── Main Component ──

export default function ApprovalsPage() {
  usePageTitle('Escalations');
  const [pending, setPending] = useState<ApprovalOut[]>([]);
  const [history, setHistory] = useState<ApprovalOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'pending' | 'history'>('pending');
  const [decidingId, setDecidingId] = useState<string | null>(null);
  const [batchDeciding, setBatchDeciding] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [filterType, setFilterType] = useState<'all' | 'budget' | 'review'>('all');
  const [historyFilter, setHistoryFilter] = useState<'all' | 'approved' | 'rejected'>('all');
  const [showFilters, setShowFilters] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [decisionNotes, setDecisionNotes] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'priority' | 'cost'>('newest');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [, setTick] = useState(0);
  // Per-card decision result so an approved escalation visibly transitions
  // to "executed" without waiting for the next list refresh. Keyed by
  // approval/escalation id. Cleared on tab switch or a fresh load().
  const [recentReplays, setRecentReplays] = useState<Record<string, { ok: boolean; status?: string; tool?: string; reason?: string }>>({});
  const api = useApi();
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  // Tick every 30s to update SLA timers
  useEffect(() => {
    const interval = setInterval(() => setTick(t => t + 1), 30000);
    return () => clearInterval(interval);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      // Fetch both workflow approvals AND governance escalations
      type ListResp = ApprovalOut[] | { items?: ApprovalOut[] };
      type Escalation = {
        id: string;
        agent_name?: string;
        ledger_entry_id?: string;
        action_type?: string;
        reason?: string;
        status?: string;
        decided_by?: string | null;
        decided_at?: string | null;
        created_at: string;
        action_detail?: Record<string, unknown>;
      };
      const [pRaw, allRaw, escRaw] = await Promise.all([
        api.approvals.listPending() as Promise<ListResp>,
        api.approvals.listAll() as Promise<ListResp>,
        authedFetch<{ escalations: Escalation[] }>('/api/governance/escalations').catch(() => ({ escalations: [] as Escalation[] })),
      ]);
      if (!mountedRef.current) return;
      const p: ApprovalOut[] = Array.isArray(pRaw) ? pRaw : pRaw.items ?? [];
      const all: ApprovalOut[] = Array.isArray(allRaw) ? allRaw : allRaw.items ?? [];

      // Convert governance escalations to ApprovalOut format
      const escalations: Escalation[] = escRaw?.escalations ?? [];
      const govApprovals: ApprovalOut[] = escalations.map((esc) => ({
        id: esc.id,
        workflow_id: '',
        workflow_name: esc.agent_name || 'AI Agent',
        run_id: esc.ledger_entry_id || '',
        node_id: esc.action_type || '',
        node_label: esc.action_type?.replace(/_/g, ' ') || '',
        reason: esc.reason || 'Governance escalation',
        status: esc.status === 'pending' ? 'pending' : esc.status === 'approved' ? 'approved' : 'rejected',
        decided_by: esc.decided_by || null,
        decided_at: esc.decided_at || null,
        created_at: esc.created_at,
        context_data: {
          workflow_name: esc.agent_name,
          action_type: esc.action_type,
          ...esc.action_detail,
          _governance_escalation: true,
          _escalation_id: esc.id,
        },
        timeout_seconds: 86400,
      }));

      // Merge: governance escalations + workflow approvals (deduplicate by ID)
      const existingIds = new Set(p.map(a => a.id));
      const newGovPending = govApprovals.filter(g => g.status === 'pending' && !existingIds.has(g.id));
      const mergedPending = [...newGovPending, ...p];

      const histExistingIds = new Set(all.map(a => a.id));
      const newGovHistory = govApprovals.filter(g => g.status !== 'pending' && !histExistingIds.has(g.id));
      const mergedHistory = [...all, ...newGovHistory].filter(a => a.status !== 'pending');

      setPending(mergedPending);
      setHistory(mergedHistory);
    } catch (e) {
      if (!mountedRef.current) return;
      setLoadError((e as Error).message || 'Failed to load approvals');
    } finally { if (mountedRef.current) setLoading(false); }
  }, [api.approvals]);

  useEffect(() => { load(); }, [load]);

  const handleDecision = async (id: string, action: 'approve' | 'reject') => {
    // Idempotency on the client: refuse a second submit while one is in
    // flight, and refuse if we already saw the server's reply for this id
    // (the card is in the "executed" state and a fresh decision must come
    // from a freshly loaded escalation).
    if (decidingId !== null || batchDeciding) return;
    if (recentReplays[id]) return;
    if (!guardDemo('approve requests')) return;
    setDecidingId(id);
    try {
      const notes = decisionNotes[id]?.trim() || undefined;
      // Check if this is a governance escalation
      const item = pending.find(p => p.id === id);
      const isGovEscalation = item?.context_data?._governance_escalation;
      if (isGovEscalation) {
        const endpoint = action === 'approve' ? 'approve' : 'reject';
        type EscResp = {
          escalation?: { status?: string };
          replay?: { ok?: boolean; status?: string; tool?: string; reason?: string; replayed?: boolean };
        };
        const resp = await authedFetch<EscResp>(`/api/governance/escalations/${id}/${endpoint}`, {
          method: 'POST',
          body: JSON.stringify({ notes: notes || '' }),
        });
        // Surface the replay outcome in-place so the user can confirm the
        // action actually executed (and re-clicks no-op visibly).
        if (action === 'approve' && resp?.replay) {
          setRecentReplays(prev => ({
            ...prev,
            [id]: {
              ok: Boolean(resp.replay?.ok),
              status: resp.replay?.status,
              tool: resp.replay?.tool,
              reason: resp.replay?.reason,
            },
          }));
        }
      } else {
        await api.approvals.decide(id, action, notes);
      }
      if (!mountedRef.current) return;
      setSelectedIds(prev => { const next = new Set(prev); next.delete(id); return next; });
      setDecisionNotes(prev => { const next = { ...prev }; delete next[id]; return next; });
      setExpandedId(null);
      toast({
        title: action === 'approve' ? 'Approval granted' : 'Request rejected',
        variant: action === 'approve' ? 'success' : 'warning',
      });
      load();
    } catch (e) {
      if (!mountedRef.current) return;
      if (import.meta.env.DEV) console.error('Approval decision failed:', e);
      setActionError((e as Error).message || 'Failed to process approval');
      toast({ title: 'Action failed', description: (e as Error).message, variant: 'destructive' });
    } finally { if (mountedRef.current) setDecidingId(null); }
  };

  const handleBatchDecision = async (action: 'approve' | 'reject') => {
    if (batchDeciding || decidingId !== null) return;
    if (!guardDemo('approve requests')) return;
    if (selectedIds.size === 0) return;
    setBatchDeciding(true);
    try {
      await Promise.all([...selectedIds].map(id => {
        const notes = decisionNotes[id]?.trim() || undefined;
        const item = pending.find(p => p.id === id);
        if (item?.context_data?._governance_escalation) {
          const endpoint = action === 'approve' ? 'approve' : 'reject';
          return authedFetch(`/api/governance/escalations/${id}/${endpoint}`, {
            method: 'POST',
            body: JSON.stringify({ notes: notes || '' }),
          });
        }
        return api.approvals.decide(id, action, notes);
      }));
      if (!mountedRef.current) return;
      const count = selectedIds.size;
      setSelectedIds(new Set());
      setDecisionNotes({});
      toast({
        title: `${count} ${count === 1 ? 'request' : 'requests'} ${action === 'approve' ? 'approved' : 'rejected'}`,
        variant: action === 'approve' ? 'success' : 'warning',
      });
      load();
    } catch (e) {
      if (!mountedRef.current) return;
      if (import.meta.env.DEV) console.error('Batch decision failed:', e);
      setActionError((e as Error).message || 'Failed to process batch decision');
      toast({ title: 'Batch action failed', description: (e as Error).message, variant: 'destructive' });
    } finally { if (mountedRef.current) setBatchDeciding(false); }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const items = tab === 'pending' ? pending : history;

  const filteredItems = useMemo(() => {
    let result = items;
    // Search filter
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(a =>
        String(a.context_data?.node_label || '').toLowerCase().includes(q) ||
        String(a.context_data?.workflow_name || '').toLowerCase().includes(q) ||
        (a.reason || '').toLowerCase().includes(q) ||
        (a.node_id || '').toLowerCase().includes(q) ||
        (a.notes || '').toLowerCase().includes(q)
      );
    }
    if (tab === 'pending') {
      if (filterType === 'budget') result = result.filter(a => a.reason === 'budget_exceeded');
      else if (filterType === 'review') result = result.filter(a => a.reason !== 'budget_exceeded');
    } else {
      if (historyFilter === 'approved') result = result.filter(a => a.status === 'approved');
      else if (historyFilter === 'rejected') result = result.filter(a => a.status === 'rejected');
      if (filterType === 'budget') result = result.filter(a => a.reason === 'budget_exceeded');
      else if (filterType === 'review') result = result.filter(a => a.reason !== 'budget_exceeded');
    }
    // Sort
    const priorityOrder: Record<PriorityLevel, number> = { critical: 0, high: 1, normal: 2 };
    result = [...result].sort((a, b) => {
      switch (sortBy) {
        case 'oldest': return (a.created_at || '').localeCompare(b.created_at || '');
        case 'priority': return priorityOrder[getPriority(a)] - priorityOrder[getPriority(b)];
        case 'cost': return (Number(b.context_data?.projected_total) || 0) - (Number(a.context_data?.projected_total) || 0);
        default: return (b.created_at || '').localeCompare(a.created_at || '');
      }
    });
    return result;
  }, [items, filterType, historyFilter, tab, searchQuery, sortBy]);

  // Pagination
  const PAGE_SIZE = 20;
  useEffect(() => { setPage(1); }, [tab, filterType, historyFilter, searchQuery, sortBy]);
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedItems = filteredItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const selectAll = () => {
    if (selectedIds.size === filteredItems.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredItems.map(a => a.id)));
    }
  };

  const handleExportApprovals = () => {
    const data = filteredItems;
    if (data.length === 0) return;
    const headers = ['ID', 'Status', 'Reason', 'Workflow', 'Node', 'Decided By', 'Notes', 'Reject Reason', 'Created At', 'Decided At'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = data.map(a => [
      esc(a.id),
      esc(a.status),
      esc(a.reason),
      esc(String(a.context_data?.workflow_name || '')),
      esc(String(a.context_data?.node_label || a.node_id || '')),
      esc(a.decided_by || ''),
      esc(a.notes || ''),
      esc(a.reject_reason || ''),
      esc(safeDate(a.created_at)?.toLocaleString() ?? ''),
      esc(safeDate(a.decided_at)?.toLocaleString() ?? ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `approvals-${tab}-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // ── Stats ──
  const approvedCount = history.filter(a => a.status === 'approved').length;
  const rejectedCount = history.filter(a => a.status === 'rejected').length;
  const totalDecided = approvedCount + rejectedCount;
  const approvalRate = totalDecided > 0 ? Math.round((approvedCount / totalDecided) * 100) : 0;

  const avgResponseMs = history.length > 0
    ? history.reduce((sum, a) => {
        if (a.decided_at && a.created_at) {
          const dt = safeDate(a.decided_at)?.getTime();
          const ct = safeDate(a.created_at)?.getTime();
          if (dt != null && ct != null) return sum + (dt - ct);
        }
        return sum;
      }, 0) / (history.filter(a => a.decided_at && safeDate(a.decided_at) != null).length || 1)
    : 0;
  const avgResponseMin = Math.round(avgResponseMs / 60000);

  const needsAttention = pending.filter(a => {
    const t = safeDate(a.created_at)?.getTime();
    return t != null && Date.now() - t > 3600000; // > 1 hour
  }).length;

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      <div className="mb-6 sm:mb-10">
        <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">Approvals</h1>
        <p className="text-sm sm:text-base text-muted-foreground mt-1">Review and approve agent actions before they execute</p>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 sm:gap-4 mb-6 sm:mb-10">
        {[
          { icon: Clock, label: 'Pending', value: pending.length, color: 'text-amber-500', bg: 'bg-amber-500/10' },
          { icon: AlertTriangle, label: 'Needs Attention', value: needsAttention, color: needsAttention > 0 ? 'text-red-500' : 'text-muted-foreground', bg: needsAttention > 0 ? 'bg-red-500/10' : 'bg-muted' },
          { icon: Timer, label: 'Avg Response', value: avgResponseMin > 0 ? `${avgResponseMin}m` : '--', color: 'text-blue-500', bg: 'bg-blue-500/10' },
          { icon: TrendingUp, label: 'Approval Rate', value: totalDecided > 0 ? `${approvalRate}%` : '--', color: 'text-emerald-500', bg: 'bg-emerald-500/10' },
          { icon: BarChart3, label: 'Total Decisions', value: totalDecided, color: 'text-stone-500', bg: 'bg-stone-500/10' },
        ].map(s => (
          <Card key={s.label}>
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center', s.bg)}>
                  <s.icon size={18} className={s.color} aria-hidden="true" />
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
                    <step.icon size={16} className="text-foreground" aria-hidden="true" />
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
        <div className="flex items-center gap-1 border-b border-border" role="tablist" aria-label="Approval tabs">
          {[
            { key: 'pending' as const, label: 'Pending', count: pending.length },
            { key: 'history' as const, label: 'History', count: history.length },
          ].map(t => (
            <button
              key={t.key}
              role="tab"
              aria-selected={tab === t.key}
              aria-controls={`tabpanel-${t.key}`}
              onClick={() => { setTab(t.key); setSelectedIds(new Set()); setExpandedId(null); setRecentReplays({}); }}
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
          {filteredItems.length > 0 && (
            <Button variant="outline" size="sm" onClick={handleExportApprovals} aria-label={`Export ${filteredItems.length} approvals as CSV`}>
              <Download size={12} aria-hidden="true" /> Export ({filteredItems.length})
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => setShowFilters(!showFilters)} aria-expanded={showFilters} aria-label="Toggle filters">
            <Filter size={12} aria-hidden="true" /> Filter <ChevronDown size={12} aria-hidden="true" />
          </Button>
        </div>
      </div>

      {/* Search + Sort */}
      <div className="flex gap-2 mb-6">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search by workflow, node, reason..."
            aria-label="Search approvals"
            className="w-full h-9 pl-9 pr-3 rounded-lg border bg-background text-sm text-foreground placeholder:text-muted-foreground outline-none focus:ring-2 focus:ring-ring transition-all"
          />
        </div>
        <div className="relative">
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort approvals"
            className="h-9 pl-8 pr-3 rounded-lg border bg-background text-sm text-foreground appearance-none cursor-pointer hover:border-muted-foreground/50 transition-colors"
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="priority">Priority</option>
            <option value="cost">Highest Cost</option>
          </select>
          <ArrowUpDown size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
        </div>
      </div>

      {/* Filter bar */}
      {showFilters && (
        <div className="flex items-center gap-2 mb-6 animate-fade-in flex-wrap" role="group" aria-label="Filter by type">
          {(['all', 'budget', 'review'] as const).map(f => (
            <button
              key={f}
              onClick={() => setFilterType(f)}
              aria-pressed={filterType === f}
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
          {tab === 'history' && (
            <>
              <div className="w-px h-5 bg-border mx-1" />
              {(['all', 'approved', 'rejected'] as const).map(f => (
                <button
                  key={f}
                  onClick={() => setHistoryFilter(f)}
                  aria-pressed={historyFilter === f}
                  className={cn(
                    'px-3 py-1.5 text-xs font-medium rounded-full border transition-colors capitalize',
                    historyFilter === f
                      ? 'bg-foreground text-background border-foreground'
                      : 'bg-transparent text-muted-foreground border-border hover:text-foreground hover:border-foreground',
                  )}
                >
                  {f === 'all' ? 'All outcomes' : f}
                </button>
              ))}
            </>
          )}
        </div>
      )}

      {/* Sticky Bulk Actions Toolbar */}
      {tab === 'pending' && selectedIds.size > 0 && (
        <div className="sticky top-4 z-20 flex items-center gap-3 mb-6 p-4 bg-background border border-border rounded-lg shadow-lg animate-fade-in">
          <span className="text-sm font-semibold">{selectedIds.size} selected</span>
          <div className="flex gap-2 ml-auto">
            <Button size="sm" onClick={() => handleBatchDecision('approve')} disabled={batchDeciding}>
              {batchDeciding ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <><CheckCircle2 size={12} aria-hidden="true" /> Approve Selected ({selectedIds.size})</>}
            </Button>
            <Button size="sm" variant="outline" onClick={() => handleBatchDecision('reject')} disabled={batchDeciding}>
              <XCircle size={12} aria-hidden="true" /> Reject Selected ({selectedIds.size})
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>
              Clear
            </Button>
          </div>
        </div>
      )}

      {actionError && (
        <div role="alert" aria-live="polite" className="flex items-center justify-between px-4 py-3 mb-4 rounded-lg bg-destructive/10 border border-destructive/20 text-sm text-destructive">
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)} aria-label="Dismiss error" className="p-1 hover:bg-destructive/10 rounded transition-colors"><X size={14} aria-hidden="true" /></button>
        </div>
      )}

      {/* Select all (pending tab only) */}
      {tab === 'pending' && filteredItems.length > 1 && (
        <div className="flex items-center gap-2 mb-4">
          <button onClick={selectAll} className="text-xs text-muted-foreground hover:text-foreground transition-colors" aria-label={selectedIds.size === filteredItems.length ? 'Deselect all approvals' : 'Select all approvals'}>
            {selectedIds.size === filteredItems.length ? 'Deselect all' : 'Select all'}
          </button>
        </div>
      )}

      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <Card key={i} className="rounded-xl border p-5">
              <div className="flex items-start gap-4">
                <div className="w-10 h-10 rounded-xl bg-muted animate-pulse shrink-0" />
                <div className="flex-1 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="h-4 w-1/3 bg-muted animate-pulse rounded" />
                    <div className="h-5 w-16 bg-muted animate-pulse rounded-full" />
                  </div>
                  <div className="h-3 w-2/3 bg-muted animate-pulse rounded" />
                  <div className="flex items-center gap-4 pt-1">
                    <div className="h-3 w-24 bg-muted animate-pulse rounded" />
                    <div className="h-3 w-20 bg-muted animate-pulse rounded" />
                    <div className="h-3 w-16 bg-muted animate-pulse rounded" />
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  <div className="h-8 w-20 bg-muted animate-pulse rounded-lg" />
                  <div className="h-8 w-20 bg-muted animate-pulse rounded-lg" />
                </div>
              </div>
            </Card>
          ))}
        </div>
      ) : loadError ? (
        <div className="text-center py-20">
          <Shield size={28} className="text-destructive/30 mx-auto mb-4" aria-hidden="true" />
          <h3 className="text-lg font-semibold mb-2">Failed to load</h3>
          <p className="text-sm text-muted-foreground mb-4" role="alert">{loadError}</p>
          <Button onClick={load}>Try again</Button>
        </div>
      ) : filteredItems.length === 0 ? (
        /* Empty State */
        tab === 'pending' ? (
          <div className="text-center py-20 max-w-md mx-auto">
            <div className="w-20 h-20 bg-emerald-500/10 rounded-2xl flex items-center justify-center mx-auto mb-6">
              <CircleCheck size={36} className="text-emerald-500" aria-hidden="true" />
            </div>
            <h3 className="text-xl font-semibold mb-2">All clear</h3>
            <p className="text-sm text-muted-foreground mb-8">
              No pending approvals right now. Your agents are running smoothly. When an AI action requires review, it will appear here.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
              {[
                { icon: Shield, title: 'Review Gates', desc: 'Add approval gates to sensitive workflow nodes' },
                { icon: DollarSign, title: 'Budget Gates', desc: 'Auto-pause when projected cost exceeds limit' },
                { icon: BarChart3, title: 'Full Audit', desc: 'Every decision logged with reviewer and timestamp' },
              ].map(item => (
                <Card key={item.title}>
                  <CardContent className="p-4">
                    <item.icon size={16} className="text-muted-foreground mb-2" aria-hidden="true" />
                    <p className="text-xs font-medium mb-1">{item.title}</p>
                    <p className="text-[10px] text-muted-foreground">{item.desc}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        ) : (
          <div className="text-center py-20 max-w-md mx-auto">
            <div className="w-16 h-16 bg-muted rounded-2xl flex items-center justify-center mx-auto mb-5">
              <Shield size={28} className="text-muted-foreground" aria-hidden="true" />
            </div>
            <h3 className="text-lg font-semibold mb-2">
              {historyFilter !== 'all' ? `No ${historyFilter} approvals` : 'No history yet'}
            </h3>
            <p className="text-sm text-muted-foreground">
              {historyFilter !== 'all'
                ? `No approvals with "${historyFilter}" outcome found. Try changing the filter.`
                : 'Decisions you make on pending approvals will appear in this history.'}
            </p>
          </div>
        )
      ) : (
        <div className="space-y-3">
          {paginatedItems.map((a, i) => {
            const isPending = a.status === 'pending';
            const isBudget = a.reason === 'budget_exceeded';
            const priority = getPriority(a);
            const pCfg = priorityConfig[priority];
            const isSelected = selectedIds.has(a.id);
            const isExpanded = expandedId === a.id;
            const waitTime = isPending ? getWaitTime(a.created_at) : null;
            const responseTime = !isPending && a.decided_at && a.created_at
              ? (() => { const dt = safeDate(a.decided_at)?.getTime(); const ct = safeDate(a.created_at)?.getTime(); return dt != null && ct != null ? Math.round((dt - ct) / 60000) : null; })()
              : null;

            return (
              <Card
                key={a.id}
                className={cn(
                  'animate-fade-in transition-all',
                  isSelected && 'ring-1 ring-primary',
                  isExpanded && 'ring-1 ring-border shadow-md',
                )}
                style={{ animationDelay: `${i * 40}ms` }}
              >
                <CardContent className="p-0">
                  {/* Main Row — clickable to expand */}
                  <div
                    className="p-5 cursor-pointer hover:bg-muted/30 transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none rounded-t-xl"
                    role="button"
                    tabIndex={0}
                    aria-expanded={isExpanded}
                    aria-label={`${String(a.context_data?.node_label || 'Approval')} — ${isPending ? `pending, ${pCfg.label} priority` : a.status}`}
                    onClick={(e) => {
                      // Don't expand when clicking buttons/inputs
                      if ((e.target as HTMLElement).closest('button, input, textarea, a')) return;
                      setExpandedId(isExpanded ? null : a.id);
                    }}
                    onKeyDown={(e: React.KeyboardEvent) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !(e.target as HTMLElement).closest('button, input, textarea, a')) {
                        e.preventDefault();
                        setExpandedId(isExpanded ? null : a.id);
                      }
                    }}
                  >
                    <div className="flex items-start gap-4">
                      {/* Selection checkbox for pending */}
                      {tab === 'pending' && (
                        <button
                          onClick={(e) => { e.stopPropagation(); toggleSelect(a.id); }}
                          aria-label={`${isSelected ? 'Deselect' : 'Select'} approval for ${String(a.context_data?.node_label || a.id.slice(0, 8))}`}
                          aria-pressed={isSelected}
                          className={cn(
                            'w-5 h-5 rounded border flex items-center justify-center shrink-0 mt-0.5 transition-colors',
                            isSelected ? 'bg-primary border-primary text-primary-foreground' : 'border-border hover:border-foreground',
                          )}
                        >
                          {isSelected && <CheckCircle2 size={12} aria-hidden="true" />}
                        </button>
                      )}

                      {/* Expand indicator */}
                      <div className="shrink-0 mt-0.5">
                        <ChevronRight size={14} className={cn('text-muted-foreground transition-transform', isExpanded && 'rotate-90')} aria-hidden="true" />
                      </div>

                      <div className="flex-1 min-w-0">
                        {/* Header row */}
                        <div className="flex items-start justify-between mb-2">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-1 flex-wrap">
                              {isBudget ? <DollarSign size={14} className="text-amber-500" aria-hidden="true" /> : <Shield size={14} className="text-muted-foreground" aria-hidden="true" />}
                              <p className="text-sm font-medium truncate">{String(a.context_data?.node_label || 'Approval required')}</p>
                              {/* Priority badge */}
                              {isPending && (
                                <Badge variant={pCfg.badgeVariant} className="text-[10px] px-1.5 py-0">
                                  <span className={cn('w-1.5 h-1.5 rounded-full mr-1', pCfg.dotColor)} aria-hidden="true" />
                                  {pCfg.label}
                                </Badge>
                              )}
                            </div>
                            <div className="flex items-center gap-3 text-xs text-muted-foreground">
                              <span className="flex items-center gap-1">
                                <Workflow size={10} aria-hidden="true" />
                                {String(a.context_data?.workflow_name || a.run_id.slice(0, 12))}
                              </span>
                              {/* SLA Timer for pending items */}
                              {waitTime && (
                                <span className={cn(
                                  'flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-medium',
                                  slaColors[waitTime.level],
                                  slaBgColors[waitTime.level],
                                )}>
                                  <Timer size={10} aria-hidden="true" />
                                  Waiting {waitTime.text}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0 ml-2">
                            {!isPending && (
                              <Badge variant={a.status === 'approved' ? 'success' : a.status === 'rejected' ? 'destructive' : 'secondary'}>
                                {a.status === 'approved' ? <><CheckCircle2 size={10} aria-hidden="true" /> Approved</> : a.status === 'rejected' ? <><XCircle size={10} aria-hidden="true" /> Rejected</> : a.status}
                              </Badge>
                            )}
                            <Badge variant={isBudget ? 'warning' : 'secondary'}>{isBudget ? 'Budget' : 'Review'}</Badge>
                          </div>
                        </div>

                        {/* Budget cost bar (always visible for budget items) */}
                        {Boolean(isBudget && a.context_data?.projected_total != null) && (
                          <div className="bg-muted rounded-lg px-3 py-2 mb-2">
                            <div className="flex items-center justify-between">
                              <span className="text-xs text-muted-foreground">Projected cost</span>
                              <span className="text-xs font-mono font-medium">
                                ${(Number(a.context_data.projected_total) || 0).toFixed(2)} / ${(Number(a.context_data.budget_limit) || 0).toFixed(2)} limit
                              </span>
                            </div>
                            <div className="mt-1.5 h-1.5 bg-background rounded-full overflow-hidden" role="progressbar" aria-valuenow={Number(a.context_data.projected_total) || 0} aria-valuemin={0} aria-valuemax={Number(a.context_data.budget_limit) || 0} aria-label={`Budget usage: $${(Number(a.context_data.projected_total) || 0).toFixed(2)} of $${(Number(a.context_data.budget_limit) || 0).toFixed(2)}`}>
                              <div
                                className={cn(
                                  'h-full rounded-full transition-all',
                                  Number(a.context_data.budget_limit) > 0 && Number(a.context_data.projected_total) / Number(a.context_data.budget_limit) > 0.8 ? 'bg-red-500' : 'bg-amber-500',
                                )}
                                style={{ width: `${Number(a.context_data.budget_limit) > 0 ? Math.min((Number(a.context_data.projected_total) / Number(a.context_data.budget_limit)) * 100, 100) : 0}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {/* Footer — timestamp + quick actions */}
                        <div className="flex items-center justify-between mt-2">
                          <span className="text-xs text-muted-foreground flex items-center gap-1">
                            <Clock size={10} aria-hidden="true" /> {safeDate(a.created_at)?.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) ?? a.created_at}
                            {/* History: show decision info */}
                            {!isPending && a.decided_by && (
                              <>
                                <span className="mx-1">·</span>
                                <User size={10} aria-hidden="true" />
                                <span>{a.decided_by}</span>
                                {responseTime !== null && (
                                  <>
                                    <span className="mx-1">·</span>
                                    <Timer size={10} aria-hidden="true" />
                                    <span>{responseTime}m response</span>
                                  </>
                                )}
                              </>
                            )}
                          </span>
                          {isPending && !isExpanded && !recentReplays[a.id] && (
                            <div className="flex gap-2">
                              <Button size="sm" onClick={(e) => { e.stopPropagation(); handleDecision(a.id, 'approve'); }} disabled={decidingId === a.id || Boolean(recentReplays[a.id])} className="transition-colors">
                                {decidingId === a.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <><CheckCircle2 size={12} aria-hidden="true" /> Approve</>}
                              </Button>
                              <Button size="sm" variant="outline" onClick={(e) => { e.stopPropagation(); handleDecision(a.id, 'reject'); }} disabled={decidingId === a.id || Boolean(recentReplays[a.id])} className="transition-colors">
                                <XCircle size={12} aria-hidden="true" /> Reject
                              </Button>
                            </div>
                          )}
                          {recentReplays[a.id] && (
                            <Badge variant={recentReplays[a.id].ok ? 'success' : 'destructive'} className="text-[10px]">
                              {recentReplays[a.id].ok
                                ? <><CheckCircle2 size={10} aria-hidden="true" /> Executed</>
                                : <><XCircle size={10} aria-hidden="true" /> Replay {recentReplays[a.id].status || 'failed'}</>}
                            </Badge>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Expanded Detail Section */}
                  {isExpanded && (
                    <div className="border-t border-border px-5 py-4 bg-muted/20 animate-fade-in">
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                        {/* Left: Context details */}
                        <div className="space-y-3">
                          <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Details</h4>
                          <div className="space-y-2">
                            <DetailRow label="Workflow" value={String(a.context_data?.workflow_name || 'Unknown')} />
                            <DetailRow label="Node" value={String(a.context_data?.node_label || a.node_id)} />
                            <DetailRow label="Trigger Reason" value={a.reason === 'budget_exceeded' ? 'Budget limit exceeded' : a.reason === 'hitl_gate' ? 'Human-in-the-loop gate' : a.reason} />
                            <DetailRow label="Run ID" value={a.run_id.slice(0, 20)} mono />
                            <DetailRow label="Created" value={safeDate(a.created_at)?.toLocaleString() ?? a.created_at} />
                            {a.decided_by && <DetailRow label="Decided by" value={a.decided_by} />}
                            {a.decided_at && <DetailRow label="Decided at" value={safeDate(a.decided_at)?.toLocaleString() ?? a.decided_at} />}
                          </div>

                          {/* Cost info if available */}
                          {Boolean(a.context_data?.projected_total != null) && (
                            <div className="space-y-2 pt-2 border-t border-border">
                              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Cost Info</h4>
                              {Boolean(a.context_data.current_cost != null) && <DetailRow label="Current cost" value={`$${(Number(a.context_data.current_cost) || 0).toFixed(2)}`} />}
                              {Boolean(a.context_data.estimated_additional != null) && <DetailRow label="Est. additional" value={`$${(Number(a.context_data.estimated_additional) || 0).toFixed(2)}`} />}
                              <DetailRow label="Projected total" value={`$${(Number(a.context_data.projected_total) || 0).toFixed(2)}`} />
                              {Boolean(a.context_data.budget_limit != null) && <DetailRow label="Budget limit" value={`$${(Number(a.context_data.budget_limit) || 0).toFixed(2)}`} />}
                            </div>
                          )}
                        </div>

                        {/* Right: AI output + context */}
                        <div className="space-y-3">
                          {/* AI output preview */}
                          {Boolean(a.context_data?.ai_output_preview != null) && (
                            <div>
                              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">AI Output Preview</h4>
                              <div className="bg-muted rounded-lg px-3 py-2 border-l-2 border-primary">
                                <p className="text-xs text-foreground whitespace-pre-wrap">{String(a.context_data.ai_output_preview)}</p>
                              </div>
                            </div>
                          )}

                          {/* Approval message */}
                          {Boolean(a.context_data?.approval_message != null) && (
                            <div>
                              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Approval Message</h4>
                              <div className="bg-muted rounded-lg px-3 py-2">
                                <p className="text-xs text-muted-foreground">{String(a.context_data.approval_message)}</p>
                              </div>
                            </div>
                          )}

                          {/* Accumulated context */}
                          {a.context_data?.accumulated_context && typeof a.context_data.accumulated_context === 'object' && (
                            <div>
                              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Context Data</h4>
                              <div className="bg-muted rounded-lg px-3 py-2 space-y-1">
                                {Object.entries(a.context_data.accumulated_context as Record<string, unknown>).map(([key, val]) => (
                                  <DetailRow key={key} label={key.replace(/_/g, ' ')} value={String(val)} />
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Decision notes from history */}
                          {!isPending && a.context_data?.decision_notes && (
                            <div>
                              <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">Decision Notes</h4>
                              <div className="bg-muted rounded-lg px-3 py-2 flex items-start gap-2">
                                <MessageSquare size={12} className="text-muted-foreground mt-0.5 shrink-0" aria-hidden="true" />
                                <p className="text-xs text-foreground">{String(a.context_data.decision_notes)}</p>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Decision notes input + actions for pending */}
                      {isPending && (
                        <div className="border-t border-border pt-4 space-y-3">
                          <div>
                            <label className="text-xs font-medium text-muted-foreground mb-1.5 block flex items-center gap-1">
                              <MessageSquare size={10} aria-hidden="true" /> Decision note (optional)
                            </label>
                            <textarea
                              value={decisionNotes[a.id] || ''}
                              onChange={(e) => setDecisionNotes(prev => ({ ...prev, [a.id]: e.target.value }))}
                              placeholder="Add a reason or context for your decision..."
                              aria-label="Decision note"
                              className="w-full px-3 py-2 text-sm bg-background border border-border rounded-lg resize-none focus:outline-none focus:ring-1 focus:ring-ring placeholder:text-muted-foreground/50"
                              rows={2}
                              onClick={(e) => e.stopPropagation()}
                            />
                          </div>
                          <div className="flex gap-2 justify-end">
                            <Button size="sm" onClick={() => handleDecision(a.id, 'approve')} disabled={decidingId === a.id || Boolean(recentReplays[a.id])}>
                              {decidingId === a.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <><CheckCircle2 size={12} aria-hidden="true" /> Approve</>}
                            </Button>
                            <Button size="sm" variant="outline" onClick={() => handleDecision(a.id, 'reject')} disabled={decidingId === a.id || Boolean(recentReplays[a.id])}>
                              <XCircle size={12} aria-hidden="true" /> Reject
                            </Button>
                          </div>
                          {recentReplays[a.id] && (
                            <div className="flex items-center gap-2 justify-end mt-2 text-xs">
                              <Badge variant={recentReplays[a.id].ok ? 'success' : 'destructive'}>
                                {recentReplays[a.id].ok
                                  ? <><CheckCircle2 size={10} aria-hidden="true" /> {recentReplays[a.id].tool} executed</>
                                  : <><XCircle size={10} aria-hidden="true" /> Replay {recentReplays[a.id].status || 'failed'}</>}
                              </Badge>
                              {recentReplays[a.id].reason && (
                                <span className="text-muted-foreground">{recentReplays[a.id].reason}</span>
                              )}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {!loading && filteredItems.length > PAGE_SIZE && (
        <nav aria-label="Approvals pagination" className="flex items-center justify-between mt-6">
          <p className="text-xs text-muted-foreground">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredItems.length)} of {filteredItems.length}
          </p>
          <div className="flex items-center gap-1">
            <Button variant="ghost" size="sm" className="h-7 w-7 p-0" disabled={safePage <= 1} onClick={() => setPage(Math.max(1, safePage - 1))} aria-label="Previous page">
              <ChevronLeft size={14} aria-hidden="true" />
            </Button>
            <span className="text-xs px-2 text-muted-foreground">Page {safePage} of {totalPages}</span>
            <Button variant="ghost" size="sm" className="h-7 w-7 p-0" disabled={safePage >= totalPages} onClick={() => setPage(Math.min(totalPages, safePage + 1))} aria-label="Next page">
              <ChevronRight size={14} aria-hidden="true" />
            </Button>
          </div>
        </nav>
      )}
    </div>
  );
}

// ── Helper Components ──

function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-2">
      <span className="text-xs text-muted-foreground capitalize shrink-0">{label}</span>
      <span className={cn('text-xs text-foreground text-right truncate', mono && 'font-mono')}>{value}</span>
    </div>
  );
}
