import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bot, Plus, Loader2, Search, Trash2, Copy, MessageSquare, Sparkles, Clock, Cpu, ChevronLeft, ChevronRight, ArrowUpDown, Download } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { authedFetch as apiFetch } from '../lib/authedFetch';
import AiKeyGate from '../components/common/AiKeyGate';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { cn } from '../lib/utils';

interface Chatbot {
  id: string;
  name: string;
  instructions: string;
  model: string;
  is_active: boolean;
  conversation_count: number;
  created_at: string;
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

export default function ChatbotsPage() {
  const [items, setItems] = useState<Chatbot[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  useEffect(() => {
    if (!confirmDeleteId) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setConfirmDeleteId(null); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [confirmDeleteId]);
  const [newName, setNewName] = useState('');
  const [newInstructions, setNewInstructions] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<boolean | null>(null);
  const [showCopilot, setShowCopilot] = useState(false);
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'newest' | 'name' | 'most_chats'>('newest');
  const [page, setPage] = useState(1);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const PAGE_SIZE = 12;
  const navigate = useNavigate();

  const handleCopilotGenerate = async () => {
    if (!copilotPrompt.trim()) return;
    setCopilotLoading(true);
    setCopilotError(null);
    try {
      const config = await apiFetch<Record<string, unknown>>('/api/chatbots/generate', {
        method: 'POST',
        body: JSON.stringify({ description: copilotPrompt }),
      });
      const chatbot = await apiFetch<Chatbot>('/api/chatbots', {
        method: 'POST',
        body: JSON.stringify(config),
      });
      setShowCopilot(false);
      setCopilotPrompt('');
      navigate(`/chatbots/${chatbot.id}`);
    } catch (e) {
      setCopilotError((e as Error).message || 'Failed to generate chatbot');
      if (import.meta.env.DEV) console.error('[Copilot] generate failed:', e);
    } finally {
      setCopilotLoading(false);
    }
  };

  const fetchAll = () => {
    setLoading(true);
    setError(null);
    apiFetch<Chatbot[] | { items: Chatbot[] }>('/api/chatbots')
      .then(data => {
        const list = Array.isArray(data) ? data : data.items ?? [];
        if (list.length > 0) { setItems(list); return; }
        // Fall back to Firestore demo data for guest/new users
        import('../api/firestoreApi').then(({ getAllDocs }) => getAllDocs<Chatbot>('chatbots')).then(docs => { if (docs.length > 0) setItems(docs); }).catch(() => {});
      })
      .catch((e: Error) => {
        setError(e.message || 'Failed to load chatbots');
        setItems([]);
        // Try Firestore fallback
        import('../api/firestoreApi').then(({ getAllDocs }) => getAllDocs<Chatbot>('chatbots')).then(docs => { if (docs.length > 0) { setItems(docs); setError(null); } }).catch(() => {});
        if (import.meta.env.DEV) console.error('[Chatbots] fetch failed:', e);
      })
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchAll(); }, []);

  // Reset page on filter/sort change
  useEffect(() => { setPage(1); }, [searchQuery, activeFilter, sortBy]);

  const allFiltered = items.filter(c => {
    if (activeFilter !== null && c.is_active !== activeFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (c.name || '').toLowerCase().includes(q) || (c.instructions || '').toLowerCase().includes(q);
    }
    return true;
  }).sort((a, b) => {
    switch (sortBy) {
      case 'name': return a.name.localeCompare(b.name);
      case 'most_chats': return (b.conversation_count ?? 0) - (a.conversation_count ?? 0);
      default: return (b.created_at || '').localeCompare(a.created_at || '');
    }
  });

  const totalPages = Math.max(1, Math.ceil(allFiltered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const filteredItems = allFiltered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const activeCounts = {
    all: items.length,
    active: items.filter(c => c.is_active).length,
    inactive: items.filter(c => !c.is_active).length,
  };

  const handleExportChatbots = () => {
    if (allFiltered.length === 0) return;
    const headers = ['Name', 'Model', 'Status', 'Conversations', 'Instructions', 'Created'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = allFiltered.map(c => [
      esc(c.name),
      esc(c.model),
      esc(c.is_active ? 'Active' : 'Inactive'),
      c.conversation_count ?? 0,
      esc((c.instructions || '').slice(0, 200)),
      esc(c.created_at ? new Date(c.created_at).toLocaleString() : ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `chatbots-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCreate = async () => {
    if (!guardDemo('create chatbots')) return;
    if (!newName.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const chatbot = await apiFetch<Chatbot>('/api/chatbots', {
        method: 'POST',
        body: JSON.stringify({ name: newName, instructions: newInstructions }),
      });
      setShowCreate(false);
      setNewName('');
      setNewInstructions('');
      navigate(`/chatbots/${chatbot.id}`);
    } catch (e) {
      setCreateError((e as Error).message || 'Failed to create chatbot');
      if (import.meta.env.DEV) console.error('[ChatbotsPage] Create error:', e);
    } finally {
      setCreating(false);
    }
  };

  const handleDuplicate = async (chatbot: Chatbot, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!guardDemo('duplicate chatbots')) return;
    setDuplicatingId(chatbot.id);
    try {
      await apiFetch<Chatbot>(`/api/chatbots/${chatbot.id}/duplicate`, { method: 'POST' });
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
    if (!guardDemo('delete chatbots')) return;
    if (!confirmDeleteId) return;
    setDeletingId(confirmDeleteId);
    setConfirmDeleteId(null);
    try {
      await apiFetch(`/api/chatbots/${confirmDeleteId}`, { method: 'DELETE' });
      fetchAll();
    } catch (e) {
      setError(`Failed to delete chatbot: ${(e as Error).message || 'Unknown error'}`);
      if (import.meta.env.DEV) console.error('[ChatbotsPage] Delete error:', e);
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
    if (!guardDemo('delete chatbots')) return;
    if (selectedIds.size === 0) return;
    setBulkDeleting(true);
    try {
      await Promise.all([...selectedIds].map(id =>
        apiFetch(`/api/chatbots/${id}`, { method: 'DELETE' })
      ));
      setSelectedIds(new Set());
      fetchAll();
    } catch (e) {
      setError(`Bulk delete failed: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setBulkDeleting(false);
    }
  };

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      <AiKeyGate>{null}</AiKeyGate>
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
            <MessageSquare size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Chatbots</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">Build, deploy, and manage AI chatbots for your users</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {allFiltered.length > 0 && (
            <Button variant="outline" size="sm" onClick={handleExportChatbots} className="gap-1.5">
              <Download size={14} aria-hidden="true" /> ({allFiltered.length})
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => { if (!guardDemo('use AI Copilot')) return; setShowCopilot(true); }} className="gap-1.5">
            <Sparkles size={14} className="text-primary" aria-hidden="true" /> Copilot
          </Button>
          <Button size="sm" onClick={() => setShowCreate(true)} className="gap-1.5">
            <Plus size={14} aria-hidden="true" /> New Chatbot
          </Button>
        </div>
      </div>

      {/* Search + Sort */}
      <div className="flex gap-2 mb-4">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search chatbots by name or instructions..."
            aria-label="Search chatbots"
            className="pl-9"
          />
        </div>
        <div className="relative">
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort chatbots"
            className="h-9 pl-8 pr-3 rounded-lg border bg-background text-sm text-foreground appearance-none cursor-pointer hover:border-muted-foreground/50 transition-colors"
          >
            <option value="newest">Newest</option>
            <option value="name">Name A–Z</option>
            <option value="most_chats">Most Chats</option>
          </select>
          <ArrowUpDown size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
        </div>
      </div>

      {/* Status filter tabs */}
      {items.length > 0 && (
        <div className="flex gap-1 mb-8 overflow-x-auto" role="radiogroup" aria-label="Filter chatbots by status">
          {([
            { key: null, label: 'All', count: activeCounts.all },
            { key: true, label: 'Active', count: activeCounts.active },
            { key: false, label: 'Inactive', count: activeCounts.inactive },
          ] as const).map(tab => (
            <button
              key={tab.label}
              role="radio"
              aria-checked={activeFilter === tab.key}
              onClick={() => setActiveFilter(tab.key)}
              className={cn(
                'px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap flex items-center gap-1.5',
                activeFilter === tab.key
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-muted/50 text-muted-foreground hover:bg-muted hover:text-foreground',
              )}
            >
              {tab.label}
              <span className={cn(
                'text-[10px] min-w-[18px] h-[18px] rounded-full flex items-center justify-center',
                activeFilter === tab.key ? 'bg-primary-foreground/20' : 'bg-muted-foreground/10',
              )}>{tab.count}</span>
            </button>
          ))}
        </div>
      )}

      {/* Create dialog */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" role="dialog" aria-modal="true" aria-labelledby="create-chatbot-title" onClick={() => { setShowCreate(false); setNewName(''); setNewInstructions(''); }}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <h2 id="create-chatbot-title" className="text-lg font-semibold mb-4">New Chatbot</h2>
              <div className="space-y-3">
                <Input
                  value={newName}
                  onChange={e => { setNewName(e.target.value); setCreateError(null); }}
                  placeholder="e.g. Customer Support Bot, Sales Assistant"
                  aria-label="Chatbot name"
                  autoFocus
                />
                <Textarea
                  value={newInstructions}
                  onChange={e => setNewInstructions(e.target.value)}
                  placeholder="Instructions (system prompt, persona, behavior...)"
                  rows={4}
                />
                {createError && <p role="alert" className="text-xs text-destructive">{createError}</p>}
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
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" role="alertdialog" aria-modal="true" aria-labelledby="delete-chatbot-title" onClick={() => setConfirmDeleteId(null)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="delete-chatbot-title" className="text-lg font-semibold">Delete chatbot</h2>
                  <p className="text-xs text-muted-foreground">
                    {items.find(c => c.id === confirmDeleteId)?.name || 'This chatbot'}
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-5">
                Are you sure you want to delete this chatbot? This will remove all conversations and cannot be undone.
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

      {/* Error state */}
      {error && !loading && (
        <div className="text-center py-20">
          <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
            <MessageSquare size={24} className="text-destructive" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-semibold mb-2">Failed to load chatbots</h3>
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
          <MessageSquare size={48} className="text-muted-foreground/20 mx-auto mb-4" aria-hidden="true" />
          <h3 className="text-lg font-semibold mb-2">No chatbots yet</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-md mx-auto">
            Build AI chatbots trained on your data. Embed them on your website or use via API. Example: a customer support bot that answers questions from your docs.
          </p>
          <Button onClick={() => setShowCreate(true)} className="gap-1.5">
            <Plus size={14} aria-hidden="true" /> Create Chatbot
          </Button>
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
            <button onClick={() => setSelectedIds(new Set(allFiltered.map(c => c.id)))} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
              Select all ({allFiltered.length})
            </button>
          </div>
        )}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filteredItems.length === 0 && allFiltered.length === 0 && (
            <div className="col-span-full text-center py-12 text-muted-foreground">
              <Search size={32} className="mx-auto mb-3 opacity-30" aria-hidden="true" />
              <p className="text-sm font-medium">No chatbots match your filters</p>
              <p className="text-xs mt-1">Try adjusting your search or status filter</p>
            </div>
          )}
          {filteredItems.map((chatbot, i) => (
            <Card
              key={chatbot.id}
              onClick={() => navigate(`/chatbots/${chatbot.id}`)}
              className={`group cursor-pointer rounded-xl border p-5 space-y-3 hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 animate-fade-in ${chatbot.is_active ? 'border-l-2 border-l-emerald-500' : ''}`}
              style={{ animationDelay: `${i * 40}ms` }}
            >
              {/* Card header */}
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={selectedIds.has(chatbot.id)}
                    onChange={() => {/* handled by onClick */}}
                    onClick={e => toggleSelect(chatbot.id, e)}
                    aria-label={`Select chatbot ${chatbot.name}`}
                    className="w-4 h-4 rounded border-border accent-primary shrink-0 cursor-pointer"
                  />
                  <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                    <Bot size={16} className="text-primary" aria-hidden="true" />
                  </div>
                  <h3 className="text-sm font-semibold truncate">{chatbot.name}</h3>
                </div>
                <Badge variant={chatbot.is_active ? 'success' : 'secondary'} className="text-[10px] shrink-0 flex items-center gap-1">
                  <span className={`w-1.5 h-1.5 rounded-full ${chatbot.is_active ? 'bg-emerald-400' : 'bg-muted-foreground/50'}`} />
                  {chatbot.is_active ? 'Active' : 'Inactive'}
                </Badge>
              </div>

              {/* Card body */}
              <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                {chatbot.instructions || 'No instructions set'}
              </p>

              {/* Card footer */}
              <div className="border-t border-border pt-3 flex items-center justify-between">
                <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                  <span className="flex items-center gap-1">
                    <MessageSquare size={10} aria-hidden="true" /> {chatbot.conversation_count ?? 0} chats
                  </span>
                  <span className="flex items-center gap-1">
                    <Cpu size={10} aria-hidden="true" /> {(chatbot.model || 'claude-sonnet-4-20250514').split('-').slice(0, 2).join('-')}
                  </span>
                  <span className="flex items-center gap-1">
                    <Clock size={10} aria-hidden="true" /> {formatRelativeTime(chatbot.created_at)}
                  </span>
                </div>
                <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => handleDuplicate(chatbot, e)}
                    disabled={duplicatingId === chatbot.id}
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-muted-foreground/80"
                    aria-label={`Duplicate chatbot ${chatbot.name}`}
                  >
                    {duplicatingId === chatbot.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={(e) => handleDeleteClick(chatbot.id, e)}
                    disabled={deletingId === chatbot.id}
                    className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                    title="Delete"
                    aria-label={`Delete chatbot ${chatbot.name}`}
                  >
                    {deletingId === chatbot.id ? <Loader2 size={12} className="animate-spin" aria-hidden="true" /> : <Trash2 size={12} aria-hidden="true" />}
                  </Button>
                </div>
              </div>
            </Card>
          ))}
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

      {/* AI Copilot dialog */}
      {showCopilot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" role="dialog" aria-modal="true" aria-labelledby="copilot-chatbot-title" onClick={() => setShowCopilot(false)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4 p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-4">
              <Sparkles size={16} className="text-primary" aria-hidden="true" />
              <h2 id="copilot-chatbot-title" className="text-sm font-semibold">AI Copilot</h2>
            </div>
            <textarea
              value={copilotPrompt}
              onChange={e => setCopilotPrompt(e.target.value)}
              placeholder="Describe the chatbot you want to build..."
              aria-label="Chatbot description for AI Copilot"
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
