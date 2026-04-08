import { useState, useEffect, useCallback } from 'react';
import { Database, Search, Plus, Trash2, Clock, User, Bot, Tag, Brain, Loader2, X } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { useApi } from '../api/useApi';
import type { MemoryOut } from '../api/client';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Badge } from '../components/ui/badge';
import { Card } from '../components/ui/card';
import { cn } from '../lib/utils';

export default function MemoryPage() {
  const api = useApi();
  const [memories, setMemories] = useState<MemoryOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'user' | 'agent' | 'system'>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [newContent, setNewContent] = useState('');
  const [newTags, setNewTags] = useState('');
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [stats, setStats] = useState({ total: 0, user: 0, agent: 0, system: 0 });

  const fetchMemories = useCallback(async () => {
    setError(null);
    try {
      const [items, memStats] = await Promise.all([
        api.memory.list({ type: filter === 'all' ? undefined : filter, search: search || undefined }),
        api.memory.stats(),
      ]);
      setMemories(items);
      setStats(memStats);
    } catch (e) {
      setError((e as Error).message || 'Failed to load memories');
    } finally { setLoading(false); }
  }, [filter, search]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { setLoading(true); fetchMemories(); }, [fetchMemories]);

  const handleAdd = async () => {
    if (!guardDemo('create memories')) return;
    if (!newContent.trim()) return;
    setAdding(true);
    try {
      await api.memory.create({ content: newContent, type: 'user', tags: newTags.split(',').map(t => t.trim()).filter(Boolean), workflow_name: 'Manual' });
      setNewContent(''); setNewTags(''); setShowAdd(false); await fetchMemories();
    } catch (e) {
      if (import.meta.env.DEV) console.error('Failed to add memory:', e);
    } finally { setAdding(false); }
  };

  const handleDelete = async (id: string) => {
    if (!guardDemo('delete memories')) return;
    const prev = [...memories];
    setMemories(m => m.filter(x => x.id !== id));
    setConfirmDeleteId(null);
    try {
      await api.memory.delete(id);
      // Refresh stats after delete
      api.memory.stats().then(setStats).catch((e) => { if (import.meta.env.DEV) console.warn('Memory stats failed:', e); });
    } catch {
      // Rollback on failure
      setMemories(prev);
    }
  };

  const typeIcon = { user: User, agent: Bot, system: Brain };

  const formatDate = (iso: string) => {
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    return `${Math.floor(hours / 24)}d ago`;
  };

  return (
    <div className="p-8 lg:p-12 max-w-5xl mx-auto animate-fade-in">
      <div className="flex items-center justify-between mb-10">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Memory</h1>
          <p className="text-muted-foreground mt-1">What your agents remember across runs</p>
        </div>
        <Button onClick={() => setShowAdd(true)}><Plus size={14} /> Add memory</Button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-6 mb-10">
        {[
          { label: 'Total', value: stats.total },
          { label: 'User', value: stats.user },
          { label: 'Agent', value: stats.agent },
          { label: 'System', value: stats.system },
        ].map(s => (
          <div key={s.label}>
            <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium mb-1">{s.label}</p>
            <p className="text-2xl font-semibold tracking-tight">{s.value}</p>
          </div>
        ))}
      </div>

      {/* Search + Filter */}
      <div className="flex gap-3 mb-8">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search memories..." className="pl-9" />
        </div>
        <div className="flex border border-border rounded-md overflow-hidden">
          {(['all', 'user', 'agent', 'system'] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)} className={cn(
              'px-3 py-2 text-xs font-medium capitalize transition-colors',
              filter === f ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground hover:bg-accent',
            )}>{f}</button>
          ))}
        </div>
      </div>

      {/* Add modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <Card className="w-full max-w-lg">
            <div className="p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-semibold">Add memory</h2>
                <button onClick={() => setShowAdd(false)} className="text-muted-foreground hover:text-foreground"><X size={16} /></button>
              </div>
              <Textarea value={newContent} onChange={e => setNewContent(e.target.value)} rows={4} placeholder="What should your agents remember?" className="mb-3" />
              <Input value={newTags} onChange={e => setNewTags(e.target.value)} placeholder="Tags (comma-separated)" className="mb-4" />
              <div className="flex gap-2">
                <Button onClick={handleAdd} disabled={adding || !newContent.trim()} className="flex-1">
                  {adding ? <><Loader2 size={14} className="animate-spin" /> Saving...</> : 'Save'}
                </Button>
                <Button variant="outline" onClick={() => setShowAdd(false)} className="flex-1">Cancel</Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="flex justify-center py-20"><Loader2 size={20} className="animate-spin text-muted-foreground" /></div>
      ) : error ? (
        <div className="text-center py-20">
          <Database size={28} className="text-destructive/30 mx-auto mb-4" />
          <h3 className="text-lg font-semibold mb-2">Failed to load</h3>
          <p className="text-sm text-muted-foreground mb-4">{error}</p>
          <Button onClick={fetchMemories}>Try again</Button>
        </div>
      ) : memories.length === 0 ? (
        <div className="text-center py-20">
          <Database size={28} className="text-muted-foreground/30 mx-auto mb-4" />
          <p className="text-muted-foreground">No memories found{search ? ` for "${search}"` : ''}</p>
        </div>
      ) : (
        <div className="space-y-0">
          {memories.map((m, i) => {
            const Icon = typeIcon[m.type];
            return (
              <div key={m.id} className="flex items-start gap-4 py-4 border-b border-border animate-fade-in" style={{ animationDelay: `${i * 30}ms` }}>
                <div className="w-8 h-8 rounded-md bg-secondary flex items-center justify-center shrink-0 mt-0.5">
                  <Icon size={14} className="text-muted-foreground" />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm leading-relaxed">{m.content}</p>
                  <div className="flex items-center gap-2 mt-2 flex-wrap">
                    {(m.tags || []).map(t => (
                      <Badge key={t} variant="secondary" className="text-[10px]"><Tag size={8} className="mr-1" />{t}</Badge>
                    ))}
                    <span className="text-[11px] text-muted-foreground flex items-center gap-1"><Clock size={9} />{formatDate(m.created_at)}</span>
                    <span className="text-[11px] text-muted-foreground">· {m.workflow_name}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-muted-foreground font-mono">{(m.relevance * 100).toFixed(0)}%</span>
                  {confirmDeleteId === m.id ? (
                    <div className="flex items-center gap-1">
                      <Button variant="destructive" size="sm" onClick={() => handleDelete(m.id)} className="h-7 text-[10px] px-2">Delete</Button>
                      <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteId(null)} className="h-7 text-[10px] px-2">Cancel</Button>
                    </div>
                  ) : (
                    <Button variant="ghost" size="icon" onClick={() => setConfirmDeleteId(m.id)} className="h-7 w-7 text-muted-foreground hover:text-destructive">
                      <Trash2 size={12} />
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
