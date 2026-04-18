import { useState, useEffect, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  Database, Search, Download, RefreshCw, ChevronDown, ChevronRight,
  Activity, BookOpen, DollarSign, AlertTriangle, Shield, Loader2,
  TrendingUp, Cpu, XCircle, Clock, ArrowRight, ExternalLink,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { cn } from '../lib/utils';

/* ── Types ── */

type DataSource = 'agent-runs' | 'action-logs' | 'ledger' | 'violations' | 'escalations';

interface DataSourceDef {
  id: DataSource;
  label: string;
  icon: typeof Database;
  description: string;
  endpoint: string;
  responseKey: string;
}

const DATA_SOURCES: DataSourceDef[] = [
  { id: 'agent-runs', label: 'Agent Runs', icon: Activity, description: 'Every agent execution with steps, cost, tokens, and outcome', endpoint: '/api/agents', responseKey: 'agents' },
  { id: 'action-logs', label: 'Action Logs', icon: Shield, description: 'Step-by-step tool calls, AI reasoning, and governance decisions', endpoint: '/api/agents', responseKey: 'agents' },
  { id: 'ledger', label: 'Governance Ledger', icon: BookOpen, description: 'Every authorization decision — allowed, denied, or escalated', endpoint: '/api/governance/ledger?limit=200', responseKey: 'entries' },
  { id: 'violations', label: 'Policy Violations', icon: AlertTriangle, description: 'Every time a governance policy was triggered', endpoint: '/api/governance/policies/violations?limit=200', responseKey: 'violations' },
  { id: 'escalations', label: 'Escalations', icon: Clock, description: 'Actions that required human approval', endpoint: '/api/governance/escalations?limit=200', responseKey: 'escalations' },
];

interface SummaryStats {
  totalRuns: number;
  totalCost: number;
  errorRate: number;
  failedRuns: number;
  totalActions: number;
  deniedActions: number;
  escalatedActions: number;
  mostActiveAgent: string;
  recentViolations: number;
}

/* ── Helpers ── */

function timeAgo(dateStr: string): string {
  if (!dateStr) return '';
  const parsed = new Date(dateStr).getTime();
  if (isNaN(parsed)) return '';
  const diff = Date.now() - parsed;
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

function describeAction(actionType: string): string {
  if (!actionType) return '';
  const parts = actionType.split('.');
  const app = parts[0]?.replace(/_/g, ' ') || '';
  const action = parts[1]?.replace(/_/g, ' ') || '';
  return action ? `${app} \u2014 ${action}` : app;
}

function describeStatus(status: string): { label: string; color: string } {
  switch (status) {
    case 'completed': case 'authorized': case 'approved': case 'success':
      return { label: status === 'authorized' ? 'Allowed' : status === 'approved' ? 'Approved' : 'Completed', color: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10' };
    case 'failed': case 'denied': case 'rejected': case 'error':
      return { label: status === 'denied' ? 'Blocked' : status === 'rejected' ? 'Rejected' : 'Failed', color: 'text-red-600 dark:text-red-400 bg-red-500/10' };
    case 'escalated': case 'pending': case 'running': case 'awaiting_approval':
      return { label: status === 'escalated' ? 'Needs approval' : status === 'running' ? 'Running' : status === 'awaiting_approval' ? 'Awaiting approval' : 'Pending', color: 'text-amber-600 dark:text-amber-400 bg-amber-500/10' };
    case 'killed':
      return { label: 'Killed', color: 'text-red-600 dark:text-red-400 bg-red-500/10' };
    default:
      return { label: status.replace(/_/g, ' '), color: 'text-muted-foreground bg-muted' };
  }
}

/* ── Summary Stat Card ── */

function StatCard({ icon: Icon, label, value, sub, color = 'text-primary', to }: {
  icon: typeof Activity; label: string; value: string | number; sub?: string; color?: string; to?: string;
}) {
  const content = (
    <Card className={cn('hover:shadow-md hover:-translate-y-px transition-all', to && 'cursor-pointer')}>
      <CardContent className="p-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-muted flex items-center justify-center shrink-0">
            <Icon size={16} className={color} />
          </div>
          <div className="min-w-0">
            <p className="text-lg font-semibold text-foreground leading-tight">{value}</p>
            <p className="text-xs text-muted-foreground">{label}</p>
            {sub && <p className="text-[10px] text-muted-foreground/60">{sub}</p>}
          </div>
        </div>
      </CardContent>
    </Card>
  );
  if (to) return <Link to={to}>{content}</Link>;
  return content;
}

/* ── Data Row ── */

function DataRow({ row, expanded, onToggle, source }: {
  row: Record<string, unknown>; expanded: boolean; onToggle: () => void; source: DataSource;
}) {
  const id = String(row.id || '').slice(0, 8);
  const name = (row.agent_name || row.name || row.policy_name || '') as string;
  const actionType = (row.action_type || row.tool_name || '') as string;
  const status = (row.status || row.authorization_result || row.result || '') as string;
  const cost = typeof row.cost_usd === 'number' ? row.cost_usd : (typeof row.total_cost === 'number' ? row.total_cost : (typeof row.cost === 'number' ? row.cost : null));
  const time = (row.created_at || row.started_at || '') as string;
  const reason = (row.authorization_reason || row.reason || row.error_message || '') as string;
  const agentId = (row.agent_id || '') as string;
  const { label: statusLabel, color: statusColor } = describeStatus(status);

  // Human-readable display name
  const displayName = source === 'action-logs'
    ? (actionType ? describeAction(actionType) : name || 'Action')
    : source === 'ledger'
    ? (actionType ? describeAction(actionType) : 'Decision')
    : (name || actionType || 'Record');

  return (
    <div className="border-b border-border/50 last:border-0">
      <button onClick={onToggle} className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition-colors text-left">
        {expanded ? <ChevronDown size={12} className="text-muted-foreground shrink-0" /> : <ChevronRight size={12} className="text-muted-foreground shrink-0" />}
        <span className="text-xs font-mono text-muted-foreground w-16 shrink-0">{id}</span>
        <div className="flex-1 min-w-0">
          <span className="text-sm text-foreground truncate block">{displayName}</span>
          {name && source !== 'agent-runs' && <span className="text-[10px] text-muted-foreground">{name}</span>}
        </div>
        {status && <span className={cn('text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0', statusColor)}>{statusLabel}</span>}
        {cost !== null && cost > 0 && <span className="text-xs font-mono text-muted-foreground shrink-0">${cost.toFixed(4)}</span>}
        {time && <span className="text-xs text-muted-foreground shrink-0">{timeAgo(time)}</span>}
      </button>
      {expanded && (
        <div className="px-4 pb-4 pl-12">
          {/* Human-readable summary */}
          {reason && status !== 'authorized' && status !== 'completed' && status !== 'success' && (
            <div className={cn('rounded-lg px-3 py-2 mb-3 text-xs', statusColor)}>
              {reason}
            </div>
          )}

          {/* Cross-links */}
          <div className="flex gap-2 mb-3">
            {agentId && (
              <Link to={`/agents/${agentId}/governance`} className="inline-flex items-center gap-1 text-[10px] text-primary hover:underline">
                <ExternalLink size={10} /> View agent governance
              </Link>
            )}
            {row.run_id as string && (
              <Link to={`/runs?run=${row.run_id}`} className="inline-flex items-center gap-1 text-[10px] text-primary hover:underline">
                <ExternalLink size={10} /> View full run
              </Link>
            )}
          </div>

          {/* Field-by-field detail */}
          <div className="bg-muted/30 rounded-lg p-4 space-y-2">
            {Object.entries(row).map(([key, value]) => {
              if (value === null || value === undefined || value === '') return null;
              // Skip internal fields
              if (key === 'integrity_hash' || key === 'input_hash' || key === 'output_hash') return null;
              const displayValue = typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);
              const isLong = displayValue.length > 120;
              const humanKey = key.replace(/_/g, ' ');
              return (
                <div key={key} className="flex gap-3">
                  <span className="text-xs font-medium text-muted-foreground min-w-[130px] shrink-0">{humanKey}</span>
                  {isLong ? (
                    <pre className="text-xs text-foreground font-mono bg-background rounded p-2 overflow-x-auto max-h-32 flex-1 whitespace-pre-wrap">{displayValue}</pre>
                  ) : (
                    <span className="text-xs text-foreground break-all">{displayValue}</span>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Main Page ── */

export default function DataExplorerPage() {
  usePageTitle('Data Explorer');
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSource = (searchParams.get('source') as DataSource) || 'agent-runs';

  const [source, setSource] = useState<DataSource>(DATA_SOURCES.some(s => s.id === initialSource) ? initialSource : 'agent-runs');
  const [data, setData] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') || '');
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState(0);
  const [stats, setStats] = useState<SummaryStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(true);

  // Update URL when source changes
  const handleSourceChange = (s: DataSource) => {
    setSource(s);
    setSearchParams(prev => { prev.set('source', s); return prev; });
  };

  // Keep source state in sync with ?source= query param so StatCard <Link>
  // clicks (which update the URL but not local state) actually switch tabs.
  useEffect(() => {
    const urlSource = searchParams.get('source') as DataSource | null;
    if (urlSource && DATA_SOURCES.some(s => s.id === urlSource) && urlSource !== source) {
      setSource(urlSource);
    }
  }, [searchParams, source]);

  // Load summary stats (all sources at once)
  const loadStats = useCallback(async () => {
    setStatsLoading(true);
    try {
      const [agentsResp, ledgerResp] = await Promise.all([
        authedFetch<{ agents: { id: string; name: string; total_actions: number; total_violations: number }[] }>('/api/agents').catch(() => ({ agents: [] })),
        authedFetch<{ entries: { authorization_result: string; cost_usd: number; agent_name: string }[]; total: number }>('/api/governance/ledger?limit=500').catch(() => ({ entries: [], total: 0 })),
      ]);

      const agents = agentsResp.agents || [];
      const ledger = ledgerResp.entries || [];

      // Gather all runs
      let totalRuns = 0;
      let totalCost = 0;
      let failedRuns = 0;
      const agentRunCounts: Record<string, number> = {};
      await Promise.all(
        agents.slice(0, 15).map(async (agent) => {
          try {
            const runsResp = await authedFetch<{ runs: { status: string; total_cost: number }[]; total: number }>(`/api/agents/${agent.id}/runs?limit=50`);
            const runs = runsResp?.runs || [];
            totalRuns += runs.length;
            for (const r of runs) {
              totalCost += r.total_cost || 0;
              if (r.status === 'failed' || r.status === 'killed') failedRuns++;
            }
            agentRunCounts[agent.name || agent.id] = runs.length;
          } catch { /* skip */ }
        })
      );

      const deniedActions = ledger.filter(e => e.authorization_result === 'denied').length;
      const escalatedActions = ledger.filter(e => e.authorization_result === 'escalated').length;
      const totalActions = ledger.length;
      const mostActive = Object.entries(agentRunCounts).sort((a, b) => b[1] - a[1])[0];
      const recentViolations = agents.reduce((sum, a) => sum + (a.total_violations || 0), 0);

      setStats({
        totalRuns,
        totalCost,
        errorRate: totalRuns > 0 ? failedRuns / totalRuns : 0,
        failedRuns,
        totalActions,
        deniedActions,
        escalatedActions,
        mostActiveAgent: mostActive ? mostActive[0] : 'None yet',
        recentViolations,
      });
    } catch {
      // Stats are non-critical
    } finally {
      setStatsLoading(false);
    }
  }, []);

  // Load data for selected source
  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    setData([]);
    setExpandedRow(null);

    try {
      if (source === 'agent-runs') {
        const agentsResp = await authedFetch<{ agents: { id: string; name: string }[] }>('/api/agents');
        const allRuns: Record<string, unknown>[] = [];
        await Promise.all(
          (agentsResp?.agents || []).slice(0, 20).map(async (agent) => {
            try {
              const runsResp = await authedFetch<{ runs: Record<string, unknown>[] }>(`/api/agents/${agent.id}/runs?limit=30`);
              for (const r of runsResp?.runs || []) allRuns.push({ ...r, agent_name: agent.name });
            } catch { /* skip */ }
          })
        );
        allRuns.sort((a, b) => new Date(b.started_at as string).getTime() - new Date(a.started_at as string).getTime());
        setData(allRuns);
        setTotalCount(allRuns.length);
      } else if (source === 'action-logs') {
        const agentsResp = await authedFetch<{ agents: { id: string; name: string }[] }>('/api/agents');
        const allLogs: Record<string, unknown>[] = [];
        await Promise.all(
          (agentsResp?.agents || []).slice(0, 10).map(async (agent) => {
            try {
              const logsResp = await authedFetch<{ action_logs: Record<string, unknown>[] }>(`/api/agents/${agent.id}/action-logs?limit=50`);
              for (const l of logsResp?.action_logs || []) allLogs.push({ ...l, agent_name: agent.name });
            } catch { /* skip */ }
          })
        );
        allLogs.sort((a, b) => new Date(b.created_at as string).getTime() - new Date(a.created_at as string).getTime());
        setData(allLogs);
        setTotalCount(allLogs.length);
      } else {
        const sourceDef = DATA_SOURCES.find(s => s.id === source)!;
        const resp = await authedFetch<Record<string, unknown>>(sourceDef.endpoint);
        const items = (resp[sourceDef.responseKey] || resp.data || []) as Record<string, unknown>[];
        setData(Array.isArray(items) ? items : []);
        setTotalCount((resp.total as number) || items.length);
      }
    } catch (err) {
      setError((err as Error).message || 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, [source]);

  useEffect(() => { loadStats(); }, [loadStats]);
  useEffect(() => { loadData(); }, [loadData]);

  const filtered = data.filter(row => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return Object.values(row).some(v => String(v).toLowerCase().includes(q));
  });

  const handleExport = () => {
    if (filtered.length === 0) return;
    const csv = [
      Object.keys(filtered[0]).join(','),
      ...filtered.map(row =>
        Object.values(row).map(v =>
          typeof v === 'object' ? `"${JSON.stringify(v).replace(/"/g, '""')}"` : `"${String(v).replace(/"/g, '""')}"`
        ).join(',')
      ),
    ].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `stryda-${source}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: `Exported ${filtered.length} rows as CSV`, variant: 'success' });
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6 animate-fade-in">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-semibold text-foreground tracking-tight flex items-center gap-2">
          <Database size={22} /> Data Explorer
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Everything your agents have done, every decision made, every cost incurred. All retained forever.
        </p>
      </div>

      {/* Summary stats */}
      {statsLoading ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i}><CardContent className="p-4"><div className="h-14 bg-muted animate-pulse rounded" /></CardContent></Card>
          ))}
        </div>
      ) : stats && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <StatCard
            icon={Activity} label="Total Runs" value={stats.totalRuns}
            sub={`${stats.failedRuns} failed`} color="text-blue-500"
            to="/data-explorer?source=agent-runs"
          />
          <StatCard
            icon={DollarSign} label="Total Cost" value={`$${(stats.totalCost ?? 0).toFixed(2)}`}
            sub="all time" color="text-emerald-500"
          />
          <StatCard
            icon={XCircle} label="Error Rate"
            value={`${(stats.errorRate * 100).toFixed(1)}%`}
            sub={`${stats.failedRuns} of ${stats.totalRuns} runs`}
            color={stats.errorRate > 0.2 ? 'text-red-500' : stats.errorRate > 0.05 ? 'text-amber-500' : 'text-emerald-500'}
            to="/data-explorer?source=agent-runs"
          />
          <StatCard
            icon={Shield} label="Denied Actions" value={stats.deniedActions}
            sub={`${stats.escalatedActions} escalated`} color="text-red-500"
            to="/data-explorer?source=ledger"
          />
          <StatCard
            icon={AlertTriangle} label="Violations" value={stats.recentViolations}
            sub="policy triggers" color="text-amber-500"
            to="/data-explorer?source=violations"
          />
          <StatCard
            icon={Cpu} label="Most Active" value={stats.mostActiveAgent.length > 12 ? stats.mostActiveAgent.slice(0, 12) + '...' : stats.mostActiveAgent}
            sub="agent by runs" color="text-violet-500"
          />
        </div>
      )}

      {/* Source selector */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {DATA_SOURCES.map(s => {
          const Icon = s.icon;
          const count = source === s.id ? totalCount : undefined;
          return (
            <button
              key={s.id}
              onClick={() => handleSourceChange(s.id)}
              className={cn(
                'flex flex-col items-center gap-1.5 p-3 rounded-xl border transition-all text-center',
                source === s.id ? 'border-primary bg-primary/5 shadow-sm' : 'border-border bg-card hover:border-primary/30',
              )}
            >
              <Icon size={18} className={source === s.id ? 'text-primary' : 'text-muted-foreground'} />
              <span className={cn('text-xs font-medium', source === s.id ? 'text-foreground' : 'text-muted-foreground')}>
                {s.label}
              </span>
              {count !== undefined && <span className="text-[10px] text-muted-foreground">{count.toLocaleString()}</span>}
            </button>
          );
        })}
      </div>

      {/* Description */}
      <p className="text-xs text-muted-foreground">
        {DATA_SOURCES.find(s => s.id === source)?.description}
      </p>

      {/* Search + actions */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search across all fields..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-sm bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={loadData} className="gap-1.5">
            <RefreshCw size={12} className={loading ? 'animate-spin' : ''} /> Refresh
          </Button>
          <Button variant="outline" size="sm" onClick={handleExport} disabled={filtered.length === 0} className="gap-1.5">
            <Download size={12} /> Export CSV
          </Button>
        </div>
      </div>

      {/* Record count */}
      <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <span>{totalCount.toLocaleString()} records</span>
        {searchQuery && <span>{filtered.length} matching</span>}
        <span className="text-emerald-600 dark:text-emerald-400">Retention: forever</span>
      </div>

      {/* Data table */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 size={20} className="animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <Card><CardContent className="py-8 text-center">
          <p className="text-sm text-red-500">{error}</p>
          <Button variant="outline" size="sm" onClick={loadData} className="mt-3">Retry</Button>
        </CardContent></Card>
      ) : filtered.length === 0 ? (
        <Card><CardContent className="py-12 text-center">
          <Database size={28} className="mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-foreground font-medium">No data yet</p>
          <p className="text-sm text-muted-foreground mt-1">
            {data.length === 0
              ? `No ${DATA_SOURCES.find(s => s.id === source)?.label.toLowerCase()} recorded yet. Run an agent or connect a platform to start collecting data.`
              : 'No records match your search.'}
          </p>
          {data.length === 0 && (
            <div className="flex gap-2 justify-center mt-4">
              <Link to="/agents/new" className="text-xs text-primary hover:underline flex items-center gap-1">
                <ArrowRight size={10} /> Register an agent
              </Link>
              <Link to="/connections/setup" className="text-xs text-primary hover:underline flex items-center gap-1">
                <ArrowRight size={10} /> Connect a platform
              </Link>
            </div>
          )}
        </CardContent></Card>
      ) : (
        <div className="border border-border rounded-xl overflow-hidden bg-card">
          {filtered.map((row, i) => (
            <DataRow
              key={(row.id as string) || i}
              row={row}
              source={source}
              expanded={expandedRow === ((row.id as string) || String(i))}
              onToggle={() => setExpandedRow(
                expandedRow === ((row.id as string) || String(i)) ? null : ((row.id as string) || String(i))
              )}
            />
          ))}
        </div>
      )}
    </div>
  );
}
