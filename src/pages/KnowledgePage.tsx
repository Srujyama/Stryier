import { useEffect, useState } from 'react';
import { BookOpen, Plus, Search, ChevronRight, ChevronDown, FileText, Edit, Upload, Trash2, Copy, FolderOpen, Folder, File, Home, Loader2, AlertCircle, Download } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { authedFetch as apiFetch } from '../lib/authedFetch';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';

interface KPage {
  id: string; title: string; slug: string; content: string; icon: string;
  parent_id: string | null; is_published: boolean; children?: KPage[];
  sort_order: number; created_at: string; updated_at: string;
}

function buildTree(pages: KPage[]): KPage[] {
  const map = new Map<string, KPage>();
  const roots: KPage[] = [];
  pages.forEach(p => map.set(p.id, { ...p, children: [] }));
  pages.forEach(p => {
    const node = map.get(p.id)!;
    if (p.parent_id && map.has(p.parent_id)) {
      map.get(p.parent_id)!.children!.push(node);
    } else {
      roots.push(node);
    }
  });
  return roots;
}

function getAncestors(pages: KPage[], pageId: string): KPage[] {
  const result: KPage[] = [];
  let current = pages.find(p => p.id === pageId);
  while (current?.parent_id) {
    const parent = pages.find(p => p.id === current!.parent_id);
    if (parent) {
      result.unshift(parent);
      current = parent;
    } else break;
  }
  return result;
}

function PageTreeItem({ page, selectedId, onSelect, depth = 0 }: { page: KPage; selectedId: string | null; onSelect: (p: KPage) => void; depth?: number }) {
  const [open, setOpen] = useState(depth < 2);
  const hasChildren = (page.children?.length || 0) > 0;
  const isSelected = selectedId === page.id;

  return (
    <div>
      <button
        onClick={() => { onSelect(page); if (hasChildren) setOpen(!open); }}
        aria-expanded={hasChildren ? open : undefined}
        aria-label={`${page.title}${hasChildren ? `, ${open ? 'collapse' : 'expand'} folder` : ''}${!page.is_published ? ' (draft)' : ''}`}
        className={`flex items-center gap-2 w-full text-left px-2.5 py-2 rounded-lg text-sm transition-all duration-150
          ${isSelected
            ? 'bg-primary/10 text-primary font-medium'
            : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
          }`}
        style={{ paddingLeft: `${depth * 16 + 10}px` }}
      >
        {hasChildren ? (
          open ? <ChevronDown size={12} className="shrink-0 opacity-50" aria-hidden="true" /> : <ChevronRight size={12} className="shrink-0 opacity-50" aria-hidden="true" />
        ) : (
          <span className="w-3 shrink-0" />
        )}
        {hasChildren ? (
          open ? <FolderOpen size={14} className="shrink-0 text-amber-500/70" aria-hidden="true" /> : <Folder size={14} className="shrink-0 text-amber-500/70" aria-hidden="true" />
        ) : (
          <File size={14} className="shrink-0 opacity-50" aria-hidden="true" />
        )}
        <span className="truncate">{page.title}</span>
        {!page.is_published && (
          <span className="text-[9px] px-1 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 ml-auto shrink-0">Draft</span>
        )}
      </button>
      {open && page.children?.map(c => (
        <PageTreeItem key={c.id} page={c} selectedId={selectedId} onSelect={onSelect} depth={depth + 1} />
      ))}
    </div>
  );
}

