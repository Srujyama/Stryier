import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { guardDemo } from '../lib/demoGuard';
import {
  ArrowLeft, ArrowDown, Play, Settings, AlertCircle, Check,
  Clock, DollarSign, X, ChevronRight, Pause, XCircle, CheckCircle2,
  Activity, List, Upload, Code2,
} from 'lucide-react';
import { useApi } from '../api/useApi';
import type { WorkflowOut, RunOut, CanvasNode, CanvasEdge } from '../api/client';
import { LogoIcon } from '../components/common/Logo';
import { WorkflowDeployPanel } from '../components/common/IntegrationSnippets';
import WorkflowCanvas from '../components/workflow/WorkflowCanvas';
import clsx from 'clsx';

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: typeof Check }> = {
  running: { label: 'Running', color: 'text-blue-400 bg-blue-500/10 border-blue-500/20', icon: Activity },
  completed: { label: 'Completed', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20', icon: CheckCircle2 },
  failed: { label: 'Failed', color: 'text-red-400 bg-red-500/10 border-red-500/20', icon: XCircle },
  cancelled: { label: 'Cancelled', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/20', icon: XCircle },
  paused_hitl: { label: 'Awaiting Approval', color: 'text-amber-400 bg-amber-500/10 border-amber-500/20', icon: Pause },
  paused_budget: { label: 'Budget Exceeded', color: 'text-amber-400 bg-amber-500/10 border-amber-500/20', icon: DollarSign },
};

export default function WorkflowEditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const api = useApi();
  const [current, setCurrent] = useState<WorkflowOut | null>(null);
  const [saving, setSaving] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showRuns, setShowRuns] = useState(false);
  const [showDeploy, setShowDeploy] = useState(false);
  const [name, setName] = useState('');
  const [monthlyBudget, setMonthlyBudget] = useState(50);
  const [runStatus, setRunStatus] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [runs, setRuns] = useState<RunOut[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [selectedRun, setSelectedRun] = useState<RunOut | null>(null);
  const [publishing, setPublishing] = useState(false);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (id) {
      api.workflows.get(id)
        .then(setCurrent)
        .catch((e) => {
          setToast({ type: 'error', message: `Failed to load workflow: ${(e as Error).message}` });
          setTimeout(() => navigate('/workflows'), 2000);
        });
    }
  }, [id]);
  useEffect(() => { if (current) { setName(current.name || ''); setMonthlyBudget(current.monthly_budget ?? 50); } }, [current]);

  const fetchRuns = useCallback(async () => {
    if (!id) return;
    setRunsLoading(true);
    try {
      const items = await api.workflows.listRuns(id);
      setRuns(items);
    } catch (e) {
      if (import.meta.env.DEV) console.warn('[WorkflowEditor] Run history fetch failed:', e);
    } finally {
      setRunsLoading(false);
    }
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-refresh runs when panel is open (with backoff for active runs)
  const [pollCount, setPollCount] = useState(0);
  useEffect(() => {
    if (!showRuns) { setPollCount(0); return; }
    fetchRuns();
    // Don't add `runs` to deps — it would cause infinite loop.
    // Poll only if pollCount is advancing (active run detected in last fetch).
  }, [showRuns, fetchRuns]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!showRuns || pollCount === 0) return;
    const hasActive = runs.some(r => r.status === 'running' || r.status === 'paused_hitl' || r.status === 'paused_budget');
    if (!hasActive || pollCount >= 100) return;
    const delay = Math.min(3000 * Math.pow(1.3, Math.min(pollCount, 10)), 15000);
    const timeout = setTimeout(() => {
      fetchRuns().then(() => setPollCount(c => c + 1));
    }, delay);
    return () => clearTimeout(timeout);
  }, [pollCount]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSave = async (nodes: CanvasNode[], edges: CanvasEdge[], budgetLimit: number) => {
    if (!guardDemo('save workflows')) return;
    if (!id) return;
    setSaving(true);
    try {
      const updated = await api.workflows.update(id, { canvas_data: { nodes, edges }, budget_limit_per_run: budgetLimit ?? 1.0, name: name || 'Untitled', monthly_budget: monthlyBudget ?? 50 });
      setCurrent(updated);
    } catch (e) {
      setToast({ type: 'error', message: `Save failed: ${(e as Error).message}` });
      setTimeout(() => setToast(null), 4000);
    } finally { setSaving(false); }
  };

  const handlePublish = async () => {
    if (!guardDemo('publish workflows')) return;
    if (!id) return;
    setPublishing(true);
    try {
      // Save first to ensure latest canvas is persisted
      await api.workflows.update(id, { canvas_data: current?.canvas_data, status: 'published' });
      if (current) setCurrent({ ...current, status: 'published' });
      setToast({ type: 'success', message: 'Workflow published' });
      setTimeout(() => setToast(null), 3000);
    } catch (e) {
      setToast({ type: 'error', message: (e as Error).message });
      setTimeout(() => setToast(null), 4000);
    } finally { setPublishing(false); }
  };

  const handleRun = async () => {
    if (!guardDemo('run workflows')) return;
    if (!id) return;
    try {
      const run = await api.workflows.run(id);
      setRunStatus(run.status);
      setTimeout(() => setRunStatus(null), 3000);
      // Open runs panel and refresh
      setShowRuns(true);
      setTimeout(fetchRuns, 500);
    } catch (err) {
      setToast({ type: 'error', message: (err as Error).message });
      setTimeout(() => setToast(null), 4000);
    }
  };

  const formatDuration = (start: string, end: string | null) => {
    const s = new Date(start).getTime();
    const e = end ? new Date(end).getTime() : Date.now();
    const diff = Math.max(0, e - s);
    if (diff < 1000) return '<1s';
    if (diff < 60000) return `${Math.round(diff / 1000)}s`;
    return `${Math.round(diff / 60000)}m ${Math.round((diff % 60000) / 1000)}s`;
  };

  if (!current) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#0f0f17]">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-2 border-zinc-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-zinc-500">Loading workflow...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-[#0d0d14]">
      {/* Header bar */}
      <div className="bg-card border-b border-border px-4 py-3 flex items-center gap-4 shrink-0">
        <button onClick={() => navigate('/workflows')} className="p-1.5 hover:bg-accent rounded-lg text-zinc-500 hover:text-foreground transition-colors">
          <ArrowLeft size={18} />
        </button>

        <div className="flex items-center gap-2">
          <LogoIcon size={24} />
        </div>

        <div className="flex-1">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="text-base font-semibold text-foreground bg-transparent border-none outline-none w-full"
          />
          <p className="text-[11px] text-zinc-600">{current.description || 'Visual workflow editor'}</p>
        </div>

        {/* Run status toast */}
        {runStatus && (
          <div className="flex items-center gap-2 bg-zinc-500/10 border border-zinc-500/20 text-zinc-400 px-3 py-1.5 rounded-lg text-xs font-medium animate-slide-in-right">
            <div className="w-2 h-2 bg-zinc-400 rounded-full animate-pulse" />
            Run started: {runStatus}
          </div>
        )}

        {/* Error toast */}
        {toast && (
          <div className={clsx(
            'flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium animate-slide-in-right',
            toast.type === 'error' ? 'bg-red-500/10 border border-red-500/20 text-red-400' : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400',
          )}>
            {toast.type === 'error' ? <AlertCircle size={12} /> : <Check size={12} />}
            {toast.message}
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            onClick={() => { setShowRuns(!showRuns); if (!showRuns) fetchRuns(); }}
            className={clsx(
              'flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg transition-colors',
              showRuns ? 'text-zinc-400 bg-zinc-500/10' : 'text-zinc-500 hover:text-zinc-200 hover:bg-accent',
            )}
          >
            <List size={13} /> Runs
          </button>
          <button
            onClick={() => setShowSettings(!showSettings)}
            className={clsx(
              'flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg transition-colors',
              showSettings ? 'text-zinc-400 bg-zinc-500/10' : 'text-zinc-500 hover:text-zinc-200 hover:bg-accent',
            )}
          >
            <Settings size={13} /> Settings
          </button>
          <button
            onClick={() => { setShowDeploy(!showDeploy); setShowRuns(false); }}
            className={clsx(
              'flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg transition-colors',
              showDeploy ? 'text-violet-400 bg-violet-500/10' : 'text-zinc-500 hover:text-zinc-200 hover:bg-accent',
            )}
          >
            <Code2 size={13} /> Integrate
          </button>
          <span className={clsx(
            'px-2 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider border',
            current.status === 'published'
              ? 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20'
              : 'text-zinc-400 bg-zinc-500/10 border-zinc-500/20',
          )}>
            {current.status === 'published' ? 'Published' : 'Draft'}
          </span>
          <button
            onClick={handlePublish}
            disabled={publishing}
            className="flex items-center gap-1.5 bg-gradient-to-r from-emerald-600 to-emerald-500 text-white px-4 py-2 rounded-lg text-xs font-semibold hover:shadow-lg hover:shadow-emerald-600/25 transition-all disabled:opacity-50"
          >
            <Upload size={13} /> {publishing ? 'Publishing...' : 'Publish'}
          </button>
          <button
            onClick={handleRun}
            className="flex items-center gap-1.5 bg-gradient-to-r from-violet-600 to-violet-500 text-white px-4 py-2 rounded-lg text-xs font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all"
          >
            <Play size={13} /> Run
          </button>
        </div>
      </div>

      {/* Settings panel */}
      {showSettings && (
        <div className="bg-card/90 border-b border-border px-6 py-4 animate-slide-in-right">
          <div className="flex items-center gap-8">
            <div>
              <label className="block text-[10px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Monthly Budget</label>
              <div className="flex items-center gap-2">
                <span className="text-sm text-zinc-400">$</span>
                <input type="number" value={monthlyBudget} onChange={(e) => setMonthlyBudget(Math.max(0, Number(e.target.value)))} min={0}
                  className="w-24 px-3 py-1.5 bg-muted border border-border rounded-lg text-sm text-foreground focus:ring-2 focus:ring-zinc-500 outline-none" />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Per-Run Limit</label>
              <div className="flex items-center gap-2">
                <span className="text-sm text-zinc-400">$</span>
                <span className="text-sm text-zinc-300 font-mono">{current.budget_limit_per_run.toFixed(2)}</span>
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Status</label>
              <span className={`text-sm font-medium ${current.is_active ? 'text-zinc-400' : 'text-zinc-500'}`}>
                {current.is_active ? 'Active' : 'Draft'}
              </span>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Created</label>
              <span className="text-sm text-zinc-400">{new Date(current.created_at).toLocaleDateString()}</span>
            </div>
            <div className="ml-auto">
              <button
                onClick={async () => {
                  if (!guardDemo('update settings')) return;
                  if (!id) return;
                  setSaving(true);
                  try {
                    const updated = await api.workflows.update(id, { name, monthly_budget: monthlyBudget });
                    setCurrent(updated);
                    setToast({ type: 'success', message: 'Settings saved' });
                    setTimeout(() => setToast(null), 2000);
                  } catch (e) {
                    setToast({ type: 'error', message: (e as Error).message });
                    setTimeout(() => setToast(null), 4000);
                  } finally { setSaving(false); }
                }}
                disabled={saving}
                className="flex items-center gap-1.5 px-4 py-2 bg-foreground text-background text-xs font-medium rounded-lg hover:opacity-80 transition-colors disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 flex">
        {/* Canvas */}
        <div className="flex-1">
          <WorkflowCanvas
            initialNodes={current.canvas_data?.nodes || []}
            initialEdges={current.canvas_data?.edges || []}
            budgetLimit={current.budget_limit_per_run}
            onSave={handleSave}
            saving={saving}
          />
        </div>

        {/* Deploy / Integrate panel */}
        {showDeploy && (
          <div className="w-96 bg-card border-l border-border flex flex-col animate-slide-in-right overflow-y-auto">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">Integrate This Workflow</h3>
              <button onClick={() => setShowDeploy(false)} className="p-1 hover:bg-accent rounded-lg text-zinc-500 hover:text-foreground transition-colors">
                <X size={14} />
              </button>
            </div>
            <div className="p-4">
              <WorkflowDeployPanel workflowId={id || ''} workflowName={name} />
            </div>
          </div>
        )}

        {/* Runs panel */}
        {showRuns && (
          <div className="w-80 bg-card border-l border-border flex flex-col animate-slide-in-right overflow-hidden">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">Run History</h3>
              <button onClick={() => { setShowRuns(false); setSelectedRun(null); }} className="p-1 hover:bg-accent rounded-lg text-zinc-500 hover:text-foreground transition-colors">
                <X size={14} />
              </button>
            </div>

            {/* Run detail view */}
            {selectedRun ? (
              <div className="flex-1 overflow-y-auto">
                <button onClick={() => setSelectedRun(null)} className="flex items-center gap-1 px-4 py-2 text-xs text-zinc-400 hover:text-zinc-400">
                  <ArrowLeft size={10} /> Back to list
                </button>
                <div className="px-4 pb-4 space-y-4">
                  {/* Status */}
                  {(() => {
                    const cfg = STATUS_CONFIG[selectedRun.status] || STATUS_CONFIG.running;
                    const StatusIcon = cfg.icon;
                    return (
                      <div className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium ${cfg.color}`}>
                        <StatusIcon size={14} />
                        {cfg.label}
                      </div>
                    );
                  })()}

                  {/* Stats */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-muted/50 rounded-lg p-3">
                      <p className="text-[10px] text-zinc-600">Cost</p>
                      <p className="text-sm font-mono text-foreground">${selectedRun.total_cost.toFixed(4)}</p>
                    </div>
                    <div className="bg-muted/50 rounded-lg p-3">
                      <p className="text-[10px] text-zinc-600">Duration</p>
                      <p className="text-sm font-mono text-foreground">{formatDuration(selectedRun.started_at, selectedRun.completed_at)}</p>
                    </div>
                    <div className="bg-muted/50 rounded-lg p-3">
                      <p className="text-[10px] text-zinc-600">Input Tokens</p>
                      <p className="text-sm font-mono text-foreground">{selectedRun.total_input_tokens.toLocaleString()}</p>
                    </div>
                    <div className="bg-muted/50 rounded-lg p-3">
                      <p className="text-[10px] text-zinc-600">Output Tokens</p>
                      <p className="text-sm font-mono text-foreground">{selectedRun.total_output_tokens.toLocaleString()}</p>
                    </div>
                  </div>

                  {/* Current node */}
                  {selectedRun.current_node_id && (
                    <div>
                      <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-1">Current Node</p>
                      <p className="text-xs text-zinc-300 font-mono">{selectedRun.current_node_id}</p>
                    </div>
                  )}

                  {/* Node results */}
                  {selectedRun.node_results && Object.keys(selectedRun.node_results).length > 0 && (
                    <div>
                      <p className="text-[10px] text-zinc-500 uppercase tracking-wider mb-2">Node Results</p>
                      <div className="space-y-1.5">
                        {Object.entries(selectedRun.node_results).map(([nodeId, result]) => {
                          const r = result as { status?: string; result?: unknown };
                          const resObj: Record<string, unknown> = (() => {
                            const raw = r.result;
                            if (typeof raw === 'object' && raw) return raw as Record<string, unknown>;
                            if (typeof raw !== 'string') return {};
                            try { const p = JSON.parse(raw); return typeof p === 'object' && p ? p : {}; } catch { /* ignore */ }
                            try { const fixed = (raw as string).replace(/'/g, '"').replace(/True/g, 'true').replace(/False/g, 'false').replace(/None/g, 'null'); const p = JSON.parse(fixed); return typeof p === 'object' && p ? p : {}; } catch { return {}; }
                          })();
                          const text = resObj.text as string | undefined;
                          const cost = resObj.cost as number | undefined;
                          const pdfBase64 = resObj.pdf_base64 as string | undefined;
                          const pdfFilename = (resObj.download_filename as string) || 'document.pdf';
                          const pdfMessage = resObj.message as string | undefined;

                          return (
                            <div key={nodeId} className="bg-muted/50 rounded-lg p-2.5">
                              <div className="flex items-center justify-between mb-1">
                                <span className="text-[11px] font-mono text-zinc-300">{nodeId}</span>
                                <span className={clsx('text-[10px] font-medium',
                                  r.status === 'completed' ? 'text-emerald-400' : r.status === 'failed' ? 'text-red-400' : 'text-zinc-500'
                                )}>{r.status}</span>
                              </div>
                              {/* AI text response */}
                              {text && (
                                <p className="text-[10px] text-zinc-400 leading-relaxed whitespace-pre-wrap mt-1">{text}</p>
                              )}
                              {cost != null && (
                                <p className="text-[10px] text-zinc-600 mt-1 font-mono">${Number(cost).toFixed(4)}</p>
                              )}
                              {/* PDF download */}
                              {pdfBase64 && (
                                <div className="mt-2">
                                  <p className="text-[10px] text-zinc-500 mb-1">{pdfMessage || 'PDF generated'}</p>
                                  <button
                                    onClick={() => {
                                      const bytes = atob(pdfBase64);
                                      const arr = new Uint8Array(bytes.length);
                                      for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i);
                                      const blob = new Blob([arr], { type: 'application/pdf' });
                                      const url = URL.createObjectURL(blob);
                                      const a = document.createElement('a');
                                      a.href = url; a.download = pdfFilename; a.click();
                                      URL.revokeObjectURL(url);
                                    }}
                                    className="flex items-center gap-1.5 text-[11px] font-medium text-violet-400 hover:text-violet-300 transition-colors"
                                  >
                                    <ArrowDown size={12} /> Download {pdfFilename}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              /* Runs list */
              <div className="flex-1 overflow-y-auto">
                {runsLoading && runs.length === 0 && (
                  <div className="flex items-center justify-center py-12">
                    <div className="w-6 h-6 border-2 border-zinc-500 border-t-transparent rounded-full animate-spin" />
                  </div>
                )}
                {!runsLoading && runs.length === 0 && (
                  <div className="text-center py-12 px-4">
                    <Activity size={24} className="text-zinc-700 mx-auto mb-3" />
                    <p className="text-xs text-zinc-500">No runs yet</p>
                    <p className="text-[10px] text-zinc-600 mt-1">Click Run to execute this workflow</p>
                  </div>
                )}
                {runs.map((run) => {
                  const cfg = STATUS_CONFIG[run.status] || STATUS_CONFIG.running;
                  const StatusIcon = cfg.icon;
                  return (
                    <button
                      key={run.id}
                      onClick={() => setSelectedRun(run)}
                      className="w-full p-4 border-b border-border hover:bg-accent/50 transition-colors text-left group"
                    >
                      <div className="flex items-center justify-between mb-1.5">
                        <div className={`flex items-center gap-1.5 text-[11px] font-medium border px-2 py-0.5 rounded-full ${cfg.color}`}>
                          <StatusIcon size={10} />
                          {cfg.label}
                        </div>
                        <ChevronRight size={12} className="text-zinc-700 group-hover:text-zinc-500" />
                      </div>
                      <div className="flex items-center gap-3 text-[10px] text-zinc-600">
                        <span className="flex items-center gap-1"><Clock size={9} /> {formatDuration(run.started_at, run.completed_at)}</span>
                        <span className="flex items-center gap-1"><DollarSign size={9} /> ${run.total_cost.toFixed(4)}</span>
                      </div>
                      <p className="text-[10px] text-zinc-700 mt-1">{new Date(run.started_at).toLocaleString()}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
