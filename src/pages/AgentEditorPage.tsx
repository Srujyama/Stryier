import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Save, Play, Settings, Wrench, Activity, Loader2, Bot,
  ChevronDown, ChevronRight, Check, XCircle, Clock, DollarSign,
  Shield, AlertCircle, Cpu, Zap, Code2, Power, FileDown, Eye, Ban,
  ShieldAlert, Lock, X, Plus,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { authedFetch as apiFetch, waitForAuth } from '../lib/authedFetch';
import { auth } from '../lib/firebase';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { AgentDeployPanel } from '../components/common/IntegrationSnippets';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

// ── Types ──

interface Agent {
  id: string;
  name: string;
  goal: string;
  instructions: string;
  model: string;
  status: 'idle' | 'running' | 'error';
  enabled_tools: string[];
  require_approval: boolean;
  max_actions: number;
  cost_limit: number;
  last_run_at: string | null;
  created_at: string;
  trigger_type?: string;
  cron_expression?: string;
}

interface Integration {
  id: string;
  name: string;
  icon: string;
  category: string;
  description: string;
}

interface AgentStep {
  step_number: number;
  type: 'thinking' | 'tool_call' | 'answer';
  thought?: string;
  tool_name?: string;
  tool_input?: Record<string, unknown>;
  tool_output?: Record<string, unknown>;
  answer?: string;
  cost: number;
  duration_ms: number;
}

interface AgentRun {
  id: string;
  status: 'running' | 'completed' | 'failed' | 'cancelled';
  started_at: string;
  completed_at: string | null;
  total_cost: number;
  total_duration_ms: number;
  steps: AgentStep[];
  final_answer: string | null;
  error: string | null;
}

interface GuardrailsConfig {
  pii_detection_enabled: boolean;
  pii_action: 'warn' | 'redact' | 'block';
  content_filter_keywords: string;
}

interface PermissionsConfig {
  permission_scopes: string[];
  dangerous_action_approval: string[];
}

interface AgentSafetyStatus {
  is_killed: boolean;
  sandbox_mode: boolean;
}

// ── Constants ──

