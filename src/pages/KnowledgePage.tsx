import { useEffect, useState } from 'react';
import { BookOpen, Plus, Search, ChevronRight, ChevronDown, FileText, Edit, Upload, Trash2, FolderOpen, Folder, File, Home } from 'lucide-react';
import { auth } from '../lib/firebase';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Input } from '../components/ui/input';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../components/ui/tabs';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

interface KPage {
  id: string; title: string; slug: string; content: string; icon: string;
  parent_id: string | null; is_published: boolean; children?: KPage[];
  sort_order: number; created_at: string; updated_at: string;
}

async function apiFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`Error ${res.status}`);
  return res.json();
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
        className={`flex items-center gap-2 w-full text-left px-2.5 py-2 rounded-lg text-sm transition-all duration-150
          ${isSelected
            ? 'bg-primary/10 text-primary font-medium'
            : 'text-muted-foreground hover:bg-muted/50 hover:text-foreground'
          }`}
        style={{ paddingLeft: `${depth * 16 + 10}px` }}
      >
        {hasChildren ? (
          open ? <ChevronDown size={12} className="shrink-0 opacity-50" /> : <ChevronRight size={12} className="shrink-0 opacity-50" />
        ) : (
          <span className="w-3 shrink-0" />
        )}
        {hasChildren ? (
          open ? <FolderOpen size={14} className="shrink-0 text-amber-500/70" /> : <Folder size={14} className="shrink-0 text-amber-500/70" />
        ) : (
          <File size={14} className="shrink-0 opacity-50" />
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

function renderMarkdown(md: string): string {
  return md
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
    <div className="p-6 max-w-[1400px] mx-auto space-y-4">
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

  useEffect(() => {
    apiFetch<KPage[]>('/api/knowledge/pages')
      .then(setPages)
      .catch((e: Error) => {
        setError(e.message || 'Failed to load knowledge base');
        if (import.meta.env.DEV) console.error('[KnowledgePage] Fetch error:', e);
      })
      .finally(() => setLoading(false));
  }, []);

  const tree = buildTree(pages);

  const searchResults = searchQuery.trim()
    ? pages.filter(p => p.title.toLowerCase().includes(searchQuery.toLowerCase()) || p.content.toLowerCase().includes(searchQuery.toLowerCase()))
    : [];

  const handleCreatePage = async () => {
    if (!newTitle.trim()) return;
    try {
      const p = await apiFetch<KPage>('/api/knowledge/pages', {
        method: 'POST',
        body: JSON.stringify({ title: newTitle, parent_id: selectedPage?.id || null }),
      });
      setPages(prev => [...prev, p]);
      setNewTitle('');
      setShowNewPage(false);
      setSelectedPage(p);
    } catch {}
  };

  const handleSave = async () => {
    if (!selectedPage) return;
    try {
      const updated = await apiFetch<KPage>(`/api/knowledge/pages/${selectedPage.id}`, {
        method: 'PUT',
        body: JSON.stringify({ title: editTitle, content: editContent }),
      });
      setPages(prev => prev.map(p => p.id === updated.id ? updated : p));
      setSelectedPage(updated);
      setEditing(false);
    } catch {}
  };

  if (loading) return <SkeletonLoader />;

  if (error) {
    return (
      <div className="flex items-center justify-center h-[60vh]">
        <div className="text-center max-w-sm">
          <div className="w-12 h-12 rounded-full bg-destructive/10 flex items-center justify-center mx-auto mb-4">
            <BookOpen size={20} className="text-destructive" />
          </div>
          <h3 className="text-lg font-semibold mb-2">Failed to load knowledge base</h3>
          <p className="text-sm text-muted-foreground mb-6">{error}</p>
          <Button onClick={() => window.location.reload()} variant="outline" size="sm">Try again</Button>
        </div>
      </div>
    );
  }

  const breadcrumbs = selectedPage ? getAncestors(pages, selectedPage.id) : [];

  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-5">
      {/* Page Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <BookOpen size={20} className="text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Knowledge Base</h1>
            <p className="text-sm text-muted-foreground">Documentation, guides, and internal wiki</p>
          </div>
        </div>
        <Button size="sm" onClick={() => setShowNewPage(true)} className="rounded-lg">
          <Plus size={14} className="mr-1.5" /> New Page
        </Button>
      </div>

      {showNewPage && (
        <Card className="p-4 flex gap-3 items-end border-dashed border-2 rounded-xl">
          <div className="flex-1">
            <label className="text-xs text-muted-foreground mb-1 block font-medium">Page Title</label>
            <Input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="My new page..." className="h-9 rounded-lg" />
          </div>
          <Button size="sm" onClick={handleCreatePage} className="rounded-lg">Create</Button>
          <Button size="sm" variant="ghost" onClick={() => setShowNewPage(false)} className="rounded-lg">Cancel</Button>
        </Card>
      )}

      <div className="flex gap-6 min-h-[600px]">
        {/* Sidebar -- page tree */}
        <div className="w-64 shrink-0 space-y-3">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search pages..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="pl-9 h-9 text-sm rounded-lg" />
          </div>

          <div className="border rounded-xl p-2 bg-card">
            {searchQuery.trim() ? (
              <div className="space-y-0.5">
                {searchResults.length === 0 && <p className="text-xs text-muted-foreground p-3 text-center">No results found</p>}
                {searchResults.map(p => (
                  <button key={p.id} onClick={() => { setSelectedPage(p); setSearchQuery(''); }}
                    className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-muted/50 text-muted-foreground truncate flex items-center gap-2 transition-colors">
                    <FileText size={14} className="opacity-50 shrink-0" />
                    {p.title}
                  </button>
                ))}
              </div>
            ) : (
              <div className="space-y-0.5">
                {tree.length === 0 && (
                  <div className="text-center py-8 text-muted-foreground">
                    <FolderOpen size={24} className="mx-auto mb-2 opacity-30" />
                    <p className="text-xs">No pages yet</p>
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
                <FileText size={32} className="opacity-30" />
              </div>
              <p className="text-sm font-medium">Select a page to view</p>
              <p className="text-xs mt-1">Choose from the sidebar or create a new page</p>
            </div>
          ) : editing ? (
            <div className="p-6 space-y-4">
              <Input value={editTitle} onChange={e => setEditTitle(e.target.value)} className="text-lg font-bold h-11 rounded-lg" />
              <textarea
                value={editContent}
                onChange={e => setEditContent(e.target.value)}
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
                <div className="flex items-center gap-1.5 px-6 py-3 border-b bg-muted/20 text-xs">
                  <button onClick={() => setSelectedPage(null)} className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1">
                    <Home size={12} /> Wiki
                  </button>
                  {breadcrumbs.map(b => (
                    <span key={b.id} className="flex items-center gap-1.5">
                      <ChevronRight size={10} className="text-muted-foreground/50" />
                      <button onClick={() => setSelectedPage(b)} className="text-muted-foreground hover:text-foreground transition-colors">
                        {b.title}
                      </button>
                    </span>
                  ))}
                  <ChevronRight size={10} className="text-muted-foreground/50" />
                  <span className="text-foreground font-medium">{selectedPage.title}</span>
                </div>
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
                    }}><Edit size={14} className="mr-1.5" /> Edit</Button>
                    <Button size="sm" variant="outline" className="rounded-lg" onClick={() => { setShowNewPage(true); }}>
                      <Plus size={14} className="mr-1.5" /> Add Child
                    </Button>
                  </div>
                </div>
                {selectedPage.content ? (
                  <div className="prose prose-sm prose-invert max-w-none leading-relaxed" dangerouslySetInnerHTML={{ __html: renderMarkdown(selectedPage.content) }} />
                ) : (
                  <div className="text-center py-12 text-muted-foreground">
                    <FileText size={24} className="mx-auto mb-2 opacity-30" />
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
