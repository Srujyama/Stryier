import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Plus, Loader2, Search, Trash2, ClipboardList, ExternalLink, Sparkles } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { auth } from '../lib/firebase';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';

interface FormItem {
  id: string;
  name: string;
  description: string;
  slug: string;
  is_active: boolean;
  submission_count: number;
  fields: unknown[];
  created_at: string;
}

const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Not authenticated');
  const res = await fetch(`${backendUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(body || `Request failed (${res.status})`);
  }
  return res.json();
}

export default function FormsPage() {
  const [items, setItems] = useState<FormItem[]>([]);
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
      const config = await apiFetch<Record<string, unknown>>('/api/forms/generate', {
        method: 'POST',
        body: JSON.stringify({ description: copilotPrompt }),
      });
      const form = await apiFetch<FormItem>('/api/forms', {
        method: 'POST',
        body: JSON.stringify(config),
      });
      setShowCopilot(false);
      setCopilotPrompt('');
      navigate(`/forms/${form.id}`);
    } catch (e) {
      if (import.meta.env.DEV) console.error('[Copilot] generate failed:', e);
    } finally {
      setCopilotLoading(false);
    }
  };

  const fetchAll = () => {
    setLoading(true);
    apiFetch<FormItem[]>('/api/forms')
      .then(setItems)
      .catch((e) => {
        if (import.meta.env.DEV) console.warn('[Forms] fetch failed:', e);
        setItems([]);
      })
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchAll(); }, []);

  const filteredItems = searchQuery.trim()
    ? items.filter(f =>
        f.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (f.description || '').toLowerCase().includes(searchQuery.toLowerCase())
      )
    : items;

  const handleCreate = async () => {
    if (!guardDemo('create forms')) return;
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const form = await apiFetch<FormItem>('/api/forms', {
        method: 'POST',
        body: JSON.stringify({ name: newName }),
      });
      setShowCreate(false);
      setNewName('');
      navigate(`/forms/${form.id}`);
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteClick = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteId(id);
  };

  const handleDeleteConfirm = async () => {
    if (!guardDemo('delete forms')) return;
    if (!confirmDeleteId) return;
    setDeletingId(confirmDeleteId);
    setConfirmDeleteId(null);
    try {
      await apiFetch(`/api/forms/${confirmDeleteId}`, { method: 'DELETE' });
      fetchAll();
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Forms</h1>
          <p className="text-muted-foreground mt-1">Build forms that collect data and trigger workflows</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => { if (!guardDemo('use AI Copilot')) return; setShowCopilot(true); }} className="gap-1.5">
            <Sparkles size={14} className="text-violet-400" /> AI Copilot
          </Button>
          <Button onClick={() => setShowCreate(true)}>
            <Plus size={14} /> New Form
          </Button>
        </div>
      </div>

      {/* Search bar */}
      <div className="relative mb-8">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search forms by name or description..."
          className="pl-9"
        />
      </div>

      {/* Create dialog */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4">
            <div className="p-6">
              <h2 className="text-lg font-semibold mb-4">New Form</h2>
              <div className="space-y-3">
                <Input
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  placeholder="Form name"
                  autoFocus
                  onKeyDown={e => e.key === 'Enter' && handleCreate()}
                />
              </div>
              <div className="flex gap-2 mt-5">
                <Button onClick={handleCreate} disabled={creating || !newName.trim()} className="flex-1">
                  {creating ? <><Loader2 size={14} className="animate-spin" /> Creating...</> : 'Create'}
                </Button>
                <Button variant="outline" onClick={() => setShowCreate(false)} disabled={creating} className="flex-1">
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
                  <h2 className="text-lg font-semibold">Delete form</h2>
                  <p className="text-xs text-muted-foreground">
                    {items.find(f => f.id === confirmDeleteId)?.name || 'This form'}
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-5">
                Are you sure you want to delete this form? This will also delete all submissions and cannot be undone.
              </p>
              <div className="flex gap-2">
                <Button variant="destructive" onClick={handleDeleteConfirm} className="flex-1">
                  <Trash2 size={14} /> Delete
                </Button>
                <Button variant="outline" onClick={() => setConfirmDeleteId(null)} className="flex-1">
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 size={20} className="animate-spin text-muted-foreground" />
        </div>
      ) : items.length === 0 ? (
        <div className="text-center py-20">
          <FileText size={28} className="text-muted-foreground/30 mx-auto mb-4" />
          <h3 className="text-lg font-semibold mb-2">No forms yet</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
            Create your first form to start collecting data and triggering workflows
          </p>
          <Button onClick={() => setShowCreate(true)}>
            <Plus size={14} /> Create form
          </Button>
        </div>
      ) : (
        <div className="space-y-0">
          {/* Table header */}
          <div className="grid grid-cols-12 gap-4 px-4 py-2 text-xs text-muted-foreground uppercase tracking-widest font-medium border-b border-border">
            <div className="col-span-4">Name</div>
            <div className="col-span-2">Status</div>
            <div className="col-span-2">Submissions</div>
            <div className="col-span-2">Slug</div>
            <div className="col-span-2 text-right">Actions</div>
          </div>
          {filteredItems.map((form, i) => (
            <div
              key={form.id}
              onClick={() => navigate(`/forms/${form.id}`)}
              className="grid grid-cols-12 gap-4 px-4 py-4 border-b border-border hover:bg-accent/50 cursor-pointer transition-colors animate-fade-in"
              style={{ animationDelay: `${i * 30}ms` }}
            >
              <div className="col-span-4 min-w-0 flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center shrink-0">
                  <FileText size={14} className="text-blue-400" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium truncate">{form.name}</p>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">
                    {form.description || 'No description'}
                  </p>
                </div>
              </div>
              <div className="col-span-2 flex items-center">
                <Badge variant={form.is_active ? 'success' : 'secondary'}>
                  {form.is_active ? 'Active' : 'Inactive'}
                </Badge>
              </div>
              <div className="col-span-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                <ClipboardList size={12} />
                {form.submission_count ?? 0}
              </div>
              <div className="col-span-2 flex items-center text-xs text-muted-foreground font-mono truncate">
                {form.slug}
              </div>
              <div className="col-span-2 flex items-center justify-end gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={(e) => {
                    e.stopPropagation();
                    window.open(`${backendUrl}/api/f/${form.slug}`, '_blank');
                  }}
                  className="text-muted-foreground hover:text-blue-400"
                  title="Open public form"
                >
                  <ExternalLink size={12} />
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={(e) => handleDeleteClick(form.id, e)}
                  disabled={deletingId === form.id}
                  className="text-muted-foreground hover:text-destructive"
                  title="Delete"
                >
                  {deletingId === form.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                </Button>
              </div>
            </div>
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
              placeholder="Describe the form you want to build..."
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
