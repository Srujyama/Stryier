import { useState, useEffect, useCallback } from 'react';
import {
  Cloud, Server, Globe, Rocket, DollarSign, Activity, Settings,
  Play, Square, RefreshCw, Trash2, MapPin, Cpu, HardDrive,
  Loader2, ExternalLink, ChevronRight, ArrowLeft, Clock,
  Search, ArrowUpDown, Download,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import { guardDemo } from '../lib/demoGuard';
import { useApi } from '../api/useApi';
import { Button } from '../components/ui/button';
import { Card, CardContent } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

// ── Types ────────────────────────────────────────────────────────────────────

interface Deployment {
  id: string;
  resource_type: string;
  resource_id: string;
  resource_name?: string;
  deploy_target: string;
  region: string;
  status: string;
  deploy_url?: string;
  cost_estimate?: number;
  created_at?: string;
  config?: DeployConfig;
}

interface DeployConfig {
  memory_mb: number;
  timeout_s?: number;
  min_instances?: number;
  max_instances?: number;
}

interface DeployLog {
  timestamp: string;
  level: string;
  message: string;
}

interface DeployMetrics {
  requests_24h?: number;
  avg_latency_ms?: number;
  error_rate?: number;
  uptime_pct?: number;
}

interface CostEstimate {
  monthly_estimate: number;
  breakdown?: { label: string; amount: number }[];
}

interface Recommendation {
  recommended: string;
  reason: string;
  alternatives: { target: string; note: string }[];
}

// ── API helpers ──────────────────────────────────────────────────────────────

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...options?.headers,
    },
  });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  return res.json();
}

// ── Helpers ──────────────────────────────────────────────────────────────────

const STATUS_COLORS: Record<string, string> = {
  active: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
  building: 'bg-amber-500/10 text-amber-400 border-amber-500/20',
  stopped: 'bg-zinc-500/10 text-zinc-400 border-zinc-500/20',
  failed: 'bg-red-500/10 text-red-400 border-red-500/20',
};

const TARGET_INFO: Record<string, { icon: typeof Cloud; label: string; description: string }> = {
  serverless: { icon: Cloud, label: 'Serverless', description: 'Auto-scaling, pay-per-invocation. Best for variable traffic.' },
  container: { icon: Server, label: 'Container', description: 'Always-on container. Best for steady workloads.' },
  edge: { icon: Globe, label: 'Edge', description: 'Deployed to 200+ edge locations. Best for low-latency.' },
};

const REGIONS = [
  { value: 'us-east-1', label: 'US East (Virginia)' },
  { value: 'us-west-2', label: 'US West (Oregon)' },
  { value: 'eu-west-1', label: 'EU West (Ireland)' },
  { value: 'ap-southeast-1', label: 'Asia Pacific (Singapore)' },
];

// ── Component ────────────────────────────────────────────────────────────────

