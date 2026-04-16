import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileText, Plus, Loader2, Search, Trash2, Copy, ClipboardList, ExternalLink, Sparkles, Clock, ArrowUpDown, Download, X, ChevronLeft, ChevronRight } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { authedFetch as apiFetch } from '../lib/authedFetch';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { cn } from '../lib/utils';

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
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'name' | 'submissions'>('newest');
  const [error, setError] = useState<string | null>(null);
  const [showCopilot, setShowCopilot] = useState(false);
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [page, setPage] = useState(1);
  const PAGE_SIZE = 12;
  const navigate = useNavigate();

  const handleCopilotGenerate = async () => {
    if (!copilotPrompt.trim()) return;
    setCopilotLoading(true);
    setCopilotError(null);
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
      setCopilotError((e as Error).message || 'Failed to generate form');
      if (import.meta.env.DEV) console.error('[Copilot] generate failed:', e);
    } finally {
      setCopilotLoading(false);
    }
  };

  const fetchAll = () => {
    setLoading(true);
    setError(null);
    apiFetch<{ forms: FormItem[]; total: number } | FormItem[]>('/api/forms')
      .then(res => {
        const list = Array.isArray(res) ? res : res.forms ?? [];
        if (list.length > 0) { setItems(list); return; }
        import('../api/firestoreApi').then(({ getAllDocs }) => getAllDocs<FormItem>('forms')).then(docs => { if (docs.length > 0) setItems(docs); }).catch(() => {});
      })
      .catch((e: Error) => {
        setError(e.message || 'Failed to load forms');
        setItems([]);
        import('../api/firestoreApi').then(({ getAllDocs }) => getAllDocs<FormItem>('forms')).then(docs => { if (docs.length > 0) { setItems(docs); setError(null); } }).catch(() => {});
        if (import.meta.env.DEV) console.error('[Forms] Fetch error:', e);
      })
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchAll(); }, []);

  const filteredItems = items
    .filter(f => {
      if (statusFilter === 'active' && !f.is_active) return false;
      if (statusFilter === 'inactive' && f.is_active) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return f.name.toLowerCase().includes(q) || (f.description || '').toLowerCase().includes(q);
      }
      return true;
    })
    .sort((a, b) => {
      switch (sortBy) {
        case 'name': return a.name.localeCompare(b.name);
        case 'submissions': return (b.submission_count ?? 0) - (a.submission_count ?? 0);
        default: return (b.created_at || '').localeCompare(a.created_at || '');
      }
    });

  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedItems = filteredItems.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  // Reset page on filter/search change
  useEffect(() => { setPage(1); }, [searchQuery, statusFilter, sortBy]);

  const activeCount = items.filter(f => f.is_active).length;
  const inactiveCount = items.filter(f => !f.is_active).length;

  const handleExportForms = () => {
    if (filteredItems.length === 0) return;
    const headers = ['Name', 'Description', 'Slug', 'Status', 'Submissions', 'Fields', 'Created'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = filteredItems.map(f => [
      esc(f.name),
      esc(f.description),
      esc(f.slug),
      esc(f.is_active ? 'Active' : 'Inactive'),
      f.submission_count ?? 0,
      Array.isArray(f.fields) ? f.fields.length : 0,
      esc(f.created_at ? new Date(f.created_at).toLocaleString() : ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `forms-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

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
    } catch (e) {
      setActionError(`Failed to create form: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setCreating(false);
    }
  };

  const handleDuplicate = async (form: FormItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!guardDemo('duplicate forms')) return;
    setDuplicatingId(form.id);
    try {
      await apiFetch<FormItem>(`/api/forms/${form.id}/duplicate`, { method: 'POST' });
      fetchAll();
    } catch (e) {
      setError(`Failed to duplicate: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setDuplicatingId(null);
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
    } catch (e) {
      setActionError(`Failed to delete form: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setDeletingId(null);
    }
  };

  const toggleSelect = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const handleBulkDelete = async () => {
    if (!guardDemo('delete forms')) return;
    if (selectedIds.size === 0) return;
    setBulkDeleting(true);
    try {
      await Promise.all([...selectedIds].map(id =>
        apiFetch(`/api/forms/${id}`, { method: 'DELETE' })
      ));
      setSelectedIds(new Set());
      fetchAll();
    } catch (e) {
      setActionError(`Bulk delete failed: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setBulkDeleting(false);
    }
  };

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      {/* Page header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <FileText size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Forms</h1>
            <p className="text-sm text-muted-foreground">Build forms that collect data and trigger workflows</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {filteredItems.length > 0 && (
            <Button variant="outline" onClick={handleExportForms} className="gap-1.5">
              <Download size={14} aria-hidden="true" /> Export ({filteredItems.length})
            </Button>
          )}
          <Button variant="outline" onClick={() => { if (!guardDemo('use AI Copilot')) return; setShowCopilot(true); }} className="gap-1.5">
            <Sparkles size={14} className="text-primary" aria-hidden="true" /> AI Copilot
          </Button>
          <Button onClick={() => setShowCreate(true)}>
            <Plus size={14} aria-hidden="true" /> New Form
          </Button>
        </div>
      </div>

      {/* Search bar */}
      <div className="relative mb-8">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search forms by name or description..."
          aria-label="Search forms"
          className="pl-9"
        />
      </div>

      {/* Status filter tabs + Sort */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-1" role="radiogroup" aria-label="Filter forms by status">
          {([
            { key: 'all', label: 'All', count: items.length },
            { key: 'active', label: 'Active', count: activeCount },
            { key: 'inactive', label: 'Inactive', count: inactiveCount },
          ] as const).map(tab => (
            <button
              key={tab.key}
              role="radio"
              aria-checked={statusFilter === tab.key}
              onClick={() => setStatusFilter(tab.key)}
              className={cn(
                'px-3 py-1.5 rounded-lg text-xs font-medium transition-colors',
                statusFilter === tab.key
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:text-foreground hover:bg-accent',
              )}
            >
              {tab.label}
              <span className="ml-1.5 text-[10px] opacity-60">{tab.count}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ArrowUpDown size={12} aria-hidden="true" />
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort forms"
            className="bg-transparent text-xs font-medium focus:outline-none cursor-pointer"
          >
            <option value="newest">Newest</option>
            <option value="name">Name</option>
            <option value="submissions">Most submissions</option>
          </select>
        </div>
      </div>

      {/* Create dialog */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" role="dialog" aria-modal="true" aria-labelledby="create-form-title" onClick={() => { setShowCreate(false); setNewName(''); }}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <h2 id="create-form-title" className="text-lg font-semibold mb-4">New Form</h2>
              <div className="space-y-3">
                <Input
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  placeholder="e.g. Contact Us, Event Registration"
                  aria-label="Form name"
                  autoFocus
                  onKeyDown={e => e.key === 'Enter' && handleCreate()}
                />
              </div>
              <div className="flex gap-2 mt-5">
                <Button onClick={handleCreate} disabled={creating || !newName.trim()} className="flex-1">
                  {creating ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Creating...</> : 'Create'}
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
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" role="alertdialog" aria-modal="true" aria-labelledby="delete-form-title" onClick={() => setConfirmDeleteId(null)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="delete-form-title" className="text-lg font-semibold">Delete form</h2>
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
                  <Trash2 size={14} aria-hidden="true" /> Delete
                </Button>
                <Button variant="outline" onClick={() => setConfirmDeleteId(null)} className="flex-1">
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Action error banner */}
      {actionError && (
        <div role="alert" className="flex items-center justify-between px-4 py-3 mb-4 rounded-lg bg-destructive/10 border border-destructive/20 text-sm text-destructive">
          <span>{actionError}</span>
          <button onClick={() => setActionError(null)} aria-label="Dismiss error" className="p-1 hover:bg-destructive/10 rounded transition-colors">
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Error state */}
      {error && !loading && (
        <div className="text-center py-20">
          <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
            <FileText size={24} className="text-destructive" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-semibold mb-2">Failed to load forms</h3>
          <p role="alert" className="text-sm text-muted-foreground mb-4">{error}</p>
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
      ) : items.length === 0 ? (
        /* Empty state */
        <div className="text-center py-20">
          <FileText size={48} className="text-muted-foreground/20 mx-auto mb-4" aria-hidden="true" />
          <h3 className="text-lg font-semibold mb-2">No forms yet</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-md mx-auto">
            Forms collect data and trigger workflows automatically. Example: a contact form that kicks off your lead qualification pipeline.
          </p>
          <Button onClick={() => setShowCreate(true)}>
            <Plus size={14} aria-hidden="true" /> Create Form
          </Button>
        </div>
      ) : (
        /* Card grid */
        filteredItems.length === 0 ? (
        <div className="text-center py-16">
          <Search size={32} className="text-muted-foreground/20 mx-auto mb-3" aria-hidden="true" />
          <p className="text-sm font-medium text-muted-foreground">No forms match your filters</p>
          <p className="text-xs text-muted-foreground/60 mt-1">Try adjusting your search or status filter</p>
          <button
            onClick={() => { setSearchQuery(''); setStatusFilter('all'); }}
            className="text-xs text-primary hover:underline mt-3 inline-block"
          >
            Clear filters
          </button>
        </div>
      ) : (
        <>
        {selectedIds.size > 0 && (
          <div className="flex items-center gap-3 mb-4 px-4 py-2.5 rounded-lg bg-primary/5 border border-primary/20 animate-fade-in">
            <span className="text-sm font-medium">{selectedIds.size} selected</span>
            <Button size="sm" variant="destructive" onClick={handleBulkDelete} disabled={bulkDeleting} className="gap-1.5 h-7 text-xs">
              {bulkDeleting ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Trash2 size={12} aria-hidden="true" />}
              Delete Selected
            </Button>
            <button onClick={() => setSelectedIds(new Set())} className="text-xs text-muted-foreground hover:text-foreground ml-auto transition-colors">Clear</button>
          </div>
        )}
        {filteredItems.length > 1 && selectedIds.size === 0 && (
          <div className="flex items-center mb-3">
            <button onClick={() => setSelectedIds(new Set(filteredItems.map(f => f.id)))} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
              Select all ({filteredItems.length})
            </button>
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {paginatedItems.map((form, i) => (
            <Card
              key={form.id}
              onClick={() => navigate(`/forms/${form.id}`)}
              className={`group cursor-pointer rounded-xl border p-5 space-y-3 hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 animate-fade-in ${form.is_active ? 'border-l-2 border-l-emerald-500' : ''}`}
              style={{ animationDelay: `${i * 40}ms` }}
            >
              {/* Card header */}
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(form.id)}
                    onChange={() => {/* handled by onClick */}}
                    onClick={e => toggleSelect(form.id, e)}
                    aria-label={`Select form ${form.name}`}
                    className="w-4 h-4 rounded border-border accent-primary shrink-0 cursor-pointer"
                  />
                  <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                    <FileText size={16} className="text-primary" aria-hidden="true" />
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
                    <ClipboardList size={10} aria-hidden="true" /> {form.submission_count ?? 0} submissions
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock size={10} aria-hidden="true" /> {formatRelativeTime(form.created_at)}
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
                    aria-label={`Open public form ${form.name}`}
                  >
                    <ExternalLink size={12} aria-hidden="true" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => handleDuplicate(form, e)}
                    disabled={duplicatingId === form.id}
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-muted-foreground/80"
                    aria-label={`Duplicate form ${form.name}`}
                  >
                    {duplicatingId === form.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => handleDeleteClick(form.id, e)}
                    disabled={deletingId === form.id}
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                    title="Delete"
                    aria-label={`Delete form ${form.name}`}
                  >
                    {deletingId === form.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Trash2 size={12} aria-hidden="true" />}
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
        </>
      ))}

      {/* Pagination */}
      {!loading && filteredItems.length > PAGE_SIZE && (
        <div className="flex items-center justify-between mt-6">
          <p className="text-xs text-muted-foreground">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, filteredItems.length)} of {filteredItems.length}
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
                  <Button key={item} variant={item === safePage ? 'default' : 'outline'} size="sm" className="h-7 w-7 p-0 text-xs" onClick={() => setPage(item)}>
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

      {/* AI Copilot dialog */}
      {showCopilot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" role="dialog" aria-modal="true" aria-labelledby="copilot-form-title" onClick={() => setShowCopilot(false)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4 p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-4">
              <Sparkles size={16} className="text-primary" aria-hidden="true" />
              <h2 id="copilot-form-title" className="text-sm font-semibold">AI Copilot</h2>
            </div>
            <textarea
              value={copilotPrompt}
              onChange={e => setCopilotPrompt(e.target.value)}
              placeholder="Describe the form you want to build..."
              aria-label="Form description for AI Copilot"
              rows={3}
              className="w-full px-3 py-2 bg-muted/50 border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring outline-none resize-none mb-2"
            />
            {copilotError && <p role="alert" className="text-xs text-destructive mb-2">{copilotError}</p>}
            <div className="flex gap-2 mt-2">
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
