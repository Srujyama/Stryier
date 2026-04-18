import { useState, useEffect, useCallback, useRef } from 'react';
import {
  Plug, Search, Check, ExternalLink, X, AlertCircle,
  Key, ArrowRight, Globe, Loader2, Unplug, RefreshCw,
  ChevronLeft, ChevronRight, Download, ArrowUpDown,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { useApi } from '../api/useApi';
import type { CatalogApp, AppConnection, CategoryCount } from '../api/types';

import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Card } from '../components/ui/card';

function AppIcon({ app, size = 'sm' }: { app: CatalogApp; size?: 'sm' | 'lg' }) {
  const [imgError, setImgError] = useState(false);
  const dim = size === 'lg' ? 'w-10 h-10' : 'w-9 h-9';
  const iconDim = size === 'lg' ? 'w-5 h-5' : 'w-4 h-4';
  return (
    <div className={`${dim} rounded-lg flex items-center justify-center shrink-0 text-xs font-bold`} style={{ background: `${app.color}15`, color: app.color }}>
      {!imgError ? (
        <img src={app.icon_url} alt="" className={iconDim} onError={() => setImgError(true)} />
      ) : (
        <span>{app.name.charAt(0)}</span>
      )}
    </div>
  );
}

export default function ConnectionsPage() {
  const api = useApi();
  const integrationsApi = api.integrations;
  const [catalog, setCatalog] = useState<CatalogApp[]>([]);
  const [connections, setConnections] = useState<AppConnection[]>([]);
  const [categories, setCategories] = useState<CategoryCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [apiKeyModal, setApiKeyModal] = useState<CatalogApp | null>(null);
  const [apiKeyValue, setApiKeyValue] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [sortBy, setSortBy] = useState<'name' | 'category' | 'actions' | 'triggers'>('name');

  const showToast = (type: 'success' | 'error', msg: string) => {
    setToast({ type, msg });
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 3000);
  };
  useEffect(() => () => { if (toastTimerRef.current) clearTimeout(toastTimerRef.current); }, []);

  const connectedIds = new Set(connections.map(c => c.provider));

  const fetchData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [cats, apps, conns] = await Promise.all([
        integrationsApi.categories(),
        integrationsApi.catalog({ category: activeCategory || undefined, search: search || undefined }),
        integrationsApi.connections(),
      ]);
      setCategories(cats);
      setCatalog(apps);
      setConnections(conns);
    } catch (e) {
      setCatalog([]);
      setConnections([]);
      setLoadError((e as Error).message || 'Failed to load integrations');
      if (import.meta.env.DEV) console.error('[Connections] Load error:', e);
    } finally {
      setLoading(false);
    }
  }, [activeCategory, search, integrationsApi]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchData(); }, [activeCategory]);

  useEffect(() => {
    const t = setTimeout(() => fetchData(), 300);
    return () => clearTimeout(t);
  }, [search, fetchData]);

  // ── Handle OAuth callback — process ?code=...&state=... from redirect ──
  const oauthHandled = useRef(false);
  useEffect(() => {
    if (oauthHandled.current) return;
    const params = new URLSearchParams(window.location.search);
    const code = params.get('code');
    const state = params.get('state');
    if (!code || !state) return;
    oauthHandled.current = true;

    // state format is "user_id:app_id"
    const appId = state.includes(':') ? state.split(':').pop()! : state;
    const redirectUri = `${window.location.origin}/connections`;

    // Clean URL immediately
    window.history.replaceState({}, '', '/connections');

    setConnectingId(appId);
    integrationsApi.oauthCallback(appId, code, redirectUri)
      .then(() => {
        showToast('success', `Connected successfully!`);
        fetchData();
      })
      .catch((e: Error) => {
        showToast('error', e.message || 'OAuth connection failed');
      })
      .finally(() => setConnectingId(null));
  }, [integrationsApi, fetchData]);

  // ── Refresh expired token ──
  const [refreshingId, setRefreshingId] = useState<string | null>(null);
  const handleRefresh = async (appId: string) => {
    setRefreshingId(appId);
    try {
      await integrationsApi.refresh(appId);
      showToast('success', 'Token refreshed');
      fetchData();
    } catch (e) {
      showToast('error', (e as Error).message || 'Failed to refresh token. Please try again.');
    } finally {
      setRefreshingId(null);
    }
  };

  const handleConnect = async (app: CatalogApp) => {
    if (!guardDemo('connect integrations')) return;

    // API key or webhook apps → show modal for credential entry
    if (app.auth_type === 'api_key' || app.auth_type === 'webhook') {
      setApiKeyModal(app);
      return;
    }

    // OAuth apps → initiate OAuth login flow
    if (app.auth_type === 'oauth2') {
      setConnectingId(app.id);
      try {
        const redirectUri = `${window.location.origin}/connections`;
        const { authorize_url } = await integrationsApi.getOAuthUrl(app.id, redirectUri);
        window.location.href = authorize_url;
      } catch (e) {
        showToast('error', (e as Error).message || 'Failed to start OAuth flow. Please try again.');
        setConnectingId(null);
      }
      return;
    }

    // "none" auth → just connect
    setConnectingId(app.id);
    try {
      await integrationsApi.connectApiKey(app.id, '', {});
      showToast('success', `${app.name} connected`);
      fetchData();
    } catch (e) {
      showToast('error', (e as Error).message || `Failed to connect ${app.name}. Please try again.`);
    } finally {
      setConnectingId(null);
    }
  };

  const handleApiKeySubmit = async () => {
    if (!guardDemo('connect integrations')) return;
    if (!apiKeyModal || !apiKeyValue.trim()) return;
    setConnectingId(apiKeyModal.id);
    try {
      if (apiKeyModal.auth_type === 'webhook') {
        await integrationsApi.connectApiKey(apiKeyModal.id, '', { webhook_url: apiKeyValue.trim() });
      } else {
        await integrationsApi.connectApiKey(apiKeyModal.id, apiKeyValue);
      }
      showToast('success', `${apiKeyModal.name} connected`);
      setApiKeyModal(null);
      setApiKeyValue('');
      fetchData();
    } catch (e) {
      showToast('error', (e as Error).message || `Failed to connect ${apiKeyModal.name}. Please check your ${apiKeyModal.auth_type === 'webhook' ? 'webhook URL' : 'key'} and try again.`);
    } finally {
      setConnectingId(null);
    }
  };

  const handleDisconnect = async (appId: string) => {
    if (!guardDemo('disconnect integrations')) return;
    setDisconnectingId(appId);
    try {
      await integrationsApi.disconnect(appId);
      showToast('success', 'Disconnected');
      fetchData();
    } catch (e) {
      showToast('error', (e as Error).message || 'Failed to disconnect. Please try again.');
    } finally {
      setDisconnectingId(null);
    }
  };

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDisconnecting, setBulkDisconnecting] = useState(false);

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleBulkDisconnect = async () => {
    if (!guardDemo('disconnect integrations')) return;
    if (selectedIds.size === 0) return;
    setBulkDisconnecting(true);
    try {
      await Promise.all([...selectedIds].map(id => integrationsApi.disconnect(id)));
      showToast('success', `Disconnected ${selectedIds.size} integration${selectedIds.size > 1 ? 's' : ''}`);
      setSelectedIds(new Set());
      fetchData();
    } catch (e) {
      showToast('error', `Bulk disconnect failed: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setBulkDisconnecting(false);
    }
  };

  const PAGE_SIZE = 18;
  const [page, setPage] = useState(1);

  // Reset page when filters change
  useEffect(() => { setPage(1); }, [search, activeCategory, sortBy]);

  const sortApps = (apps: CatalogApp[]) => [...apps].sort((a, b) => {
    switch (sortBy) {
      case 'category': return (a.category || '').localeCompare(b.category || '');
      case 'actions': return (b.action_count ?? 0) - (a.action_count ?? 0);
      case 'triggers': return (b.trigger_count ?? 0) - (a.trigger_count ?? 0);
      default: return a.name.localeCompare(b.name);
    }
  });
  const connectedApps = sortApps(catalog.filter(a => connectedIds.has(a.id)));
  const allAvailableApps = sortApps(catalog.filter(a => !connectedIds.has(a.id)));

  const handleExportConnections = () => {
    if (connectedApps.length === 0) return;
    const headers = ['Name', 'Category', 'Auth Type', 'Status', 'Actions', 'Triggers', 'Connected At'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = connectedApps.map(app => {
      const conn = connections.find(c => c.provider === app.id);
      const status = conn?.is_expired ? 'Expired' : conn?.expires_soon ? 'Expiring' : 'Connected';
      return [
        esc(app.name),
        esc(app.category || ''),
        esc(app.auth_type || ''),
        esc(status),
        app.action_count ?? 0,
        app.trigger_count ?? 0,
        esc(conn?.connected_at ? new Date(conn.connected_at).toLocaleString() : ''),
      ].join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `connections-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };
  const totalPages = Math.max(1, Math.ceil(allAvailableApps.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const availableApps = allAvailableApps.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      {/* Toast */}
      {toast && (
        <div role="alert" className={cn(
          'fixed top-4 right-4 z-50 flex items-center gap-2 px-4 py-3 rounded-lg text-sm font-medium shadow-lg animate-fade-in bg-card border',
          toast.type === 'success' ? 'border-success/20 text-success' : 'border-destructive/20 text-destructive',
        )}>
          {toast.type === 'success' ? <Check size={14} aria-hidden="true" /> : <X size={14} aria-hidden="true" />}
          {toast.msg}
        </div>
      )}

      {/* API Key Modal */}
      {apiKeyModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" role="dialog" aria-modal="true" aria-labelledby="apikey-modal-title" onClick={() => { setApiKeyModal(null); setApiKeyValue(''); }}>
          <Card className="w-full max-w-md" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <AppIcon app={apiKeyModal} size="lg" />
                <div className="flex-1">
                  <h3 id="apikey-modal-title" className="font-semibold">Connect {apiKeyModal.name}</h3>
                  <p className="text-xs text-muted-foreground">
                    {apiKeyModal.auth_type === 'webhook' ? 'Paste your incoming webhook URL' : 'Enter your API key to connect'}
                  </p>
                </div>
                <button onClick={() => { setApiKeyModal(null); setApiKeyValue(''); }} aria-label="Close dialog" className="text-muted-foreground hover:text-foreground"><X size={16} aria-hidden="true" /></button>
              </div>
              <Input
                type={apiKeyModal.auth_type === 'webhook' ? 'url' : 'password'}
                value={apiKeyValue}
                onChange={e => setApiKeyValue(e.target.value)}
                placeholder={apiKeyModal.auth_type === 'webhook' ? 'https://discord.com/api/webhooks/...' : 'Paste your API key'}
                autoFocus className="mb-3 font-mono"
                aria-label={apiKeyModal.auth_type === 'webhook' ? `Webhook URL for ${apiKeyModal.name}` : `API key for ${apiKeyModal.name}`}
              />
              {apiKeyModal.api_key_url && (
                <a href={apiKeyModal.api_key_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground mb-4">
                  {apiKeyModal.auth_type === 'webhook'
                    ? <>How to create a {apiKeyModal.name} webhook</>
                    : <>Get your {apiKeyModal.name} API key</>} <ExternalLink size={10} aria-hidden="true" />
                </a>
              )}
              <div className="flex gap-2">
                <Button onClick={handleApiKeySubmit} disabled={!apiKeyValue.trim() || connectingId === apiKeyModal.id} className="flex-1">
                  {connectingId === apiKeyModal.id ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Connecting...</> : <><Key size={14} aria-hidden="true" /> Connect</>}
                </Button>
                <Button variant="outline" onClick={() => { setApiKeyModal(null); setApiKeyValue(''); }} className="flex-1">Cancel</Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Page header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Plug size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Connections</h1>
            <p className="text-sm text-muted-foreground">Connect your apps and services -- {catalog.length} integrations available</p>
          </div>
        </div>
        {connectedApps.length > 0 && (
          <Button variant="outline" onClick={handleExportConnections} className="gap-1.5" aria-label="Export connections as CSV">
            <Download size={14} aria-hidden="true" /> Export ({connectedApps.length})
          </Button>
        )}
      </div>

      {/* Search + Sort */}
      <div className="flex gap-2 mb-6">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search integrations..." className="pl-9" aria-label="Search integrations" />
        </div>
        <div className="relative">
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort integrations"
            className="h-9 pl-8 pr-3 rounded-lg border bg-background text-sm text-foreground appearance-none cursor-pointer hover:border-muted-foreground/50 transition-colors"
          >
            <option value="name">Name A–Z</option>
            <option value="category">Category</option>
            <option value="actions">Most Actions</option>
            <option value="triggers">Most Triggers</option>
          </select>
          <ArrowUpDown size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
        </div>
      </div>

      {/* Category tabs */}
      <div className="flex gap-1 border-b border-border mb-8 overflow-x-auto pb-px" role="tablist" aria-label="Integration categories">
        <button onClick={() => setActiveCategory(null)} role="tab" aria-selected={activeCategory === null} className={cn(
          'px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors whitespace-nowrap',
          activeCategory === null ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
        )}>All</button>
        {categories.map(cat => (
          <button key={cat.name} onClick={() => setActiveCategory(cat.name)} role="tab" aria-selected={activeCategory === cat.name} className={cn(
            'px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors whitespace-nowrap',
            activeCategory === cat.name ? 'border-foreground text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground',
          )}>{cat.name} <span className="text-muted-foreground ml-0.5">{cat.count}</span></button>
        ))}
      </div>

      {/* Loading state */}
      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="rounded-xl border p-5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-muted animate-pulse" />
                <div className="flex-1 space-y-2">
                  <div className="h-4 w-2/3 bg-muted animate-pulse rounded" />
                  <div className="h-3 w-1/3 bg-muted animate-pulse rounded" />
                </div>
              </div>
              <div className="space-y-2">
                <div className="h-3 w-full bg-muted animate-pulse rounded" />
                <div className="h-3 w-4/5 bg-muted animate-pulse rounded" />
              </div>
              <div className="border-t border-border pt-3">
                <div className="h-3 w-1/2 bg-muted animate-pulse rounded" />
              </div>
            </Card>
          ))}
        </div>
      ) : loadError ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <div className="w-14 h-14 rounded-2xl bg-destructive/10 flex items-center justify-center mb-4">
            <AlertCircle size={28} className="text-destructive" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-foreground mb-1">Failed to load integrations</p>
          <p className="text-xs text-muted-foreground mb-4 max-w-sm">{loadError}</p>
          <Button size="sm" variant="outline" onClick={() => fetchData()} className="rounded-lg">
            <RefreshCw size={14} className="mr-1.5" aria-hidden="true" /> Try again
          </Button>
        </div>
      ) : (
        <div className="space-y-10">
          {/* Connected */}
          {connectedApps.length > 0 && (
            <section>
              <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-widest mb-4 flex items-center gap-2">
                <Check size={12} className="text-success" aria-hidden="true" /> Connected ({connectedApps.length})
              </h2>
              {selectedIds.size > 0 && (
                <div className="flex items-center gap-3 mb-4 px-4 py-2.5 rounded-lg bg-primary/5 border border-primary/20 animate-fade-in">
                  <span className="text-sm font-medium">{selectedIds.size} selected</span>
                  <Button size="sm" variant="destructive" onClick={handleBulkDisconnect} disabled={bulkDisconnecting} className="gap-1.5 h-7 text-xs" aria-label={`Disconnect ${selectedIds.size} selected connections`}>
                    {bulkDisconnecting ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Unplug size={12} aria-hidden="true" />}
                    Disconnect Selected
                  </Button>
                  <button onClick={() => setSelectedIds(new Set())} aria-label="Clear selection" className="text-xs text-muted-foreground hover:text-foreground ml-auto transition-colors">Clear</button>
                </div>
              )}
              {connectedApps.length > 1 && selectedIds.size === 0 && (
                <div className="flex items-center mb-3">
                  <button onClick={() => setSelectedIds(new Set(connectedApps.map(a => a.id)))} aria-label={`Select all ${connectedApps.length} connected integrations`} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
                    Select all ({connectedApps.length})
                  </button>
                </div>
              )}
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {connectedApps.map(app => {
                  const conn = connections.find(c => c.provider === app.id);
                  const isExpired = conn?.is_expired || conn?.status === 'expired';
                  const expiresSoon = conn?.expires_soon;
                  return (
                  <Card key={app.id} className={cn(
                    "group rounded-xl border p-5 space-y-3 hover:-translate-y-0.5 hover:shadow-md transition-all duration-200",
                    isExpired ? "border-l-2 border-l-red-500" : "border-l-2 border-l-emerald-500"
                  )}>
                    {/* Card header */}
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(app.id)}
                          onChange={() => toggleSelect(app.id)}
                          aria-label={`Select ${app.name}`}
                          className="w-4 h-4 rounded border-border accent-primary shrink-0 cursor-pointer"
                        />
                        <AppIcon app={app} />
                        <h3 className="text-sm font-semibold truncate">{app.name}</h3>
                      </div>
                      {isExpired ? (
                        <Badge variant="destructive" className="text-[10px] shrink-0 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-red-400" aria-hidden="true" />
                          Expired
                        </Badge>
                      ) : expiresSoon ? (
                        <Badge variant="warning" className="text-[10px] shrink-0 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-400" aria-hidden="true" />
                          Expiring
                        </Badge>
                      ) : (
                        <Badge variant="success" className="text-[10px] shrink-0 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                          Connected
                        </Badge>
                      )}
                    </div>

                    {/* Card body */}
                    <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                      {app.description || 'Connected integration'}
                    </p>

                    {/* Card footer */}
                    <div className="border-t border-border pt-3 flex items-center justify-between">
                      <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                        {app.action_count > 0 && <span>{app.action_count} actions</span>}
                        {app.trigger_count > 0 && <span>{app.trigger_count} triggers</span>}
                      </div>
                      <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                        {(isExpired || expiresSoon) && app.auth_type === 'oauth2' && (
                          <Button variant="ghost" size="sm" onClick={() => handleRefresh(app.id)} disabled={refreshingId === app.id}
                            className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground" title="Refresh token" aria-label={`Refresh token for ${app.name}`}>
                            {refreshingId === app.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <RefreshCw size={12} aria-hidden="true" />}
                          </Button>
                        )}
                        <Button variant="ghost" size="sm" onClick={() => handleDisconnect(app.id)} disabled={disconnectingId === app.id}
                          className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive" title="Disconnect" aria-label={`Disconnect ${app.name}`}>
                          {disconnectingId === app.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Unplug size={12} aria-hidden="true" />}
                        </Button>
                      </div>
                    </div>
                  </Card>
                  );
                })}
              </div>
            </section>
          )}

          {/* Available */}
          <section>
            <h2 className="text-xs font-medium text-muted-foreground uppercase tracking-widest mb-4 flex items-center gap-2">
              <Globe size={12} aria-hidden="true" /> {activeCategory || 'All apps'} ({allAvailableApps.length})
            </h2>
            {allAvailableApps.length === 0 && (
              <div className="text-center py-20">
                <Plug size={48} className="text-muted-foreground/20 mx-auto mb-4" aria-hidden="true" />
                <h3 className="text-lg font-semibold mb-2">No integrations found</h3>
                <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
                  {search ? `No results for "${search}". Try a different search term.` : 'No integrations available in this category.'}
                </p>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {availableApps.map((app, i) => (
                <Card key={app.id} className="group rounded-xl border p-5 space-y-3 hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 animate-fade-in" style={{ animationDelay: `${i * 20}ms` }}>
                  {/* Card header */}
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3 min-w-0">
                      <AppIcon app={app} />
                      <h3 className="text-sm font-semibold truncate">{app.name}</h3>
                    </div>
                  </div>

                  {/* Card body */}
                  <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                    {app.description || 'Connect this integration'}
                  </p>

                  {/* Card footer */}
                  <div className="border-t border-border pt-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {app.action_count > 0 && <Badge variant="secondary" className="text-[10px]">{app.action_count} actions</Badge>}
                      {app.trigger_count > 0 && <Badge variant="info" className="text-[10px]">{app.trigger_count} triggers</Badge>}
                    </div>
                    {app.auth_type === 'oauth2' && !app.is_available ? (
                      <Button size="sm" variant="outline" className="h-7 text-xs opacity-50" disabled>
                        Coming soon
                      </Button>
                    ) : (
                      <Button size="sm" className="h-7 text-xs" onClick={() => handleConnect(app)} disabled={connectingId === app.id}>
                        {connectingId === app.id ? <><Loader2 size={10} className="animate-spin" aria-hidden="true" /> ...</> :
                          app.auth_type === 'oauth2' ? <>Sign in with {app.name}</> :
                          app.auth_type === 'api_key' ? <><Key size={10} aria-hidden="true" /> Connect</> :
                          <><ArrowRight size={10} aria-hidden="true" /> Connect</>}
                      </Button>
                    )}
                  </div>
                </Card>
              ))}
            </div>

            {/* Pagination */}
            {totalPages > 1 && (
              <div className="flex items-center justify-between mt-6 pt-4 border-t border-border">
                <p className="text-xs text-muted-foreground">
                  Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, allAvailableApps.length)} of {allAvailableApps.length}
                </p>
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="sm" className="h-7 w-7 p-0" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)} aria-label="Previous page">
                    <ChevronLeft size={14} aria-hidden="true" />
                  </Button>
                  {Array.from({ length: totalPages }, (_, i) => i + 1)
                    .filter(p => p === 1 || p === totalPages || Math.abs(p - safePage) <= 1)
                    .reduce<(number | 'ellipsis')[]>((acc, p, idx, arr) => {
                      if (idx > 0 && p - (arr[idx - 1]) > 1) acc.push('ellipsis');
                      acc.push(p);
                      return acc;
                    }, [])
                    .map((item, idx) =>
                      item === 'ellipsis' ? (
                        <span key={`e${idx}`} className="px-1 text-xs text-muted-foreground">…</span>
                      ) : (
                        <Button key={item} variant={item === safePage ? 'default' : 'outline'} size="sm" className="h-7 w-7 p-0 text-xs" onClick={() => setPage(item)} aria-label={`Page ${item}`} aria-current={item === safePage ? 'page' : undefined}>
                          {item}
                        </Button>
                      )
                    )}
                  <Button variant="outline" size="sm" className="h-7 w-7 p-0" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)} aria-label="Next page">
                    <ChevronRight size={14} aria-hidden="true" />
                  </Button>
                </div>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