export default function DeployPage() {
  const [tab, setTab] = useState('active');
  const [deployments, setDeployments] = useState<Deployment[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [selectedDeploy, setSelectedDeploy] = useState<Deployment | null>(null);

  const fetchDeployments = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const data = await apiFetch<Deployment[]>('/api/deploy');
      setDeployments(data);
    } catch (e) {
      if (import.meta.env.DEV) console.error('[Deploy] fetch deployments:', e);
      setDeployments([]);
      setLoadError((e as Error).message || 'Failed to load deployments');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchDeployments(); }, [fetchDeployments]);

  return (
    <div className="p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      <div className="mb-8">
        <h1 className="text-3xl font-semibold tracking-tight">Deploy</h1>
        <p className="text-muted-foreground mt-1">
          Manage deployments, launch new resources, and estimate costs.
        </p>
      </div>

      {loadError && !selectedDeploy && (
        <div className="flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 mb-6 text-sm text-destructive">
          <span className="flex-1">{loadError}</span>
          <Button variant="ghost" size="sm" onClick={fetchDeployments}>Retry</Button>
        </div>
      )}

      {selectedDeploy ? (
        <DeploymentDetail
          deployment={selectedDeploy}
          onBack={() => { setSelectedDeploy(null); fetchDeployments(); }}
        />
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className="mb-6">
            <TabsTrigger value="active">Active Deployments</TabsTrigger>
            <TabsTrigger value="new">New Deployment</TabsTrigger>
            <TabsTrigger value="cost">Cost Calculator</TabsTrigger>
          </TabsList>

          <TabsContent value="active">
            <ActiveDeployments
              deployments={deployments}
              loading={loading}
              onRefresh={fetchDeployments}
              onSelect={setSelectedDeploy}
            />
          </TabsContent>

          <TabsContent value="new">
            <NewDeploymentWizard onCreated={() => { setTab('active'); fetchDeployments(); }} />
          </TabsContent>

          <TabsContent value="cost">
            <CostCalculator />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}

// ── Active Deployments ───────────────────────────────────────────────────────

function ActiveDeployments({
  deployments, loading, onRefresh, onSelect,
}: {
  deployments: Deployment[];
  loading: boolean;
  onRefresh: () => void;
  onSelect: (d: Deployment) => void;
}) {
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [actionError, setActionError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'name' | 'status' | 'region' | 'newest'>('newest');

  const handleAction = async (id: string, action: 'redeploy' | 'stop' | 'delete') => {
    if (!guardDemo('run workflows')) return;
    setActionLoading(`${id}-${action}`);
    setActionError('');
    try {
      if (action === 'delete') {
        await apiFetch(`/api/deploy/${id}`, { method: 'DELETE' });
      } else {
        await apiFetch(`/api/deploy/${id}/${action}`, { method: 'POST' });
      }
      onRefresh();
    } catch (e) {
      if (import.meta.env.DEV) console.error('[Deploy] action:', e);
      setActionError((e as Error).message || `Failed to ${action} deployment`);
    } finally {
      setActionLoading(null);
    }
  };

  const filteredDeployments = deployments
    .filter(d => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (d.resource_name || d.resource_id).toLowerCase().includes(q)
        || d.status.toLowerCase().includes(q)
        || d.deploy_target.toLowerCase().includes(q)
        || d.region.toLowerCase().includes(q);
    })
    .sort((a, b) => {
      switch (sortBy) {
        case 'name': return (a.resource_name || a.resource_id).localeCompare(b.resource_name || b.resource_id);
        case 'status': return a.status.localeCompare(b.status);
        case 'region': return a.region.localeCompare(b.region);
        default: return (b.created_at || '').localeCompare(a.created_at || '');
      }
    });

  const handleExportDeployments = () => {
    if (filteredDeployments.length === 0) return;
    const headers = ['Name', 'Type', 'Target', 'Region', 'Status', 'URL', 'Cost/mo', 'Created'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredDeployments.map(d => [
      esc(d.resource_name || d.resource_id),
      esc(d.resource_type),
      esc(d.deploy_target),
      esc(d.region),
      esc(d.status),
      esc(d.deploy_url || ''),
      d.cost_estimate != null ? d.cost_estimate.toFixed(2) : '',
      esc(d.created_at ? new Date(d.created_at).toLocaleString() : ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `deployments-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  if (loading) {
    return (
      <div className="space-y-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <Card key={i}>
            <CardContent className="p-5 flex items-center gap-4">
              <div className="w-10 h-10 rounded-lg bg-muted animate-pulse shrink-0" />
              <div className="flex-1 space-y-2">
                <div className="flex items-center gap-2">
                  <div className="h-4 w-40 bg-muted animate-pulse rounded" />
                  <div className="h-4 w-14 bg-muted animate-pulse rounded-full" />
                  <div className="h-4 w-16 bg-muted animate-pulse rounded-full" />
                </div>
                <div className="flex items-center gap-4">
                  <div className="h-3 w-24 bg-muted animate-pulse rounded" />
                  <div className="h-3 w-32 bg-muted animate-pulse rounded" />
                  <div className="h-3 w-20 bg-muted animate-pulse rounded" />
                </div>
              </div>
              <div className="flex gap-1 shrink-0">
                <div className="h-8 w-8 bg-muted animate-pulse rounded" />
                <div className="h-8 w-8 bg-muted animate-pulse rounded" />
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  if (deployments.length === 0) {
    return (
      <Card>
        <CardContent className="p-12 text-center">
          <Rocket size={40} className="mx-auto text-muted-foreground mb-4" />
          <h3 className="text-lg font-semibold mb-2">No deployments yet</h3>
          <p className="text-sm text-muted-foreground mb-4">
            Deploy your first workflow, agent, or chatbot to get started.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {/* Search + Sort + Export toolbar */}
      <div className="flex gap-2 mb-2">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search deployments by name, status, target, region..."
            className="pl-9 h-9"
          />
        </div>
        <div className="relative">
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort deployments"
            className="h-9 pl-8 pr-3 rounded-lg border bg-background text-sm text-foreground appearance-none cursor-pointer hover:border-muted-foreground/50 transition-colors"
          >
            <option value="newest">Newest</option>
            <option value="name">Name A–Z</option>
            <option value="status">Status</option>
            <option value="region">Region</option>
          </select>
          <ArrowUpDown size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        </div>
        {filteredDeployments.length > 0 && (
          <Button variant="outline" size="sm" className="h-9 gap-1.5" onClick={handleExportDeployments}>
            <Download size={14} /> Export ({filteredDeployments.length})
          </Button>
        )}
        <Button variant="outline" size="sm" className="h-9" onClick={onRefresh}>
          <RefreshCw size={14} className="mr-1.5" /> Refresh
        </Button>
      </div>
      {actionError && (
        <div className="flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <span className="flex-1">{actionError}</span>
          <button className="text-xs underline underline-offset-2" onClick={() => setActionError('')}>Dismiss</button>
        </div>
      )}
      {filteredDeployments.length === 0 && deployments.length > 0 && (
        <div className="text-center py-12 text-muted-foreground">
          <Search size={32} className="mx-auto mb-3 opacity-30" />
          <p className="text-sm font-medium">No deployments match your search</p>
          <p className="text-xs mt-1">Try adjusting your search or sort criteria</p>
        </div>
      )}
      {filteredDeployments.map((d) => (
        <Card
          key={d.id}
          className="cursor-pointer hover:border-muted-foreground/30 transition-all"
          onClick={() => onSelect(d)}
        >
          <CardContent className="p-5 flex items-center gap-4">
            <div className="w-10 h-10 rounded-lg bg-violet-500/10 flex items-center justify-center shrink-0">
              {d.deploy_target === 'container' ? <Server size={18} className="text-violet-400" />
                : d.deploy_target === 'edge' ? <Globe size={18} className="text-violet-400" />
                : <Cloud size={18} className="text-violet-400" />}
            </div>

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-1">
                <span className="font-medium text-sm truncate">{d.resource_name || d.resource_id}</span>
                <Badge variant="outline" className={`text-[10px] ${STATUS_COLORS[d.status] || ''}`}>
                  {d.status}
                </Badge>
                <Badge variant="outline" className="text-[10px]">{d.resource_type}</Badge>
              </div>
              <div className="flex items-center gap-4 text-xs text-muted-foreground">
                <span className="flex items-center gap-1"><MapPin size={11} /> {d.region}</span>
                {d.deploy_url && (
                  <span className="flex items-center gap-1 truncate"><ExternalLink size={11} /> {d.deploy_url}</span>
                )}
                {d.cost_estimate != null && (
                  <span className="flex items-center gap-1"><DollarSign size={11} /> ${d.cost_estimate.toFixed(2)}/mo</span>
                )}
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
              {d.status === 'active' && (
                <Button
                  variant="ghost" size="icon" className="h-8 w-8"
                  disabled={actionLoading === `${d.id}-stop`}
                  onClick={() => handleAction(d.id, 'stop')}
                  aria-label={`Stop deployment ${d.resource_name || d.resource_id}`}
                >
                  {actionLoading === `${d.id}-stop` ? <Loader2 size={14} className="animate-spin" /> : <Square size={14} />}
                </Button>
              )}
              {(d.status === 'stopped' || d.status === 'failed') && (
                <Button
                  variant="ghost" size="icon" className="h-8 w-8"
                  disabled={actionLoading === `${d.id}-redeploy`}
                  onClick={() => handleAction(d.id, 'redeploy')}
                  aria-label={`Redeploy ${d.resource_name || d.resource_id}`}
                >
                  {actionLoading === `${d.id}-redeploy` ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />}
                </Button>
              )}
              <Button
                variant="ghost" size="icon" className="h-8 w-8 text-destructive hover:text-destructive"
                disabled={actionLoading === `${d.id}-delete`}
                onClick={() => handleAction(d.id, 'delete')}
                aria-label={`Delete deployment ${d.resource_name || d.resource_id}`}
              >
                {actionLoading === `${d.id}-delete` ? <Loader2 size={14} className="animate-spin" /> : <Trash2 size={14} />}
              </Button>
              <ChevronRight size={14} className="text-muted-foreground" />
            </div>
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

// ── Deployment Detail ────────────────────────────────────────────────────────

function DeploymentDetail({ deployment, onBack }: { deployment: Deployment; onBack: () => void }) {
  const [logs, setLogs] = useState<DeployLog[]>([]);
  const [metrics, setMetrics] = useState<DeployMetrics | null>(null);
  const [detailTab, setDetailTab] = useState('logs');
  const [loadingLogs, setLoadingLogs] = useState(true);
  const [detailError, setDetailError] = useState('');

  const loadDetail = () => {
    setLoadingLogs(true);
    setDetailError('');
    Promise.all([
      apiFetch<DeployLog[]>(`/api/deploy/${deployment.id}/logs`).catch((e) => {
        if (import.meta.env.DEV) console.error('[Deploy] logs:', e);
        return [] as DeployLog[];
      }),
      apiFetch<DeployMetrics>(`/api/deploy/${deployment.id}/metrics`).catch((e) => {
        if (import.meta.env.DEV) console.error('[Deploy] metrics:', e);
        return null;
      }),
    ]).then(([l, m]) => {
      setLogs(l);
      setMetrics(m);
    }).catch((e) => {
      setDetailError((e as Error).message || 'Failed to load deployment details');
    }).finally(() => setLoadingLogs(false));
  };

  useEffect(() => { loadDetail(); }, [deployment.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" onClick={onBack}>
        <ArrowLeft size={14} className="mr-1.5" /> Back to deployments
      </Button>

      {detailError && (
        <div className="flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          <span className="flex-1">{detailError}</span>
          <Button variant="ghost" size="sm" onClick={loadDetail}>Retry</Button>
        </div>
      )}

      <div className="flex items-center gap-4">
        <h2 className="text-xl font-semibold">{deployment.resource_name || deployment.resource_id}</h2>
        <Badge variant="outline" className={STATUS_COLORS[deployment.status] || ''}>
          {deployment.status}
        </Badge>
      </div>

      {/* Overview cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground mb-1">Target</p>
            <p className="text-sm font-medium capitalize">{deployment.deploy_target}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground mb-1">Region</p>
            <p className="text-sm font-medium">{deployment.region}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground mb-1">Est. Cost</p>
            <p className="text-sm font-medium">${deployment.cost_estimate?.toFixed(2) ?? '--'}/mo</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4">
            <p className="text-xs text-muted-foreground mb-1">Uptime</p>
            <p className="text-sm font-medium">{metrics?.uptime_pct != null ? `${metrics.uptime_pct}%` : '--'}</p>
          </CardContent>
        </Card>
      </div>

      {/* Metrics row */}
      {metrics && (
        <div className="grid grid-cols-3 gap-3">
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground mb-1">Requests (24h)</p>
              <p className="text-lg font-semibold">{metrics.requests_24h?.toLocaleString() ?? '--'}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground mb-1">Avg Latency</p>
              <p className="text-lg font-semibold">{metrics.avg_latency_ms != null ? `${metrics.avg_latency_ms}ms` : '--'}</p>
            </CardContent>
          </Card>
          <Card>
            <CardContent className="p-4">
              <p className="text-xs text-muted-foreground mb-1">Error Rate</p>
              <p className="text-lg font-semibold">{metrics.error_rate != null ? `${metrics.error_rate}%` : '--'}</p>
            </CardContent>
          </Card>
        </div>
      )}

      {/* Logs / Detail tabs */}
      <Tabs value={detailTab} onValueChange={setDetailTab}>
        <TabsList>
          <TabsTrigger value="logs">Logs</TabsTrigger>
          <TabsTrigger value="config">Configuration</TabsTrigger>
        </TabsList>

        <TabsContent value="logs">
          <Card>
            <CardContent className="p-4">
              {loadingLogs ? (
                <div className="space-y-2 py-2">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="flex gap-3">
                      <div className="h-3 w-28 bg-muted animate-pulse rounded shrink-0" />
                      <div className="h-3 bg-muted animate-pulse rounded" style={{ width: `${50 + Math.random() * 40}%` }} />
                    </div>
                  ))}
                </div>
              ) : logs.length === 0 ? (
                <p className="text-sm text-muted-foreground text-center py-8">No logs available.</p>
              ) : (
                <div className="max-h-96 overflow-y-auto font-mono text-xs space-y-1">
                  {logs.map((l, i) => (
                    <div key={i} className="flex gap-3">
                      <span className="text-muted-foreground shrink-0">{l.timestamp}</span>
                      <span className={l.level === 'error' ? 'text-red-400' : l.level === 'warn' ? 'text-amber-400' : 'text-foreground'}>
                        {l.message}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="config">
          <Card>
            <CardContent className="p-4 space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Memory</span>
                <span>{deployment.config?.memory_mb ?? 256} MB</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Timeout</span>
                <span>{deployment.config?.timeout_s ?? 30}s</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Min Instances</span>
                <span>{deployment.config?.min_instances ?? 0}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Max Instances</span>
                <span>{deployment.config?.max_instances ?? 10}</span>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ── New Deployment Wizard ────────────────────────────────────────────────────

function NewDeploymentWizard({ onCreated }: { onCreated: () => void }) {
  const api = useApi();
  const [step, setStep] = useState(0);
  const [resourceType, setResourceType] = useState<'workflow' | 'agent' | 'chatbot'>('workflow');
  const [resourceId, setResourceId] = useState('');
  const [resources, setResources] = useState<{ id: string; name: string }[]>([]);
  const [loadingResources, setLoadingResources] = useState(false);
  const [deployTarget, setDeployTarget] = useState('serverless');
  const [region, setRegion] = useState('us-east-1');
  const [memoryMb, setMemoryMb] = useState(256);
  const [timeoutS, setTimeoutS] = useState(30);
  const [minInstances, setMinInstances] = useState(0);
  const [maxInstances, setMaxInstances] = useState(10);
  const [recommendation, setRecommendation] = useState<Recommendation | null>(null);
  const [costEstimate, setCostEstimate] = useState<CostEstimate | null>(null);
  const [deploying, setDeploying] = useState(false);
  const [deployError, setDeployError] = useState('');

  // Fetch resources when type changes
  useEffect(() => {
    setLoadingResources(true);
    setResourceId('');
    const fetch = async () => {
      try {
        let items: { id: string; name: string }[] = [];
        if (resourceType === 'workflow') {
          const wfs = await api.workflows.list();
          items = wfs.map((w: { id: string; name: string }) => ({ id: w.id, name: w.name }));
        } else if (resourceType === 'agent') {
          const agents = await apiFetch<{ id: string; name: string }[]>('/api/agents').catch((e) => {
            if (import.meta.env.DEV) console.error('[Deploy] agents list:', e);
            return [] as { id: string; name: string }[];
          });
          items = agents;
        } else {
          const bots = await apiFetch<{ id: string; name: string }[]>('/api/chatbots').catch((e) => {
            if (import.meta.env.DEV) console.error('[Deploy] chatbots list:', e);
            return [] as { id: string; name: string }[];
          });
          items = bots;
        }
        setResources(items);
      } catch (e) {
        setResources([]);
        setDeployError(`Failed to load ${resourceType}s: ${(e as Error).message || 'Unknown error'}`);
      } finally {
        setLoadingResources(false);
      }
    };
    fetch();
  }, [resourceType, api.workflows]);

  // Get recommendation when resource type changes
  useEffect(() => {
    apiFetch<Recommendation>('/api/deploy/recommend', {
      method: 'POST',
      body: JSON.stringify({ resource_type: resourceType, invocations_per_month: 10000 }),
    }).then(setRecommendation).catch((e) => {
      if (import.meta.env.DEV) console.error('[Deploy] recommend:', e);
      setRecommendation(null);
    });
  }, [resourceType]);

  // Get cost estimate when config changes
  useEffect(() => {
    if (step < 2) return;
    const timer = setTimeout(() => {
      apiFetch<CostEstimate>('/api/deploy/estimate', {
        method: 'POST',
        body: JSON.stringify({
          resource_type: resourceType,
          deploy_target: deployTarget,
          region,
          config: { memory_mb: memoryMb, invocations_per_month: 10000, avg_duration_ms: 500 },
        }),
      }).then(setCostEstimate).catch((e) => {
        if (import.meta.env.DEV) console.error('[Deploy] estimate:', e);
        setCostEstimate(null);
      });
    }, 300);
    return () => clearTimeout(timer);
  }, [step, resourceType, deployTarget, region, memoryMb]);

  const handleDeploy = async () => {
    if (!guardDemo('run workflows')) return;
    setDeploying(true);
    setDeployError('');
    try {
      await apiFetch('/api/deploy', {
        method: 'POST',
        body: JSON.stringify({
          resource_type: resourceType,
          resource_id: resourceId,
          deploy_target: deployTarget,
          region,
          config: {
            memory_mb: memoryMb,
            timeout_s: timeoutS,
            min_instances: minInstances,
            max_instances: maxInstances,
          },
        }),
      });
      onCreated();
    } catch (e) {
      if (import.meta.env.DEV) console.error('[Deploy] deploy:', e);
      setDeployError((e as Error).message || 'Deployment failed. Please try again.');
    } finally {
      setDeploying(false);
    }
  };

  const steps = ['Select Resource', 'Deploy Target', 'Configure', 'Review & Deploy'];

  return (
    <div className="space-y-6">
      {/* Step indicator */}
      <div className="flex items-center gap-2 text-sm">
        {steps.map((s, i) => (
          <div key={s} className="flex items-center gap-2">
            <button
              onClick={() => i < step && setStep(i)}
              className={`flex items-center gap-1.5 px-3 py-1 rounded-full transition-colors ${
                i === step ? 'bg-violet-500/10 text-violet-400 font-medium'
                : i < step ? 'text-foreground cursor-pointer hover:bg-muted'
                : 'text-muted-foreground'
              }`}
            >
              <span className="w-5 h-5 rounded-full border flex items-center justify-center text-xs">
                {i + 1}
              </span>
              {s}
            </button>
            {i < steps.length - 1 && <ChevronRight size={14} className="text-muted-foreground" />}
          </div>
        ))}
      </div>

      {/* Step 0: Select Resource */}
      {step === 0 && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Select a resource to deploy</h3>

          <div className="grid grid-cols-3 gap-3">
            {(['workflow', 'agent', 'chatbot'] as const).map((t) => (
              <Card
                key={t}
                className={`cursor-pointer transition-all ${resourceType === t ? 'border-violet-500 ring-2 ring-violet-500/20' : 'hover:border-muted-foreground/30'}`}
                onClick={() => setResourceType(t)}
              >
                <CardContent className="p-4 text-center">
                  {t === 'workflow' ? <Activity size={24} className="mx-auto mb-2 text-violet-400" />
                    : t === 'agent' ? <Cpu size={24} className="mx-auto mb-2 text-violet-400" />
                    : <Globe size={24} className="mx-auto mb-2 text-violet-400" />}
                  <p className="text-sm font-medium capitalize">{t}</p>
                </CardContent>
              </Card>
            ))}
          </div>

          <div>
            <label className="text-sm text-muted-foreground mb-2 block">Choose {resourceType}</label>
            {loadingResources ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground py-3">
                <Loader2 size={14} className="animate-spin" /> Loading...
              </div>
            ) : resources.length === 0 ? (
              <p className="text-sm text-muted-foreground py-3">No {resourceType}s found. Create one first.</p>
            ) : (
              <div className="space-y-1.5 max-h-60 overflow-y-auto">
                {resources.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => setResourceId(r.id)}
                    className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors ${
                      resourceId === r.id ? 'bg-violet-500/10 text-violet-400 border border-violet-500/30' : 'hover:bg-muted border border-transparent'
                    }`}
                  >
                    {r.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end">
            <Button disabled={!resourceId} onClick={() => setStep(1)}>
              Next <ChevronRight size={14} />
            </Button>
          </div>
        </div>
      )}

      {/* Step 1: Deploy Target */}
      {step === 1 && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Choose deploy target</h3>

          {recommendation && (
            <Card className="border-violet-500/30 bg-violet-500/5">
              <CardContent className="p-4 flex items-start gap-3">
                <Rocket size={18} className="text-violet-400 mt-0.5 shrink-0" />
                <div>
                  <p className="text-sm font-medium">
                    Recommended: <span className="capitalize">{recommendation.recommended}</span>
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">{recommendation.reason}</p>
                </div>
              </CardContent>
            </Card>
          )}

          <div className="grid grid-cols-3 gap-3">
            {Object.entries(TARGET_INFO).map(([key, info]) => {
              const Icon = info.icon;
              return (
                <Card
                  key={key}
                  className={`cursor-pointer transition-all ${deployTarget === key ? 'border-violet-500 ring-2 ring-violet-500/20' : 'hover:border-muted-foreground/30'}`}
                  onClick={() => setDeployTarget(key)}
                >
                  <CardContent className="p-4">
                    <Icon size={24} className="text-violet-400 mb-2" />
                    <p className="text-sm font-medium">{info.label}</p>
                    <p className="text-xs text-muted-foreground mt-1">{info.description}</p>
                    {recommendation?.recommended === key && (
                      <Badge className="mt-2 text-[10px]" variant="outline">Recommended</Badge>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          <div>
            <label className="text-sm text-muted-foreground mb-2 block">Region</label>
            <div className="grid grid-cols-2 gap-2">
              {REGIONS.map((r) => (
                <button
                  key={r.value}
                  onClick={() => setRegion(r.value)}
                  className={`text-left px-3 py-2 rounded-lg text-sm transition-colors flex items-center gap-2 ${
                    region === r.value ? 'bg-violet-500/10 text-violet-400 border border-violet-500/30' : 'hover:bg-muted border border-transparent'
                  }`}
                >
                  <MapPin size={12} /> {r.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep(0)}>
              <ArrowLeft size={14} className="mr-1.5" /> Back
            </Button>
            <Button onClick={() => setStep(2)}>
              Next <ChevronRight size={14} />
            </Button>
          </div>
        </div>
      )}

      {/* Step 2: Configure */}
      {step === 2 && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Configure deployment</h3>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">
                <HardDrive size={12} className="inline mr-1" /> Memory (MB)
              </label>
              <Input
                type="number" min={128} max={4096} step={128}
                value={memoryMb} onChange={(e) => setMemoryMb(Number(e.target.value))}
              />
              <input
                type="range" min={128} max={4096} step={128}
                value={memoryMb} onChange={(e) => setMemoryMb(Number(e.target.value))}
                className="w-full mt-1.5 accent-violet-500"
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">
                <Clock size={12} className="inline mr-1" /> Timeout (seconds)
              </label>
              <Input
                type="number" min={5} max={900} step={5}
                value={timeoutS} onChange={(e) => setTimeoutS(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">
                <Settings size={12} className="inline mr-1" /> Min Instances
              </label>
              <Input
                type="number" min={0} max={100}
                value={minInstances} onChange={(e) => setMinInstances(Number(e.target.value))}
              />
            </div>
            <div>
              <label className="text-sm text-muted-foreground mb-1.5 block">
                <Settings size={12} className="inline mr-1" /> Max Instances
              </label>
              <Input
                type="number" min={1} max={1000}
                value={maxInstances} onChange={(e) => setMaxInstances(Number(e.target.value))}
              />
            </div>
          </div>

          {costEstimate && (
            <Card className="border-emerald-500/20 bg-emerald-500/5">
              <CardContent className="p-4">
                <div className="flex items-center gap-2 mb-2">
                  <DollarSign size={16} className="text-emerald-400" />
                  <span className="font-medium">Estimated Cost</span>
                </div>
                <p className="text-2xl font-semibold">${costEstimate.monthly_estimate.toFixed(2)}<span className="text-sm font-normal text-muted-foreground">/month</span></p>
                {costEstimate.breakdown && costEstimate.breakdown.length > 0 && (
                  <div className="mt-3 space-y-1.5 text-sm">
                    {costEstimate.breakdown.map((b, i) => (
                      <div key={i} className="flex justify-between text-muted-foreground">
                        <span>{b.label}</span>
                        <span>${b.amount.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep(1)}>
              <ArrowLeft size={14} className="mr-1.5" /> Back
            </Button>
            <Button onClick={() => setStep(3)}>
              Next <ChevronRight size={14} />
            </Button>
          </div>
        </div>
      )}

      {/* Step 3: Review & Deploy */}
      {step === 3 && (
        <div className="space-y-4">
          <h3 className="text-lg font-semibold">Review and deploy</h3>

          <Card>
            <CardContent className="p-5 space-y-3 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Resource</span>
                <span className="capitalize">{resourceType}: {resources.find(r => r.id === resourceId)?.name ?? resourceId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Target</span>
                <span className="capitalize">{deployTarget}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Region</span>
                <span>{REGIONS.find(r => r.value === region)?.label ?? region}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Memory</span>
                <span>{memoryMb} MB</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Timeout</span>
                <span>{timeoutS}s</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Scaling</span>
                <span>{minInstances} - {maxInstances} instances</span>
              </div>
              {costEstimate && (
                <div className="flex justify-between pt-2 border-t border-border">
                  <span className="font-medium">Estimated Cost</span>
                  <span className="font-medium text-emerald-400">${costEstimate.monthly_estimate.toFixed(2)}/mo</span>
                </div>
              )}
            </CardContent>
          </Card>

          {deployError && (
            <div className="flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
              <span className="flex-1">{deployError}</span>
              <button className="text-xs underline underline-offset-2" onClick={() => setDeployError('')}>Dismiss</button>
            </div>
          )}

          <div className="flex justify-between">
            <Button variant="outline" onClick={() => setStep(2)}>
              <ArrowLeft size={14} className="mr-1.5" /> Back
            </Button>
            <Button onClick={handleDeploy} disabled={deploying}>
              {deploying ? <><Loader2 size={14} className="animate-spin mr-1.5" /> Deploying...</> : <><Rocket size={14} className="mr-1.5" /> Deploy</>}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Cost Calculator ──────────────────────────────────────────────────────────

function CostCalculator() {
  const [resourceType, setResourceType] = useState<'workflow' | 'agent' | 'chatbot'>('workflow');
  const [deployTarget, setDeployTarget] = useState('serverless');
  const [region, setRegion] = useState('us-east-1');
  const [memoryMb, setMemoryMb] = useState(256);
  const [invocationsPerMonth, setInvocationsPerMonth] = useState(10000);
  const [avgDurationMs, setAvgDurationMs] = useState(500);
  const [estimate, setEstimate] = useState<CostEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);

  useEffect(() => {
    setEstimating(true);
    const timer = setTimeout(() => {
      apiFetch<CostEstimate>('/api/deploy/estimate', {
        method: 'POST',
        body: JSON.stringify({
          resource_type: resourceType,
          deploy_target: deployTarget,
          region,
          config: { memory_mb: memoryMb, invocations_per_month: invocationsPerMonth, avg_duration_ms: avgDurationMs },
        }),
      }).then(setEstimate).catch((e) => {
        if (import.meta.env.DEV) console.error('[Deploy] cost estimate:', e);
        setEstimate(null);
      }).finally(() => setEstimating(false));
    }, 400);
    return () => clearTimeout(timer);
  }, [resourceType, deployTarget, region, memoryMb, invocationsPerMonth, avgDurationMs]);

  return (
    <div className="space-y-6">
      <h3 className="text-lg font-semibold">Cost Calculator</h3>
      <p className="text-sm text-muted-foreground">Estimate your monthly deployment cost based on usage.</p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-4">
          {/* Resource type */}
          <div>
            <label className="text-sm text-muted-foreground mb-1.5 block">Resource Type</label>
            <div className="flex gap-2">
              {(['workflow', 'agent', 'chatbot'] as const).map((t) => (
                <button
                  key={t}
                  onClick={() => setResourceType(t)}
                  className={`px-3 py-1.5 rounded-lg text-sm capitalize transition-colors ${
                    resourceType === t ? 'bg-violet-500/10 text-violet-400 border border-violet-500/30' : 'hover:bg-muted border border-transparent'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Deploy target */}
          <div>
            <label className="text-sm text-muted-foreground mb-1.5 block">Deploy Target</label>
            <div className="flex gap-2">
              {Object.entries(TARGET_INFO).map(([key, info]) => (
                <button
                  key={key}
                  onClick={() => setDeployTarget(key)}
                  className={`px-3 py-1.5 rounded-lg text-sm transition-colors ${
                    deployTarget === key ? 'bg-violet-500/10 text-violet-400 border border-violet-500/30' : 'hover:bg-muted border border-transparent'
                  }`}
                >
                  {info.label}
                </button>
              ))}
            </div>
          </div>

          {/* Region */}
          <div>
            <label className="text-sm text-muted-foreground mb-1.5 block">Region</label>
            <div className="grid grid-cols-2 gap-2">
              {REGIONS.map((r) => (
                <button
                  key={r.value}
                  onClick={() => setRegion(r.value)}
                  className={`text-left px-3 py-1.5 rounded-lg text-xs transition-colors ${
                    region === r.value ? 'bg-violet-500/10 text-violet-400 border border-violet-500/30' : 'hover:bg-muted border border-transparent'
                  }`}
                >
                  {r.label}
                </button>
              ))}
            </div>
          </div>

          {/* Sliders */}
          <div>
            <label className="text-sm text-muted-foreground mb-1.5 block">
              <HardDrive size={12} className="inline mr-1" /> Memory: {memoryMb} MB
            </label>
            <input
              type="range" min={128} max={4096} step={128}
              value={memoryMb} onChange={(e) => setMemoryMb(Number(e.target.value))}
              className="w-full accent-violet-500"
            />
          </div>

          <div>
            <label className="text-sm text-muted-foreground mb-1.5 block">
              <Activity size={12} className="inline mr-1" /> Invocations/month: {invocationsPerMonth.toLocaleString()}
            </label>
            <input
              type="range" min={100} max={1000000} step={1000}
              value={invocationsPerMonth} onChange={(e) => setInvocationsPerMonth(Number(e.target.value))}
              className="w-full accent-violet-500"
            />
          </div>

          <div>
            <label className="text-sm text-muted-foreground mb-1.5 block">
              <Cpu size={12} className="inline mr-1" /> Avg Duration: {avgDurationMs}ms
            </label>
            <input
              type="range" min={50} max={10000} step={50}
              value={avgDurationMs} onChange={(e) => setAvgDurationMs(Number(e.target.value))}
              className="w-full accent-violet-500"
            />
          </div>
        </div>

        {/* Estimate result */}
        <div>
          <Card className="border-emerald-500/20 bg-emerald-500/5 sticky top-8">
            <CardContent className="p-6">
              <div className="flex items-center gap-2 mb-4">
                <DollarSign size={20} className="text-emerald-400" />
                <span className="text-lg font-semibold">Monthly Estimate</span>
              </div>
              {estimating ? (
                <div className="flex items-center gap-2 text-muted-foreground py-4">
                  <Loader2 size={16} className="animate-spin" /> Calculating...
                </div>
              ) : estimate ? (
                <>
                  <p className="text-4xl font-bold mb-4">
                    ${estimate.monthly_estimate.toFixed(2)}
                    <span className="text-base font-normal text-muted-foreground">/mo</span>
                  </p>
                  {estimate.breakdown && estimate.breakdown.length > 0 && (
                    <div className="space-y-2 border-t border-border pt-4">
                      {estimate.breakdown.map((b, i) => (
                        <div key={i} className="flex justify-between text-sm">
                          <span className="text-muted-foreground">{b.label}</span>
                          <span>${b.amount.toFixed(2)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : (
                <p className="text-muted-foreground text-sm py-4">Adjust parameters to see estimate.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
