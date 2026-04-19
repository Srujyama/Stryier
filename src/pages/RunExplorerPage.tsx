import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Play, CheckCircle2, XCircle, Clock, Loader2, Search,
  ChevronDown, ChevronRight, DollarSign, Zap, ArrowRight,
  AlertTriangle, Filter, RefreshCw, Eye, X,
} from 'lucide-react';
import { firestoreWorkflows } from '../api/firestoreApi';
import { authedFetch } from '../lib/authedFetch';
import { usePageTitle } from '../hooks/usePageTitle';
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
  if (!dateStr) return '';
  const parsed = new Date(dateStr).getTime();
  if (isNaN(parsed)) return '';
  const diff = Date.now() - parsed;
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
    <div className="border border-border rounded-lg overflow-hidden">
      <button
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-3 px-4 py-3 hover:bg-muted/50 transition-colors"
      >
        <div className={`w-6 h-6 rounded-full ${cfg.bg} flex items-center justify-center`}>
          <Icon size={14} className={cfg.color} />
        </div>
        <div className="flex-1 text-left">
          <p className="text-sm font-medium text-foreground">{(result.label as string) || nodeId}</p>
          <p className="text-xs text-muted-foreground">{(result.type as string) || 'node'}</p>
        </div>
        {result.cost != null && (
          <span className="text-xs text-muted-foreground font-mono">${Number(result.cost).toFixed(4)}</span>
        )}
        {result.duration_ms != null && (
          <span className="text-xs text-muted-foreground">{Number(result.duration_ms)}ms</span>
        )}
        {expanded ? <ChevronDown size={14} className="text-muted-foreground" /> : <ChevronRight size={14} className="text-muted-foreground" />}
      </button>
      {expanded && (
        <div className="px-4 py-3 border-t border-border bg-muted/30">
          {result.output != null && (
            <div className="mb-3">
              <p className="text-xs font-medium text-muted-foreground mb-1">Output</p>
              <pre className="text-xs text-foreground bg-secondary rounded p-3 overflow-x-auto max-h-48 whitespace-pre-wrap font-mono">
                {typeof result.output === 'string' ? (result.output as string) : JSON.stringify(result.output, null, 2)}
              </pre>
            </div>
          )}
          {result.error != null && (
            <div className="mb-3">
              <p className="text-xs font-medium text-red-500 mb-1">Error</p>
              <pre className="text-xs text-red-600 dark:text-red-400 bg-red-500/10 rounded p-3 overflow-x-auto whitespace-pre-wrap font-mono">
                {String(result.error)}
              </pre>
            </div>
          )}
          {result.model != null && (
            <div className="flex items-center gap-4 text-xs text-muted-foreground">
              <span>{'Model: '}<span className="text-foreground">{String(result.model)}</span></span>
              {result.input_tokens != null && <span>{`In: ${String(result.input_tokens)} tokens`}</span>}
              {result.output_tokens != null && <span>{`Out: ${String(result.output_tokens)} tokens`}</span>}
            </div>
          )}
          <details className="mt-2">
            <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground">Raw JSON</summary>
            <pre className="text-xs text-muted-foreground bg-secondary rounded p-2 mt-1 overflow-x-auto max-h-40 font-mono">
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
  const entries = Object.entries(nodeResults || {});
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
                <ArrowRight size={14} className="text-muted-foreground/50 rotate-90" />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/* ── Agent Run Types ── */

interface AgentStep {
  step: number;
  thought?: string;
  tool?: string;
  tool_input?: Record<string, unknown>;
  tool_output?: unknown;
  tool_status?: string;
  final_answer?: string;
  error?: string;
  governance_result?: string;
  governance_reason?: string;
  timestamp?: string;
}

interface AgentRunData {
  id: string;
  agent_id: string;
  status: string;
  trigger: string;
  total_steps: number;
  total_tokens: number;
  total_cost: number;
  steps: AgentStep[];
  input_data?: Record<string, unknown>;
  output?: Record<string, unknown>;
  started_at: string;
  completed_at: string | null;
  agent_name?: string;
}

/* ── Human-readable helpers ── */

function describeAction(tool: string): string {
  const parts = tool.split('.');
  const app = parts[0] || tool;
  const action = parts[1] || '';
  const appNames: Record<string, string> = {
    slack: 'Slack', gmail: 'Gmail', http_request: 'HTTP', web_browse: 'Web Browser',
    google_sheets: 'Google Sheets', discord: 'Discord', hubspot: 'HubSpot',
    salesforce: 'Salesforce', notion: 'Notion', airtable: 'Airtable',
  };
  const actionNames: Record<string, string> = {
    send_message: 'sent a message', send: 'sent an email', fetch: 'fetched a page',
    read: 'read data', write: 'wrote data', create: 'created a record',
    update: 'updated a record', delete: 'deleted a record', search: 'searched',
    append: 'added a row', list: 'listed records',
  };
  const appLabel = appNames[app] || app.replace(/_/g, ' ');
  const actionLabel = actionNames[action] || action.replace(/_/g, ' ');
  return actionLabel ? `${appLabel} — ${actionLabel}` : appLabel;
}

function describeGovResult(result: string, reason: string): string {
  if (result === 'authorized') return 'Approved by governance';
  if (result === 'denied') return `Blocked: ${reason}`;
  if (result === 'escalated') return `Needs approval: ${reason}`;
  return result;
}

function describeError(error: string): { summary: string; suggestion: string } {
  const e = error.toLowerCase();
  if (e.includes('timeout') || e.includes('timed out'))
    return { summary: 'The request timed out', suggestion: 'The external service may be slow or down. Try again later.' };
  if (e.includes('401') || e.includes('unauthorized') || e.includes('auth'))
    return { summary: 'Authentication failed', suggestion: 'Check that your API credentials are correct and not expired.' };
  if (e.includes('429') || e.includes('rate limit'))
    return { summary: 'Rate limit exceeded', suggestion: 'The service is throttling requests. Wait a few minutes before retrying.' };
  if (e.includes('500') || e.includes('502') || e.includes('503'))
    return { summary: 'External service error', suggestion: 'The target service is having issues. This is not a Stryda problem.' };
  if (e.includes('permission') || e.includes('forbidden') || e.includes('403'))
    return { summary: 'Permission denied', suggestion: 'The connected account may not have access to this resource.' };
  if (e.includes('not found') || e.includes('404'))
    return { summary: 'Resource not found', suggestion: 'The target resource may have been deleted or the ID is wrong.' };
  if (e.includes('governance denied'))
    return { summary: 'Blocked by governance policy', suggestion: 'Check your authorization scopes — this action type may be denied.' };
  return { summary: 'Action failed', suggestion: error.slice(0, 200) };
}

/* ── Agent Step Timeline Card ── */

function AgentStepCard({ step, isLast }: { step: AgentStep; isLast: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const isFinal = !!step.final_answer;
  const isError = step.tool_status === 'error' || !!step.error;
  const isBlocked = step.tool_status === 'blocked';
  const isSuccess = step.tool_status === 'success';

  const statusColor = isFinal ? 'border-emerald-500/40 bg-emerald-500/5' :
    isError ? 'border-red-500/40 bg-red-500/5' :
    isBlocked ? 'border-amber-500/40 bg-amber-500/5' :
    'border-border bg-card';

  const dotColor = isFinal ? 'bg-emerald-500' :
    isError ? 'bg-red-500' :
    isBlocked ? 'bg-amber-500' :
    isSuccess ? 'bg-emerald-500' : 'bg-muted-foreground';

  return (
    <div className="relative pl-8">
      {/* Timeline connector */}
      <div className={`absolute left-[11px] top-6 w-0.5 ${isLast ? 'h-0' : 'h-full'} bg-border`} />
      <div className={`absolute left-[6px] top-[10px] w-3 h-3 rounded-full ${dotColor} ring-2 ring-background`} />

      <div className={`border rounded-lg ${statusColor} mb-3`}>
        <button onClick={() => setExpanded(!expanded)} className="w-full text-left px-4 py-3">
          <div className="flex items-center justify-between">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono text-muted-foreground">Step {step.step}</span>
                {step.tool && (
                  <span className="text-sm font-medium text-foreground">{describeAction(step.tool)}</span>
                )}
                {isFinal && <span className="text-sm font-medium text-emerald-600 dark:text-emerald-400">Finished</span>}
                {isBlocked && <span className="px-1.5 py-0.5 text-[10px] font-medium bg-amber-500/20 text-amber-600 dark:text-amber-400 rounded">BLOCKED</span>}
                {isError && <span className="px-1.5 py-0.5 text-[10px] font-medium bg-red-500/20 text-red-600 dark:text-red-400 rounded">FAILED</span>}
              </div>
              {step.thought && (
                <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{step.thought}</p>
              )}
            </div>
            <div className="flex items-center gap-3 ml-3">
              {step.timestamp && <span className="text-[10px] text-muted-foreground">{timeAgo(step.timestamp)}</span>}
              {expanded ? <ChevronDown size={12} className="text-muted-foreground" /> : <ChevronRight size={12} className="text-muted-foreground" />}
            </div>
          </div>
        </button>

        {expanded && (
          <div className="px-4 pb-3 space-y-3 border-t border-border/50 pt-3">
            {/* Full thought */}
            {step.thought && (
              <div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1">Agent reasoning</p>
                <p className="text-sm text-foreground bg-muted/50 rounded-lg p-3">{step.thought}</p>
              </div>
            )}

            {/* Governance decision */}
            {step.governance_result && (
              <div className={`text-xs px-3 py-2 rounded-lg ${
                step.governance_result === 'authorized' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400' :
                step.governance_result === 'denied' ? 'bg-red-500/10 text-red-700 dark:text-red-400' :
                'bg-amber-500/10 text-amber-700 dark:text-amber-400'
              }`}>
                {describeGovResult(step.governance_result, step.governance_reason || '')}
              </div>
            )}

            {/* Tool input */}
            {step.tool_input && Object.keys(step.tool_input).length > 0 && (
              <div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1">What was sent</p>
                <div className="text-xs bg-muted/50 rounded-lg p-3 space-y-1">
                  {Object.entries(step.tool_input).map(([k, v]) => (
                    <div key={k} className="flex gap-2">
                      <span className="text-muted-foreground font-medium min-w-[80px]">{k.replace(/_/g, ' ')}:</span>
                      <span className="text-foreground break-all">{typeof v === 'string' ? v : JSON.stringify(v)}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Tool output */}
            {step.tool_output != null && !isError && (
              <div>
                <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider mb-1">What came back</p>
                <pre className="text-xs text-foreground bg-muted/50 rounded-lg p-3 overflow-x-auto max-h-48 whitespace-pre-wrap font-mono">
                  {typeof step.tool_output === 'string' ? step.tool_output : JSON.stringify(step.tool_output, null, 2)}
                </pre>
              </div>
            )}

            {/* Error with human-readable explanation */}
            {(isError || step.error) && (
              <div>
                <p className="text-[10px] font-semibold text-red-600 dark:text-red-400 uppercase tracking-wider mb-1">What went wrong</p>
                {(() => {
                  const errorText = step.error || (typeof step.tool_output === 'string' ? step.tool_output : '');
                  const { summary, suggestion } = describeError(errorText);
                  return (
                    <div className="bg-red-500/5 border border-red-500/20 rounded-lg p-3 space-y-2">
                      <p className="text-sm font-medium text-red-700 dark:text-red-400">{summary}</p>
                      <p className="text-xs text-red-600/80 dark:text-red-400/70">{suggestion}</p>
                      <details className="mt-1">
                        <summary className="text-[10px] text-red-400/50 cursor-pointer">Raw error</summary>
                        <pre className="text-[10px] text-red-300/70 mt-1 font-mono">{errorText}</pre>
                      </details>
                    </div>
                  );
                })()}
              </div>
            )}

            {/* Final answer */}
            {step.final_answer && (
              <div>
                <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider mb-1">Result</p>
                <p className="text-sm text-foreground bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-3">{step.final_answer}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Agent Run Detail Panel ── */

function AgentRunDetailPanel({ run, onClose }: { run: AgentRunData; onClose: () => void }) {
  const cfg = getStatusConfig(run.status);
  const Icon = cfg.icon;
  const steps = run.steps || [];

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-xl bg-background border-l border-border z-50 flex flex-col shadow-2xl">
      <div className="flex items-center gap-3 px-6 py-4 border-b border-border">
        <div className={`w-8 h-8 rounded-full ${cfg.bg} flex items-center justify-center`}>
          <Icon size={16} className={`${cfg.color} ${run.status === 'running' ? 'animate-spin' : ''}`} />
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-foreground">{run.agent_name || 'Agent Run'}</h3>
          <p className="text-xs text-muted-foreground">
            {cfg.label} &middot; {run.total_steps} steps &middot; {run.trigger} trigger
          </p>
        </div>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1">&#10005;</button>
      </div>

      <div className="grid grid-cols-3 gap-4 px-6 py-4 border-b border-border">
        <div>
          <p className="text-xs text-muted-foreground">Duration</p>
          <p className="text-sm font-medium text-foreground">{formatDuration(run.started_at, run.completed_at)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Cost</p>
          <p className="text-sm font-medium text-foreground">${run.total_cost?.toFixed(4) || '0.0000'}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Tokens</p>
          <p className="text-sm font-medium text-foreground">{run.total_tokens?.toLocaleString() || '0'}</p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-4">
        <h4 className="text-sm font-medium text-foreground mb-4">Step-by-step timeline</h4>
        {steps.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-8">No steps recorded.</p>
        ) : (
          <div>
            {steps.map((step, i) => (
              <AgentStepCard key={step.step || i} step={step} isLast={i === steps.length - 1} />
            ))}
          </div>
        )}

        {run.output && Object.keys(run.output).length > 0 && (
          <div className="mt-6">
            <h4 className="text-sm font-medium text-foreground mb-2">Final Output</h4>
            <pre className="text-xs text-muted-foreground bg-muted/50 rounded-lg p-3 overflow-x-auto font-mono">
              {JSON.stringify(run.output, null, 2)}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Run Detail Panel ── */

function RunDetailPanel({ run, onClose }: { run: RunOut; onClose: () => void }) {
  const cfg = getStatusConfig(run.status);
  const Icon = cfg.icon;

  return (
    <div className="fixed inset-y-0 right-0 w-full max-w-xl bg-card border-l border-border z-50 flex flex-col shadow-2xl animate-slide-in-panel">
      {/* Header */}
      <div className="flex items-center gap-3 px-6 py-4 border-b border-border">
        <div className={`w-8 h-8 rounded-full ${cfg.bg} flex items-center justify-center`}>
          <Icon size={16} className={`${cfg.color} ${run.status === 'running' ? 'animate-spin' : ''}`} />
        </div>
        <div className="flex-1">
          <h3 className="font-semibold text-foreground">{run.workflow_name || 'Untitled Run'}</h3>
          <p className="text-xs text-muted-foreground">Run {run.id.slice(0, 12)}</p>
        </div>
        <button onClick={onClose} className="text-muted-foreground hover:text-foreground p-1 rounded-md transition-colors" aria-label="Close panel">
          <X size={16} />
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4 px-6 py-4 border-b border-border">
        <div>
          <p className="text-xs text-muted-foreground">Duration</p>
          <p className="text-sm font-medium text-foreground">{formatDuration(run.started_at, run.completed_at)}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Cost</p>
          <p className="text-sm font-medium text-foreground">${run.total_cost?.toFixed(4) || '0.0000'}</p>
        </div>
        <div>
          <p className="text-xs text-muted-foreground">Tokens</p>
          <p className="text-sm font-medium text-foreground">
            {((run.total_input_tokens ?? 0) + (run.total_output_tokens ?? 0)).toLocaleString()}
          </p>
        </div>
      </div>

      {/* Execution trace */}
      <div className="flex-1 overflow-y-auto px-6 py-4">
        <h4 className="text-sm font-medium text-foreground mb-3">Execution Trace</h4>
        <ExecutionFlow nodeResults={run.node_results || {}} />

        {/* Input Data */}
        {run.input_data && Object.keys(run.input_data).length > 0 && (
          <div className="mt-6">
            <h4 className="text-sm font-medium text-foreground mb-2">Input Data</h4>
            <pre className="text-xs text-muted-foreground bg-secondary rounded-lg p-3 overflow-x-auto font-mono">
              {JSON.stringify(run.input_data, null, 2)}
            </pre>
          </div>
        )}

        {/* Output Data */}
        {run.output_data && Object.keys(run.output_data).length > 0 && (
          <div className="mt-4">
            <h4 className="text-sm font-medium text-foreground mb-2">Output Data</h4>
            <pre className="text-xs text-muted-foreground bg-secondary rounded-lg p-3 overflow-x-auto font-mono">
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
  usePageTitle('Run Explorer');
  const navigate = useNavigate();
  const [tab, setTab] = useState<'agents' | 'workflows' | 'trace'>('agents');
  const [workflows, setWorkflows] = useState<WorkflowOut[]>([]);
  const [runs, setRuns] = useState<RunOut[]>([]);
  const [agentRuns, setAgentRuns] = useState<AgentRunData[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedRun, setSelectedRun] = useState<RunOut | null>(null);
  const [selectedAgentRun, setSelectedAgentRun] = useState<AgentRunData | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const loadData = useCallback(async () => {
    try {
      // Load agent runs from backend
      try {
        const agentsResp = await authedFetch<{ agents: { id: string; name: string }[] }>('/api/agents');
        const agents = agentsResp?.agents || [];
        const allAgentRuns: AgentRunData[] = [];
        await Promise.all(
          agents.slice(0, 20).map(async (agent) => {
            try {
              const runsResp = await authedFetch<{ runs: AgentRunData[] }>(`/api/agents/${agent.id}/runs?limit=20`);
              for (const r of runsResp?.runs || []) {
                allAgentRuns.push({ ...r, agent_name: agent.name });
              }
            } catch { /* skip */ }
          })
        );
        allAgentRuns.sort((a, b) => new Date(b.started_at).getTime() - new Date(a.started_at).getTime());
        setAgentRuns(allAgentRuns);
      } catch { /* backend may be offline */ }

      // Load workflow runs from Firestore
      const wfs = await firestoreWorkflows.list();
      setWorkflows(wfs);
      const allRuns: RunOut[] = [];
      await Promise.all(
        wfs.slice(0, 20).map(async (wf: WorkflowOut) => {
          try {
            const wfRuns = await firestoreWorkflows.listRuns(wf.id);
            allRuns.push(...wfRuns);
          } catch { /* skip */ }
        })
      );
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
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6 animate-fade-in">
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
          <p className="text-xl font-semibold text-amber-600 dark:text-amber-400">${(stats.totalCost ?? 0).toFixed(2)}</p>
          </CardContent>
        </Card>
      </div>

      {/* Tab switch */}
      <div className="flex gap-1 border-b border-border">
        <button
          onClick={() => setTab('agents')}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            tab === 'agents' ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Agent Runs ({agentRuns.length})
        </button>
        <button
          onClick={() => setTab('workflows')}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            tab === 'workflows' ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Workflow Runs ({runs.length})
        </button>
        {/* [SESSION-6] Trace tab placeholder — wired to AgentTrace/ReasoningSpan in Phase 3. */}
        <button
          onClick={() => setTab('trace')}
          className={`px-4 py-2 text-sm font-medium border-b-2 transition-colors ${
            tab === 'trace' ? 'border-primary text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          Trace
        </button>
      </div>

      {tab === 'trace' && (
        <div className="border border-dashed border-border rounded-xl px-6 py-16 text-center">
          <Zap size={32} className="mx-auto text-muted-foreground/50 mb-3" />
          <p className="text-foreground font-medium">Reasoning traces — coming soon</p>
          <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">
            Per-stage reasoning spans (validate → policy → adapter → audit) will render here once
            pipeline capture points ship in Phase 3 of the hardening rollout.
          </p>
        </div>
      )}

      {/* Agent Runs Tab */}
      {tab === 'agents' && (
        <>
          {agentRuns.length === 0 ? (
            <div className="text-center py-16">
              <Zap size={32} className="mx-auto text-muted-foreground/50 mb-3" />
              <p className="text-foreground font-medium">No agent runs yet</p>
              <p className="text-sm text-muted-foreground mt-1">
                Run an agent to see a step-by-step timeline of what it did, what it thought, and what happened
              </p>
            </div>
          ) : (
            <div className="border border-border rounded-xl overflow-hidden">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border bg-muted/50">
                    <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Agent</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">Status</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider hidden sm:table-cell">Steps</th>
                    <th className="text-left px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider hidden sm:table-cell">Duration</th>
                    <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider hidden md:table-cell">Cost</th>
                    <th className="text-right px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider">When</th>
                    <th className="px-4 py-3 w-10"></th>
                  </tr>
                </thead>
                <tbody>
                  {agentRuns.map(run => {
                    const cfg = getStatusConfig(run.status);
                    const StatusIcon = cfg.icon;
                    const failedSteps = (run.steps || []).filter(s => s.tool_status === 'error' || s.error).length;
                    const blockedSteps = (run.steps || []).filter(s => s.tool_status === 'blocked').length;
                    return (
                      <tr
                        key={run.id}
                        className="border-b border-border/50 hover:bg-muted/50 cursor-pointer transition-colors"
                        onClick={() => setSelectedAgentRun(run)}
                      >
                        <td className="px-4 py-3">
                          <p className="text-sm text-foreground font-medium">{run.agent_name || 'Agent'}</p>
                          <p className="text-xs text-muted-foreground">{run.trigger} trigger</p>
                        </td>
                        <td className="px-4 py-3">
                          <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-medium ${cfg.bg} ${cfg.color}`}>
                            <StatusIcon size={12} className={run.status === 'running' ? 'animate-spin' : ''} />
                            {cfg.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-sm text-muted-foreground hidden sm:table-cell">
                          <span>{run.total_steps}</span>
                          {failedSteps > 0 && <span className="text-red-400 ml-1">({failedSteps} failed)</span>}
                          {blockedSteps > 0 && <span className="text-amber-400 ml-1">({blockedSteps} blocked)</span>}
                        </td>
                        <td className="px-4 py-3 text-sm text-muted-foreground hidden sm:table-cell">
                          {formatDuration(run.started_at, run.completed_at)}
                        </td>
                        <td className="px-4 py-3 text-right text-sm text-muted-foreground font-mono hidden md:table-cell">
                          ${(run.total_cost || 0).toFixed(4)}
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
        </>
      )}

      {/* Workflow Runs Tab */}
      {tab === 'workflows' && (
        <>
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
            <div className="flex items-center justify-center gap-3 mt-4">
              <button
                onClick={() => navigate('/onboarding')}
                className="px-4 py-2 text-sm bg-primary text-primary-foreground rounded-lg hover:bg-primary/90 transition-colors"
              >
                Connect Platform
              </button>
              <button
                onClick={() => navigate('/agents/new')}
                className="px-4 py-2 text-sm bg-secondary text-secondary-foreground rounded-lg hover:bg-secondary/80 transition-colors"
              >
                Register Agent
              </button>
            </div>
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
        </>
      )}

      {/* Agent run detail panel */}
      {selectedAgentRun && (
        <>
          <div className="fixed inset-0 bg-black/50 z-40" onClick={() => setSelectedAgentRun(null)} />
          <AgentRunDetailPanel run={selectedAgentRun} onClose={() => setSelectedAgentRun(null)} />
        </>
      )}
    </div>
  );
}
