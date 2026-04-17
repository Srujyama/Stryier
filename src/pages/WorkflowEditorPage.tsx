import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { guardDemo } from '../lib/demoGuard';
import AiKeyGate from '../components/common/AiKeyGate';
import {
  ArrowLeft, ArrowDown, Play, Settings, AlertCircle, Check,
  Clock, DollarSign, X, ChevronRight, Pause, XCircle, CheckCircle2,
  Activity, List, Upload, Code2, Shield, History, FileDown, Plus, Trash2,
  RotateCcw, GitCompare, ChevronDown,
} from 'lucide-react';
import { useApi } from '../api/useApi';
import type { WorkflowOut, RunOut, CanvasNode, CanvasEdge, EnforcementAction } from '../api/client';
import { LogoIcon } from '../components/common/Logo';
import { WorkflowDeployPanel } from '../components/common/IntegrationSnippets';
import WorkflowCanvas from '../components/workflow/WorkflowCanvas';
import { authedFetch as govFetch, waitForAuth } from '../lib/authedFetch';
import { auth } from '../lib/firebase';
import clsx from 'clsx';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

// ── Governance types ──

interface WorkflowVersion {
  version: number;
  published_by: string;
  created_at: string;
  change_summary: string;
}

interface VersionDiff {
  added_nodes: string[];
  removed_nodes: string[];
  changed_nodes: string[];
  added_edges: string[];
  removed_edges: string[];
}

interface RetryPolicy {
  max_retries: number;
  backoff_type: 'exponential' | 'linear';
  initial_delay_ms: number;
}

interface ExecutionPolicy {
  rate_limit_per_minute: number;
  max_execution_timeout_seconds: number;
  retry_policy: RetryPolicy;
  compliance_tags: string[];
}

interface ApprovalStep {
  step_order: number;
  approver_email: string;
  approver_role: string;
  is_required: boolean;
  timeout_minutes: number;
  timeout_action: string;
}

type GovernanceTab = 'versions' | 'policy' | 'approvals';

const COMPLIANCE_OPTIONS = ['GDPR', 'SOX', 'PCI-DSS', 'FERPA', 'EU AI Act'];
const ROLE_OPTIONS = ['admin', 'owner', 'reviewer', 'security', 'compliance'];
const TIMEOUT_ACTIONS = ['approve', 'reject', 'escalate'];

