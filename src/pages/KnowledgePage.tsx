import { useEffect, useState } from 'react';
import { BookOpen, Plus, Search, ChevronRight, ChevronDown, FileText, Edit, Upload, Trash2, FolderOpen } from 'lucide-react';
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

function PageTreeItem({ page, selectedId, onSelect, depth = 0 }: { page: KPage; selectedId: string | null; onSelect: (p: KPage) => void; depth?: number }) {
  const [open, setOpen] = useState(depth < 2);
  const hasChildren = (page.children?.length || 0) > 0;
  return (
    <div>
      <button
        onClick={() => { onSelect(page); if (hasChildren) setOpen(!open); }}
        className={`flex items-center gap-1.5 w-full text-left px-2 py-1.5 rounded text-sm hover:bg-muted/50 transition-colors ${selectedId === page.id ? 'bg-muted text-foreground font-medium' : 'text-muted-foreground'}`}
        style={{ paddingLeft: `${depth * 16 + 8}px` }}
      >
        {hasChildren ? (open ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : <span className="w-3" />}
        <span>{page.icon || '📄'}</span>
        <span className="truncate">{page.title}</span>
      </button>
      {open && page.children?.map(c => (
        <PageTreeItem key={c.id} page={c} selectedId={selectedId} onSelect={onSelect} depth={depth + 1} />
      ))}
    </div>
  );
}

function renderMarkdown(md: string): string {
  // Simple markdown to HTML
  return md
    .replace(/^### (.+)$/gm, '<h3 class="text-lg font-semibold mt-4 mb-2">$1</h3>')
    .replace(/^## (.+)$/gm, '<h2 class="text-xl font-semibold mt-6 mb-2">$1</h2>')
    .replace(/^# (.+)$/gm, '<h1 class="text-2xl font-bold mt-6 mb-3">$1</h1>')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code class="bg-muted px-1.5 py-0.5 rounded text-sm">$1</code>')
    .replace(/^- (.+)$/gm, '<li class="ml-4 list-disc text-sm">$1</li>')
    .replace(/\n\n/g, '<br/><br/>')
    .replace(/\n/g, '<br/>');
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

  useEffect(() => {
    apiFetch<KPage[]>('/api/knowledge/pages').then(setPages).catch(() => {}).finally(() => setLoading(false));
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

  if (loading) return <div className="flex items-center justify-center h-64"><div className="w-6 h-6 border-2 border-zinc-500 border-t-transparent rounded-full animate-spin" /></div>;

  return (
    <div className="p-6 max-w-[1400px] mx-auto space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2"><BookOpen size={24} /> Knowledge Base</h1>
        <Button size="sm" onClick={() => setShowNewPage(true)}><Plus size={14} className="mr-1" /> New Page</Button>
      </div>

      {showNewPage && (
        <Card className="p-4 flex gap-3 items-end border-dashed">
          <div className="flex-1">
            <label className="text-xs text-muted-foreground mb-1 block">Page Title</label>
            <Input value={newTitle} onChange={e => setNewTitle(e.target.value)} placeholder="My new page..." className="h-9" />
          </div>
          <Button size="sm" onClick={handleCreatePage}>Create</Button>
          <Button size="sm" variant="ghost" onClick={() => setShowNewPage(false)}>Cancel</Button>
        </Card>
      )}

      <div className="flex gap-6 min-h-[600px]">
        {/* Sidebar — page tree */}
        <div className="w-64 shrink-0 space-y-3">
          <div className="relative">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input placeholder="Search pages..." value={searchQuery} onChange={e => setSearchQuery(e.target.value)} className="pl-9 h-8 text-sm" />
          </div>

          {searchQuery.trim() ? (
            <div className="space-y-1">
              {searchResults.length === 0 && <p className="text-xs text-muted-foreground p-2">No results</p>}
              {searchResults.map(p => (
                <button key={p.id} onClick={() => { setSelectedPage(p); setSearchQuery(''); }}
                  className="w-full text-left px-2 py-1.5 rounded text-sm hover:bg-muted/50 text-muted-foreground truncate">
                  {p.icon || '📄'} {p.title}
                </button>
              ))}
            </div>
          ) : (
            <div className="space-y-0.5">
              {tree.length === 0 && (
                <div className="text-center p-4 text-xs text-muted-foreground"><FolderOpen size={20} className="mx-auto mb-2 opacity-50" />No pages yet</div>
              )}
              {tree.map(p => (
                <PageTreeItem key={p.id} page={p} selectedId={selectedPage?.id || null} onSelect={setSelectedPage} />
              ))}
            </div>
          )}
        </div>

        {/* Main content area */}
        <div className="flex-1 border rounded-lg p-6">
          {!selectedPage ? (
            <div className="flex flex-col items-center justify-center h-full text-muted-foreground">
              <FileText size={48} className="opacity-30 mb-4" />
              <p className="text-sm">Select a page from the sidebar or create a new one</p>
            </div>
          ) : editing ? (
            <div className="space-y-4">
              <Input value={editTitle} onChange={e => setEditTitle(e.target.value)} className="text-lg font-bold h-11" />
              <textarea
                value={editContent}
                onChange={e => setEditContent(e.target.value)}
                className="w-full h-[400px] bg-transparent border rounded-lg p-4 text-sm font-mono resize-none focus:outline-none focus:ring-1 focus:ring-primary"
                placeholder="Write in Markdown..."
              />
              <div className="flex gap-2">
                <Button size="sm" onClick={handleSave}>Save</Button>
                <Button size="sm" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>
              </div>
            </div>
          ) : (
            <div>
              <div className="flex items-center justify-between mb-6">
                <h2 className="text-xl font-bold">{selectedPage.icon} {selectedPage.title}</h2>
                <div className="flex gap-2">
                  <Button size="sm" variant="outline" onClick={() => {
                    setEditing(true);
                    setEditTitle(selectedPage.title);
                    setEditContent(selectedPage.content);
                  }}><Edit size={14} className="mr-1" /> Edit</Button>
                  <Button size="sm" variant="outline" onClick={() => { setShowNewPage(true); }}><Plus size={14} className="mr-1" /> Add Child</Button>
                </div>
              </div>
              {selectedPage.content ? (
                <div className="prose prose-sm prose-invert max-w-none" dangerouslySetInnerHTML={{ __html: renderMarkdown(selectedPage.content) }} />
              ) : (
                <p className="text-muted-foreground text-sm">This page is empty. Click Edit to add content.</p>
              )}
              <p className="text-xs text-muted-foreground mt-8 pt-4 border-t">
                Last updated: {selectedPage.updated_at ? new Date(selectedPage.updated_at).toLocaleString() : 'Never'}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
