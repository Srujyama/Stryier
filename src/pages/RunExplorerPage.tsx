import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Play, CheckCircle2, XCircle, Clock, Loader2, Search,
  ChevronDown, ChevronRight, DollarSign, Zap, ArrowRight,
  AlertTriangle, Filter, RefreshCw, Eye,
} from 'lucide-react';
import { firestoreWorkflows } from '../api/firestoreApi';
import type { RunOut, WorkflowOut } from '../api/types';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';

/* ── status helpers ── */

const STATUS_CONFIG: Record<string, { icon: typeof Play; color: string; bg: string; label: string }> = {
  completed: { icon: CheckCircle2, color: 'text-emerald-400', bg: 'bg-emerald-400/10', label: 'Completed' },
  running: { icon: Loader2, color: 'text-blue-400', bg: 'bg-blue-400/10', label: 'Running' },
  failed: { icon: XCircle, color: 'text-red-400', bg: 'bg-red-400/10', label: 'Failed' },
  pending: { icon: Clock, color: 'text-amber-400', bg: 'bg-amber-400/10', label: 'Pending' },
  waiting_approval: { icon: AlertTriangle, color: 'text-orange-400', bg: 'bg-orange-400/10', label: 'Awaiting Approval' },
  paused: { icon: Clock, color: 'text-zinc-400', bg: 'bg-zinc-400/10', label: 'Paused' },
};

function getStatusConfig(status: string) {
  return STATUS_CONFIG[status] || STATUS_CONFIG.pending;
}

