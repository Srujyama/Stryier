import { useEffect, useState } from 'react';
import { Globe, Plus, Search, Trash2, Play, Copy, Check, Loader2, ChevronDown, ChevronRight, Zap, X, Shield, Activity } from 'lucide-react';
import { auth } from '../lib/firebase';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

interface ApiEndpointItem {
  id: string; name: string; path: string; method: string; description: string;
  auth_type: string; rate_limit: number; connected_workflow_id: string | null;
  response_template: Record<string, unknown>; is_active: boolean;
  request_count: number; last_called_at: string | null;
  created_at: string; updated_at: string;
}

interface GatewayLog {
  id: string; endpoint_id: string; method: string; path: string;
  status_code: number; request_body: Record<string, unknown>;
  response_body: Record<string, unknown>; ip_address: string;
  duration_ms: number; created_at: string;
}

async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`Error ${res.status}`);
  return res.json();
}

const METHOD_COLORS: Record<string, string> = {
  GET: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20',
  POST: 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20',
  PUT: 'bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20',
  DELETE: 'bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/20',
};

const STATUS_COLOR = (code: number) => {
  if (code < 300) return 'text-emerald-600 dark:text-emerald-400';
  if (code < 400) return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
};

function SkeletonLoader() {
  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-muted rounded-xl animate-pulse" />
          <div className="space-y-2">
            <div className="h-6 w-36 bg-muted rounded-lg animate-pulse" />
            <div className="h-4 w-60 bg-muted rounded animate-pulse" />
          </div>
        </div>
      </div>
      <div className="space-y-3">
        {[1, 2, 3].map(i => <div key={i} className="h-20 bg-muted rounded-xl animate-pulse" />)}
      </div>
    </div>
  );
}