const MODELS = [
  { value: 'gpt-4o', label: 'GPT-4o' },
  { value: 'gpt-4o-mini', label: 'GPT-4o Mini' },
  { value: 'claude-sonnet-4-20250514', label: 'Claude Sonnet' },
  { value: 'claude-opus-4-20250514', label: 'Claude Opus' },
];

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string; borderColor: string; variant: 'info' | 'success' | 'destructive' | 'secondary' | 'warning' }> = {
  running:   { label: 'Running',   color: 'text-blue-600 dark:text-blue-400',    bg: 'bg-blue-500/10',    borderColor: 'border-blue-500/20',    variant: 'info' },
  completed: { label: 'Completed', color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10', borderColor: 'border-emerald-500/20', variant: 'success' },
  failed:    { label: 'Failed',    color: 'text-red-600 dark:text-red-400',     bg: 'bg-red-500/10',     borderColor: 'border-red-500/20',     variant: 'destructive' },
  cancelled: { label: 'Cancelled', color: 'text-muted-foreground',              bg: 'bg-muted',          borderColor: 'border-border',         variant: 'secondary' },
};

type TabId = 'configure' | 'tools' | 'activity' | 'deploy' | 'governance';

// ── Component ──

export default function AgentEditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  // Agent state
  const [agent, setAgent] = useState<Agent | null>(null);
  const [loadError, setLoadError] = useState('');

  // Configure tab
  const [name, setName] = useState('');
  const [goal, setGoal] = useState('');
  const [instructions, setInstructions] = useState('');
  const [model, setModel] = useState('gpt-4o');
  const [triggerType, setTriggerType] = useState('manual');
  const [cronExpression, setCronExpression] = useState('');
  const [saving, setSaving] = useState(false);

  // Tools tab
  const [catalog, setCatalog] = useState<Integration[]>([]);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [enabledTools, setEnabledTools] = useState<string[]>([]);
  const [requireApproval, setRequireApproval] = useState(true);
  const [maxActions, setMaxActions] = useState(10);
  const [costLimit, setCostLimit] = useState(1.0);
  const [savingTools, setSavingTools] = useState(false);

  // Activity tab
  const [runs, setRuns] = useState<AgentRun[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [selectedRun, setSelectedRun] = useState<AgentRun | null>(null);
  const [running, setRunning] = useState(false);
  const [expandedSteps, setExpandedSteps] = useState<Set<number>>(new Set());

  // Governance state
  const [guardrails, setGuardrails] = useState<GuardrailsConfig>({
    pii_detection_enabled: false,
    pii_action: 'warn',
    content_filter_keywords: '',
  });
  const [guardrailsSaving, setGuardrailsSaving] = useState(false);
  const [permissions, setPermissions] = useState<PermissionsConfig>({
    permission_scopes: [],
    dangerous_action_approval: [],
  });
  const [permissionsSaving, setPermissionsSaving] = useState(false);
  const [safetyStatus, setSafetyStatus] = useState<AgentSafetyStatus>({ is_killed: false, sandbox_mode: false });
  const [killLoading, setKillLoading] = useState(false);
  const [sandboxLoading, setSandboxLoading] = useState(false);
  const [newScope, setNewScope] = useState('');
  const [newDangerousAction, setNewDangerousAction] = useState('');

  // Mounted ref (guard setState after unmount)
  const mountedRef = useRef(true);
  useEffect(() => {
    return () => { mountedRef.current = false; };
  }, []);

  // Polling ref (cleanup on unmount to prevent memory leak)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  // UI
  const [activeTab, setActiveTab] = useState<TabId>('configure');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((type: 'success' | 'error', message: string) => {
    if (!mountedRef.current) return;
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ type, message });
    toastTimerRef.current = setTimeout(() => {
      if (mountedRef.current) setToast(null);
      toastTimerRef.current = null;
    }, 3000);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  // ── Data fetching ──

  const fetchAgent = useCallback(() => {
    if (!id) return;
    setLoadError('');
    apiFetch<Agent>(`/api/agents/${id}`)
      .then(a => {
        setAgent(a);
        setName(a.name);
        setGoal(a.goal);
        setInstructions(a.instructions || '');
        setModel(a.model || 'gpt-4o');
        setTriggerType(a.trigger_type || 'manual');
        setCronExpression(a.cron_expression || '');
        setEnabledTools(a.enabled_tools || []);
        setRequireApproval(a.require_approval ?? true);
        setMaxActions(a.max_actions ?? 10);
        setCostLimit(a.cost_limit ?? 1.0);
      })
      .catch(e => {
        setLoadError((e as Error).message || 'Failed to load agent');
      });
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { fetchAgent(); }, [fetchAgent]);

  const fetchCatalog = useCallback(() => {
    setCatalogLoading(true);
    apiFetch<Integration[] | { items: Integration[] }>('/api/integrations/catalog')
      .then(data => setCatalog(Array.isArray(data) ? data : (data as { items?: Integration[] }).items ?? []))
      .catch((e) => {
        if (import.meta.env.DEV) console.error('[AgentEditor] catalog:', e);
        setCatalog([]);
        showToast('error', 'Failed to load tool catalog');
      })
      .finally(() => setCatalogLoading(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fetchRuns = useCallback(() => {
    if (!id) return;
    setRunsLoading(true);
    apiFetch<AgentRun[] | { runs: AgentRun[] }>(`/api/agents/${id}/runs`)
      .then(data => setRuns(Array.isArray(data) ? data : data.runs ?? []))
      .catch((e) => {
        if (import.meta.env.DEV) console.error('[AgentEditor] runs:', e);
        setRuns([]);
        showToast('error', 'Failed to load run history');
      })
      .finally(() => setRunsLoading(false));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (activeTab === 'tools' && catalog.length === 0) fetchCatalog();
    if (activeTab === 'activity') fetchRuns();
  }, [activeTab, catalog.length, fetchCatalog, fetchRuns]);

  // ── Handlers ──

  const handleSaveConfig = async () => {
    if (!guardDemo('save agent configuration')) return;
    if (!id || saving) return;
    if (!model) { showToast('error', 'Please select a model'); return; }
    setSaving(true);
    try {
      const updated = await apiFetch<Agent>(`/api/agents/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name, goal, instructions, model, trigger_type: triggerType, cron_expression: cronExpression }),
      });
      if (!mountedRef.current) return;
      setAgent(updated);
      showToast('success', 'Agent configuration saved');
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const handleSaveTools = async () => {
    if (!guardDemo('save agent tools')) return;
    if (!id || savingTools) return;
    setSavingTools(true);
    try {
      const updated = await apiFetch<Agent>(`/api/agents/${id}`, {
        method: 'PUT',
        body: JSON.stringify({
          enabled_tools: enabledTools,
          require_approval: requireApproval,
          max_actions: maxActions,
          cost_limit: costLimit,
        }),
      });
      if (!mountedRef.current) return;
      setAgent(updated);
      showToast('success', 'Tools and guardrails saved');
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    } finally {
      if (mountedRef.current) setSavingTools(false);
    }
  };

  const handleRunAgent = async () => {
    if (!guardDemo('run agents')) return;
    if (!id || running) return;
    setRunning(true);
    try {
      const run = await apiFetch<AgentRun>(`/api/agents/${id}/run`, { method: 'POST' });
      if (!mountedRef.current) return;
      setRuns(prev => [run, ...prev]);
      setSelectedRun(run);
      showToast('success', 'Agent run started');
      // Poll for updates (stored in ref so unmount can clean up)
      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(async () => {
        if (!mountedRef.current) {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = null;
          return;
        }
        try {
          const updated = await apiFetch<AgentRun>(`/api/agents/${id}/runs/${run.id}`);
          if (!mountedRef.current) return;
          setRuns(prev => prev.map(r => r.id === updated.id ? updated : r));
          setSelectedRun(prev => prev?.id === updated.id ? updated : prev);
          if (updated.status !== 'running') {
            if (pollRef.current) clearInterval(pollRef.current);
            pollRef.current = null;
          }
        } catch {
          if (pollRef.current) clearInterval(pollRef.current);
          pollRef.current = null;
        }
      }, 2000);
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    } finally {
      if (mountedRef.current) setRunning(false);
    }
  };

  const toggleTool = (toolId: string) => {
    setEnabledTools(prev =>
      prev.includes(toolId) ? prev.filter(t => t !== toolId) : [...prev, toolId]
    );
  };

  const toggleStep = (stepNum: number) => {
    setExpandedSteps(prev => {
      const next = new Set(prev);
      if (next.has(stepNum)) next.delete(stepNum);
      else next.add(stepNum);
      return next;
    });
  };

  // ── Governance handlers ──

  const handleSaveGuardrails = async () => {
    if (!guardDemo('save guardrails')) return;
    if (!id || guardrailsSaving) return;
    setGuardrailsSaving(true);
    try {
      await apiFetch(`/api/agents/${id}/guardrails`, {
        method: 'PUT',
        body: JSON.stringify({ guardrails_config: guardrails }),
      });
      if (!mountedRef.current) return;
      showToast('success', 'Guardrails saved');
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    } finally { if (mountedRef.current) setGuardrailsSaving(false); }
  };

  const handleSavePermissions = async () => {
    if (!guardDemo('save permissions')) return;
    if (!id || permissionsSaving) return;
    setPermissionsSaving(true);
    try {
      await apiFetch(`/api/agents/${id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify(permissions),
      });
      if (!mountedRef.current) return;
      showToast('success', 'Permissions saved');
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    } finally { if (mountedRef.current) setPermissionsSaving(false); }
  };

  const handleKillSwitch = async () => {
    if (!guardDemo('activate kill switch')) return;
    if (!id || killLoading) return;
    const wasKilled = safetyStatus.is_killed;
    setKillLoading(true);
    try {
      const endpoint = wasKilled ? 'resume' : 'kill';
      await apiFetch(`/api/agents/${id}/${endpoint}`, { method: 'POST' });
      if (!mountedRef.current) return;
      setSafetyStatus(prev => ({ ...prev, is_killed: !prev.is_killed }));
      showToast('success', wasKilled ? 'Agent resumed' : 'Agent killed');
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    } finally { if (mountedRef.current) setKillLoading(false); }
  };

  const handleToggleSandbox = async () => {
    if (!guardDemo('toggle sandbox mode')) return;
    if (!id || sandboxLoading) return;
    const wasSandboxed = safetyStatus.sandbox_mode;
    setSandboxLoading(true);
    try {
      await apiFetch(`/api/agents/${id}/sandbox`, {
        method: 'PUT',
        body: JSON.stringify({ sandbox_mode: !wasSandboxed }),
      });
      if (!mountedRef.current) return;
      setSafetyStatus(prev => ({ ...prev, sandbox_mode: !prev.sandbox_mode }));
      showToast('success', wasSandboxed ? 'Sandbox mode disabled' : 'Sandbox mode enabled');
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    } finally { if (mountedRef.current) setSandboxLoading(false); }
  };

  const [exporting, setExporting] = useState(false);

  const handleExportAgent = async () => {
    if (!id || exporting) return;
    setExporting(true);
    try {
      await waitForAuth();
      const user = auth.currentUser;
      const token = user ? await user.getIdToken() : null;
      const res = await fetch(`${BASE_URL}/api/agents/${id}/export`, {
        headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      });
      if (!res.ok) throw new Error(`Export failed: ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `agent-${id}.json`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      if (!mountedRef.current) return;
      showToast('error', (e as Error).message);
    } finally {
      if (mountedRef.current) setExporting(false);
    }
  };

  const addScope = () => {
    const trimmed = newScope.trim();
    if (trimmed && !permissions.permission_scopes.includes(trimmed)) {
      setPermissions(prev => ({ ...prev, permission_scopes: [...prev.permission_scopes, trimmed] }));
      setNewScope('');
    }
  };

  const removeScope = (scope: string) => {
    setPermissions(prev => ({ ...prev, permission_scopes: prev.permission_scopes.filter(s => s !== scope) }));
  };

  const addDangerousAction = () => {
    const trimmed = newDangerousAction.trim();
    if (trimmed && !permissions.dangerous_action_approval.includes(trimmed)) {
      setPermissions(prev => ({ ...prev, dangerous_action_approval: [...prev.dangerous_action_approval, trimmed] }));
      setNewDangerousAction('');
    }
  };

  const removeDangerousAction = (action: string) => {
    setPermissions(prev => ({ ...prev, dangerous_action_approval: prev.dangerous_action_approval.filter(a => a !== action) }));
  };

  const formatDuration = (ms: number) => {
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
    return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
  };

  const formatTime = (iso: string) => new Date(iso).toLocaleString();

  // ── Loading / error states ──

  if (loadError) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <div className="text-center max-w-sm mx-4">
          <AlertCircle size={32} className="text-destructive mx-auto mb-4" aria-hidden="true" />
          <h2 className="text-lg font-semibold mb-2">Failed to load agent</h2>
          <p role="alert" className="text-sm text-muted-foreground mb-6">{loadError}</p>
          <div className="flex justify-center gap-3">
            <Button onClick={fetchAgent}>Try again</Button>
            <Button variant="outline" onClick={() => navigate('/agents')}>
              <ArrowLeft size={14} className="mr-1.5" aria-hidden="true" /> Back to Agents
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!agent) {
    return (
      <div className="min-h-screen bg-background">
        {/* Skeleton header */}
        <div className="bg-card border-b border-border px-6 py-4">
          <div className="max-w-5xl mx-auto flex items-center gap-4">
            <div className="w-8 h-8 rounded-lg bg-muted animate-pulse" />
            <div className="w-10 h-10 rounded-xl bg-muted animate-pulse" />
            <div className="flex-1 space-y-1.5">
              <div className="h-5 w-44 bg-muted animate-pulse rounded" />
              <div className="h-3 w-28 bg-muted animate-pulse rounded" />
            </div>
            <div className="h-6 w-16 bg-muted animate-pulse rounded-full" />
          </div>
        </div>
        {/* Skeleton tabs */}
        <div className="border-b border-border bg-card/50">
          <div className="max-w-5xl mx-auto flex gap-4 py-3 px-5">
            {Array.from({ length: 5 }).map((_, i) => (
              <div key={i} className="h-5 w-20 bg-muted animate-pulse rounded" />
            ))}
          </div>
        </div>
        {/* Skeleton form */}
        <div className="max-w-5xl mx-auto px-6 py-8">
          <div className="max-w-2xl space-y-6">
            {[80, 80, 192, 80, 40].map((h, i) => (
              <div key={i} className="space-y-2">
                <div className="h-3 w-20 bg-muted animate-pulse rounded" />
                <div className="bg-muted animate-pulse rounded-lg" style={{ height: `${h / 4}px` }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ── Tab content builders ──

  const TABS: { id: TabId; label: string; icon: typeof Settings }[] = [
    { id: 'configure', label: 'Configure', icon: Settings },
    { id: 'tools', label: 'Tools', icon: Wrench },
    { id: 'activity', label: 'Activity', icon: Activity },
    { id: 'governance', label: 'Governance', icon: Shield },
    { id: 'deploy', label: 'Deploy', icon: Code2 },
  ];

  const renderConfigure = () => (
    <div className="max-w-2xl space-y-6">
      <div>
        <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Name</label>
        <Input value={name} onChange={e => setName(e.target.value)} placeholder="e.g. Sales Lead Qualifier" aria-label="Agent name" />
      </div>
      <div>
        <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Goal</label>
        <Textarea
          value={goal}
          onChange={e => setGoal(e.target.value)}
          placeholder="What should this agent accomplish? (e.g. Monitor inbox for sales leads and add them to HubSpot)"
          rows={3}
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Instructions</label>
        <p className="text-[11px] text-muted-foreground/70 mb-2 leading-relaxed">
          Write clear instructions for your agent. Example: "You are a customer support agent for Acme Corp. When a user asks about returns, look up their order in the orders table and explain the return policy."
        </p>
        <Textarea
          value={instructions}
          onChange={e => setInstructions(e.target.value)}
          placeholder="Detailed instructions for how the agent should behave, what to prioritize, edge cases to handle..."
          rows={6}
          className="font-mono text-sm"
        />
      </div>
      <div>
        <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Model</label>
        <select
          value={model}
          onChange={e => setModel(e.target.value)}
          aria-label="AI model"
          className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-sm text-foreground focus:ring-2 focus:ring-ring outline-none transition-colors"
        >
          {MODELS.map(m => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      </div>
      {/* Schedule Trigger */}
      <div>
        <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Trigger</label>
        <select
          value={triggerType}
          onChange={e => setTriggerType(e.target.value)}
          aria-label="Trigger type"
          className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-sm text-foreground focus:ring-2 focus:ring-ring outline-none transition-colors"
        >
          <option value="manual">Manual</option>
          <option value="schedule">Schedule (Cron)</option>
          <option value="webhook">Webhook</option>
          <option value="event">Event</option>
        </select>
      </div>
      {triggerType === 'schedule' && (
        <div>
          <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">
            Cron Expression
          </label>
          <Input
            value={cronExpression}
            onChange={e => setCronExpression(e.target.value)}
            placeholder="*/30 * * * *"
            className="font-mono text-sm"
          />
          <p className="text-xs text-muted-foreground mt-1.5">
            {cronExpression === '*/5 * * * *' ? 'Every 5 minutes' :
             cronExpression === '*/15 * * * *' ? 'Every 15 minutes' :
             cronExpression === '*/30 * * * *' ? 'Every 30 minutes' :
             cronExpression === '0 * * * *' ? 'Every hour' :
             cronExpression === '0 */6 * * *' ? 'Every 6 hours' :
             cronExpression === '0 0 * * *' ? 'Daily at midnight' :
             cronExpression === '0 9 * * 1-5' ? 'Weekdays at 9am' :
             'Standard cron format: minute hour day month weekday'}
          </p>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {[
              { label: 'Every 5m', cron: '*/5 * * * *' },
              { label: 'Every 30m', cron: '*/30 * * * *' },
              { label: 'Hourly', cron: '0 * * * *' },
              { label: 'Daily', cron: '0 0 * * *' },
              { label: 'Weekdays 9am', cron: '0 9 * * 1-5' },
            ].map(p => (
              <button
                key={p.cron}
                onClick={() => setCronExpression(p.cron)}
                className={`text-xs px-2 py-1 rounded border transition-colors ${
                  cronExpression === p.cron
                    ? 'bg-primary text-primary-foreground border-primary'
                    : 'bg-muted border-border text-muted-foreground hover:text-foreground'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      )}
      <Button onClick={handleSaveConfig} disabled={saving} className="gap-1.5">
        {saving ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
        {saving ? 'Saving...' : 'Save Configuration'}
      </Button>
    </div>
  );

  const renderTools = () => (
    <div className="space-y-8">
      {/* Integrations grid */}
      <div>
        <h3 className="text-sm font-semibold mb-1">Available Integrations</h3>
        <p className="text-xs text-muted-foreground mb-4">Select which tools this agent can use</p>
        {catalogLoading ? (
          <div className="flex justify-center py-12">
            <Loader2 size={18} className="animate-spin text-muted-foreground" aria-hidden="true" />
          </div>
        ) : catalog.length === 0 ? (
          <div className="text-center py-12 bg-muted/30 rounded-xl border border-border">
            <Wrench size={24} className="text-muted-foreground/30 mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">No integrations available</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {catalog.map(integration => {
              const isEnabled = enabledTools.includes(integration.id);
              return (
                <button
                  key={integration.id}
                  onClick={() => toggleTool(integration.id)}
                  role="checkbox"
                  aria-checked={isEnabled}
                  aria-label={`${isEnabled ? 'Disable' : 'Enable'} ${integration.name} integration`}
                  className={`relative p-4 rounded-xl border text-left transition-all duration-150 ${
                    isEnabled
                      ? 'border-primary/40 bg-primary/5 shadow-sm shadow-primary/10'
                      : 'border-border bg-card hover:border-border hover:bg-accent/50 hover:shadow-sm'
                  }`}
                >
                  {isEnabled && (
                    <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-primary flex items-center justify-center">
                      <Check size={12} className="text-white" aria-hidden="true" />
                    </div>
                  )}
                  <div className="text-2xl mb-2">{integration.icon || '🔌'}</div>
                  <p className="text-sm font-medium truncate">{integration.name}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5 line-clamp-1">{integration.category}</p>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Guardrails */}
      <div className="max-w-lg space-y-5 pt-4 border-t border-border">
        <h3 className="text-sm font-semibold">Guardrails</h3>

        {/* Human approval toggle */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield size={14} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
            <div>
              <p className="text-sm font-medium">Require human approval before actions</p>
              <p className="text-xs text-muted-foreground">Agent will pause and ask before executing tools</p>
            </div>
          </div>
          <button
            onClick={() => setRequireApproval(!requireApproval)}
            role="switch"
            aria-checked={requireApproval}
            aria-label={requireApproval ? 'Disable human approval' : 'Enable human approval'}
            className={`relative w-11 h-6 rounded-full transition-colors ${
              requireApproval ? 'bg-primary' : 'bg-muted'
            }`}
          >
            <div className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${
              requireApproval ? 'translate-x-[22px]' : 'translate-x-0.5'
            }`} />
          </button>
        </div>

        {/* Max actions slider */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              <Zap size={14} className="text-primary" aria-hidden="true" />
              <p className="text-sm font-medium">Max actions per run</p>
            </div>
            <span className="text-sm font-mono text-foreground bg-muted px-2 py-0.5 rounded">{maxActions}</span>
          </div>
          <input
            type="range"
            min={1}
            max={20}
            value={maxActions}
            onChange={e => setMaxActions(Number(e.target.value))}
            aria-label="Max actions per run"
            className="w-full accent-primary"
          />
          <div className="flex justify-between text-[10px] text-muted-foreground mt-1">
            <span>1</span>
            <span>10</span>
            <span>20</span>
          </div>
        </div>

        {/* Cost limit */}
        <div>
          <div className="flex items-center gap-2 mb-2">
            <DollarSign size={14} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <p className="text-sm font-medium">Cost limit per run</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">$</span>
            <Input
              type="number"
              value={costLimit}
              onChange={e => setCostLimit(Math.max(0, Number(e.target.value)))}
              min={0}
              step={0.1}
              className="w-32 font-mono"
            />
          </div>
        </div>

        <Button onClick={handleSaveTools} disabled={savingTools} className="gap-1.5">
          {savingTools ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
          {savingTools ? 'Saving...' : 'Save Tools & Guardrails'}
        </Button>
      </div>
    </div>
  );

  const renderStepTimeline = (run: AgentRun) => (
    <div className="space-y-0">
      {(run.steps ?? []).map((step, idx) => {
        const isExpanded = expandedSteps.has(step.step_number);
        const isLast = idx === run.steps.length - 1;
        const bgClass = idx % 2 === 0 ? 'bg-card' : 'bg-muted/30';

        return (
          <div key={step.step_number} className={`relative ${bgClass} ${isLast ? 'rounded-b-xl' : ''}`}>
            {/* Connector line */}
            {!isLast && (
              <div className="absolute left-6 top-full w-px h-0 bg-border z-10" />
            )}

            <div className="px-4 py-3.5">
              {/* Step header */}
              <div className="flex items-start gap-3">
                {/* Step number */}
                <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center shrink-0 mt-0.5">
                  <span className="text-xs font-bold text-primary">{step.step_number}</span>
                </div>

                <div className="flex-1 min-w-0">
                  {/* Thinking */}
                  {step.thought && (
                    <div className="mb-2">
                      <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Thinking</span>
                      <p className="text-sm text-muted-foreground italic leading-relaxed mt-0.5">
                        {step.thought}
                      </p>
                    </div>
                  )}

                  {/* Tool call */}
                  {step.type === 'tool_call' && step.tool_name && (
                    <div>
                      <button
                        onClick={() => toggleStep(step.step_number)}
                        className="flex items-center gap-2 group"
                      >
                        <Badge className="bg-primary/15 text-primary border-primary/20 text-[11px] gap-1">
                          <Wrench size={10} aria-hidden="true" /> {step.tool_name}
                        </Badge>
                        {isExpanded
                          ? <ChevronDown size={12} className="text-muted-foreground" aria-hidden="true" />
                          : <ChevronRight size={12} className="text-muted-foreground group-hover:text-foreground" aria-hidden="true" />}
                      </button>

                      {isExpanded && (
                        <div className="mt-2 space-y-2 animate-fade-in">
                          {step.tool_input && (
                            <div>
                              <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Input</span>
                              <pre className="mt-1 p-3 bg-muted rounded-lg text-xs text-foreground font-mono overflow-x-auto whitespace-pre-wrap border border-border">
                                {JSON.stringify(step.tool_input, null, 2)}
                              </pre>
                            </div>
                          )}
                          {step.tool_output && (
                            <div>
                              <span className="text-[10px] uppercase tracking-wider text-muted-foreground font-medium">Output</span>
                              <pre className="mt-1 p-3 bg-muted rounded-lg text-xs text-foreground font-mono overflow-x-auto whitespace-pre-wrap border border-border">
                                {JSON.stringify(step.tool_output, null, 2)}
                              </pre>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Answer step */}
                  {step.type === 'answer' && step.answer && (
                    <div className="bg-primary/5 border border-primary/15 rounded-lg p-3">
                      <span className="text-[10px] uppercase tracking-wider text-primary font-medium">Answer</span>
                      <p className="text-sm text-foreground mt-1 leading-relaxed">{step.answer}</p>
                    </div>
                  )}
                </div>

                {/* Cost badge */}
                <span className="text-[10px] font-mono text-muted-foreground shrink-0 mt-1">
                  ${(step.cost ?? 0).toFixed(4)}
                </span>
              </div>
            </div>
          </div>
        );
      })}

      {/* Final answer (if separate from steps) */}
      {run.final_answer && (
        <div className="border-t border-primary/20 bg-primary/5 rounded-b-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <Bot size={14} className="text-primary" aria-hidden="true" />
            <span className="text-xs font-semibold text-primary uppercase tracking-wider">Final Answer</span>
          </div>
          <p className="text-sm text-foreground leading-relaxed">{run.final_answer}</p>
        </div>
      )}

      {/* Error */}
      {run.error && (
        <div className="border-t border-red-500/20 bg-red-500/10 rounded-b-xl p-4">
          <div className="flex items-center gap-2 mb-1">
            <XCircle size={14} className="text-red-600 dark:text-red-400" aria-hidden="true" />
            <span className="text-xs font-semibold text-red-600 dark:text-red-400 uppercase tracking-wider">Error</span>
          </div>
          <p className="text-sm text-red-600 dark:text-red-300 font-mono">{run.error}</p>
        </div>
      )}

      {/* Summary bar */}
      <div className="flex items-center gap-4 px-4 py-3 border-t border-border bg-muted/50 rounded-b-xl text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <DollarSign size={11} aria-hidden="true" /> Total: <span className="font-mono text-foreground">${(run.total_cost ?? 0).toFixed(4)}</span>
        </span>
        <span className="flex items-center gap-1">
          <Clock size={11} aria-hidden="true" /> Duration: <span className="font-mono text-foreground">{formatDuration(run.total_duration_ms ?? 0)}</span>
        </span>
        <span className="flex items-center gap-1">
          <Activity size={11} aria-hidden="true" /> Steps: <span className="font-mono text-foreground">{(run.steps ?? []).length}</span>
        </span>
      </div>
    </div>
  );

  const renderActivity = () => (
    <div className="space-y-6">
      {/* Run button */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-semibold">Agent Runs</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Execute and monitor your agent</p>
        </div>
        <Button
          onClick={handleRunAgent}
          disabled={running}
          className="gap-1.5 bg-primary hover:bg-primary/90 hover:shadow-lg hover:shadow-primary/25 transition-all"
        >
          {running ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
          {running ? 'Starting...' : 'Run Agent'}
        </Button>
      </div>

      {/* Selected run detail */}
      {selectedRun && (
        <Card className="overflow-hidden border-primary/10">
          <div className="px-4 py-3 border-b border-border flex items-center justify-between bg-card">
            <div className="flex items-center gap-3">
              <Badge variant={STATUS_CONFIG[selectedRun.status]?.variant || 'secondary'}>
                {STATUS_CONFIG[selectedRun.status]?.label || selectedRun.status}
              </Badge>
              <span className="text-xs text-muted-foreground">{formatTime(selectedRun.started_at)}</span>
            </div>
            <button
              onClick={() => setSelectedRun(null)}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              Close
            </button>
          </div>

          {(selectedRun.steps ?? []).length > 0 ? (
            renderStepTimeline(selectedRun)
          ) : (
            <div className="p-8 text-center">
              <Loader2 size={18} className="animate-spin text-primary mx-auto mb-2" aria-hidden="true" />
              <p className="text-xs text-muted-foreground">Agent is thinking...</p>
            </div>
          )}
        </Card>
      )}

      {/* Runs list */}
      <div>
        <h4 className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-3">Run History</h4>
        {runsLoading && runs.length === 0 ? (
          <div className="flex justify-center py-12">
            <Loader2 size={18} className="animate-spin text-muted-foreground" aria-hidden="true" />
          </div>
        ) : runs.length === 0 ? (
          <div className="text-center py-12 bg-muted/20 rounded-xl border border-border">
            <Activity size={24} className="text-muted-foreground/30 mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">No runs yet</p>
            <p className="text-xs text-muted-foreground mt-1">Click Run Agent above to execute. You'll see each step, tool call, cost, and the final answer here.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {runs.map((run, i) => {
              const cfg = STATUS_CONFIG[run.status] || STATUS_CONFIG.completed;
              const isSelected = selectedRun?.id === run.id;
              return (
                <button
                  key={run.id}
                  onClick={() => setSelectedRun(run)}
                  className={`w-full p-4 rounded-xl border text-left transition-all duration-150 animate-fade-in ${
                    isSelected
                      ? 'border-primary/30 bg-primary/5 shadow-sm'
                      : 'border-border bg-card hover:bg-accent/50 hover:shadow-sm'
                  }`}
                  style={{ animationDelay: `${i * 30}ms` }}
                >
                  <div className="flex items-center justify-between mb-2">
                    <Badge variant={cfg.variant} className="text-[10px]">
                      {cfg.label}
                    </Badge>
                    <ChevronRight size={12} className="text-muted-foreground" aria-hidden="true" />
                  </div>
                  <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock size={10} aria-hidden="true" /> {formatDuration(run.total_duration_ms ?? 0)}
                    </span>
                    <span className="flex items-center gap-1">
                      <DollarSign size={10} aria-hidden="true" /> ${(run.total_cost ?? 0).toFixed(4)}
                    </span>
                    <span className="flex items-center gap-1">
                      <Activity size={10} aria-hidden="true" /> {(run.steps ?? []).length} steps
                    </span>
                  </div>
                  <p className="text-[10px] text-muted-foreground mt-1.5">{formatTime(run.started_at)}</p>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );

  const renderGovernance = () => (
    <div className="space-y-8 max-w-2xl">
      {/* Guardrails */}
      <Card className="p-6">
        <div className="flex items-center gap-2 mb-4">
          <Eye size={16} className="text-amber-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold">Guardrails</h3>
        </div>
        <div className="space-y-4">
          {/* PII Detection toggle */}
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">PII Detection</p>
              <p className="text-xs text-muted-foreground">Detect personally identifiable information in agent I/O</p>
            </div>
            <button
              onClick={() => setGuardrails(g => ({ ...g, pii_detection_enabled: !g.pii_detection_enabled }))}
              aria-label={guardrails.pii_detection_enabled ? 'Disable PII detection' : 'Enable PII detection'}
              className={`relative w-11 h-6 rounded-full transition-colors ${guardrails.pii_detection_enabled ? 'bg-amber-500' : 'bg-muted'}`}
            >
              <div className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${guardrails.pii_detection_enabled ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
            </button>
          </div>

          {/* PII Action */}
          {guardrails.pii_detection_enabled && (
            <div>
              <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">PII Action</label>
              <select
                value={guardrails.pii_action}
                onChange={e => setGuardrails(g => ({ ...g, pii_action: e.target.value as 'warn' | 'redact' | 'block' }))}
                aria-label="PII detection action"
                className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-sm text-foreground outline-none"
              >
                <option value="warn">Warn — log PII but continue execution</option>
                <option value="redact">Redact — replace PII with [REDACTED] before processing</option>
                <option value="block">Block — halt the agent run if PII is detected</option>
              </select>
              <p className="text-[11px] text-muted-foreground/60 mt-1.5">
                {guardrails.pii_action === 'warn' && 'The agent will continue but PII occurrences are logged in the audit trail for review.'}
                {guardrails.pii_action === 'redact' && 'PII (emails, phone numbers, SSNs) is automatically replaced before being sent to the AI model.'}
                {guardrails.pii_action === 'block' && 'The agent run will stop immediately and flag the run for manual review.'}
              </p>
            </div>
          )}

          {/* Content filter keywords */}
          <div>
            <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Content Filter Keywords</label>
            <Textarea
              value={guardrails.content_filter_keywords}
              onChange={e => setGuardrails(g => ({ ...g, content_filter_keywords: e.target.value }))}
              placeholder="Enter comma-separated keywords to filter (e.g., password, secret, credential)"
              rows={3}
              className="text-sm"
            />
            <p className="text-[10px] text-muted-foreground mt-1">Comma-separated list of keywords to detect and filter</p>
          </div>

          <Button onClick={handleSaveGuardrails} disabled={guardrailsSaving} className="gap-1.5">
            {guardrailsSaving ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
            {guardrailsSaving ? 'Saving...' : 'Save Guardrails'}
          </Button>
        </div>
      </Card>

      {/* Permissions */}
      <Card className="p-6">
        <div className="flex items-center gap-2 mb-4">
          <Lock size={16} className="text-blue-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold">Permissions</h3>
        </div>
        <div className="space-y-4">
          {/* Permission scopes */}
          <div>
            <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Permission Scopes</label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {permissions.permission_scopes.map(scope => (
                <span key={scope} className="flex items-center gap-1 px-2 py-1 bg-blue-500/15 border border-blue-500/20 text-blue-400 rounded-full text-[11px] font-medium">
                  {scope}
                  <button onClick={() => removeScope(scope)} className="hover:text-blue-200 transition-colors" aria-label={`Remove scope ${scope}`}><X size={10} aria-hidden="true" /></button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                value={newScope}
                onChange={e => setNewScope(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addScope(); } }}
                placeholder="e.g., slack:read, gmail:send"
                className="text-sm"
              />
              <Button variant="outline" size="sm" onClick={addScope} className="shrink-0 gap-1">
                <Plus size={12} aria-hidden="true" /> Add
              </Button>
            </div>
          </div>

          {/* Dangerous actions */}
          <div>
            <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Dangerous Actions Requiring Approval</label>
            <div className="flex flex-wrap gap-1.5 mb-2">
              {permissions.dangerous_action_approval.map(action => (
                <span key={action} className="flex items-center gap-1 px-2 py-1 bg-red-500/15 border border-red-500/20 text-red-400 rounded-full text-[11px] font-medium">
                  {action}
                  <button onClick={() => removeDangerousAction(action)} className="hover:text-red-200 transition-colors" aria-label={`Remove dangerous action ${action}`}><X size={10} aria-hidden="true" /></button>
                </span>
              ))}
            </div>
            <div className="flex gap-2">
              <Input
                value={newDangerousAction}
                onChange={e => setNewDangerousAction(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); addDangerousAction(); } }}
                placeholder="e.g., delete_data, send_email, modify_permissions"
                className="text-sm"
              />
              <Button variant="outline" size="sm" onClick={addDangerousAction} className="shrink-0 gap-1">
                <Plus size={12} aria-hidden="true" /> Add
              </Button>
            </div>
          </div>

          <Button onClick={handleSavePermissions} disabled={permissionsSaving} className="gap-1.5">
            {permissionsSaving ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Save size={14} aria-hidden="true" />}
            {permissionsSaving ? 'Saving...' : 'Save Permissions'}
          </Button>
        </div>
      </Card>

      {/* Safety Controls */}
      <Card className="p-6">
        <div className="flex items-center gap-2 mb-4">
          <ShieldAlert size={16} className="text-red-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold">Safety Controls</h3>
        </div>
        <div className="space-y-5">
          {/* Kill Switch */}
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium flex items-center gap-2">
                Kill Switch
                {safetyStatus.is_killed && (
                  <Badge variant="destructive" className="text-[10px] uppercase">Killed</Badge>
                )}
              </p>
              <p className="text-xs text-muted-foreground">Immediately halt all agent operations</p>
            </div>
            <Button
              onClick={handleKillSwitch}
              disabled={killLoading}
              variant={safetyStatus.is_killed ? 'outline' : 'destructive'}
              aria-label={safetyStatus.is_killed ? 'Resume agent' : 'Kill agent'}
              className={`gap-1.5 ${!safetyStatus.is_killed ? 'bg-red-600 hover:bg-red-700 shadow-lg shadow-red-600/25' : ''}`}
            >
              {killLoading ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : safetyStatus.is_killed ? (
                <Play size={14} aria-hidden="true" />
              ) : (
                <Power size={14} aria-hidden="true" />
              )}
              {safetyStatus.is_killed ? 'Resume Agent' : 'Kill Agent'}
            </Button>
          </div>

          {/* Sandbox Mode */}
          <div className="flex items-center justify-between border-t border-border pt-4">
            <div>
              <p className="text-sm font-medium flex items-center gap-2">
                Sandbox Mode
                {safetyStatus.sandbox_mode && (
                  <Badge className="bg-amber-500/15 text-amber-400 border-amber-500/20 text-[10px] uppercase">Active</Badge>
                )}
              </p>
              <p className="text-xs text-muted-foreground">Run agent in dry-run mode — actions are simulated but no external APIs are called, no emails sent, no data modified</p>
            </div>
            <button
              onClick={handleToggleSandbox}
              disabled={sandboxLoading}
              aria-label={safetyStatus.sandbox_mode ? 'Disable sandbox mode' : 'Enable sandbox mode'}
              className={`relative w-11 h-6 rounded-full transition-colors disabled:opacity-50 ${safetyStatus.sandbox_mode ? 'bg-amber-500' : 'bg-muted'}`}
            >
              <div className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${safetyStatus.sandbox_mode ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
            </button>
          </div>
        </div>
      </Card>

      {/* Export */}
      <Card className="p-6">
        <div className="flex items-center gap-2 mb-4">
          <FileDown size={16} className="text-zinc-400" aria-hidden="true" />
          <h3 className="text-sm font-semibold">Export</h3>
        </div>
        <p className="text-xs text-muted-foreground mb-4">Download this agent configuration as a JSON file for backup or migration.</p>
        <Button onClick={handleExportAgent} disabled={exporting} variant="outline" className="gap-1.5" aria-label="Export agent configuration as JSON">
          {exporting ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <FileDown size={14} aria-hidden="true" />}
          {exporting ? 'Exporting...' : 'Export Agent JSON'}
        </Button>
      </Card>
    </div>
  );

  // ── Render ──

  return (
    <div className="min-h-screen bg-background animate-fade-in">
      {/* Header */}
      <div className="bg-card border-b border-border px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center gap-4">
          <button
            onClick={() => navigate('/agents')}
            className="p-1.5 hover:bg-accent rounded-lg text-muted-foreground hover:text-foreground transition-colors"
            aria-label="Back to agents"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>

          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Bot size={20} className="text-primary" aria-hidden="true" />
          </div>

          <div className="flex-1 min-w-0">
            <h1 className="text-lg font-semibold truncate">{agent.name}</h1>
            <p className="text-xs text-muted-foreground truncate">{agent.goal || 'No goal set'}</p>
          </div>

          {/* Status */}
          <Badge variant={STATUS_CONFIG[agent.status]?.variant || 'secondary'} className="capitalize">
            {agent.status}
          </Badge>

          {/* Toast */}
          {toast && (
            <div className={`flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium animate-fade-in ${
              toast.type === 'error'
                ? 'bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400'
                : 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400'
            }`}>
              {toast.type === 'error' ? <AlertCircle size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
              {toast.message}
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-border bg-card/50">
        <div className="max-w-5xl mx-auto flex gap-0" role="tablist" aria-label="Agent editor sections">
          {TABS.map(tab => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                role="tab"
                aria-selected={isActive}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 transition-colors ${
                  isActive
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
                }`}
              >
                <Icon size={14} aria-hidden="true" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab content */}
      <div className="max-w-5xl mx-auto px-6 py-8">
        {activeTab === 'configure' && renderConfigure()}
        {activeTab === 'tools' && renderTools()}
        {activeTab === 'activity' && renderActivity()}
        {activeTab === 'governance' && renderGovernance()}
        {activeTab === 'deploy' && (
          <Card className="p-6">
            <h3 className="text-lg font-semibold mb-1">Deploy & Integrate</h3>
            <p className="text-sm text-muted-foreground mb-6">Call this agent from your application using the REST API, or schedule it to run automatically.</p>
            <AgentDeployPanel agentId={id || ''} />
          </Card>
        )}
      </div>
    </div>
  );
}
