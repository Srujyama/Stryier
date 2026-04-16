import { useState, useEffect, useCallback } from 'react';
import {
  Database, Search, Download, RefreshCw, ChevronDown, ChevronRight,
  Activity, BookOpen, DollarSign, AlertTriangle, Shield, Filter, Loader2,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { cn } from '../lib/utils';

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
  {
    id: 'agent-runs',
    label: 'Agent Runs',
    icon: Activity,
    description: 'Every agent execution with steps, cost, tokens, and outcome',
    endpoint: '/api/agents',
    responseKey: 'agents',
  },
  {
    id: 'ledger',
    label: 'Governance Ledger',
    icon: BookOpen,
    description: 'Every authorization decision — what was allowed, denied, or escalated',
    endpoint: '/api/governance/ledger?limit=100',
    responseKey: 'entries',
  },
  {
    id: 'action-logs',
    label: 'Action Logs',
    icon: Shield,
    description: 'Step-by-step logs of what each agent did, including tool calls and AI reasoning',
    endpoint: '/api/agents',
    responseKey: 'agents',
  },
  {
    id: 'violations',
    label: 'Policy Violations',
    icon: AlertTriangle,
    description: 'Every time a governance policy was triggered',
    endpoint: '/api/policies/violations?limit=100',
    responseKey: 'violations',
  },
  {
    id: 'escalations',
    label: 'Escalations',
    icon: DollarSign,
    description: 'Actions that required human approval',
    endpoint: '/api/governance/escalations?limit=100',
    responseKey: 'escalations',
  },
];

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

