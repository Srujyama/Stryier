import { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft, Save, Play, Settings, Wrench, Activity, Loader2, Bot,
  ChevronDown, ChevronRight, Check, XCircle, Clock, DollarSign,
  Shield, AlertCircle, Cpu, Zap, Code2,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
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

// ── API helper ──

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const user = auth.currentUser;
  const token = user ? await user.getIdToken() : null;
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`Backend error ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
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

type TabId = 'configure' | 'tools' | 'activity' | 'deploy';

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

  // UI
  const [activeTab, setActiveTab] = useState<TabId>('configure');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3000);
  };

  // ── Data fetching ──

  useEffect(() => {
    if (!id) return;
    apiFetch<Agent>(`/api/agents/${id}`)
      .then(a => {
        setAgent(a);
        setName(a.name);
        setGoal(a.goal);
        setInstructions(a.instructions || '');
        setModel(a.model || 'gpt-4o');
        setEnabledTools(a.enabled_tools || []);
        setRequireApproval(a.require_approval ?? true);
        setMaxActions(a.max_actions ?? 10);
        setCostLimit(a.cost_limit ?? 1.0);
      })
      .catch(e => {
        setLoadError((e as Error).message);
        setTimeout(() => navigate('/agents'), 2500);
      });
  }, [id, navigate]);

  const fetchCatalog = useCallback(() => {
    setCatalogLoading(true);
    apiFetch<Integration[]>('/api/integrations/catalog')
      .then(setCatalog)
      .catch(() => setCatalog([]))
      .finally(() => setCatalogLoading(false));
  }, []);

  const fetchRuns = useCallback(() => {
    if (!id) return;
    setRunsLoading(true);
    apiFetch<AgentRun[]>(`/api/agents/${id}/runs`)
      .then(setRuns)
      .catch(() => setRuns([]))
      .finally(() => setRunsLoading(false));
  }, [id]);

  useEffect(() => {
    if (activeTab === 'tools' && catalog.length === 0) fetchCatalog();
    if (activeTab === 'activity') fetchRuns();
  }, [activeTab, catalog.length, fetchCatalog, fetchRuns]);

  // ── Handlers ──

  const handleSaveConfig = async () => {
    if (!guardDemo('save agent configuration')) return;
    if (!id) return;
    setSaving(true);
    try {
      const updated = await apiFetch<Agent>(`/api/agents/${id}`, {
        method: 'PUT',
        body: JSON.stringify({ name, goal, instructions, model }),
      });
      setAgent(updated);
      showToast('success', 'Agent configuration saved');
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveTools = async () => {
    if (!guardDemo('save agent tools')) return;
    if (!id) return;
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
      setAgent(updated);
      showToast('success', 'Tools and guardrails saved');
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setSavingTools(false);
    }
  };

  const handleRunAgent = async () => {
    if (!guardDemo('run agents')) return;
    if (!id) return;
    setRunning(true);
    try {
      const run = await apiFetch<AgentRun>(`/api/agents/${id}/run`, { method: 'POST' });
      setRuns(prev => [run, ...prev]);
      setSelectedRun(run);
      showToast('success', 'Agent run started');
      // Poll for updates
      const pollInterval = setInterval(async () => {
        try {
          const updated = await apiFetch<AgentRun>(`/api/agents/${id}/runs/${run.id}`);
          setRuns(prev => prev.map(r => r.id === updated.id ? updated : r));
          setSelectedRun(prev => prev?.id === updated.id ? updated : prev);
          if (updated.status !== 'running') clearInterval(pollInterval);
        } catch {
          clearInterval(pollInterval);
        }
      }, 2000);
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setRunning(false);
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

  const formatDuration = (ms: number) => {
    if (ms < 1000) return `${ms}ms`;
    if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
    return `${Math.floor(ms / 60000)}m ${Math.round((ms % 60000) / 1000)}s`;
  };

  const formatTime = (iso: string) => new Date(iso).toLocaleString();

  // ── Loading / error states ──

  if (loadError) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <AlertCircle size={28} className="text-destructive mx-auto mb-3" />
          <p className="text-sm text-muted-foreground">{loadError}</p>
        </div>
      </div>
    );
  }

  if (!agent) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="flex flex-col items-center gap-4">
          <Loader2 size={20} className="animate-spin text-muted-foreground" />
          <p className="text-sm text-muted-foreground">Loading agent...</p>
        </div>
      </div>
    );
  }

  // ── Tab content builders ──

  const TABS: { id: TabId; label: string; icon: typeof Settings }[] = [
    { id: 'configure', label: 'Configure', icon: Settings },
    { id: 'tools', label: 'Tools', icon: Wrench },
    { id: 'activity', label: 'Activity', icon: Activity },
    { id: 'deploy', label: 'Deploy', icon: Code2 },
  ];

  const renderConfigure = () => (
    <div className="max-w-2xl space-y-6">
      <div>
        <label className="block text-xs font-medium text-muted-foreground uppercase tracking-wider mb-1.5">Name</label>
        <Input value={name} onChange={e => setName(e.target.value)} placeholder="Agent name" />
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
          className="w-full px-3 py-2 bg-muted border border-border rounded-lg text-sm text-foreground focus:ring-2 focus:ring-ring outline-none transition-colors"
        >
          {MODELS.map(m => (
            <option key={m.value} value={m.value}>{m.label}</option>
          ))}
        </select>
      </div>
      <Button onClick={handleSaveConfig} disabled={saving} className="gap-1.5">
        {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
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
            <Loader2 size={18} className="animate-spin text-muted-foreground" />
          </div>
        ) : catalog.length === 0 ? (
          <div className="text-center py-12 bg-muted/30 rounded-xl border border-border">
            <Wrench size={24} className="text-muted-foreground/30 mx-auto mb-3" />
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
                  className={`relative p-4 rounded-xl border text-left transition-all duration-150 ${
                    isEnabled
                      ? 'border-primary/40 bg-primary/5 shadow-sm shadow-primary/10'
                      : 'border-border bg-card hover:border-border hover:bg-accent/50 hover:shadow-sm'
                  }`}
                >
                  {isEnabled && (
                    <div className="absolute top-2 right-2 w-5 h-5 rounded-full bg-primary flex items-center justify-center">
                      <Check size={12} className="text-white" />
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
            <Shield size={14} className="text-amber-600 dark:text-amber-400" />
            <div>
              <p className="text-sm font-medium">Require human approval before actions</p>
              <p className="text-xs text-muted-foreground">Agent will pause and ask before executing tools</p>
            </div>
          </div>
          <button
            onClick={() => setRequireApproval(!requireApproval)}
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
              <Zap size={14} className="text-primary" />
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
            <DollarSign size={14} className="text-emerald-600 dark:text-emerald-400" />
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
          {savingTools ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          {savingTools ? 'Saving...' : 'Save Tools & Guardrails'}
        </Button>
      </div>
    </div>
  );

  const renderStepTimeline = (run: AgentRun) => (
    <div className="space-y-0">
      {run.steps.map((step, idx) => {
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
                          <Wrench size={10} /> {step.tool_name}
                        </Badge>
                        {isExpanded
                          ? <ChevronDown size={12} className="text-muted-foreground" />
                          : <ChevronRight size={12} className="text-muted-foreground group-hover:text-foreground" />}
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
                  ${step.cost.toFixed(4)}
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
            <Bot size={14} className="text-primary" />
            <span className="text-xs font-semibold text-primary uppercase tracking-wider">Final Answer</span>
          </div>
          <p className="text-sm text-foreground leading-relaxed">{run.final_answer}</p>
        </div>
      )}

      {/* Error */}
      {run.error && (
        <div className="border-t border-red-500/20 bg-red-500/10 rounded-b-xl p-4">
          <div className="flex items-center gap-2 mb-1">
            <XCircle size={14} className="text-red-600 dark:text-red-400" />
            <span className="text-xs font-semibold text-red-600 dark:text-red-400 uppercase tracking-wider">Error</span>
          </div>
          <p className="text-sm text-red-600 dark:text-red-300 font-mono">{run.error}</p>
        </div>
      )}

      {/* Summary bar */}
      <div className="flex items-center gap-4 px-4 py-3 border-t border-border bg-muted/50 rounded-b-xl text-xs text-muted-foreground">
        <span className="flex items-center gap-1">
          <DollarSign size={11} /> Total: <span className="font-mono text-foreground">${run.total_cost.toFixed(4)}</span>
        </span>
        <span className="flex items-center gap-1">
          <Clock size={11} /> Duration: <span className="font-mono text-foreground">{formatDuration(run.total_duration_ms)}</span>
        </span>
        <span className="flex items-center gap-1">
          <Activity size={11} /> Steps: <span className="font-mono text-foreground">{run.steps.length}</span>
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
          {running ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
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

          {selectedRun.steps.length > 0 ? (
            renderStepTimeline(selectedRun)
          ) : (
            <div className="p-8 text-center">
              <Loader2 size={18} className="animate-spin text-primary mx-auto mb-2" />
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
            <Loader2 size={18} className="animate-spin text-muted-foreground" />
          </div>
        ) : runs.length === 0 ? (
          <div className="text-center py-12 bg-muted/20 rounded-xl border border-border">
            <Activity size={24} className="text-muted-foreground/30 mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">No runs yet</p>
            <p className="text-xs text-muted-foreground mt-1">Click Run Agent to start</p>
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
                    <ChevronRight size={12} className="text-muted-foreground" />
                  </div>
                  <div className="flex items-center gap-4 text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock size={10} /> {formatDuration(run.total_duration_ms)}
                    </span>
                    <span className="flex items-center gap-1">
                      <DollarSign size={10} /> ${run.total_cost.toFixed(4)}
                    </span>
                    <span className="flex items-center gap-1">
                      <Activity size={10} /> {run.steps.length} steps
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

  // ── Render ──

  return (
    <div className="min-h-screen bg-background animate-fade-in">
      {/* Header */}
      <div className="bg-card border-b border-border px-6 py-4">
        <div className="max-w-5xl mx-auto flex items-center gap-4">
          <button
            onClick={() => navigate('/agents')}
            className="p-1.5 hover:bg-accent rounded-lg text-muted-foreground hover:text-foreground transition-colors"
          >
            <ArrowLeft size={18} />
          </button>

          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Bot size={20} className="text-primary" />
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
              {toast.type === 'error' ? <AlertCircle size={12} /> : <Check size={12} />}
              {toast.message}
            </div>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="border-b border-border bg-card/50">
        <div className="max-w-5xl mx-auto flex gap-0">
          {TABS.map(tab => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-2 px-5 py-3 text-sm font-medium border-b-2 transition-colors ${
                  isActive
                    ? 'border-primary text-foreground'
                    : 'border-transparent text-muted-foreground hover:text-foreground hover:border-border'
                }`}
              >
                <Icon size={14} />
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
