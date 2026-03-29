import { useState, useEffect, useCallback } from 'react';
import {
  Plug, Search, Check, ExternalLink, AlertCircle, X,
  Key, Zap, ArrowRight, Globe, Loader2, Unplug,
} from 'lucide-react';
import { integrations as integrationsApi } from '../api/client';
import type { CatalogApp, AppConnection, CategoryCount } from '../api/client';
import { useAuthStore } from '../stores/authStore';
import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';

export default function ConnectionsPage() {
  const isGuest = useAuthStore((s) => s.user?.isGuest);
  const [catalog, setCatalog] = useState<CatalogApp[]>([]);
  const [connections, setConnections] = useState<AppConnection[]>([]);
  const [categories, setCategories] = useState<CategoryCount[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [disconnectingId, setDisconnectingId] = useState<string | null>(null);
  const [apiKeyModal, setApiKeyModal] = useState<CatalogApp | null>(null);
  const [apiKeyValue, setApiKeyValue] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; msg: string } | null>(null);

  const showToast = (type: 'success' | 'error', msg: string) => {
    setToast({ type, msg });
    setTimeout(() => setToast(null), 3000);
  };

  const connectedIds = new Set(connections.map(c => c.provider));

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [cats, apps, conns] = await Promise.all([
        integrationsApi.categories(),
        integrationsApi.catalog({ category: activeCategory || undefined, search: search || undefined }),
        integrationsApi.connections(),
      ]);
      setCategories(cats);
      setCatalog(apps);
      setConnections(conns);
    } catch {
      // Guest mode — use empty data
      setCatalog([]);
      setConnections([]);
    } finally {
      setLoading(false);
    }
  }, [activeCategory, search]);

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchData(); }, [activeCategory]);

  // Debounced search
  useEffect(() => {
    const t = setTimeout(() => fetchData(), 300);
    return () => clearTimeout(t);
  }, [search, fetchData]);

  const handleConnect = async (app: CatalogApp) => {
    if (app.auth_type === 'api_key') {
      setApiKeyModal(app);
      return;
    }
    if (app.auth_type === 'oauth2') {
      setConnectingId(app.id);
      try {
        const redirectUri = `${window.location.origin}/connections`;
        const { authorize_url } = await integrationsApi.getOAuthUrl(app.id, redirectUri);
        window.location.href = authorize_url;
      } catch (e) {
        showToast('error', (e as Error).message);
        setConnectingId(null);
      }
      return;
    }
    // "none" auth type — just mark as connected
    setConnectingId(app.id);
    try {
      await integrationsApi.connectApiKey(app.id, '', {});
      showToast('success', `${app.name} connected`);
      fetchData();
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setConnectingId(null);
    }
  };

  const handleApiKeySubmit = async () => {
    if (!apiKeyModal || !apiKeyValue.trim()) return;
    setConnectingId(apiKeyModal.id);
    try {
      await integrationsApi.connectApiKey(apiKeyModal.id, apiKeyValue);
      showToast('success', `${apiKeyModal.name} connected`);
      setApiKeyModal(null);
      setApiKeyValue('');
      fetchData();
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setConnectingId(null);
    }
  };

  const handleDisconnect = async (appId: string) => {
    setDisconnectingId(appId);
    try {
      await integrationsApi.disconnect(appId);
      showToast('success', 'Disconnected');
      fetchData();
    } catch (e) {
      showToast('error', (e as Error).message);
    } finally {
      setDisconnectingId(null);
    }
  };

  const popularApps = catalog.filter(a => a.is_popular && !connectedIds.has(a.id));
  const connectedApps = catalog.filter(a => connectedIds.has(a.id));
  const availableApps = catalog.filter(a => !connectedIds.has(a.id));

  return (
    <div className="p-8 max-w-7xl mx-auto">
      {/* Toast */}
      {toast && (
        <div className={cn(
          'fixed top-4 right-4 z-50 flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium shadow-lg animate-fade-in',
          toast.type === 'success' ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400' : 'bg-red-500/10 border border-red-500/20 text-red-400',
        )}>
          {toast.type === 'success' ? <Check size={14} /> : <AlertCircle size={14} />}
          {toast.msg}
        </div>
      )}

      {/* API Key Modal */}
      {apiKeyModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
          <Card className="w-full max-w-md">
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: `${apiKeyModal.color}20` }}>
                  <img src={apiKeyModal.icon_url} alt="" className="w-5 h-5" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
                </div>
                <div>
                  <h3 className="font-semibold text-foreground">Connect {apiKeyModal.name}</h3>
                  <p className="text-xs text-muted-foreground">Enter your API key</p>
                </div>
                <button onClick={() => { setApiKeyModal(null); setApiKeyValue(''); }} className="ml-auto text-muted-foreground hover:text-foreground"><X size={16} /></button>
              </div>
              <div className="space-y-3">
                <Input
                  type="password"
                  value={apiKeyValue}
                  onChange={e => setApiKeyValue(e.target.value)}
                  placeholder="sk-... or your API key"
                  autoFocus
                />
                {apiKeyModal.api_key_url && (
                  <a href={apiKeyModal.api_key_url} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs text-primary hover:underline">
                    Get your API key <ExternalLink size={10} />
                  </a>
                )}
              </div>
              <div className="flex gap-2 mt-5">
                <Button onClick={handleApiKeySubmit} disabled={!apiKeyValue.trim() || connectingId === apiKeyModal.id} className="flex-1">
                  {connectingId === apiKeyModal.id ? <><Loader2 size={14} className="animate-spin" /> Connecting...</> : <><Key size={14} /> Connect</>}
                </Button>
                <Button variant="outline" onClick={() => { setApiKeyModal(null); setApiKeyValue(''); }} className="flex-1">Cancel</Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-8 animate-fade-in">
        <div>
          <h1 className="text-2xl font-bold text-foreground flex items-center gap-3">
            <div className="w-9 h-9 bg-gradient-to-br from-blue-500 to-cyan-600 rounded-xl flex items-center justify-center shadow-lg shadow-blue-600/20">
              <Plug size={16} className="text-white" />
            </div>
            Connections
          </h1>
          <p className="text-sm text-muted-foreground mt-1 ml-12">
            Connect your apps and services. {catalog.length} integrations available.
          </p>
        </div>
      </div>

      {/* Search + Categories */}
      <div className="flex flex-col md:flex-row gap-4 mb-8">
        <div className="relative flex-1">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="Search integrations..."
            className="pl-10"
          />
        </div>
        <div className="flex gap-1 overflow-x-auto pb-1">
          <Button
            variant={activeCategory === null ? 'default' : 'ghost'}
            size="sm"
            onClick={() => setActiveCategory(null)}
          >
            All
          </Button>
          {categories.map(cat => (
            <Button
              key={cat.name}
              variant={activeCategory === cat.name ? 'default' : 'ghost'}
              size="sm"
              onClick={() => setActiveCategory(cat.name)}
              className="whitespace-nowrap"
            >
              {cat.name} <span className="text-muted-foreground ml-1">{cat.count}</span>
            </Button>
          ))}
        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center h-64">
          <Loader2 size={24} className="text-primary animate-spin" />
        </div>
      )}

      {!loading && (
        <div className="space-y-10">
          {/* Connected apps */}
          {connectedApps.length > 0 && (
            <section>
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-widest mb-4 flex items-center gap-2">
                <Check size={14} className="text-emerald-400" /> Connected ({connectedApps.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {connectedApps.map(app => (
                  <Card key={app.id} className="group hover:border-emerald-500/20 transition-colors">
                    <CardContent className="p-4 flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${app.color}15` }}>
                        <img src={app.icon_url} alt="" className="w-5 h-5" onError={(e) => { (e.target as HTMLImageElement).replaceWith(document.createTextNode(app.name[0])); }} />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">{app.name}</p>
                        <p className="text-[10px] text-emerald-400">Connected</p>
                      </div>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => handleDisconnect(app.id)}
                        disabled={disconnectingId === app.id}
                        className="text-muted-foreground hover:text-destructive shrink-0"
                      >
                        {disconnectingId === app.id ? <Loader2 size={14} className="animate-spin" /> : <Unplug size={14} />}
                      </Button>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {/* Popular (if no category filter) */}
          {!activeCategory && !search && popularApps.length > 0 && (
            <section>
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-widest mb-4 flex items-center gap-2">
                <Zap size={14} className="text-amber-400" /> Popular
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {popularApps.slice(0, 6).map(app => (
                  <AppCard key={app.id} app={app} onConnect={handleConnect} connecting={connectingId === app.id} />
                ))}
              </div>
            </section>
          )}

          {/* All available */}
          <section>
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-widest mb-4 flex items-center gap-2">
              <Globe size={14} /> {activeCategory || 'All Apps'} ({availableApps.length})
            </h2>
            {availableApps.length === 0 && (
              <div className="text-center py-16">
                <Plug size={32} className="text-muted-foreground/30 mx-auto mb-3" />
                <p className="text-muted-foreground text-sm">No integrations found{search ? ` for "${search}"` : ''}</p>
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {availableApps.map(app => (
                <AppCard key={app.id} app={app} onConnect={handleConnect} connecting={connectingId === app.id} />
              ))}
            </div>
          </section>
        </div>
      )}

      {/* Guest banner */}
      {isGuest && (
        <div className="mt-8 bg-primary/5 border border-primary/20 rounded-xl p-6 text-center">
          <p className="text-sm text-primary font-medium mb-1">Demo mode</p>
          <p className="text-xs text-muted-foreground">Sign up to connect real apps and start building workflows.</p>
        </div>
      )}
    </div>
  );
}

function AppCard({ app, onConnect, connecting }: { app: CatalogApp; onConnect: (app: CatalogApp) => void; connecting: boolean }) {
  return (
    <Card className="group hover:border-primary/20 transition-all">
      <CardContent className="p-4">
        <div className="flex items-start gap-3 mb-3">
          <div className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${app.color}15` }}>
            <img src={app.icon_url} alt="" className="w-5 h-5" onError={(e) => { (e.target as HTMLImageElement).style.display = 'none'; }} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground truncate">{app.name}</p>
            <p className="text-[11px] text-muted-foreground line-clamp-1">{app.description}</p>
          </div>
        </div>
        <div className="flex items-center gap-2 mb-3">
          {app.action_count > 0 && <Badge variant="secondary" className="text-[10px]">{app.action_count} actions</Badge>}
          {app.trigger_count > 0 && <Badge variant="info" className="text-[10px]">{app.trigger_count} triggers</Badge>}
          <Badge variant="outline" className="text-[10px] capitalize">{app.auth_type.replace('_', ' ')}</Badge>
        </div>
        <Button
          size="sm"
          className="w-full"
          onClick={() => onConnect(app)}
          disabled={connecting}
        >
          {connecting ? <><Loader2 size={12} className="animate-spin" /> Connecting...</> : <><ArrowRight size={12} /> Connect</>}
        </Button>
      </CardContent>
    </Card>
  );
}
