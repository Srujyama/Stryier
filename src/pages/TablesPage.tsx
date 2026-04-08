import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Table2, Plus, Loader2, Search, Trash2, Database, Rows3, Sparkles } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { auth } from '../lib/firebase';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';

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

export default function TablesPage() {
  const [tables, setTables] = useState<TableItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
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
    apiFetch<TableItem[]>('/api/tables')
      .then(setTables)
      .catch((e) => { if (import.meta.env.DEV) console.error('Failed to load tables:', e); })
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchAll(); }, []);

  const filteredItems = searchQuery.trim()
    ? tables.filter(t =>
        t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (t.description || '').toLowerCase().includes(searchQuery.toLowerCase())
      )
    : tables;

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
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Tables</h1>
          <p className="text-muted-foreground mt-1">Store and manage structured data like a spreadsheet</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => { if (!guardDemo('use AI Copilot')) return; setShowCopilot(true); }} className="gap-1.5">
            <Sparkles size={14} className="text-violet-400" /> AI Copilot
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

      {/* Create dialog */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4">
            <div className="p-6">
              <h2 className="text-lg font-semibold mb-4">New Table</h2>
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
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setConfirmDeleteId(null)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold">Delete table</h2>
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

      {/* Content */}
      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 size={20} className="animate-spin text-muted-foreground" />
        </div>
      ) : tables.length === 0 ? (
        <div className="text-center py-20">
          <Database size={28} className="text-muted-foreground/30 mx-auto mb-4" />
          <h3 className="text-lg font-semibold mb-2">No tables yet</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
            Create your first table to start storing structured data
          </p>
          <Button onClick={() => setShowCreate(true)}>
            <Plus size={14} /> Create Table
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((t, i) => (
            <Card
              key={t.id}
              onClick={() => navigate(`/tables/${t.id}`)}
              className="cursor-pointer hover:border-primary/40 transition-all hover:shadow-lg hover:shadow-primary/5 animate-fade-in group"
              style={{ animationDelay: `${i * 40}ms` }}
            >
              <div className="p-5">
                <div className="flex items-start justify-between mb-3">
                  <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center">
                    <Table2 size={16} className="text-primary" />
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => handleDeleteClick(t.id, e)}
                    disabled={deletingId === t.id}
                    className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-destructive transition-opacity"
                  >
                    {deletingId === t.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                  </Button>
                </div>
                <h3 className="font-semibold text-sm mb-1 truncate">{t.name}</h3>
                <p className="text-xs text-muted-foreground truncate mb-3">
                  {t.description || 'No description'}
                </p>
                <div className="flex items-center gap-3">
                  <Badge variant="secondary" className="text-[10px] gap-1">
                    <Table2 size={10} /> {(t.fields || []).length} fields
                  </Badge>
                  <Badge variant="secondary" className="text-[10px] gap-1">
                    <Rows3 size={10} /> {t.record_count} records
                  </Badge>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* AI Copilot dialog */}
      {showCopilot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4 p-6">
            <div className="flex items-center gap-2 mb-4">
              <Sparkles size={16} className="text-violet-400" />
              <h2 className="text-sm font-semibold">AI Copilot</h2>
            </div>
            <textarea
              value={copilotPrompt}
              onChange={e => setCopilotPrompt(e.target.value)}
              placeholder="Describe the table you want to create..."
              rows={3}
              className="w-full px-3 py-2 bg-muted/50 border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-violet-500/30 outline-none resize-none mb-4"
            />
            <div className="flex gap-2">
              <Button onClick={handleCopilotGenerate} disabled={copilotLoading || !copilotPrompt.trim()} className="flex-1">
                {copilotLoading ? 'generating...' : 'generate'}
              </Button>
              <Button variant="outline" onClick={() => setShowCopilot(false)}>cancel</Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