export default function ApiGatewayPage() {
  const [endpoints, setEndpoints] = useState<ApiEndpointItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [newEndpoint, setNewEndpoint] = useState({ name: '', path: '', method: 'GET', description: '', auth_type: 'none', rate_limit: 100, connected_workflow_id: '', response_template: '{ "message": "OK" }' });
  const [selectedEndpoint, setSelectedEndpoint] = useState<ApiEndpointItem | null>(null);
  const [logs, setLogs] = useState<GatewayLog[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [tryItBody, setTryItBody] = useState('{}');
  const [tryItResult, setTryItResult] = useState<string | null>(null);
  const [tryItLoading, setTryItLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<ApiEndpointItem[]>('/api/gateway/endpoints')
      .then(setEndpoints)
      .catch((e: Error) => {
        setError(e.message || 'Failed to load endpoints');
        if (import.meta.env.DEV) console.error('[ApiGatewayPage] Fetch error:', e);
      })
      .finally(() => setLoading(false));
  }, []);

  const loadLogs = async (ep: ApiEndpointItem) => {
    setSelectedEndpoint(ep);
    setLogsLoading(true);
    try {
      const l = await apiFetch<GatewayLog[]>(`/api/gateway/endpoints/${ep.id}/logs`);
      setLogs(l);
    } catch { setLogs([]); }
    setLogsLoading(false);
  };

  const handleCreate = async () => {
    if (!newEndpoint.name || !newEndpoint.path) return;
    let responseTemplate = {};
    try { responseTemplate = JSON.parse(newEndpoint.response_template); } catch {}
    try {
      const ep = await apiFetch<ApiEndpointItem>('/api/gateway/endpoints', {
        method: 'POST',
        body: JSON.stringify({
          ...newEndpoint,
          response_template: responseTemplate,
          connected_workflow_id: newEndpoint.connected_workflow_id || null,
        }),
      });
      setEndpoints(prev => [ep, ...prev]);
      setNewEndpoint({ name: '', path: '', method: 'GET', description: '', auth_type: 'none', rate_limit: 100, connected_workflow_id: '', response_template: '{ "message": "OK" }' });
      setShowCreate(false);
    } catch {}
  };

  const handleDelete = async (id: string) => {
    try {
      await apiFetch(`/api/gateway/endpoints/${id}`, { method: 'DELETE' });
      setEndpoints(prev => prev.filter(e => e.id !== id));
      if (selectedEndpoint?.id === id) setSelectedEndpoint(null);
    } catch {}
  };

  const handleTryIt = async () => {
    if (!selectedEndpoint) return;
    setTryItLoading(true);
    setTryItResult(null);
    try {
      const path = selectedEndpoint.path.startsWith('/') ? selectedEndpoint.path.slice(1) : selectedEndpoint.path;
      let body: string | undefined;
      if (selectedEndpoint.method !== 'GET') {
        body = tryItBody;
      }
      const res = await fetch(`${BASE_URL}/api/gateway/exec/${path}`, {
        method: selectedEndpoint.method,
        headers: { 'Content-Type': 'application/json' },
        ...(body ? { body } : {}),
      });
      const data = await res.json();
      setTryItResult(JSON.stringify(data, null, 2));
    } catch (err) {
      setTryItResult(`Error: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
    setTryItLoading(false);
  };

  const filtered = endpoints.filter(e =>
    e.name.toLowerCase().includes(search.toLowerCase()) ||
    e.path.toLowerCase().includes(search.toLowerCase())
  );

  if (loading) return <SkeletonLoader />;

  if (error) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center max-w-sm">
          <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
            <Globe size={20} className="text-destructive" />
          </div>
          <h3 className="text-lg font-semibold mb-2">Failed to load API Gateway</h3>
          <p className="text-sm text-muted-foreground mb-6">{error}</p>
          <Button onClick={() => window.location.reload()} variant="outline" size="sm">Try again</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-6">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Globe size={20} className="text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">API Gateway</h1>
            <p className="text-sm text-muted-foreground">Create and manage API endpoints for your workflows</p>
          </div>
        </div>
        <Button size="sm" onClick={() => setShowCreate(!showCreate)} className="rounded-lg">
          <Plus size={14} className="mr-1.5" /> New Endpoint
        </Button>
      </div>

      {showCreate && (
        <Card className="p-5 space-y-4 border-dashed border-2 rounded-xl">
          <h3 className="font-semibold text-sm text-foreground">Create API Endpoint</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground mb-1 block font-medium">Name *</label>
              <Input value={newEndpoint.name} onChange={e => setNewEndpoint(p => ({ ...p, name: e.target.value }))} placeholder="Get Users" className="h-9 mt-1 rounded-lg" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block font-medium">Path *</label>
              <Input value={newEndpoint.path} onChange={e => setNewEndpoint(p => ({ ...p, path: e.target.value }))} placeholder="/my-api/users" className="h-9 mt-1 font-mono rounded-lg" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block font-medium">Method</label>
              <select value={newEndpoint.method} onChange={e => setNewEndpoint(p => ({ ...p, method: e.target.value }))}
                className="w-full h-9 mt-1 rounded-lg border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30">
                <option value="GET">GET</option><option value="POST">POST</option>
                <option value="PUT">PUT</option><option value="DELETE">DELETE</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block font-medium">Auth Type</label>
              <select value={newEndpoint.auth_type} onChange={e => setNewEndpoint(p => ({ ...p, auth_type: e.target.value }))}
                className="w-full h-9 mt-1 rounded-lg border bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-primary/30">
                <option value="none">None</option><option value="api_key">API Key</option><option value="bearer">Bearer Token</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block font-medium">Rate Limit (per minute)</label>
              <Input type="number" value={newEndpoint.rate_limit} onChange={e => setNewEndpoint(p => ({ ...p, rate_limit: Number(e.target.value) }))} className="h-9 mt-1 rounded-lg" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground mb-1 block font-medium">Connected Workflow ID</label>
              <Input value={newEndpoint.connected_workflow_id} onChange={e => setNewEndpoint(p => ({ ...p, connected_workflow_id: e.target.value }))} placeholder="Optional" className="h-9 mt-1 rounded-lg" />
            </div>
            <div className="col-span-2">
              <label className="text-xs text-muted-foreground mb-1 block font-medium">Description</label>
              <Input value={newEndpoint.description} onChange={e => setNewEndpoint(p => ({ ...p, description: e.target.value }))} placeholder="Describe what this endpoint does" className="h-9 mt-1 rounded-lg" />
            </div>
            <div className="col-span-2">
              <label className="text-xs text-muted-foreground mb-1 block font-medium">Response Template (JSON)</label>
              <textarea value={newEndpoint.response_template} onChange={e => setNewEndpoint(p => ({ ...p, response_template: e.target.value }))}
                className="w-full h-20 mt-1 bg-muted/30 border rounded-xl p-3 text-sm font-mono resize-none focus:outline-none focus:ring-2 focus:ring-primary/30 transition-all" />
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={handleCreate} className="rounded-lg">Create Endpoint</Button>
            <Button size="sm" variant="ghost" onClick={() => setShowCreate(false)} className="rounded-lg">Cancel</Button>
          </div>
        </Card>
      )}

      <div className="flex gap-6">
        {/* Endpoints List */}
        <div className="flex-1 space-y-4">
          <div className="relative max-w-sm">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search endpoints..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9 h-9 rounded-lg" />
          </div>

          {filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
              <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
                <Globe size={32} className="opacity-40" />
              </div>
              <p className="text-sm font-medium">No API endpoints yet</p>
              <p className="text-xs mt-1">Create your first endpoint above</p>
            </div>
          )}

          {/* Endpoint Table */}
          {filtered.length > 0 && (
            <div className="border rounded-xl overflow-hidden bg-card">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b bg-muted/30">
                    <th className="text-left p-3 pl-4 font-medium text-muted-foreground text-xs uppercase tracking-wider w-20">Method</th>
                    <th className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Endpoint</th>
                    <th className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Auth</th>
                    <th className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Calls</th>
                    <th className="text-left p-3 font-medium text-muted-foreground text-xs uppercase tracking-wider">Status</th>
                    <th className="text-right p-3 pr-4 font-medium text-muted-foreground text-xs uppercase tracking-wider w-16"></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(ep => (
                    <tr key={ep.id}
                      className={`border-b last:border-0 hover:bg-muted/20 cursor-pointer transition-colors ${selectedEndpoint?.id === ep.id ? 'bg-primary/5' : ''}`}
                      onClick={() => loadLogs(ep)}>
                      <td className="p-3 pl-4">
                        <Badge className={`text-[10px] font-mono font-bold px-2 py-0.5 border rounded-md ${METHOD_COLORS[ep.method] || ''}`}>
                          {ep.method}
                        </Badge>
                      </td>
                      <td className="p-3">
                        <div>
                          <code className="text-sm font-mono text-foreground">{ep.path}</code>
                          <p className="text-xs text-muted-foreground mt-0.5">{ep.name}</p>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1 text-xs text-muted-foreground">
                          {ep.auth_type !== 'none' && <Shield size={10} />}
                          <span className="capitalize">{ep.auth_type === 'none' ? 'Open' : ep.auth_type.replace('_', ' ')}</span>
                        </div>
                      </td>
                      <td className="p-3 text-xs text-muted-foreground">{ep.request_count.toLocaleString()}</td>
                      <td className="p-3">
                        <Badge className={`text-[10px] border rounded-full ${ep.is_active
                          ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20'
                          : 'bg-zinc-500/10 text-zinc-500 border-zinc-500/20'
                        }`}>{ep.is_active ? 'Active' : 'Inactive'}</Badge>
                      </td>
                      <td className="p-3 pr-4 text-right">
                        <button onClick={e => { e.stopPropagation(); handleDelete(ep.id); }}
                          className="w-7 h-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors">
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Details / Try It panel */}
        {selectedEndpoint && (
          <div className="w-[440px] shrink-0 space-y-4">
            <Tabs defaultValue="try-it" className="space-y-4">
              <TabsList className="w-full bg-muted/50 p-1 rounded-lg">
                <TabsTrigger value="try-it" className="flex-1 rounded-md text-sm data-[state=active]:shadow-sm">Try It</TabsTrigger>
                <TabsTrigger value="logs" className="flex-1 rounded-md text-sm data-[state=active]:shadow-sm">Logs</TabsTrigger>
              </TabsList>

              <TabsContent value="try-it" className="space-y-3">
                <Card className="p-5 space-y-4 rounded-xl">
                  <div className="flex items-center gap-2">
                    <Badge className={`text-xs font-mono font-bold px-2 py-0.5 border rounded-md ${METHOD_COLORS[selectedEndpoint.method] || ''}`}>
                      {selectedEndpoint.method}
                    </Badge>
                    <code className="text-sm font-mono text-foreground">{selectedEndpoint.path}</code>
                  </div>
                  {selectedEndpoint.description && (
                    <p className="text-xs text-muted-foreground">{selectedEndpoint.description}</p>
                  )}
                  {selectedEndpoint.method !== 'GET' && (
                    <div>
                      <label className="text-xs text-muted-foreground mb-1.5 block font-medium">Request Body</label>
                      <textarea value={tryItBody} onChange={e => setTryItBody(e.target.value)}
                        className="w-full h-28 bg-[#1a1a1a] dark:bg-[#0d0d0d] border rounded-xl p-4 text-sm font-mono text-emerald-400 resize-none focus:outline-none focus:ring-2 focus:ring-primary/30 transition-all" />
                    </div>
                  )}
                  <Button size="sm" onClick={handleTryIt} disabled={tryItLoading} className="rounded-lg">
                    {tryItLoading ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <Play size={14} className="mr-1.5" />}
                    Send Request
                  </Button>
                  {tryItResult && (
                    <div>
                      <label className="text-xs text-muted-foreground mb-1.5 block font-medium">Response</label>
                      <pre className="bg-[#1a1a1a] dark:bg-[#0d0d0d] border rounded-xl p-4 text-xs font-mono text-emerald-400 overflow-auto max-h-64 whitespace-pre-wrap">
                        {tryItResult}
                      </pre>
                    </div>
                  )}
                </Card>
              </TabsContent>

              <TabsContent value="logs" className="space-y-2">
                {logsLoading ? (
                  <div className="flex items-center justify-center p-12">
                    <Loader2 size={16} className="animate-spin text-muted-foreground" />
                  </div>
                ) : logs.length === 0 ? (
                  <div className="flex flex-col items-center justify-center py-12 text-muted-foreground">
                    <Activity size={24} className="opacity-30 mb-2" />
                    <p className="text-xs">No invocation logs yet</p>
                  </div>
                ) : (
                  logs.map(log => (
                    <Card key={log.id} className="p-3.5 rounded-xl text-xs space-y-1.5 hover:shadow-sm transition-shadow">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Badge className={`text-[9px] font-mono font-bold px-1.5 border rounded ${METHOD_COLORS[log.method] || ''}`}>
                            {log.method}
                          </Badge>
                          <span className={`font-bold ${STATUS_COLOR(log.status_code)}`}>{log.status_code}</span>
                        </div>
                        <span className="text-muted-foreground font-mono">{log.duration_ms}ms</span>
                      </div>
                      <div className="flex items-center justify-between text-muted-foreground">
                        <span>{new Date(log.created_at).toLocaleString()}</span>
                        <span className="font-mono">{log.ip_address}</span>
                      </div>
                    </Card>
                  ))
                )}
              </TabsContent>
            </Tabs>
          </div>
        )}
      </div>
    </div>
  );
}