function formatDuration(start: string, end: string | null): string {
  if (!end) return 'In progress';
  const ms = new Date(end).getTime() - new Date(start).getTime();
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60000)}m ${Math.floor((ms % 60000) / 1000)}s`;
}

function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

/* ── Node Result Card ── */

function NodeResultCard({ nodeId, result }: { nodeId: string; result: Record<string, unknown> }) {
  const [expanded, setExpanded] = useState(false);
  const status = (result.status as string) || 'unknown';
  const cfg = getStatusConfig(status);
  const Icon = cfg.icon;

  return (
    <div className="border border-zinc-800 rounded-lg overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-zinc-800/50 transition-colors"
      >
        <div className={`w-6 h-6 rounded-full ${cfg.bg} flex items-center justify-center`}>
          <Icon size={14} className={cfg.color} />
        </div>
        <div className="flex-1 text-left">
          <p className="text-sm font-medium text-zinc-200">{(result.label as string) || nodeId}</p>
          <p className="text-xs text-muted-foreground">{(result.type as string) || 'node'}</p>
        </div>
        {result.cost != null && (
          <span className="text-xs text-zinc-400 font-mono">${Number(result.cost).toFixed(4)}</span>
        )}
        {result.duration_ms != null && (
          <span className="text-xs text-muted-foreground">{Number(result.duration_ms)}ms</span>
        )}
        {expanded ? <ChevronDown size={14} className="text-muted-foreground" /> : <ChevronRight size={14} className="text-muted-foreground" />}
      </button>
      {expanded && (
        <div className="px-4 py-3 border-t border-zinc-800 bg-zinc-900/50">
          {result.output != null && (
            <div className="mb-3">
              <p className="text-xs font-medium text-zinc-400 mb-1">Output</p>
              <pre className="text-xs text-zinc-300 bg-zinc-950 rounded p-3 overflow-x-auto max-h-48 whitespace-pre-wrap font-mono">
                {typeof result.output === 'string' ? (result.output as string) : JSON.stringify(result.output, null, 2)}
              </pre>
            </div>
          )}
          {result.error != null && (
            <div className="mb-3">
              <p className="text-xs font-medium text-red-400 mb-1">Error</p>
              <pre className="text-xs text-red-300 bg-red-950/30 rounded p-3 overflow-x-auto whitespace-pre-wrap font-mono">
                {String(result.error)}
              </pre>
            </div>
          )}
          {result.model != null && (
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              <span>{'Model: '}<span className="text-zinc-300">{String(result.model)}</span></span>
              {result.input_tokens != null && <span>{`In: ${String(result.input_tokens)} tokens`}</span>}
              {result.output_tokens != null && <span>{`Out: ${String(result.output_tokens)} tokens`}</span>}
            </div>
          )}
          <details className="mt-2">
            <summary className="text-xs text-zinc-600 cursor-pointer hover:text-zinc-400">Raw JSON</summary>
            <pre className="text-xs text-muted-foreground bg-zinc-950 rounded p-2 mt-1 overflow-x-auto max-h-40 font-mono">
              {JSON.stringify(result, null, 2)}
            </pre>
          </details>
        </div>
      )}
    </div>
  );
}

/* ── Execution Flow Visualization ── */

function ExecutionFlow({ nodeResults, canvasNodes }: { nodeResults: Record<string, unknown>; canvasNodes?: { id: string; data: { label: string; type: string } }[] }) {
  const entries = Object.entries(nodeResults);
  if (entries.length === 0) return <p className="text-sm text-muted-foreground text-center py-8">No node results recorded for this run.</p>;

  // Build node order from canvas if available
  const nodeMap = new Map<string, { label: string; type: string }>();
  if (canvasNodes) {
    canvasNodes.forEach(n => nodeMap.set(n.id, { label: n.data.label, type: n.data.type }));
  }

  return (
    <div className="space-y-2">
      {entries.map(([nodeId, result], i) => {
        const res = result as Record<string, unknown>;
        const canvasNode = nodeMap.get(nodeId);
        if (canvasNode) {
          res.label = res.label || canvasNode.label;
          res.type = res.type || canvasNode.type;
        }
        return (
          <div key={nodeId}>
            <NodeResultCard nodeId={nodeId} result={res} />
            {i < entries.length - 1 && (
              <div className="flex justify-center py-1">
                <ArrowRight size={14} className="text-zinc-700 rotate-90" />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ── Run Detail Panel ── */

function RunDetailPanel({ run, onClose }: { run: RunOut; onClose: () => void }) {
  const cfg = getStatusConfig(run.status);
  const Icon = cfg.icon;

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-xl bg-zinc-950 border-l border-zinc-800 z-50 flex flex-col shadow-2xl">
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-4 border-b border-zinc-800">
        <div className={`w-8 h-8 rounded-full ${cfg.bg} flex items-center justify-center`}>
          <Icon size={16} className={`${cfg.color} ${run.status === 'running' ? 'animate-spin' : ''}`} />
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-zinc-100">{run.workflow_name || 'Untitled Run'}</h3>
          <p className="text-xs text-muted-foreground">Run {run.id.slice(0, 12)}</p>
        </div>
        <button onClick={onClose} className="text-muted-foreground hover:text-zinc-300 p-1">✕</button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4 px-6 py-4 border-b border-zinc-800">
        <div>
          <p className="text-xs text-muted-foreground">Duration</p>
          <p className="text-sm font-medium text-zinc-200">{formatDuration(run.started_at, run.completed_at)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Cost</p>
          <p className="text-sm font-medium text-zinc-200">${run.total_cost?.toFixed(4) || '0.0000'}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Tokens</p>
          <p className="text-sm font-medium text-zinc-200">
            {(run.total_input_tokens + run.total_output_tokens).toLocaleString()}
          </p>
        </div>
      </div>

      {/* Execution trace */}
      <div className="flex-1 overflow-y-auto px-6 py-4">
        <h4 className="text-sm font-medium text-zinc-300 mb-3">Execution Trace</h4>
        <ExecutionFlow nodeResults={run.node_results || {}} />

        {/* Input Data */}
        {run.input_data && Object.keys(run.input_data).length > 0 && (
          <div className="mt-6">
            <h4 className="text-sm font-medium text-zinc-300 mb-2">Input Data</h4>
            <pre className="text-xs text-zinc-400 bg-zinc-900 rounded-lg p-3 overflow-x-auto font-mono">
              {JSON.stringify(run.input_data, null, 2)}
            </pre>
          </div>
        )}

        {/* Output Data */}
        {run.output_data && Object.keys(run.output_data).length > 0 && (
          <div className="mt-4">
            <h4 className="text-sm font-medium text-zinc-300 mb-2">Output Data</h4>
            <pre className="text-xs text-zinc-400 bg-zinc-900 rounded-lg p-3 overflow-x-auto font-mono">
              {JSON.stringify(run.output_data, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Main Page ── */

export default function RunExplorerPage() {
  const navigate = useNavigate();
  const [workflows, setWorkflows] = useState<WorkflowOut[]>([]);
  const [runs, setRuns] = useState<RunOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRun, setSelectedRun] = useState<RunOut | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    try {
      const wfs = await firestoreWorkflows.list();
      setWorkflows(wfs);

      // Load runs for all workflows
      const allRuns: RunOut[] = [];
      await Promise.all(
        wfs.slice(0, 20).map(async (wf: WorkflowOut) => {
          try {
            const wfRuns = await firestoreWorkflows.listRuns(wf.id);
            allRuns.push(...wfRuns);
          } catch {
            // skip workflows with no runs
          }
        })
      );

      // Sort by most recent
      allRuns.sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime());
      setRuns(allRuns);
    } catch (err) {
      console.error('Failed to load runs:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  const handleRefresh = async () => {
    setRefreshing(true);
    await loadData();
    setRefreshing(false);
  };

  // Filtered runs
  const filtered = runs.filter(r => {
    if (statusFilter !== 'all' && r.status !== statusFilter) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        (r.workflow_name || '').toLowerCase().includes(q) ||
        r.id.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q)
      );
    }
    return true;
  });

  // Stats
  const stats = {
    total: runs.length,
    completed: runs.filter(r => r.status === 'completed').length,
    failed: runs.filter(r => r.status === 'failed').length,
    running: runs.filter(r => r.status === 'running').length,
    totalCost: runs.reduce((sum, r) => sum + (r.total_cost || 0), 0),
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader2 size={24} className="animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold text-foreground tracking-tight">Run Explorer</h1>
          <p className="text-sm text-muted-foreground mt-1">Inspect execution traces, costs, and outputs across all workflows</p>
        </div>
        <Button variant="outline" size="sm" onClick={handleRefresh} className="gap-2">
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          Refresh
        </Button>
      </div>

      {/* Stats cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <Card>
          <CardContent className="px-4 py-3">
            <p className="text-xs text-muted-foreground">Total Runs</p>
            <p className="text-xl font-semibold text-foreground">{stats.total}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="px-4 py-3">
            <div className="flex items-center gap-1.5">
              <CheckCircle2 size={12} className="text-emerald-600 dark:text-emerald-400" />
              <p className="text-xs text-muted-foreground">Completed</p>
            </div>
            <p className="text-xl font-semibold text-emerald-600 dark:text-emerald-400">{stats.completed}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="px-4 py-3">
            <div className="flex items-center gap-1.5">
              <XCircle size={12} className="text-red-600 dark:text-red-400" />
              <p className="text-xs text-muted-foreground">Failed</p>
            </div>
            <p className="text-xl font-semibold text-red-600 dark:text-red-400">{stats.failed}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="px-4 py-3">
            <div className="flex items-center gap-1.5">
              <Loader2 size={12} className="text-blue-600 dark:text-blue-400" />
              <p className="text-xs text-muted-foreground">Running</p>
            </div>
            <p className="text-xl font-semibold text-blue-600 dark:text-blue-400">{stats.running}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="px-4 py-3">
            <div className="flex items-center gap-1.5">
              <DollarSign size={12} className="text-amber-600 dark:text-amber-400" />
              <p className="text-xs text-muted-foreground">Total Cost</p>
            </div>
          <p className="text-xl font-semibold text-amber-600 dark:text-amber-400">${stats.totalCost.toFixed(2)}</p>
          </CardContent>
        </Card>
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search by workflow name or run ID..."
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            className="w-full pl-9 pr-4 py-2 text-sm bg-card border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
        <div className="flex items-center gap-2">
          <Filter size={14} className="text-muted-foreground" />
          {['all', 'completed', 'running', 'failed', 'waiting_approval'].map(s => (
            <button
              key={s}
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 text-xs rounded-md transition-colors ${
                statusFilter === s
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent'
              }`}
            >
              {s === 'all' ? 'All' : s === 'waiting_approval' ? 'Awaiting' : s.charAt(0).toUpperCase() + s.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {/* Runs list */}
      {filtered.length === 0 ? (
        <div className="text-center py-16">
          <Zap size={32} className="mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-foreground font-medium">
            {runs.length === 0 ? 'No runs yet' : 'No runs match your filters'}
          </p>
          <p className="text-sm text-muted-foreground mt-1">
            {runs.length === 0
              ? 'Run a workflow or agent to see execution traces here'
              : 'Try adjusting your search or filter criteria'}
          </p>
          {runs.length === 0 && (
            <button
              onClick={() => navigate('/workflows')}
              className="mt-4 px-4 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors"
            >
              Go to Workflows
            </button>
          )}
        </div>
      ) : (
        <div className="border border-border rounded-xl overflow-hidden">
          <table className="w-full">
            <thead>
              <tr className="border-b border-border bg-muted/50">
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Workflow</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Status</th>
                <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider hidden sm:table-cell">Duration</th>
                <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider hidden md:table-cell">Cost</th>
                <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider hidden lg:table-cell">Tokens</th>
                <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Started</th>
                <th className="px-4 py-3 w-10"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(run => {
                const cfg = getStatusConfig(run.status);
                const StatusIcon = cfg.icon;
                return (
                  <tr
                    key={run.id}
                    className="border-b border-border/50 hover:bg-muted/50 cursor-pointer transition-colors"
                    onClick={() => setSelectedRun(run)}
                  >
                    <td className="px-4 py-3">
                      <p className="text-sm text-foreground font-medium">{run.workflow_name || 'Untitled'}</p>
                      <p className="text-xs text-muted-foreground font-mono">{run.id.slice(0, 12)}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-medium ${cfg.bg} ${cfg.color}`}>
                        <StatusIcon size={12} className={run.status === 'running' ? 'animate-spin' : ''} />
                        {cfg.label}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-muted-foreground hidden sm:table-cell">
                      {formatDuration(run.started_at, run.completed_at)}
                    </td>
                    <td className="px-4 py-3 text-right text-sm text-muted-foreground font-mono hidden md:table-cell">
                      ${(run.total_cost || 0).toFixed(4)}
                    </td>
                    <td className="px-4 py-3 text-right text-sm text-muted-foreground hidden lg:table-cell">
                      {((run.total_input_tokens || 0) + (run.total_output_tokens || 0)).toLocaleString()}
                    </td>
                    <td className="px-4 py-3 text-right text-sm text-muted-foreground">
                      {timeAgo(run.started_at)}
                    </td>
                    <td className="px-4 py-3">
                      <Eye size={14} className="text-muted-foreground hover:text-foreground" />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Detail panel */}
      {selectedRun && (
        <>
          <div className="fixed inset-0 bg-black/50 z-40" onClick={() => setSelectedRun(null)} />
          <RunDetailPanel run={selectedRun} onClose={() => setSelectedRun(null)} />
        </>
      )}
    </div>
  );
}
