import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Table2, Plus, Loader2, Search, Trash2, Database, Rows3, Sparkles, Clock, ArrowUpDown, Download } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { auth } from '../lib/firebase';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

interface TableItem {
  id: string;
  name: string;
  description: string;
  fields: { id: string; name: string; type: string }[];
  views: unknown[];
  record_count: number;
  created_at: string;
  updated_at: string;
}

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

function formatRelativeTime(iso: string | null | undefined) {
  if (!iso) return 'Just now';
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  if (diff < 172800000) return 'Yesterday';
  return `${Math.floor(diff / 86400000)}d ago`;
}

export default function TablesPage() {
  const [tables, setTables] = useState<TableItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [sortBy, setSortBy] = useState<'newest' | 'name' | 'records'>('newest');
  const [error, setError] = useState<string | null>(null);
  const [showCopilot, setShowCopilot] = useState(false);
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const navigate = useNavigate();

  const handleCopilotGenerate = async () => {
    if (!copilotPrompt.trim()) return;
    setCopilotLoading(true);
    try {
      const config = await apiFetch<Record<string, unknown>>('/api/tables/generate', {
        method: 'POST',
        body: JSON.stringify({ description: copilotPrompt }),
      });
      const table = await apiFetch<TableItem>('/api/tables', {
        method: 'POST',
        body: JSON.stringify(config),
      });
      setShowCopilot(false);
      setCopilotPrompt('');
      navigate(`/tables/${table.id}`);
    } catch (e) {
      if (import.meta.env.DEV) console.error('[Copilot] generate failed:', e);
    } finally {
      setCopilotLoading(false);
    }
  };

  const fetchAll = () => {
    setLoading(true);
    setError(null);
    apiFetch<TableItem[]>('/api/tables')
      .then(setTables)
      .catch((e: Error) => {
        setError(e.message || 'Failed to load tables');
        setTables([]);
        if (import.meta.env.DEV) console.error('[Tables] Fetch error:', e);
      })
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchAll(); }, []);

  const filteredItems = tables
    .filter(t => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return t.name.toLowerCase().includes(q) || (t.description || '').toLowerCase().includes(q);
    })
    .sort((a, b) => {
      switch (sortBy) {
        case 'name': return a.name.localeCompare(b.name);
        case 'records': return (b.record_count ?? 0) - (a.record_count ?? 0);
        default: return (b.created_at || '').localeCompare(a.created_at || '');
      }
    });

  const handleExportTables = () => {
    if (filteredItems.length === 0) return;
    const headers = ['Name', 'Description', 'Fields', 'Records', 'Views', 'Created', 'Updated'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredItems.map(t => [
      esc(t.name),
      esc(t.description),
      esc(Array.isArray(t.fields) ? t.fields.map(f => f.name).join(', ') : ''),
      t.record_count ?? 0,
      Array.isArray(t.views) ? t.views.length : 0,
      esc(t.created_at ? new Date(t.created_at).toLocaleString() : ''),
      esc(t.updated_at ? new Date(t.updated_at).toLocaleString() : ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `tables-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCreate = async () => {
    if (!guardDemo('create tables')) return;
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const t = await apiFetch<TableItem>('/api/tables', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          description: '',
          fields: [
            { id: 'fld_1', name: 'Name', type: 'text' },
            { id: 'fld_2', name: 'Notes', type: 'text' },
          ],
        }),
      });
      setShowCreate(false);
      setNewName('');
      navigate(`/tables/${t.id}`);
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteClick = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteId(id);
  };

  const handleDeleteConfirm = async () => {
    if (!guardDemo('delete tables')) return;
    if (!confirmDeleteId) return;
    setDeletingId(confirmDeleteId);
    setConfirmDeleteId(null);
    try {
      await apiFetch(`/api/tables/${confirmDeleteId}`, { method: 'DELETE' });
      fetchAll();
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      {/* Page header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Database size={20} className="text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Tables</h1>
            <p className="text-sm text-muted-foreground">Store and manage structured data like a spreadsheet</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {filteredItems.length > 0 && (
            <Button variant="outline" onClick={handleExportTables} className="gap-1.5">
              <Download size={14} /> Export ({filteredItems.length})
            </Button>
          )}
          <Button variant="outline" onClick={() => { if (!guardDemo('use AI Copilot')) return; setShowCopilot(true); }} className="gap-1.5">
            <Sparkles size={14} className="text-primary" /> AI Copilot
          </Button>
          <Button onClick={() => setShowCreate(true)}>
            <Plus size={14} /> New Table
          </Button>
        </div>
      </div>

      {/* Search */}
      <div className="relative mb-8">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search tables by name or description..."
          className="pl-9"
        />
      </div>

      {/* Sort + count */}
      {!loading && tables.length > 0 && (
        <div className="flex items-center justify-between mb-6">
          <p className="text-xs text-muted-foreground">
            {filteredItems.length} {filteredItems.length === 1 ? 'table' : 'tables'}
            {searchQuery.trim() ? ` matching "${searchQuery}"` : ''}
          </p>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ArrowUpDown size={12} />
            <select
              value={sortBy}
              onChange={e => setSortBy(e.target.value as typeof sortBy)}
              aria-label="Sort tables"
              className="bg-transparent text-xs font-medium focus:outline-none cursor-pointer"
            >
              <option value="newest">Newest</option>
              <option value="name">Name</option>
              <option value="records">Most records</option>
            </select>
          </div>
        </div>
      )}

      {/* Create dialog */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" role="dialog" aria-modal="true" aria-labelledby="create-table-title" onClick={() => { setShowCreate(false); setNewName(''); }}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <h2 id="create-table-title" className="text-lg font-semibold mb-4">New Table</h2>
              <div className="space-y-3">
                <Input
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  placeholder="Table name"
                  autoFocus
                  onKeyDown={e => e.key === 'Enter' && handleCreate()}
                />
              </div>
              <div className="flex gap-2 mt-5">
                <Button
                  onClick={handleCreate}
                  disabled={creating || !newName.trim()}
                  className="flex-1"
                >
                  {creating ? <><Loader2 size={14} className="animate-spin" /> Creating...</> : 'Create'}
                </Button>
                <Button variant="outline" onClick={() => { setShowCreate(false); setNewName(''); }} disabled={creating} className="flex-1">
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation dialog */}
      {confirmDeleteId && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" role="alertdialog" aria-modal="true" aria-labelledby="delete-table-title" onClick={() => setConfirmDeleteId(null)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" />
                </div>
                <div>
                  <h2 id="delete-table-title" className="text-lg font-semibold">Delete table</h2>
                  <p className="text-xs text-muted-foreground">
                    {tables.find(t => t.id === confirmDeleteId)?.name || 'This table'}
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-5">
                Are you sure you want to delete this table? All records will be permanently removed.
              </p>
              <div className="flex gap-2">
                <Button variant="destructive" onClick={handleDeleteConfirm} className="flex-1">
                  <Trash2 size={14} /> Delete
                </Button>
                <Button variant="outline" onClick={() => setConfirmDeleteId(null)} className="flex-1">Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Error state */}
      {error && !loading && (
        <div className="text-center py-20">
          <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
            <Database size={24} className="text-destructive" />
          </div>
          <h3 className="text-lg font-semibold mb-2">Failed to load tables</h3>
          <p className="text-sm text-muted-foreground mb-4">{error}</p>
          <Button onClick={fetchAll}>Try again</Button>
        </div>
      )}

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
      ) : tables.length === 0 ? (
        /* Empty state */
        <div className="text-center py-20">
          <Database size={48} className="text-muted-foreground/20 mx-auto mb-4" />
          <h3 className="text-lg font-semibold mb-2">No tables yet</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
            Create your first table to start storing structured data
          </p>
          <Button onClick={() => setShowCreate(true)}>
            <Plus size={14} /> Create Table
          </Button>
        </div>
      ) : (
        /* Card grid */
        filteredItems.length === 0 ? (
        <div className="text-center py-16">
          <Search size={32} className="text-muted-foreground/20 mx-auto mb-3" />
          <p className="text-sm font-medium text-muted-foreground">No tables match your search</p>
          <button
            onClick={() => setSearchQuery('')}
            className="text-xs text-primary hover:underline mt-2 inline-block"
          >
            Clear search
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((t, i) => (
            <Card
              key={t.id}
              onClick={() => navigate(`/tables/${t.id}`)}
              className="group cursor-pointer rounded-xl border p-5 space-y-3 hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 animate-fade-in"
              style={{ animationDelay: `${i * 40}ms` }}
            >
              {/* Card header */}
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                    <Table2 size={16} className="text-primary" />
                  </div>
                  <h3 className="text-sm font-semibold truncate">{t.name}</h3>
                </div>
                <Badge variant="secondary" className="text-[10px] shrink-0 flex items-center gap-1">
                  <Rows3 size={10} /> {t.record_count} records
                </Badge>
              </div>

              {/* Card body */}
              <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                {t.description || 'No description'}
              </p>

              {/* Card footer */}
              <div className="border-t border-border pt-3 flex items-center justify-between">
                <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <Table2 size={10} /> {(t.fields || []).length} fields
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock size={10} /> {formatRelativeTime(t.updated_at || t.created_at)}
                  </span>
                </div>
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => handleDeleteClick(t.id, e)}
                    disabled={deletingId === t.id}
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                    title="Delete"
                    aria-label={`Delete table ${t.name}`}
                  >
                    {deletingId === t.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      ))}

      {/* AI Copilot dialog */}
      {showCopilot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" role="dialog" aria-modal="true" aria-labelledby="copilot-table-title" onClick={() => setShowCopilot(false)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4 p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-4">
              <Sparkles size={16} className="text-primary" />
              <h2 id="copilot-table-title" className="text-sm font-semibold">AI Copilot</h2>
            </div>
            <textarea
              value={copilotPrompt}
              onChange={e => setCopilotPrompt(e.target.value)}
              placeholder="Describe the table you want to create..."
              aria-label="Table description for AI Copilot"
              rows={3}
              className="w-full px-3 py-2 bg-muted/50 border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring outline-none resize-none mb-4"
            />
            <div className="flex gap-2">
              <Button onClick={handleCopilotGenerate} disabled={copilotLoading || !copilotPrompt.trim()} className="flex-1">
                {copilotLoading ? 'Generating...' : 'Generate'}
              </Button>
              <Button variant="outline" onClick={() => setShowCopilot(false)}>Cancel</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