async function govDownload(path: string, filename: string) {
  await waitForAuth();
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch(`${BASE_URL}${path}`, {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) throw new Error(`Export failed: ${res.status}`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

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
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showRuns, setShowRuns] = useState(false);
  const [showDeploy, setShowDeploy] = useState(false);
  const [name, setName] = useState('');
  const [monthlyBudget, setMonthlyBudget] = useState(50);
  // Hierarchical per-workflow + per-run budget state (scope='workflow' and 'run').
  // Both inherit from the account default when `*Enabled` is false.
  const [wfBudgetEnabled, setWfBudgetEnabled] = useState(false);
  const [wfBudgetAmount, setWfBudgetAmount] = useState(50);
  const [wfBudgetAction, setWfBudgetAction] = useState<EnforcementAction>('alert_only');
  const [runBudgetEnabled, setRunBudgetEnabled] = useState(false);
  const [runBudgetAmount, setRunBudgetAmount] = useState(1);
  const [runBudgetAction, setRunBudgetAction] = useState<EnforcementAction>('alert_only');
  const [budgetSaving, setBudgetSaving] = useState(false);
  const [runStatus, setRunStatus] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [runs, setRuns] = useState<RunOut[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [selectedRun, setSelectedRun] = useState<RunOut | null>(null);
  const [publishing, setPublishing] = useState(false);

  // Governance state
  const [showGovernance, setShowGovernance] = useState(false);
  const [govTab, setGovTab] = useState<GovernanceTab>('versions');
  const [versions, setVersions] = useState<WorkflowVersion[]>([]);
  const [versionsLoading, setVersionsLoading] = useState(false);
  const [diffResult, setDiffResult] = useState<VersionDiff | null>(null);
  const [diffVersions, setDiffVersions] = useState<[number | null, number | null]>([null, null]);
  const [policy, setPolicy] = useState<ExecutionPolicy>({
    rate_limit_per_minute: 0,
    max_execution_timeout_seconds: 300,
    retry_policy: { max_retries: 3, backoff_type: 'exponential', initial_delay_ms: 1000 },
    compliance_tags: [],
  });
  const [policyLoading, setPolicyLoading] = useState(false);
  const [policySaving, setPolicySaving] = useState(false);
  const [approvalChain, setApprovalChain] = useState<ApprovalStep[]>([]);
  const [approvalLoading, setApprovalLoading] = useState(false);
  const [approvalSaving, setApprovalSaving] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);
  const [govError, setGovError] = useState<string | null>(null);
  const [runLoading, setRunLoading] = useState(false);

  // Refs for cleanup / race-condition protection
  const mountedRef = useRef(true);
  const toastTimeoutRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const currentRef = useRef(current);
  currentRef.current = current;

  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  const saveBudgetScopes = useCallback(async () => {
    if (!id || budgetSaving) return;
    if (!guardDemo('update workflow budgets')) return;
    setBudgetSaving(true);
    try {
      const budget = api.budget as unknown as {
        setWorkflowBudget?: (wid: string, p: { amount: number; alert_threshold_pct?: number; enforcement_action?: EnforcementAction }) => Promise<unknown>;
        deleteWorkflowBudget?: (wid: string) => Promise<void>;
        setRunBudget?: (wid: string, p: { amount: number; alert_threshold_pct?: number; enforcement_action?: EnforcementAction }) => Promise<unknown>;
        deleteRunBudget?: (wid: string) => Promise<void>;
      };
      if (wfBudgetEnabled) {
        await budget.setWorkflowBudget?.(id, { amount: wfBudgetAmount, enforcement_action: wfBudgetAction });
      } else {
        await budget.deleteWorkflowBudget?.(id);
      }
      if (runBudgetEnabled) {
        await budget.setRunBudget?.(id, { amount: runBudgetAmount, enforcement_action: runBudgetAction });
      } else {
        await budget.deleteRunBudget?.(id);
      }
      if (mountedRef.current) setToast({ type: 'success', message: 'Cost limits saved' });
    } catch (e) {
      if (mountedRef.current) setToast({ type: 'error', message: (e as Error).message || 'Failed to save cost limits' });
    } finally {
      if (mountedRef.current) setBudgetSaving(false);
    }
  }, [id, budgetSaving, api.budget, wfBudgetEnabled, wfBudgetAmount, wfBudgetAction, runBudgetEnabled, runBudgetAmount, runBudgetAction]);

  /** Show a toast safely, clearing any previous auto-dismiss timer */
  const showToast = useCallback((type: 'success' | 'error', message: string, durationMs = 4000) => {
    if (!mountedRef.current) return;
    if (toastTimeoutRef.current) clearTimeout(toastTimeoutRef.current);
    setToast({ type, message });
    toastTimeoutRef.current = setTimeout(() => {
      if (mountedRef.current) setToast(null);
    }, durationMs);
  }, []);

  // Keyboard: Escape closes panels (including export menu)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showExportMenu) setShowExportMenu(false);
        else if (showGovernance) setShowGovernance(false);
        else if (showDeploy) setShowDeploy(false);
        else if (showRuns) setShowRuns(false);
        else if (showSettings) setShowSettings(false);
        else if (selectedRun) setSelectedRun(null);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [showExportMenu, showGovernance, showDeploy, showRuns, showSettings, selectedRun]);

  // Close export menu on click outside
  const exportMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!showExportMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setShowExportMenu(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showExportMenu]);

  const fetchWorkflow = useCallback(() => {
    if (!id) return;
    setLoadError(null);
    api.workflows.get(id)
      .then(setCurrent)
      .catch((e) => {
        setLoadError((e as Error).message || 'Failed to load workflow');
      });
  }, [id, api.workflows]);

  useEffect(() => { fetchWorkflow(); }, [fetchWorkflow]);
  useEffect(() => { if (current) { setName(current.name || ''); setMonthlyBudget(current.monthly_budget ?? 50); } }, [current]);

  // Load workflow-scope + run-scope budgets (if set) so the Cost & Limits
  // section can show current values and the "inherit" toggle state.
  useEffect(() => {
    if (!id) return;
    const load = async () => {
      try {
        const getters = api.budget as unknown as {
          getWorkflowBudget?: (wid: string) => Promise<{ amount: number; enforcement_action: EnforcementAction } | null>;
          getRunBudget?: (wid: string) => Promise<{ amount: number; enforcement_action: EnforcementAction } | null>;
        };
        const [wf, run] = await Promise.all([
          getters.getWorkflowBudget?.(id) ?? Promise.resolve(null),
          getters.getRunBudget?.(id) ?? Promise.resolve(null),
        ]);
        if (!mountedRef.current) return;
        if (wf) { setWfBudgetEnabled(true); setWfBudgetAmount(wf.amount); setWfBudgetAction(wf.enforcement_action); }
        if (run) { setRunBudgetEnabled(true); setRunBudgetAmount(run.amount); setRunBudgetAction(run.enforcement_action); }
      } catch { /* budgets optional, silently ignore */ }
    };
    load();
  }, [id, api.budget]);

  const fetchRuns = useCallback(async () => {
    if (!id) return;
    setRunsLoading(true);
    try {
      const items = await api.workflows.listRuns(id);
      if (!mountedRef.current) return;
      setRuns(items);
    } catch (e) {
      if (!mountedRef.current) return;
      if (import.meta.env.DEV) console.warn('[WorkflowEditor] Run history fetch failed:', e);
      showToast('error', 'Failed to load run history');
    } finally {
      if (mountedRef.current) setRunsLoading(false);
    }
  }, [id, showToast]); // eslint-disable-line react-hooks/exhaustive-deps

  // Auto-refresh runs when panel is open (with backoff for active runs)
  const [pollCount, setPollCount] = useState(0);
  useEffect(() => {
    if (!showRuns) { setPollCount(0); return; }
    fetchRuns();
    // Don't add `runs` to deps — it would cause infinite loop.
    // Poll only if pollCount is advancing (active run detected in last fetch).
  }, [showRuns, fetchRuns]);  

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

  // ── Governance data fetching ──

  const fetchVersions = useCallback(async () => {
    if (!id) return;
    setVersionsLoading(true);
    try {
      const items = await govFetch<WorkflowVersion[]>(`/api/workflows/${id}/versions`);
      if (!mountedRef.current) return;
      setVersions(items);
    } catch (e) {
      if (!mountedRef.current) return;
      setVersions([]);
      if (import.meta.env.DEV) console.warn('[WorkflowEditor] Versions fetch failed:', e);
      setGovError('Failed to load versions');
    } finally { if (mountedRef.current) setVersionsLoading(false); }
  }, [id]);

  const fetchPolicy = useCallback(async () => {
    if (!id) return;
    setPolicyLoading(true);
    try {
      const p = await govFetch<ExecutionPolicy>(`/api/workflows/${id}/policy`);
      if (!mountedRef.current) return;
      setPolicy(p);
    } catch (e) {
      if (!mountedRef.current) return;
      if (import.meta.env.DEV) console.warn('[WorkflowEditor] Policy fetch failed:', e);
      setGovError('Failed to load execution policy');
    } finally { if (mountedRef.current) setPolicyLoading(false); }
  }, [id]);

  const fetchApprovalChain = useCallback(async () => {
    if (!id) return;
    setApprovalLoading(true);
    try {
      const chain = await govFetch<ApprovalStep[]>(`/api/workflows/${id}/approval-chain`);
      if (!mountedRef.current) return;
      setApprovalChain(chain);
    } catch (e) {
      if (!mountedRef.current) return;
      setApprovalChain([]);
      if (import.meta.env.DEV) console.warn('[WorkflowEditor] Approval chain fetch failed:', e);
      setGovError('Failed to load approval chain');
    } finally { if (mountedRef.current) setApprovalLoading(false); }
  }, [id]);

  useEffect(() => {
    if (!showGovernance) return;
    setGovError(null);
    if (govTab === 'versions') fetchVersions();
    if (govTab === 'policy') fetchPolicy();
    if (govTab === 'approvals') fetchApprovalChain();
  }, [showGovernance, govTab, fetchVersions, fetchPolicy, fetchApprovalChain]);

  const handleRollback = async (vid: number) => {
    if (!guardDemo('rollback versions')) return;
    if (!id) return;
    try {
      await govFetch(`/api/workflows/${id}/versions/${vid}/rollback`, { method: 'POST' });
      if (!mountedRef.current) return;
      showToast('success', `Rolled back to version ${vid}`, 3000);
      fetchVersions();
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    }
  };

  const handleCompareVersions = async () => {
    if (!id || diffVersions[0] == null || diffVersions[1] == null) return;
    try {
      const diff = await govFetch<VersionDiff>(`/api/workflows/${id}/versions/${diffVersions[0]}/diff/${diffVersions[1]}`);
      if (!mountedRef.current) return;
      setDiffResult(diff);
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    }
  };

  const handleSavePolicy = async () => {
    if (!guardDemo('update execution policy')) return;
    if (!id) return;
    setPolicySaving(true);
    try {
      await govFetch(`/api/workflows/${id}/policy`, { method: 'PUT', body: JSON.stringify(policy) });
      if (!mountedRef.current) return;
      showToast('success', 'Execution policy saved', 3000);
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    } finally { if (mountedRef.current) setPolicySaving(false); }
  };

  const handleSaveApprovalChain = async () => {
    if (!guardDemo('update approval chain')) return;
    if (!id) return;
    setApprovalSaving(true);
    try {
      await govFetch(`/api/workflows/${id}/approval-chain`, { method: 'PUT', body: JSON.stringify(approvalChain) });
      if (!mountedRef.current) return;
      showToast('success', 'Approval chain saved', 3000);
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    } finally { if (mountedRef.current) setApprovalSaving(false); }
  };

  const handleExport = async (format: 'stryda' | 'n8n') => {
    if (!id) return;
    try {
      await govDownload(`/api/workflows/${id}/export?format=${format}`, `workflow-${id}.${format === 'stryda' ? 'stryda' : 'n8n'}.json`);
      if (!mountedRef.current) return;
      setShowExportMenu(false);
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    }
  };

  const addApprovalStep = () => {
    setApprovalChain(prev => [
      ...prev,
      { step_order: prev.length + 1, approver_email: '', approver_role: 'reviewer', is_required: true, timeout_minutes: 60, timeout_action: 'escalate' },
    ]);
  };

  const removeApprovalStep = (idx: number) => {
    setApprovalChain(prev => prev.filter((_, i) => i !== idx).map((s, i) => ({ ...s, step_order: i + 1 })));
  };

  const updateApprovalStep = (idx: number, updates: Partial<ApprovalStep>) => {
    setApprovalChain(prev => prev.map((s, i) => i === idx ? { ...s, ...updates } : s));
  };

  const toggleComplianceTag = (tag: string) => {
    setPolicy(prev => ({
      ...prev,
      compliance_tags: prev.compliance_tags.includes(tag)
        ? prev.compliance_tags.filter(t => t !== tag)
        : [...prev.compliance_tags, tag],
    }));
  };

  const handleSave = async (nodes: CanvasNode[], edges: CanvasEdge[], budgetLimit: number) => {
    if (!guardDemo('save workflows')) return;
    if (!id || saving) return;
    setSaving(true);
    try {
      const updated = await api.workflows.update(id, { canvas_data: { nodes, edges }, budget_limit_per_run: budgetLimit ?? 1.0, name: name || 'Untitled', monthly_budget: monthlyBudget ?? 50 });
      if (!mountedRef.current) return;
      setCurrent(updated);
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', `Save failed: ${(e as Error).message}`);
    } finally { if (mountedRef.current) setSaving(false); }
  };

  const handlePublish = async () => {
    if (!guardDemo('publish workflows')) return;
    if (!id || publishing) return;
    setPublishing(true);
    try {
      // Use currentRef to read the latest canvas_data, avoiding stale closure
      const latestCurrent = currentRef.current;
      await api.workflows.update(id, { canvas_data: latestCurrent?.canvas_data, status: 'published' });
      if (!mountedRef.current) return;
      if (latestCurrent) setCurrent({ ...latestCurrent, status: 'published' });
      showToast('success', 'Workflow published', 3000);
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    } finally { if (mountedRef.current) setPublishing(false); }
  };

  const handleRun = async () => {
    if (!guardDemo('run workflows')) return;
    if (!id || runLoading) return;
    setRunLoading(true);
    try {
      const run = await api.workflows.run(id);
      if (!mountedRef.current) return;
      setRunStatus(run.status);
      setTimeout(() => { if (mountedRef.current) setRunStatus(null); }, 3000);
      // Open runs panel and refresh
      setShowRuns(true);
      setTimeout(() => { if (mountedRef.current) fetchRuns(); }, 500);
    } catch (err) {
      if (!mountedRef.current) return;
      showToast('error', (err as Error).message);
    } finally { if (mountedRef.current) setRunLoading(false); }
  };

  const formatDuration = (start: string, end: string | null) => {
    const s = new Date(start).getTime();
    const e = end ? new Date(end).getTime() : Date.now();
    const diff = Math.max(0, e - s);
    if (diff < 1000) return '<1s';
    if (diff < 60000) return `${Math.round(diff / 1000)}s`;
    return `${Math.round(diff / 60000)}m ${Math.round((diff % 60000) / 1000)}s`;
  };

  if (loadError) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#0f0f17]">
        <div className="text-center max-w-sm mx-4">
          <AlertCircle size={32} className="text-red-400 mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-white mb-2">Failed to load workflow</h2>
          <p role="alert" className="text-sm text-zinc-400 mb-6">{loadError}</p>
          <div className="flex justify-center gap-3">
            <button onClick={fetchWorkflow} className="px-4 py-2 rounded-lg text-sm font-medium bg-violet-600 hover:bg-violet-700 text-white transition-colors">Try again</button>
            <button onClick={() => navigate('/workflows')} className="px-4 py-2 rounded-lg text-sm font-medium border border-zinc-700 text-zinc-300 hover:bg-zinc-800 transition-colors flex items-center gap-1.5">
              <ArrowLeft size={14} aria-hidden="true" /> Back
            </button>
          </div>
        </div>
      </div>
    );
  }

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
        <button onClick={() => navigate('/workflows')} className="p-1.5 hover:bg-accent rounded-lg text-zinc-500 hover:text-foreground transition-colors" aria-label="Back to workflows">
          <ArrowLeft size={18} aria-hidden="true" />
        </button>

        <div className="flex items-center gap-2">
          <LogoIcon size={24} />
        </div>

        <div className="flex-1">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="text-base font-semibold text-foreground bg-transparent border-none outline-none w-full"
            aria-label="Workflow name"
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
            {toast.type === 'error' ? <AlertCircle size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
            {toast.message}
          </div>
        )}

        <div className="flex items-center gap-2" role="toolbar" aria-label="Workflow editor actions">
          <button
            onClick={() => { setShowRuns(!showRuns); if (!showRuns) fetchRuns(); }}
            className={clsx(
              'flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg transition-colors',
              showRuns ? 'text-zinc-400 bg-zinc-500/10' : 'text-zinc-500 hover:text-zinc-200 hover:bg-accent',
            )}
            aria-label="Toggle run history panel"
            aria-pressed={showRuns}
          >
            <List size={13} aria-hidden="true" /> Runs
          </button>
          <button
            onClick={() => setShowSettings(!showSettings)}
            className={clsx(
              'flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg transition-colors',
              showSettings ? 'text-zinc-400 bg-zinc-500/10' : 'text-zinc-500 hover:text-zinc-200 hover:bg-accent',
            )}
            aria-label="Toggle workflow settings"
            aria-pressed={showSettings}
          >
            <Settings size={13} aria-hidden="true" /> Settings
          </button>
          <button
            onClick={() => { setShowDeploy(!showDeploy); setShowRuns(false); setShowGovernance(false); }}
            className={clsx(
              'flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg transition-colors',
              showDeploy ? 'text-violet-400 bg-violet-500/10' : 'text-zinc-500 hover:text-zinc-200 hover:bg-accent',
            )}
            aria-label="Toggle integration panel"
            aria-pressed={showDeploy}
          >
            <Code2 size={13} aria-hidden="true" /> Integrate
          </button>
          <button
            onClick={() => { setShowGovernance(!showGovernance); setShowRuns(false); setShowDeploy(false); }}
            className={clsx(
              'flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg transition-colors',
              showGovernance ? 'text-amber-400 bg-amber-500/10' : 'text-zinc-500 hover:text-zinc-200 hover:bg-accent',
            )}
            aria-label="Toggle governance panel"
            aria-pressed={showGovernance}
          >
            <Shield size={13} aria-hidden="true" /> Governance
          </button>
          {/* Export dropdown */}
          <div className="relative" ref={exportMenuRef}>
            <button
              onClick={() => setShowExportMenu(!showExportMenu)}
              className="flex items-center gap-1.5 px-3 py-2 text-xs rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-accent transition-colors"
              aria-label="Export workflow"
              aria-expanded={showExportMenu}
            >
              <FileDown size={13} aria-hidden="true" /> Export
              <ChevronDown size={10} aria-hidden="true" />
            </button>
            {showExportMenu && (
              <div className="absolute right-0 top-full mt-1 w-52 bg-card border border-border rounded-lg shadow-xl z-50 py-1">
                <button onClick={() => handleExport('stryda')} className="w-full px-4 py-2 text-xs text-left text-zinc-300 hover:bg-accent transition-colors">
                  Export as Stryda JSON
                </button>
                <button onClick={() => handleExport('n8n')} className="w-full px-4 py-2 text-xs text-left text-zinc-300 hover:bg-accent transition-colors">
                  Export as n8n
                </button>
              </div>
            )}
          </div>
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
            aria-label={publishing ? 'Publishing workflow' : 'Publish workflow'}
          >
            <Upload size={13} aria-hidden="true" /> {publishing ? 'Publishing...' : 'Publish'}
          </button>
          <button
            onClick={handleRun}
            disabled={runLoading}
            className="flex items-center gap-1.5 bg-gradient-to-r from-violet-600 to-violet-500 text-white px-4 py-2 rounded-lg text-xs font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all disabled:opacity-50"
            aria-label={runLoading ? 'Running workflow' : 'Run workflow'}
          >
            <Play size={13} aria-hidden="true" /> {runLoading ? 'Running...' : 'Run'}
          </button>
        </div>
      </div>

      {/* Settings panel */}
      {showSettings && (
        <div className="bg-card/90 border-b border-border px-6 py-4 animate-slide-in-right space-y-5" role="region" aria-label="Workflow settings">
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
                  if (!id || saving) return;
                  setSaving(true);
                  try {
                    const updated = await api.workflows.update(id, { name, monthly_budget: monthlyBudget });
                    if (!mountedRef.current) return;
                    setCurrent(updated);
                    showToast('success', 'Settings saved', 2000);
                  } catch (e) {
                    if (!mountedRef.current) return;
                    showToast('error', (e as Error).message);
                  } finally { if (mountedRef.current) setSaving(false); }
                }}
                disabled={saving}
                className="flex items-center gap-1.5 px-4 py-2 bg-foreground text-background text-xs font-medium rounded-lg hover:opacity-80 transition-colors disabled:opacity-50"
              >
                {saving ? 'Saving...' : 'Save Settings'}
              </button>
            </div>
          </div>

          {/* ── Cost & Limits ──
              Each scope inherits from the next-most-general scope unless the
              "Custom cap" toggle is on. Workflow-scope bounds monthly spend
              across every run of this workflow; run-scope bounds a single
              execution. The strictest enforcement_action wins when multiple
              scopes trigger — see Cost Control page for the account cap. */}
          <div className="rounded-xl border border-border bg-muted/30 p-4">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h4 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <DollarSign size={14} className="text-zinc-400" /> Cost &amp; Limits
                </h4>
                <p className="text-[11px] text-zinc-500 mt-0.5">Per-workflow + per-task caps for this workflow. Unset = inherit account default.</p>
              </div>
              <button
                onClick={saveBudgetScopes}
                disabled={budgetSaving}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-foreground text-background text-xs font-medium rounded-lg hover:opacity-80 transition-colors disabled:opacity-50"
              >
                {budgetSaving ? 'Saving...' : 'Save limits'}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Workflow-scope */}
              <div className="rounded-lg border border-border bg-background p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-foreground">Per-workflow (monthly)</span>
                  <label className="flex items-center gap-2 text-[11px] text-zinc-500 cursor-pointer">
                    <input type="checkbox" checked={wfBudgetEnabled} onChange={(e) => setWfBudgetEnabled(e.target.checked)} className="accent-current" />
                    Custom cap
                  </label>
                </div>
                <div className={clsx('space-y-2 transition-opacity', !wfBudgetEnabled && 'opacity-50 pointer-events-none')}>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-zinc-400">$</span>
                    <input type="number" value={wfBudgetAmount} onChange={(e) => setWfBudgetAmount(Math.max(0, Number(e.target.value)))} min={0} step="0.01"
                      className="flex-1 px-2 py-1 bg-muted border border-border rounded text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none" />
                    <span className="text-[10px] text-zinc-500">/month</span>
                  </div>
                  <select
                    value={wfBudgetAction}
                    onChange={(e) => setWfBudgetAction(e.target.value as EnforcementAction)}
                    className="w-full px-2 py-1 bg-muted border border-border rounded text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none"
                  >
                    <option value="alert_only">Alert only</option>
                    <option value="pause_new_runs">Pause new runs</option>
                    <option value="require_approval">Pause + require approval</option>
                    <option value="hard_stop">Hard stop</option>
                  </select>
                </div>
              </div>

              {/* Run-scope */}
              <div className="rounded-lg border border-border bg-background p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-foreground">Per-task (single run)</span>
                  <label className="flex items-center gap-2 text-[11px] text-zinc-500 cursor-pointer">
                    <input type="checkbox" checked={runBudgetEnabled} onChange={(e) => setRunBudgetEnabled(e.target.checked)} className="accent-current" />
                    Custom cap
                  </label>
                </div>
                <div className={clsx('space-y-2 transition-opacity', !runBudgetEnabled && 'opacity-50 pointer-events-none')}>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-zinc-400">$</span>
                    <input type="number" value={runBudgetAmount} onChange={(e) => setRunBudgetAmount(Math.max(0, Number(e.target.value)))} min={0} step="0.01"
                      className="flex-1 px-2 py-1 bg-muted border border-border rounded text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none" />
                    <span className="text-[10px] text-zinc-500">/run</span>
                  </div>
                  <select
                    value={runBudgetAction}
                    onChange={(e) => setRunBudgetAction(e.target.value as EnforcementAction)}
                    className="w-full px-2 py-1 bg-muted border border-border rounded text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none"
                  >
                    <option value="alert_only">Alert only</option>
                    <option value="pause_new_runs">Pause new runs</option>
                    <option value="require_approval">Pause + require approval</option>
                    <option value="hard_stop">Hard stop</option>
                  </select>
                </div>
              </div>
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
          <div className="w-96 bg-card border-l border-border flex flex-col animate-slide-in-right overflow-y-auto" role="complementary" aria-label="Deploy workflow">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">Integrate This Workflow</h3>
              <button onClick={() => setShowDeploy(false)} className="p-1 hover:bg-accent rounded-lg text-zinc-500 hover:text-foreground transition-colors" aria-label="Close deploy panel">
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="p-4">
              <WorkflowDeployPanel workflowId={id || ''} workflowName={name} />
            </div>
          </div>
        )}

        {/* Runs panel */}
        {/* Governance panel */}
        {showGovernance && (
          <div className="w-[420px] bg-card border-l border-border flex flex-col animate-slide-in-right overflow-hidden" role="complementary" aria-label="Workflow governance">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><Shield size={14} className="text-amber-400" aria-hidden="true" /> Governance</h3>
              <button onClick={() => setShowGovernance(false)} className="p-1 hover:bg-accent rounded-lg text-zinc-500 hover:text-foreground transition-colors" aria-label="Close governance panel">
                <X size={14} aria-hidden="true" />
              </button>
            </div>

            {/* Governance sub-tabs */}
            <div className="flex border-b border-border">
              {([['versions', 'Versions', History], ['policy', 'Policy', Settings], ['approvals', 'Approvals', Check]] as const).map(([tabId, label, Icon]) => (
                <button
                  key={tabId}
                  onClick={() => setGovTab(tabId)}
                  className={clsx(
                    'flex-1 flex items-center justify-center gap-1.5 px-3 py-2.5 text-[11px] font-medium border-b-2 transition-colors',
                    govTab === tabId ? 'border-amber-400 text-amber-400' : 'border-transparent text-zinc-500 hover:text-zinc-300',
                  )}
                >
                  <Icon size={12} aria-hidden="true" /> {label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {govError && (
                <div role="alert" className="flex items-center justify-between px-3 py-2 rounded-lg bg-destructive/10 border border-destructive/20 text-xs text-destructive">
                  <span>{govError}</span>
                  <button onClick={() => setGovError(null)} aria-label="Dismiss error" className="p-0.5 hover:bg-destructive/20 rounded"><X size={12} aria-hidden="true" /></button>
                </div>
              )}
              {/* Version History */}
              {govTab === 'versions' && (
                <>
                  {versionsLoading ? (
                    <div className="flex justify-center py-8">
                      <div className="w-5 h-5 border-2 border-zinc-500 border-t-transparent rounded-full animate-spin" />
                    </div>
                  ) : versions.length === 0 ? (
                    <div className="text-center py-8">
                      <History size={20} className="text-zinc-700 mx-auto mb-2" aria-hidden="true" />
                      <p className="text-xs text-zinc-500">No versions yet</p>
                    </div>
                  ) : (
                    <>
                      {/* Compare selector */}
                      <div className="bg-muted/50 rounded-lg p-3 space-y-2">
                        <p className="text-[10px] text-zinc-500 uppercase tracking-wider font-medium">Compare Versions</p>
                        <div className="flex items-center gap-2">
                          <select
                            value={diffVersions[0] ?? ''}
                            onChange={e => setDiffVersions([e.target.value ? Number(e.target.value) : null, diffVersions[1]])}
                            className="flex-1 px-2 py-1.5 bg-muted border border-border rounded text-xs text-foreground outline-none"
                          >
                            <option value="">Version A</option>
                            {versions.map(v => <option key={v.version} value={v.version}>v{v.version}</option>)}
                          </select>
                          <GitCompare size={14} className="text-zinc-500" aria-hidden="true" />
                          <select
                            value={diffVersions[1] ?? ''}
                            onChange={e => setDiffVersions([diffVersions[0], e.target.value ? Number(e.target.value) : null])}
                            className="flex-1 px-2 py-1.5 bg-muted border border-border rounded text-xs text-foreground outline-none"
                          >
                            <option value="">Version B</option>
                            {versions.map(v => <option key={v.version} value={v.version}>v{v.version}</option>)}
                          </select>
                          <button
                            onClick={handleCompareVersions}
                            disabled={diffVersions[0] == null || diffVersions[1] == null}
                            className="px-3 py-1.5 bg-amber-600 text-white text-[10px] font-medium rounded hover:bg-amber-500 disabled:opacity-30 transition-colors"
                          >
                            Compare
                          </button>
                        </div>
                        {diffResult && (
                          <div className="mt-2 space-y-1 text-[10px]">
                            {diffResult.added_nodes.length > 0 && <p className="text-emerald-400">+ {diffResult.added_nodes.length} node(s) added</p>}
                            {diffResult.removed_nodes.length > 0 && <p className="text-red-400">- {diffResult.removed_nodes.length} node(s) removed</p>}
                            {diffResult.changed_nodes.length > 0 && <p className="text-amber-400">~ {diffResult.changed_nodes.length} node(s) changed</p>}
                            {diffResult.added_edges.length > 0 && <p className="text-emerald-400">+ {diffResult.added_edges.length} edge(s) added</p>}
                            {diffResult.removed_edges.length > 0 && <p className="text-red-400">- {diffResult.removed_edges.length} edge(s) removed</p>}
                            {diffResult.added_nodes.length === 0 && diffResult.removed_nodes.length === 0 && diffResult.changed_nodes.length === 0 && diffResult.added_edges.length === 0 && diffResult.removed_edges.length === 0 && (
                              <p className="text-zinc-500">No differences found</p>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Version list */}
                      <div className="space-y-2">
                        {versions.map(v => (
                          <div key={v.version} className="bg-muted/30 border border-border rounded-lg p-3">
                            <div className="flex items-center justify-between mb-1">
                              <span className="text-xs font-semibold text-foreground">v{v.version}</span>
                              <button
                                onClick={() => handleRollback(v.version)}
                                className="flex items-center gap-1 px-2 py-1 text-[10px] font-medium text-amber-400 hover:bg-amber-500/10 rounded transition-colors"
                              >
                                <RotateCcw size={10} aria-hidden="true" /> Rollback
                              </button>
                            </div>
                            <p className="text-[10px] text-zinc-400">{v.published_by}</p>
                            <p className="text-[10px] text-zinc-600 mt-0.5">{new Date(v.created_at).toLocaleString()}</p>
                            {v.change_summary && <p className="text-[10px] text-zinc-500 mt-1 italic">{v.change_summary}</p>}
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}

              {/* Execution Policy */}
              {govTab === 'policy' && (
                <>
                  {policyLoading ? (
                    <div className="flex justify-center py-8">
                      <div className="w-5 h-5 border-2 border-zinc-500 border-t-transparent rounded-full animate-spin" />
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div>
                        <label className="block text-[10px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Rate Limit (per minute, 0 = unlimited)</label>
                        <input
                          type="number" min={0} value={policy.rate_limit_per_minute}
                          onChange={e => setPolicy(p => ({ ...p, rate_limit_per_minute: Math.max(0, Number(e.target.value)) }))}
                          className="w-full px-3 py-1.5 bg-muted border border-border rounded-lg text-sm text-foreground focus:ring-2 focus:ring-amber-500/30 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Max Timeout (seconds)</label>
                        <input
                          type="number" min={1} value={policy.max_execution_timeout_seconds}
                          onChange={e => setPolicy(p => ({ ...p, max_execution_timeout_seconds: Math.max(1, Number(e.target.value)) }))}
                          className="w-full px-3 py-1.5 bg-muted border border-border rounded-lg text-sm text-foreground focus:ring-2 focus:ring-amber-500/30 outline-none"
                        />
                      </div>

                      <div className="border-t border-border pt-4">
                        <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider mb-3">Retry Policy</p>
                        <div className="space-y-3">
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">Max Retries</label>
                            <input
                              type="number" min={0} max={10} value={policy.retry_policy.max_retries}
                              onChange={e => setPolicy(p => ({ ...p, retry_policy: { ...p.retry_policy, max_retries: Math.max(0, Number(e.target.value)) } }))}
                              className="w-full px-3 py-1.5 bg-muted border border-border rounded-lg text-sm text-foreground outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">Backoff Type</label>
                            <select
                              value={policy.retry_policy.backoff_type}
                              onChange={e => setPolicy(p => ({ ...p, retry_policy: { ...p.retry_policy, backoff_type: e.target.value as 'exponential' | 'linear' } }))}
                              className="w-full px-3 py-1.5 bg-muted border border-border rounded-lg text-sm text-foreground outline-none"
                            >
                              <option value="exponential">Exponential</option>
                              <option value="linear">Linear</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">Initial Delay (ms)</label>
                            <input
                              type="number" min={100} step={100} value={policy.retry_policy.initial_delay_ms}
                              onChange={e => setPolicy(p => ({ ...p, retry_policy: { ...p.retry_policy, initial_delay_ms: Math.max(100, Number(e.target.value)) } }))}
                              className="w-full px-3 py-1.5 bg-muted border border-border rounded-lg text-sm text-foreground outline-none"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="border-t border-border pt-4">
                        <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider mb-2">Compliance Tags</p>
                        <div className="flex flex-wrap gap-2">
                          {COMPLIANCE_OPTIONS.map(tag => (
                            <button
                              key={tag}
                              onClick={() => toggleComplianceTag(tag)}
                              className={clsx(
                                'px-2.5 py-1 rounded-full text-[10px] font-medium border transition-colors',
                                policy.compliance_tags.includes(tag)
                                  ? 'bg-amber-500/20 border-amber-500/30 text-amber-400'
                                  : 'bg-muted border-border text-zinc-500 hover:text-zinc-300',
                              )}
                            >
                              {tag}
                            </button>
                          ))}
                        </div>
                      </div>

                      <button
                        onClick={handleSavePolicy}
                        disabled={policySaving}
                        className="w-full flex items-center justify-center gap-1.5 px-4 py-2 bg-amber-600 text-white text-xs font-semibold rounded-lg hover:bg-amber-500 disabled:opacity-50 transition-colors"
                      >
                        {policySaving ? 'Saving...' : 'Save Policy'}
                      </button>
                    </div>
                  )}
                </>
              )}

              {/* Approval Chain */}
              {govTab === 'approvals' && (
                <>
                  {approvalLoading ? (
                    <div className="flex justify-center py-8">
                      <div className="w-5 h-5 border-2 border-zinc-500 border-t-transparent rounded-full animate-spin" />
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {approvalChain.length === 0 && (
                        <div className="text-center py-6">
                          <Check size={20} className="text-zinc-700 mx-auto mb-2" aria-hidden="true" />
                          <p className="text-xs text-zinc-500">No approval steps configured</p>
                        </div>
                      )}
                      {approvalChain.map((step, idx) => (
                        <div key={idx} className="bg-muted/30 border border-border rounded-lg p-3 space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-[10px] font-semibold text-zinc-400 uppercase">Step {step.step_order}</span>
                            <button onClick={() => removeApprovalStep(idx)} className="p-1 text-zinc-600 hover:text-red-400 transition-colors">
                              <Trash2 size={12} aria-hidden="true" />
                            </button>
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">Approver Email</label>
                            <input
                              type="email" value={step.approver_email}
                              onChange={e => updateApprovalStep(idx, { approver_email: e.target.value })}
                              placeholder="approver@company.com"
                              className="w-full px-2 py-1.5 bg-muted border border-border rounded text-xs text-foreground outline-none"
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] text-zinc-500 mb-1">Role</label>
                              <select
                                value={step.approver_role}
                                onChange={e => updateApprovalStep(idx, { approver_role: e.target.value })}
                                className="w-full px-2 py-1.5 bg-muted border border-border rounded text-xs text-foreground outline-none"
                              >
                                {ROLE_OPTIONS.map(r => <option key={r} value={r}>{r}</option>)}
                              </select>
                            </div>
                            <div>
                              <label className="block text-[10px] text-zinc-500 mb-1">Timeout Action</label>
                              <select
                                value={step.timeout_action}
                                onChange={e => updateApprovalStep(idx, { timeout_action: e.target.value })}
                                className="w-full px-2 py-1.5 bg-muted border border-border rounded text-xs text-foreground outline-none"
                              >
                                {TIMEOUT_ACTIONS.map(a => <option key={a} value={a}>{a}</option>)}
                              </select>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className="block text-[10px] text-zinc-500 mb-1">Timeout (min)</label>
                              <input
                                type="number" min={1} value={step.timeout_minutes}
                                onChange={e => updateApprovalStep(idx, { timeout_minutes: Math.max(1, Number(e.target.value)) })}
                                className="w-full px-2 py-1.5 bg-muted border border-border rounded text-xs text-foreground outline-none"
                              />
                            </div>
                            <div className="flex items-end pb-0.5">
                              <label className="flex items-center gap-2 cursor-pointer">
                                <button
                                  onClick={() => updateApprovalStep(idx, { is_required: !step.is_required })}
                                  className={clsx(
                                    'relative w-9 h-5 rounded-full transition-colors',
                                    step.is_required ? 'bg-amber-500' : 'bg-zinc-700',
                                  )}
                                >
                                  <div className={clsx(
                                    'absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform',
                                    step.is_required ? 'translate-x-[18px]' : 'translate-x-0.5',
                                  )} />
                                </button>
                                <span className="text-[10px] text-zinc-400">Required</span>
                              </label>
                            </div>
                          </div>
                        </div>
                      ))}
                      <button
                        onClick={addApprovalStep}
                        className="w-full flex items-center justify-center gap-1.5 px-3 py-2 border border-dashed border-zinc-700 rounded-lg text-xs text-zinc-500 hover:text-zinc-300 hover:border-zinc-500 transition-colors"
                      >
                        <Plus size={12} aria-hidden="true" /> Add Approval Step
                      </button>
                      {approvalChain.length > 0 && (
                        <button
                          onClick={handleSaveApprovalChain}
                          disabled={approvalSaving}
                          className="w-full flex items-center justify-center gap-1.5 px-4 py-2 bg-amber-600 text-white text-xs font-semibold rounded-lg hover:bg-amber-500 disabled:opacity-50 transition-colors"
                        >
                          {approvalSaving ? 'Saving...' : 'Save Approval Chain'}
                        </button>
                      )}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}

        {showRuns && (
          <div className="w-80 bg-card border-l border-border flex flex-col animate-slide-in-right overflow-hidden" role="complementary" aria-label="Run history">
            <div className="flex items-center justify-between p-4 border-b border-border">
              <h3 className="text-sm font-semibold text-foreground">Run History</h3>
              <button onClick={() => { setShowRuns(false); setSelectedRun(null); }} className="p-1 hover:bg-accent rounded-lg text-zinc-500 hover:text-foreground transition-colors" aria-label="Close run history">
                <X size={14} aria-hidden="true" />
              </button>
            </div>

            {/* Run detail view */}
            {selectedRun ? (
              <div className="flex-1 overflow-y-auto">
                <button onClick={() => setSelectedRun(null)} className="flex items-center gap-1 px-4 py-2 text-xs text-zinc-400 hover:text-zinc-400">
                  <ArrowLeft size={10} aria-hidden="true" /> Back to list
                </button>
                <div className="px-4 pb-4 space-y-4">
                  {/* Status */}
                  {(() => {
                    const cfg = STATUS_CONFIG[selectedRun.status] || STATUS_CONFIG.running;
                    const StatusIcon = cfg.icon;
                    return (
                      <div className={`flex items-center gap-2 px-3 py-2 rounded-xl border text-xs font-medium ${cfg.color}`}>
                        <StatusIcon size={14} aria-hidden="true" />
                        {cfg.label}
                      </div>
                    );
                  })()}

                  {/* Stats */}
                  <div className="grid grid-cols-2 gap-2">
                    <div className="bg-muted/50 rounded-lg p-3">
                      <p className="text-[10px] text-zinc-600">Cost</p>
                      <p className="text-sm font-mono text-foreground">${(selectedRun.total_cost ?? 0).toFixed(4)}</p>
                    </div>
                    <div className="bg-muted/50 rounded-lg p-3">
                      <p className="text-[10px] text-zinc-600">Duration</p>
                      <p className="text-sm font-mono text-foreground">{formatDuration(selectedRun.started_at, selectedRun.completed_at)}</p>
                    </div>
                    <div className="bg-muted/50 rounded-lg p-3">
                      <p className="text-[10px] text-zinc-600">Input Tokens</p>
                      <p className="text-sm font-mono text-foreground">{(selectedRun.total_input_tokens ?? 0).toLocaleString()}</p>
                    </div>
                    <div className="bg-muted/50 rounded-lg p-3">
                      <p className="text-[10px] text-zinc-600">Output Tokens</p>
                      <p className="text-sm font-mono text-foreground">{(selectedRun.total_output_tokens ?? 0).toLocaleString()}</p>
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
                                <p className="text-[10px] text-zinc-600 mt-1 font-mono">${(Number(cost) || 0).toFixed(4)}</p>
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
                                    <ArrowDown size={12} aria-hidden="true" /> Download {pdfFilename}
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
                    <Activity size={24} className="text-zinc-700 mx-auto mb-3" aria-hidden="true" />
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
                          <StatusIcon size={10} aria-hidden="true" />
                          {cfg.label}
                        </div>
                        <ChevronRight size={12} className="text-zinc-700 group-hover:text-zinc-500" aria-hidden="true" />
                      </div>
                      <div className="flex items-center gap-3 text-[10px] text-zinc-600">
                        <span className="flex items-center gap-1"><Clock size={9} aria-hidden="true" /> {formatDuration(run.started_at, run.completed_at)}</span>
                        <span className="flex items-center gap-1"><DollarSign size={9} aria-hidden="true" /> ${(run.total_cost ?? 0).toFixed(4)}</span>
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