function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function renderMarkdown(md: string): string {
  // Escape HTML first to prevent XSS, then apply markdown formatting
  return escapeHtml(md)
    .replace(/^### (.+)$/gm, '<h3 class="text-lg font-semibold mt-6 mb-2 text-foreground">$1</h3>')
    .replace(/^## (.+)$/gm, '<h2 class="text-xl font-semibold mt-8 mb-3 text-foreground">$1</h2>')
    .replace(/^# (.+)$/gm, '<h1 class="text-2xl font-bold mt-8 mb-4 text-foreground">$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, '<strong class="font-semibold text-foreground">$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/```([\s\S]*?)```/g, '<pre class="bg-muted/50 border rounded-lg p-4 text-sm font-mono overflow-x-auto my-4"><code>$1</code></pre>')
    .replace(/`(.+?)`/g, '<code class="bg-muted/50 border px-1.5 py-0.5 rounded text-sm font-mono text-foreground">$1</code>')
    .replace(/^- (.+)$/gm, '<li class="ml-4 list-disc text-sm leading-relaxed text-muted-foreground">$1</li>')
    .replace(/\n\n/g, '<br/><br/>')
    .replace(/\n/g, '<br/>');
}

function SkeletonLoader() {
  return (
    <div className="p-4 sm:p-6 max-w-[1400px] mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-muted rounded-xl animate-pulse" />
          <div className="space-y-2">
            <div className="h-6 w-40 bg-muted rounded-lg animate-pulse" />
            <div className="h-4 w-64 bg-muted rounded animate-pulse" />
          </div>
        </div>
      </div>
      <div className="flex gap-6 min-h-[600px]">
        <div className="w-64 space-y-2">
          {[1, 2, 3, 4, 5].map(i => <div key={i} className="h-8 bg-muted rounded-lg animate-pulse" />)}
        </div>
        <div className="flex-1 bg-muted rounded-xl animate-pulse" />
      </div>
    </div>
  );
}

export default function KnowledgePage() {
  const [pages, setPages] = useState<KPage[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedPage, setSelectedPage] = useState<KPage | null>(null);
  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showNewPage, setShowNewPage] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  useEffect(() => {
    if (!confirmDeleteId) return;
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') setConfirmDeleteId(null); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [confirmDeleteId]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<KPage[] | { items: KPage[]; pages: KPage[] }>('/api/knowledge/pages')
      .then(data => setPages(Array.isArray(data) ? data : (data as { items?: KPage[]; pages?: KPage[] }).items ?? (data as { pages?: KPage[] }).pages ?? []))
      .catch((e: Error) => {
        setError(e.message || 'Failed to load knowledge base');
        if (import.meta.env.DEV) console.error('[KnowledgePage] Fetch error:', e);
      })
      .finally(() => setLoading(false));
  }, []);

  const tree = buildTree(pages);

  const searchResults = searchQuery.trim()
    ? pages.filter(p => (p.title || '').toLowerCase().includes(searchQuery.toLowerCase()) || (p.content || '').toLowerCase().includes(searchQuery.toLowerCase()))
    : [];

  const handleExportPages = () => {
    if (pages.length === 0) return;
    const headers = ['Title', 'Slug', 'Published', 'Parent', 'Content Length', 'Created', 'Updated'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const parentName = (pid: string | null) => {
      if (!pid) return '';
      const p = pages.find(pg => pg.id === pid);
      return p ? p.title : '';
    };
    const rows = pages.map(p => [
      esc(p.title),
      esc(p.slug),
      esc(p.is_published ? 'Yes' : 'No'),
      esc(parentName(p.parent_id)),
      (p.content || '').length,
      esc(p.created_at ? new Date(p.created_at).toLocaleString() : ''),
      esc(p.updated_at ? new Date(p.updated_at).toLocaleString() : ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `knowledge-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleCreatePage = async () => {
    if (!newTitle.trim()) return;
    setSaveError(null);
    try {
      const p = await apiFetch<KPage>('/api/knowledge/pages', {
        method: 'POST',
        body: JSON.stringify({ title: newTitle, parent_id: selectedPage?.id || null }),
      });
      setPages(prev => [...prev, p]);
      setNewTitle('');
      setShowNewPage(false);
      setSelectedPage(p);
    } catch (e) {
      setSaveError((e as Error).message || 'Failed to create page');
      if (import.meta.env.DEV) console.error('[KnowledgePage] Create error:', e);
    }
  };

  const handleSave = async () => {
    if (!selectedPage) return;
    setSaveError(null);
    try {
      const updated = await apiFetch<KPage>(`/api/knowledge/pages/${selectedPage.id}`, {
        method: 'PUT',
        body: JSON.stringify({ title: editTitle, content: editContent }),
      });
      setPages(prev => prev.map(p => p.id === updated.id ? updated : p));
      setSelectedPage(updated);
      setEditing(false);
    } catch (e) {
      setSaveError((e as Error).message || 'Failed to save page');
      if (import.meta.env.DEV) console.error('[KnowledgePage] Save error:', e);
    }
  };

  const handleDuplicate = async (page: KPage) => {
    if (!guardDemo('duplicate knowledge pages')) return;
    setDuplicatingId(page.id);
    try {
      const created = await apiFetch<KPage>(`/api/knowledge/pages/${page.id}/duplicate`, {
        method: 'POST',
      });
      setPages(prev => [...prev, created]);
    } catch (e) {
      setSaveError(`Failed to duplicate: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setDuplicatingId(null);
    }
  };

  const handleDeletePage = async (pageId: string) => {
    setDeletingId(pageId);
    setConfirmDeleteId(null);
    try {
      await apiFetch(`/api/knowledge/pages/${pageId}`, { method: 'DELETE' });
      setPages(prev => prev.filter(p => p.id !== pageId));
      if (selectedPage?.id === pageId) setSelectedPage(null);
    } catch (e) {
      setSaveError((e as Error).message || 'Failed to delete page');
      if (import.meta.env.DEV) console.error('[KnowledgePage] Delete error:', e);
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) return <SkeletonLoader />;

  if (error) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center max-w-sm">
          <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
            <BookOpen size={20} className="text-destructive" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-semibold mb-2">Failed to load knowledge base</h3>
          <p role="alert" className="text-sm text-muted-foreground mb-6">{error}</p>
          <Button onClick={() => window.location.reload()} variant="outline" size="sm">Try again</Button>
        </div>
      </div>
    );
  }

  const breadcrumbs = selectedPage ? getAncestors(pages, selectedPage.id) : [];

  return (
    <div className="p-4 sm:p-6 max-w-[1400px] mx-auto space-y-5">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <BookOpen size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Knowledge Base</h1>
            <p className="text-sm text-muted-foreground">Documentation, guides, and internal wiki</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {pages.length > 0 && (
            <Button size="sm" variant="outline" onClick={handleExportPages} className="rounded-lg gap-1.5">
              <Download size={14} aria-hidden="true" /> Export ({pages.length})
            </Button>
          )}
          <Button size="sm" onClick={() => setShowNewPage(true)} className="rounded-lg">
            <Plus size={14} className="mr-1.5" aria-hidden="true" /> New Page
          </Button>
        </div>
      </div>

      {showNewPage && (
        <Card className="p-4 flex gap-3 items-end border-dashed border-2 rounded-xl">
          <div className="flex-1">
            <label htmlFor="new-page-title" className="text-xs text-muted-foreground mb-1 block font-medium">Page Title</label>
            <Input id="new-page-title" value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="My new page..." className="h-9 rounded-lg" />
          </div>
          <Button size="sm" onClick={handleCreatePage} className="rounded-lg">Create</Button>
          <Button size="sm" variant="ghost" onClick={() => setShowNewPage(false)} className="rounded-lg">Cancel</Button>
        </Card>
      )}

      {/* Save/action error banner */}
      {saveError && (
        <div role="alert" className="flex items-center gap-2 px-4 py-3 rounded-lg border border-destructive/20 bg-destructive/5 text-sm text-destructive">
          <AlertCircle size={14} aria-hidden="true" />
          {saveError}
          <button onClick={() => setSaveError(null)} aria-label="Dismiss error" className="ml-auto text-destructive/60 hover:text-destructive">&times;</button>
        </div>
      )}

      {/* Delete confirmation dialog */}
      {confirmDeleteId && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setConfirmDeleteId(null)}>
          <div role="alertdialog" aria-modal="true" aria-labelledby="delete-knowledge-title" className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="delete-knowledge-title" className="text-lg font-semibold">Delete page</h2>
                  <p className="text-xs text-muted-foreground">
                    {pages.find(p => p.id === confirmDeleteId)?.title || 'This page'}
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-5">
                Are you sure? This will also delete all child pages and file attachments.
              </p>
              <div className="flex gap-2">
                <Button variant="destructive" onClick={() => handleDeletePage(confirmDeleteId)} className="flex-1">
                  <Trash2 size={14} aria-hidden="true" /> Delete
                </Button>
                <Button variant="outline" onClick={() => setConfirmDeleteId(null)} className="flex-1">Cancel</Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="flex gap-6 min-h-[600px]">
        {/* Sidebar -- page tree */}
        <div className="w-64 shrink-0 space-y-3">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
            <Input placeholder="Search pages..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} aria-label="Search knowledge base pages" className="pl-9 h-9 text-sm rounded-lg" />
          </div>

          <div className="border rounded-xl p-2 bg-card">
            {searchQuery.trim() ? (
              <div className="space-y-0.5">
                {searchResults.length === 0 && <p className="text-xs text-muted-foreground p-3 text-center">No results found</p>}
                {searchResults.map(p => (
                  <button key={p.id} onClick={() => { setSelectedPage(p); setSearchQuery(''); }}
                    className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-muted/50 text-muted-foreground truncate flex items-center gap-2 transition-colors">
                    <FileText size={14} className="opacity-50 shrink-0" aria-hidden="true" />
                    {p.title}
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-0.5">
                {tree.length === 0 && (
                  <div className="text-center py-8 text-muted-foreground">
                    <FolderOpen size={24} className="mx-auto mb-2 opacity-30" aria-hidden="true" />
                    <p className="text-xs font-medium">No knowledge pages yet</p>
                    <p className="text-xs mt-1.5 px-2 leading-relaxed">Upload documents, paste text, or scrape URLs. Your AI agents and chatbots will use this as context. Example: upload your product docs so your support bot can answer questions.</p>
                  </div>
                )}
                {tree.map(p => (
                  <PageTreeItem key={p.id} page={p} selectedId={selectedPage?.id || null} onSelect={setSelectedPage} />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Main content area */}
        <div className="flex-1 border rounded-xl bg-card overflow-hidden">
          {!selectedPage ? (
            <div className="flex flex-col items-center justify-center h-full text-muted-foreground p-8">
              <div className="w-16 h-16 rounded-2xl bg-muted/50 flex items-center justify-center mb-4">
                <FileText size={32} className="opacity-30" aria-hidden="true" />
              </div>
              <p className="text-sm font-medium">Select a page to view</p>
              <p className="text-xs mt-1">Choose from the sidebar or create a new page</p>
            </div>
          ) : editing ? (
            <div className="p-6 space-y-4">
              <Input value={editTitle} onChange={e => setEditTitle(e.target.value)} aria-label="Page title" className="text-lg font-bold h-11 rounded-lg" />
              <textarea
                value={editContent}
                onChange={e => setEditContent(e.target.value)}
                aria-label="Page content in Markdown"
                className="w-full h-[400px] bg-muted/20 border rounded-xl p-4 text-sm font-mono resize-none focus:outline-none focus:ring-2 focus:ring-primary/30 transition-all"
                placeholder="Write in Markdown..."
              />
              <div className="flex gap-2">
                <Button size="sm" onClick={handleSave} className="rounded-lg">Save Changes</Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)} className="rounded-lg">Cancel</Button>
              </div>
            </div>
          ) : (
            <div>
              {/* Breadcrumb Navigation */}
              {(breadcrumbs.length > 0 || selectedPage) && (
                <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 px-6 py-3 border-b bg-muted/20 text-xs">
                  <button onClick={() => setSelectedPage(null)} aria-label="Navigate to Wiki home" className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1">
                    <Home size={12} aria-hidden="true" /> Wiki
                  </button>
                  {breadcrumbs.map(b => (
                    <span key={b.id} className="flex items-center gap-1.5">
                      <ChevronRight size={10} className="text-muted-foreground/50" aria-hidden="true" />
                      <button onClick={() => setSelectedPage(b)} aria-label={`Navigate to ${b.title}`} className="text-muted-foreground hover:text-foreground transition-colors">
                        {b.title}
                      </button>
                    </span>
                  ))}
                  <ChevronRight size={10} className="text-muted-foreground/50" aria-hidden="true" />
                  <span className="text-foreground font-medium" aria-current="page">{selectedPage.title}</span>
                </nav>
              )}

              <div className="p-6">
                <div className="flex items-center justify-between mb-6">
                  <div>
                    <h2 className="text-2xl font-bold text-foreground">{selectedPage.icon} {selectedPage.title}</h2>
                    {!selectedPage.is_published && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-600 dark:text-amber-400 mt-1 inline-block">Draft</span>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="outline" className="rounded-lg" onClick={() => {
                      setEditing(true);
                      setEditTitle(selectedPage.title);
                      setEditContent(selectedPage.content);
                    }}><Edit size={14} className="mr-1.5" aria-hidden="true" /> Edit</Button>
                    <Button size="sm" variant="outline" className="rounded-lg" onClick={() => { setShowNewPage(true); }}>
                      <Plus size={14} className="mr-1.5" aria-hidden="true" /> Add Child
                    </Button>
                    <Button size="sm" variant="outline" className="rounded-lg text-muted-foreground hover:text-muted-foreground/80" onClick={() => handleDuplicate(selectedPage)} disabled={duplicatingId === selectedPage.id} aria-label={`Duplicate page ${selectedPage.title}`}>
                      {duplicatingId === selectedPage.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                    </Button>
                    <Button size="sm" variant="outline" className="rounded-lg text-muted-foreground hover:text-destructive" onClick={() => setConfirmDeleteId(selectedPage.id)} disabled={deletingId === selectedPage.id} aria-label={`Delete page ${selectedPage.title}`}>
                      {deletingId === selectedPage.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Trash2 size={14} aria-hidden="true" />}
                    </Button>
                  </div>
                </div>
                {selectedPage.content ? (
                  <div className="prose prose-sm prose-invert max-w-none leading-relaxed" dangerouslySetInnerHTML={{ __html: renderMarkdown(selectedPage.content) }} />
                ) : (
                  <div className="text-center py-12 text-muted-foreground">
                    <FileText size={24} className="mx-auto mb-2 opacity-30" aria-hidden="true" />
                    <p className="text-sm">This page is empty</p>
                    <p className="text-xs mt-1">Click Edit to add content</p>
                  </div>
                )}
                <div className="mt-8 pt-4 border-t flex items-center justify-between">
                  <p className="text-xs text-muted-foreground">
                    Last updated: {selectedPage.updated_at ? new Date(selectedPage.updated_at).toLocaleString() : 'Never'}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Created: {selectedPage.created_at ? new Date(selectedPage.created_at).toLocaleString() : 'Unknown'}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
