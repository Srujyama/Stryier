import { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { GitBranch, Plus, Play, Shield, Trash2, Loader2, Search, Copy, Sparkles, Clock, ChevronLeft, ChevronRight, ArrowUpDown, X, Download } from 'lucide-react';
import AICopilot from '../components/workflow/AICopilot';
import { guardDemo } from '../lib/demoGuard';
import AiKeyGate from '../components/common/AiKeyGate';
import { useApi } from '../api/useApi';
import type { WorkflowOut } from '../api/client';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Card } from '../components/ui/card';
import { cn } from '../lib/utils';

function formatRelativeTime(iso: string | null | undefined) {
  if (!iso) return 'Just now';
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  if (diff < 172800000) return 'Yesterday';
  return `${Math.floor(diff / 86400000)}d ago`;
}

export default function WorkflowsPage() {
  const [items, setItems] = useState<WorkflowOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCopilot, setShowCopilot] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'draft'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'name' | 'updated'>('newest');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const PAGE_SIZE = 12;
  const navigate = useNavigate();
  const api = useApi();

  const fetchAll = () => {
    setLoading(true);
    setError(null);
    api.workflows.list()
      .then((data: unknown) => {
        const d = data as { items?: unknown[] } | unknown[];
        setItems((Array.isArray(d) ? d : d?.items ?? []) as typeof items);
      })
      .catch((e: Error) => {
        setError(e.message || 'Failed to load workflows');
        if (import.meta.env.DEV) console.error('[Workflows] Load error:', e);
      })
      .finally(() => setLoading(false));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchAll(); }, []);

  // Keyboard: Escape closes modals
  const handleKeyDown = useCallback((e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (confirmDeleteId) setConfirmDeleteId(null);
      else if (showCreate) { setShowCreate(false); setNewName(''); setNewDesc(''); }
      else if (showCopilot) setShowCopilot(false);
    }
  }, [confirmDeleteId, showCreate, showCopilot]);

  useEffect(() => {
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [handleKeyDown]);

  // Reset page on filter/sort/search change
  useEffect(() => { setPage(1); }, [searchQuery, statusFilter, sortBy]);

  const statusCounts = {
    all: items.length,
    active: items.filter(w => w.is_active).length,
    draft: items.filter(w => !w.is_active).length,
  };

  // Filter + sort + paginate
  const allFiltered = items.filter(w => {
    if (statusFilter === 'active' && !w.is_active) return false;
    if (statusFilter === 'draft' && w.is_active) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return w.name.toLowerCase().includes(q) || (w.description || '').toLowerCase().includes(q);
    }
    return true;
  }).sort((a, b) => {
    switch (sortBy) {
      case 'name': return a.name.localeCompare(b.name);
      case 'updated': return (b.updated_at || '').localeCompare(a.updated_at || '');
      default: return (b.created_at || '').localeCompare(a.created_at || '');
    }
  });

  const totalPages = Math.max(1, Math.ceil(allFiltered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const filteredItems = allFiltered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const handleDuplicate = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!guardDemo('create workflows')) return;
    setDuplicatingId(id);
    try {
      const wf = items.find(w => w.id === id);
      if (wf) {
        await api.workflows.create({
          name: `${wf.name} (copy)`,
          description: wf.description,
          canvas_data: wf.canvas_data,
        });
        fetchAll();
      }
    } catch (e) {
      setActionError(`Failed to duplicate workflow: ${(e as Error).message || 'Unknown error'}`);
    } finally { setDuplicatingId(null); }
  };

  const handleCreate = async () => {
    if (!guardDemo('create workflows')) return;
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const wf = await api.workflows.create({ name: newName, description: newDesc, canvas_data: { nodes: [], edges: [] } });
      setShowCreate(false); setNewName(''); setNewDesc('');
      navigate(`/workflows/${wf.id}`);
    } catch (e) {
      setActionError(`Failed to create workflow: ${(e as Error).message || 'Unknown error'}`);
    } finally { setCreating(false); }
  };

  const handleRun = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!guardDemo('run workflows')) return;
    setRunningId(id);
    try { await api.workflows.run(id); fetchAll(); } catch (e) { setActionError(`Failed to run workflow: ${(e as Error).message || 'Unknown error'}`); } finally { setRunningId(null); }
  };

  const handleDeleteClick = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteId(id);
  };

  const handleCopilotGenerate = async (canvas: { nodes: unknown[]; edges: unknown[] }, name: string, description: string) => {
    if (!guardDemo('create workflows')) return;
    try {
      const wf = await api.workflows.create({
        name,
        description,
        canvas_data: canvas as WorkflowOut['canvas_data'],
      });
      setShowCopilot(false);
      navigate(`/workflows/${wf.id}`);
    } catch (e) {
      if (import.meta.env.DEV) console.error('Failed to create from copilot:', e);
      setActionError((e as Error).message || 'Failed to create workflow from AI Copilot.');
    }
  };

  const handleExportWorkflows = () => {
    if (allFiltered.length === 0) return;
    const headers = ['Name', 'Description', 'Status', 'Nodes', 'Budget/Run', 'Created', 'Updated'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = allFiltered.map(wf => [
      esc(wf.name),
      esc(wf.description),
      wf.is_active ? 'Active' : 'Draft',
      wf.canvas_data?.nodes?.length ?? 0,
      `$${(wf.budget_limit_per_run ?? 0).toFixed(2)}`,
      esc(wf.created_at ? new Date(wf.created_at).toLocaleString() : ''),
      esc(wf.updated_at ? new Date(wf.updated_at).toLocaleString() : ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workflows-export-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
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
    if (!guardDemo('delete workflows')) return;
    if (selectedIds.size === 0) return;
    setBulkDeleting(true);
    try {
      await Promise.all([...selectedIds].map(id => api.workflows.delete(id)));
      setSelectedIds(new Set());
      fetchAll();
    } catch (e) {
      setActionError(`Bulk delete failed: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!guardDemo('delete workflows')) return;
    if (!confirmDeleteId) return;
    setDeletingId(confirmDeleteId);
    setConfirmDeleteId(null);
    try { await api.workflows.delete(confirmDeleteId); fetchAll(); } catch (e) { setActionError(`Failed to delete workflow: ${(e as Error).message || 'Unknown error'}`); } finally { setDeletingId(null); }
  };

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      <AiKeyGate>{null}</AiKeyGate>
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
            <GitBranch size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Workflows</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">Build, deploy, and manage your AI workflows</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {allFiltered.length > 0 && (
            <Button variant="outline" size="sm" onClick={handleExportWorkflows} className="gap-1.5">
              <Download size={14} aria-hidden="true" /> <span className="hidden sm:inline">Export</span> ({allFiltered.length})
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => { if (!guardDemo('use AI Copilot')) return; setShowCopilot(true); }} className="gap-1.5">
            <Sparkles size={14} className="text-violet-400" aria-hidden="true" /> Copilot
          </Button>
          <Button size="sm" onClick={() => setShowCreate(true)}><Plus size={14} aria-hidden="true" /> New Workflow</Button>
        </div>
      </div>

      {/* Search + Sort */}
      <div className="flex gap-2 mb-4">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search workflows by name or description..."
            aria-label="Search workflows"
            className="pl-9"
          />
        </div>
        <div className="relative">
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort workflows"
            className="h-9 pl-8 pr-3 rounded-lg border bg-background text-sm text-foreground appearance-none cursor-pointer hover:border-muted-foreground/50 transition-colors"
          >
            <option value="newest">Newest</option>
            <option value="updated">Last Updated</option>
            <option value="name">Name A–Z</option>
          </select>
          <ArrowUpDown size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
        </div>
      </div>

      {/* Status filter tabs */}
      {items.length > 0 && (
        <div className="flex gap-1 mb-8 overflow-x-auto" role="radiogroup" aria-label="Filter workflows by status">
          {([
            { key: 'all' as const, label: 'All', count: statusCounts.all },
            { key: 'active' as const, label: 'Active', count: statusCounts.active },
            { key: 'draft' as const, label: 'Draft', count: statusCounts.draft },
          ]).map(tab => (
            <button
              key={tab.label}
              role="radio"
              aria-checked={statusFilter === tab.key}
              onClick={() => setStatusFilter(tab.key)}
              className={cn(
                'px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap flex items-center gap-1.5',
                statusFilter === tab.key
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {tab.label}
              <span className={cn(
                'text-[10px] min-w-[18px] h-[18px] rounded-full flex items-center justify-center',
                statusFilter === tab.key ? 'bg-primary-foreground/20' : 'bg-muted-foreground/10',
              )}>{tab.count}</span>
            </button>
          ))}
        </div>
      )}

      {/* Create dialog */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" role="dialog" aria-modal="true" aria-labelledby="create-workflow-title" onClick={() => { setShowCreate(false); setNewName(''); setNewDesc(''); }}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <h2 id="create-workflow-title" className="text-lg font-semibold mb-4">New workflow</h2>
              <div className="space-y-3">
                <Input value={newName} onChange={e => setNewName(e.target.value)} placeholder="e.g. Lead Qualification Pipeline" autoFocus aria-label="Workflow name" />
                <Textarea value={newDesc} onChange={e => setNewDesc(e.target.value)} placeholder="Briefly describe what this workflow does (optional)" aria-label="Workflow description" rows={2} />
              </div>
              <div className="flex gap-2 mt-5">
                <Button onClick={handleCreate} disabled={creating || !newName.trim()} className="flex-1">
                  {creating ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Creating...</> : 'Create'}
                </Button>
                <Button variant="outline" onClick={() => setShowCreate(false)} disabled={creating} className="flex-1">Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation dialog */}
      {confirmDeleteId && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" role="alertdialog" aria-modal="true" aria-labelledby="delete-workflow-title" onClick={() => setConfirmDeleteId(null)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="delete-workflow-title" className="text-lg font-semibold">Delete workflow</h2>
                  <p className="text-xs text-muted-foreground">
                    {items.find(w => w.id === confirmDeleteId)?.name || 'This workflow'}
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-5">
                Are you sure you want to delete this workflow? This will also delete all run history and cannot be undone.
              </p>
              <div className="flex gap-2">
                <Button variant="destructive" onClick={handleDeleteConfirm} className="flex-1">
                  <Trash2 size={14} aria-hidden="true" /> Delete
                </Button>
                <Button variant="outline" onClick={() => setConfirmDeleteId(null)} className="flex-1">Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Action error banner */}
      {actionError && (
        <div role="alert" className="flex items-center justify-between px-4 py-3 rounded-lg bg-destructive/10 border border-destructive/20 text-sm text-destructive">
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
            <GitBranch size={24} className="text-destructive" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-semibold mb-2">Failed to load workflows</h3>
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
          <GitBranch size={48} className="text-muted-foreground/20 mx-auto mb-4" aria-hidden="true" />
          <h3 className="text-lg font-semibold mb-2">No workflows yet</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
            Create your first AI workflow to automate tasks across your apps
          </p>
          <Button onClick={() => setShowCreate(true)}><Plus size={14} aria-hidden="true" /> Create Workflow</Button>
        </div>
      ) : (
        /* Bulk action bar + Card grid */
        <>
        {selectedIds.size > 0 && (
          <div className="flex items-center gap-3 mb-4 px-4 py-2.5 rounded-lg bg-primary/5 border border-primary/20 animate-fade-in">
            <span className="text-sm font-medium">{selectedIds.size} selected</span>
            <Button size="sm" variant="destructive" onClick={handleBulkDelete} disabled={bulkDeleting} className="gap-1.5 h-7 text-xs">
              {bulkDeleting ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Trash2 size={12} aria-hidden="true" />}
              Delete Selected
            </Button>
            <button onClick={() => setSelectedIds(new Set())} className="text-xs text-muted-foreground hover:text-foreground ml-auto transition-colors">Clear selection</button>
          </div>
        )}
        {allFiltered.length > 1 && selectedIds.size === 0 && (
          <div className="flex items-center mb-3">
            <button onClick={() => setSelectedIds(new Set(allFiltered.map(w => w.id)))} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
              Select all ({allFiltered.length})
            </button>
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.length === 0 && allFiltered.length === 0 && (
            <div className="col-span-full text-center py-12 text-muted-foreground">
              <Search size={32} className="mx-auto mb-3 opacity-30" aria-hidden="true" />
              <p className="text-sm font-medium">No workflows match your filters</p>
              <p className="text-xs mt-1">Try adjusting your search or status filter</p>
            </div>
          )}
          {filteredItems.map((wf, i) => {
            const nodes = wf.canvas_data?.nodes || [];
            const nodeCount = nodes.length;
            const aiCount = nodes.filter((n: { data?: { type?: string } }) => n.data && ['ai_action', 'ai_decision', 'ai_transform'].includes(n.data.type ?? '')).length;
            const hitlCount = nodes.filter((n: { data?: { requiresApproval?: boolean } }) => n.data?.requiresApproval).length;
            return (
              <Card
                key={wf.id}
                onClick={() => navigate(`/workflows/${wf.id}`)}
                className={`group cursor-pointer rounded-xl border p-5 space-y-3 hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 animate-fade-in ${wf.is_active ? 'border-l-2 border-l-emerald-500' : ''}`}
                style={{ animationDelay: `${i * 40}ms` }}
              >
                {/* Card header */}
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <input type="checkbox" checked={selectedIds.has(wf.id)} onChange={() => {}} onClick={e => toggleSelect(wf.id, e)} aria-label={`Select workflow ${wf.name}`} className="w-4 h-4 rounded border-border accent-primary shrink-0 cursor-pointer" />
                    <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                      <GitBranch size={16} className="text-primary" aria-hidden="true" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-sm font-semibold truncate">{wf.name}</h3>
                    </div>
                  </div>
                  <Badge variant={wf.is_active ? 'success' : 'secondary'} className="text-[10px] shrink-0 flex items-center gap-1">
                    <span className={`w-1.5 h-1.5 rounded-full ${wf.is_active ? 'bg-emerald-400' : 'bg-muted-foreground/50'}`} />
                    {wf.is_active ? 'Active' : 'Draft'}
                  </Badge>
                </div>

                {/* Card body */}
                <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                  {wf.description || 'No description'}
                </p>

                {/* Card footer */}
                <div className="border-t border-border pt-3 flex items-center justify-between">
                  <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                    <span>{nodeCount} nodes</span>
                    {aiCount > 0 && <span>{aiCount} AI</span>}
                    {hitlCount > 0 && <span className="flex items-center gap-0.5"><Shield size={10} aria-hidden="true" /> {hitlCount}</span>}
                    <span className="font-mono">${(wf.budget_limit_per_run ?? 0).toFixed(2)}</span>
                    <span className="flex items-center gap-0.5"><Clock size={10} aria-hidden="true" /> {formatRelativeTime(wf.updated_at)}</span>
                  </div>
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                    <Button variant="ghost" size="sm" className="h-7 w-7 p-0" onClick={(e) => handleRun(wf.id, e)} disabled={runningId === wf.id} aria-label={`Run workflow ${wf.name}`}>
                      {runningId === wf.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Play size={12} aria-hidden="true" />}
                    </Button>
                    <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground" onClick={(e) => handleDuplicate(wf.id, e)} disabled={duplicatingId === wf.id} title="Duplicate" aria-label={`Duplicate workflow ${wf.name}`}>
                      {duplicatingId === wf.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                    </Button>
                    <Button variant="ghost" size="sm" className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive" onClick={(e) => handleDeleteClick(wf.id, e)} disabled={deletingId === wf.id} title="Delete" aria-label={`Delete workflow ${wf.name}`}>
                      {deletingId === wf.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Trash2 size={12} aria-hidden="true" />}
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
        </>
      )}

      {/* Pagination */}
      {!loading && allFiltered.length > PAGE_SIZE && (
        <div className="flex items-center justify-between mt-6">
          <p className="text-xs text-muted-foreground">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, allFiltered.length)} of {allFiltered.length}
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

      {/* AI Copilot modal */}
      {showCopilot && (
        <AICopilot
          onGenerate={handleCopilotGenerate}
          onClose={() => setShowCopilot(false)}
        />
      )}
    </div>
  );
}