function DataRow({ row, expanded, onToggle }: {
  row: Record<string, unknown>;
  expanded: boolean;
  onToggle: () => void;
}) {
  // Pick display columns based on what's available
  const id = (row.id as string || '').slice(0, 8);
  const name = (row.agent_name || row.name || row.policy_name || row.action_type || '') as string;
  const status = (row.status || row.authorization_result || row.result || '') as string;
  const cost = typeof row.cost_usd === 'number' ? row.cost_usd : (typeof row.total_cost === 'number' ? row.total_cost : null);
  const time = (row.created_at || row.started_at || '') as string;

  const statusColor = status === 'completed' || status === 'authorized' || status === 'approved'
    ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
    : status === 'failed' || status === 'denied' || status === 'rejected'
    ? 'text-red-600 dark:text-red-400 bg-red-500/10'
    : status === 'escalated' || status === 'pending'
    ? 'text-amber-600 dark:text-amber-400 bg-amber-500/10'
    : 'text-muted-foreground bg-muted';

  return (
    <div className="border-b border-border/50 last:border-0">
      <button
        onClick={onToggle}
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition-colors text-left"
      >
        {expanded ? <ChevronDown size={12} className="text-muted-foreground shrink-0" /> : <ChevronRight size={12} className="text-muted-foreground shrink-0" />}
        <span className="text-xs font-mono text-muted-foreground w-16 shrink-0">{id}</span>
        <span className="text-sm text-foreground flex-1 truncate">{name || 'Untitled'}</span>
        {status && (
          <span className={cn('text-[10px] font-medium px-2 py-0.5 rounded-full', statusColor)}>
            {status === 'authorized' ? 'Allowed' : status === 'denied' ? 'Blocked' : status.replace(/_/g, ' ')}
          </span>
        )}
        {cost !== null && <span className="text-xs font-mono text-muted-foreground">${cost.toFixed(4)}</span>}
        {time && <span className="text-xs text-muted-foreground shrink-0">{timeAgo(time)}</span>}
      </button>
      {expanded && (
        <div className="px-4 pb-4 pl-12">
          <div className="bg-muted/30 rounded-lg p-4 space-y-2">
            {Object.entries(row).map(([key, value]) => {
              if (value === null || value === undefined || value === '') return null;
              const displayValue = typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value);
              const isLong = displayValue.length > 100;
              return (
                <div key={key} className="flex gap-3">
                  <span className="text-xs font-medium text-muted-foreground min-w-[140px] shrink-0">
                    {key.replace(/_/g, ' ')}
                  </span>
                  {isLong ? (
                    <pre className="text-xs text-foreground font-mono bg-background rounded p-2 overflow-x-auto max-h-32 flex-1 whitespace-pre-wrap">
                      {displayValue}
                    </pre>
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

export default function DataExplorerPage() {
  const [source, setSource] = useState<DataSource>('agent-runs');
  const [data, setData] = useState<Record<string, unknown>[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedRow, setExpandedRow] = useState<string | null>(null);
  const [totalCount, setTotalCount] = useState(0);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError('');
    setData([]);
    setExpandedRow(null);

    const sourceDef = DATA_SOURCES.find(s => s.id === source);
    if (!sourceDef) return;

    try {
      if (source === 'agent-runs') {
        // Load agents then their runs
        const agentsResp = await authedFetch<{ agents: { id: string; name: string }[] }>('/api/agents');
        const agents = agentsResp?.agents || [];
        const allRuns: Record<string, unknown>[] = [];
        await Promise.all(
          agents.slice(0, 20).map(async (agent) => {
            try {
              const runsResp = await authedFetch<{ runs: Record<string, unknown>[] }>(`/api/agents/${agent.id}/runs?limit=20`);
              for (const r of runsResp?.runs || []) {
                allRuns.push({ ...r, agent_name: agent.name });
              }
            } catch { /* skip */ }
          })
        );
        allRuns.sort((a, b) => new Date(b.started_at as string).getTime() - new Date(a.started_at as string).getTime());
        setData(allRuns);
        setTotalCount(allRuns.length);
      } else if (source === 'action-logs') {
        // Load agents then their action logs
        const agentsResp = await authedFetch<{ agents: { id: string; name: string }[] }>('/api/agents');
        const agents = agentsResp?.agents || [];
        const allLogs: Record<string, unknown>[] = [];
        await Promise.all(
          agents.slice(0, 10).map(async (agent) => {
            try {
              const logsResp = await authedFetch<{ action_logs: Record<string, unknown>[] }>(`/api/agents/${agent.id}/action-logs?limit=50`);
              for (const l of logsResp?.action_logs || []) {
                allLogs.push({ ...l, agent_name: agent.name });
              }
            } catch { /* skip */ }
          })
        );
        allLogs.sort((a, b) => new Date(b.created_at as string).getTime() - new Date(a.created_at as string).getTime());
        setData(allLogs);
        setTotalCount(allLogs.length);
      } else {
        const resp = await authedFetch<Record<string, unknown>>(sourceDef.endpoint);
        const key = sourceDef.responseKey;
        const items = (resp[key] || resp.data || []) as Record<string, unknown>[];
        setData(Array.isArray(items) ? items : []);
        setTotalCount((resp.total as number) || items.length);
      }
    } catch (err) {
      setError((err as Error).message || 'Failed to load data');
    } finally {
      setLoading(false);
    }
  }, [source]);

  useEffect(() => { loadData(); }, [loadData]);

  const filtered = data.filter(row => {
    if (!searchQuery) return true;
    const q = searchQuery.toLowerCase();
    return Object.values(row).some(v =>
      String(v).toLowerCase().includes(q)
    );
  });

  const handleExport = () => {
    const csv = [
      Object.keys(filtered[0] || {}).join(','),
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
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      <div>
        <h1 className="text-2xl font-semibold text-foreground tracking-tight flex items-center gap-2">
          <Database size={22} /> Data Explorer
        </h1>
        <p className="text-sm text-muted-foreground mt-1">
          Browse all your governance data — agent runs, action logs, ledger entries, violations, and escalations.
          All data is retained forever.
        </p>
      </div>

      {/* Source selector */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {DATA_SOURCES.map(s => {
          const Icon = s.icon;
          return (
            <button
              key={s.id}
              onClick={() => setSource(s.id)}
              className={cn(
                'flex flex-col items-center gap-1.5 p-3 rounded-xl border transition-all text-center',
                source === s.id
                  ? 'border-primary bg-primary/5 shadow-sm'
                  : 'border-border bg-card hover:border-primary/30',
              )}
            >
              <Icon size={18} className={source === s.id ? 'text-primary' : 'text-muted-foreground'} />
              <span className={cn('text-xs font-medium', source === s.id ? 'text-foreground' : 'text-muted-foreground')}>
                {s.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search + actions bar */}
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

      {/* Stats */}
      <div className="flex items-center gap-4 text-xs text-muted-foreground">
        <span>{totalCount.toLocaleString()} total records</span>
        {searchQuery && <span>{filtered.length} matching</span>}
        <span>Retention: forever</span>
      </div>

      {/* Data table */}
      {loading ? (
        <div className="flex items-center justify-center py-16">
          <Loader2 size={20} className="animate-spin text-muted-foreground" />
        </div>
      ) : error ? (
        <Card>
          <CardContent className="py-8 text-center">
            <p className="text-sm text-red-500">{error}</p>
            <Button variant="outline" size="sm" onClick={loadData} className="mt-3">Retry</Button>
          </CardContent>
        </Card>
      ) : filtered.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center">
            <Database size={28} className="mx-auto text-muted-foreground/50 mb-3" />
            <p className="text-foreground font-medium">No data yet</p>
            <p className="text-sm text-muted-foreground mt-1">
              {data.length === 0
                ? `No ${DATA_SOURCES.find(s => s.id === source)?.label.toLowerCase()} recorded yet. Run an agent or connect a platform to start collecting data.`
                : 'No records match your search.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="border border-border rounded-xl overflow-hidden bg-card">
          {filtered.map((row, i) => (
            <DataRow
              key={(row.id as string) || i}
              row={row}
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
