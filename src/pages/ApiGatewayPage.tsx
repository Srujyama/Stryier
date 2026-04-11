import { useEffect, useState } from 'react';
import { Globe, Plus, Search, Trash2, Play, Copy, Check, Loader2, ChevronDown, ChevronRight } from 'lucide-react';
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
  GET: 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30',
  POST: 'bg-blue-500/20 text-blue-400 border-blue-500/30',
  PUT: 'bg-amber-500/20 text-amber-400 border-amber-500/30',
  DELETE: 'bg-red-500/20 text-red-400 border-red-500/30',
};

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

  useEffect(() => {
    apiFetch<ApiEndpointItem[]>('/api/gateway/endpoints')
      .then(setEndpoints)
      .catch(() => {})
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

  if (loading) return <div className="flex items-center justify-center h-64"><div className="w-6 h-6 border-2 border-zinc-500 border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-2"><Globe size={24} /> API Gateway</h1>
          <p className="text-sm text-muted-foreground mt-1">Create and manage API endpoints for your workflows</p>
        </div>
        <Button size="sm" onClick={() => setShowCreate(!showCreate)}><Plus size={14} className="mr-1" /> New Endpoint</Button>
      </div>

      {showCreate && (
        <Card className="p-4 space-y-4 border-dashed">
          <h3 className="font-semibold text-sm">Create API Endpoint</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-muted-foreground">Name *</label>
              <Input value={newEndpoint.name} onChange={e => setNewEndpoint(p => ({ ...p, name: e.target.value }))} placeholder="Get Users" className="h-9 mt-1" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Path *</label>
              <Input value={newEndpoint.path} onChange={e => setNewEndpoint(p => ({ ...p, path: e.target.value }))} placeholder="/my-api/users" className="h-9 mt-1" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Method</label>
              <select value={newEndpoint.method} onChange={e => setNewEndpoint(p => ({ ...p, method: e.target.value }))}
                className="w-full h-9 mt-1 rounded border bg-background px-3 text-sm">
                <option value="GET">GET</option><option value="POST">POST</option>
                <option value="PUT">PUT</option><option value="DELETE">DELETE</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Auth Type</label>
              <select value={newEndpoint.auth_type} onChange={e => setNewEndpoint(p => ({ ...p, auth_type: e.target.value }))}
                className="w-full h-9 mt-1 rounded border bg-background px-3 text-sm">
                <option value="none">None</option><option value="api_key">API Key</option><option value="bearer">Bearer Token</option>
              </select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Rate Limit (per minute)</label>
              <Input type="number" value={newEndpoint.rate_limit} onChange={e => setNewEndpoint(p => ({ ...p, rate_limit: Number(e.target.value) }))} className="h-9 mt-1" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Connected Workflow ID</label>
              <Input value={newEndpoint.connected_workflow_id} onChange={e => setNewEndpoint(p => ({ ...p, connected_workflow_id: e.target.value }))} placeholder="Optional" className="h-9 mt-1" />
            </div>
            <div className="col-span-2">
              <label className="text-xs text-muted-foreground">Description</label>
              <Input value={newEndpoint.description} onChange={e => setNewEndpoint(p => ({ ...p, description: e.target.value }))} placeholder="Describe what this endpoint does" className="h-9 mt-1" />
            </div>
            <div className="col-span-2">
              <label className="text-xs text-muted-foreground">Response Template (JSON)</label>
              <textarea value={newEndpoint.response_template} onChange={e => setNewEndpoint(p => ({ ...p, response_template: e.target.value }))}
                className="w-full h-20 mt-1 bg-transparent border rounded-lg p-3 text-sm font-mono resize-none focus:outline-none focus:ring-1 focus:ring-primary" />
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={handleCreate}>Create</Button>
            <Button size="sm" variant="ghost" onClick={() => setShowCreate(false)}>Cancel</Button>
          </div>
        </Card>
      )}

      <div className="flex gap-6">
        {/* Endpoints list */}
        <div className="flex-1 space-y-4">
          <div className="relative max-w-sm">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search endpoints..." value={search} onChange={e => setSearch(e.target.value)} className="pl-9 h-9" />
          </div>

          {filtered.length === 0 && (
            <div className="text-center py-16 text-muted-foreground">
              <Globe size={48} className="mx-auto mb-4 opacity-30" />
              <p className="text-sm">No API endpoints yet. Create your first endpoint above.</p>
            </div>
          )}

          <div className="space-y-2">
            {filtered.map(ep => (
              <Card key={ep.id} className={`p-4 cursor-pointer hover:border-primary/50 transition-colors ${selectedEndpoint?.id === ep.id ? 'border-primary/50' : ''}`}
                onClick={() => loadLogs(ep)}>
                <div className="flex items-center gap-3">
                  <Badge className={`text-xs font-mono px-2 border ${METHOD_COLORS[ep.method] || ''}`}>{ep.method}</Badge>
                  <code className="text-sm font-mono flex-1">{ep.path}</code>
                  <Badge variant={ep.is_active ? 'default' : 'outline'} className="text-xs">{ep.is_active ? 'Active' : 'Inactive'}</Badge>
                  <button onClick={e => { e.stopPropagation(); handleDelete(ep.id); }}
                    className="text-muted-foreground hover:text-destructive"><Trash2 size={14} /></button>
                </div>
                <div className="flex items-center gap-4 mt-2 text-xs text-muted-foreground">
                  <span>{ep.name}</span>
                  <span>{ep.auth_type !== 'none' ? `Auth: ${ep.auth_type}` : 'No auth'}</span>
                  <span>{ep.request_count} calls</span>
                  {ep.last_called_at && <span>Last: {new Date(ep.last_called_at).toLocaleDateString()}</span>}
                </div>
              </Card>
            ))}
          </div>
        </div>

        {/* Details / Try It panel */}
        {selectedEndpoint && (
          <div className="w-[420px] shrink-0 space-y-4">
            <Tabs defaultValue="try-it">
              <TabsList className="w-full">
                <TabsTrigger value="try-it" className="flex-1">Try It</TabsTrigger>
                <TabsTrigger value="logs" className="flex-1">Logs</TabsTrigger>
              </TabsList>

              <TabsContent value="try-it" className="space-y-3">
                <Card className="p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Badge className={`text-xs font-mono px-2 border ${METHOD_COLORS[selectedEndpoint.method] || ''}`}>{selectedEndpoint.method}</Badge>
                    <code className="text-sm">{selectedEndpoint.path}</code>
                  </div>
                  {selectedEndpoint.method !== 'GET' && (
                    <div>
                      <label className="text-xs text-muted-foreground">Request Body</label>
                      <textarea value={tryItBody} onChange={e => setTryItBody(e.target.value)}
                        className="w-full h-24 mt-1 bg-transparent border rounded-lg p-3 text-sm font-mono resize-none focus:outline-none focus:ring-1 focus:ring-primary" />
                    </div>
                  )}
                  <Button size="sm" onClick={handleTryIt} disabled={tryItLoading}>
                    {tryItLoading ? <Loader2 size={14} className="mr-1 animate-spin" /> : <Play size={14} className="mr-1" />}
                    Send Request
                  </Button>
                  {tryItResult && (
                    <div>
                      <label className="text-xs text-muted-foreground">Response</label>
                      <pre className="mt-1 bg-muted rounded-lg p-3 text-xs font-mono overflow-auto max-h-64 whitespace-pre-wrap">{tryItResult}</pre>
                    </div>
                  )}
                </Card>
              </TabsContent>

              <TabsContent value="logs" className="space-y-2">
                {logsLoading ? (
                  <div className="flex items-center justify-center p-8"><Loader2 size={16} className="animate-spin" /></div>
                ) : logs.length === 0 ? (
                  <div className="text-center p-8 text-muted-foreground text-xs">No invocation logs yet</div>
                ) : (
                  logs.map(log => (
                    <Card key={log.id} className="p-3 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <Badge className={`text-[10px] px-1.5 border ${METHOD_COLORS[log.method] || ''}`}>{log.method}</Badge>
                          <span className={log.status_code < 400 ? 'text-emerald-400' : 'text-red-400'}>{log.status_code}</span>
                        </div>
                        <span className="text-muted-foreground">{log.duration_ms}ms</span>
                      </div>
                      <p className="text-muted-foreground">{new Date(log.created_at).toLocaleString()} - {log.ip_address}</p>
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
