import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Plus, Loader2, Search, Trash2, ClipboardList, ExternalLink, Sparkles, Clock } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { auth } from '../lib/firebase';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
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

const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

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

function formatRelativeTime(iso: string | null | undefined) {
  if (!iso) return 'Just now';
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  if (diff < 172800000) return 'Yesterday';
  return `${Math.floor(diff / 86400000)}d ago`;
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
      {/* Page header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <FileText size={20} className="text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Forms</h1>
            <p className="text-sm text-muted-foreground">Build forms that collect data and trigger workflows</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => { if (!guardDemo('use AI Copilot')) return; setShowCopilot(true); }} className="gap-1.5">
            <Sparkles size={14} className="text-primary" /> AI Copilot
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
      ) : items.length === 0 ? (
        /* Empty state */
        <div className="text-center py-20">
          <FileText size={48} className="text-muted-foreground/20 mx-auto mb-4" />
          <h3 className="text-lg font-semibold mb-2">No forms yet</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
            Create your first form to start collecting data and triggering workflows
          </p>
          <Button onClick={() => setShowCreate(true)}>
            <Plus size={14} /> Create Form
          </Button>
        </div>
      ) : (
        /* Card grid */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.map((form, i) => (
            <Card
              key={form.id}
              onClick={() => navigate(`/forms/${form.id}`)}
              className={`group cursor-pointer rounded-xl border p-5 space-y-3 hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 animate-fade-in ${form.is_active ? 'border-l-2 border-l-emerald-500' : ''}`}
              style={{ animationDelay: `${i * 40}ms` }}
            >
              {/* Card header */}
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                    <FileText size={16} className="text-primary" />
                  </div>
                  <h3 className="text-sm font-semibold truncate">{form.name}</h3>
                </div>
                <Badge variant={form.is_active ? 'success' : 'secondary'} className="text-[10px] shrink-0 flex items-center gap-1">
                  <span className={`w-1.5 h-1.5 rounded-full ${form.is_active ? 'bg-emerald-400' : 'bg-muted-foreground/50'}`} />
                  {form.is_active ? 'Active' : 'Inactive'}
                </Badge>
              </div>

              {/* Card body */}
              <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                {form.description || 'No description'}
              </p>

              {/* Card footer */}
              <div className="border-t border-border pt-3 flex items-center justify-between">
                <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <ClipboardList size={10} /> {form.submission_count ?? 0} submissions
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock size={10} /> {formatRelativeTime(form.created_at)}
                  </span>
                </div>
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      window.open(`${backendUrl}/api/f/${form.slug}`, '_blank');
                    }}
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-primary"
                    title="Open public form"
                  >
                    <ExternalLink size={12} />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => handleDeleteClick(form.id, e)}
                    disabled={deletingId === form.id}
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                    title="Delete"
                  >
                    {deletingId === form.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                  </Button>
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
              <Sparkles size={16} className="text-primary" />
              <h2 className="text-sm font-semibold">AI Copilot</h2>
            </div>
            <textarea
              value={copilotPrompt}
              onChange={e => setCopilotPrompt(e.target.value)}
              placeholder="Describe the form you want to build..."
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
