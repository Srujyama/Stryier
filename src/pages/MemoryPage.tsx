import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import {
  Database,
  Search,
  Plus,
  Trash2,
  Clock,
  User,
  Bot,
  Tag,
  Brain,
  Loader2,
  X,
  Shield,
  Sparkles,
  BarChart3,
  Download,
  Upload,
  CheckSquare,
  Square,
  FileText,
  Activity,
  Link,
  Zap,
  Lock,
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ArrowUpDown,
} from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { useApi } from '../api/useApi';
import type { MemoryOut, MemoryInsights } from '../api/client';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { cn } from '../lib/utils';

/* ── Type / color config ───────────────────────────────────── */

const typeConfig = {
  user: { icon: User, label: 'User', desc: 'Preferences, context, and facts you provide', color: 'text-blue-500', bg: 'bg-blue-500/10', pillColor: 'bg-blue-500/10 text-blue-500', ring: 'ring-blue-500/30' },
  agent: { icon: Bot, label: 'Agent', desc: 'Learnings agents discover during runs', color: 'text-violet-500', bg: 'bg-violet-500/10', pillColor: 'bg-violet-500/10 text-violet-500', ring: 'ring-violet-500/30' },
  system: { icon: Shield, label: 'System', desc: 'Platform rules and guardrails', color: 'text-amber-500', bg: 'bg-amber-500/10', pillColor: 'bg-amber-500/10 text-amber-500', ring: 'ring-amber-500/30' },
};

const tagColors = [
  'bg-blue-500/10 text-blue-500',
  'bg-emerald-500/10 text-emerald-500',
  'bg-violet-500/10 text-violet-500',
  'bg-amber-500/10 text-amber-500',
  'bg-pink-500/10 text-pink-500',
  'bg-cyan-500/10 text-cyan-500',
  'bg-rose-500/10 text-rose-500',
  'bg-teal-500/10 text-teal-500',
];

/* ── Helpers ────────────────────────────────────────────────── */

function formatDate(iso: string) {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function computeMemoryHealth(insights: MemoryInsights): { label: string; color: string; pct: number } {
  let score = 0;
  // Diversity of types
  const types = insights.total_by_type ?? { user: 0, agent: 0, system: 0 };
  const nonZeroTypes = [types.user ?? 0, types.agent ?? 0, types.system ?? 0].filter(v => v > 0).length;
  score += nonZeroTypes * 15; // max 45
  // Recency — memories created in last 7 days
  if ((insights.recent_activity?.created_last_7d ?? 0) > 0) score += 25;
  // Has tags
  if ((insights.most_common_tags ?? []).length > 0) score += 15;
  // Relevance
  if (insights.avg_relevance_score > 0.5) score += 15;

  const pct = Math.min(100, score);
  if (pct >= 70) return { label: 'Excellent', color: 'text-emerald-500', pct };
  if (pct >= 40) return { label: 'Good', color: 'text-amber-500', pct };
  return { label: 'Needs work', color: 'text-red-500', pct };
}

/* ── CSS for brain pulse animation ─────────────────────────── */
const pulseKeyframes = `
@keyframes brain-pulse {
  0%, 100% { transform: scale(1); opacity: 1; }
  50% { transform: scale(1.08); opacity: 0.85; }
}
@keyframes relevance-fill {
  from { width: 0%; }
}
@keyframes fade-up {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: translateY(0); }
}
`;

/* ── Component ─────────────────────────────────────────────── */

export default function MemoryPage() {
  usePageTitle('Memory');
  const api = useApi();

  /* State — core */
  const [memories, setMemories] = useState<MemoryOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'user' | 'agent' | 'system'>('all');
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState({ total: 0, user: 0, agent: 0, system: 0, limit: 50, semantic_search: false });

  /* State — add dialog */
  const [showAdd, setShowAdd] = useState(false);
  const [newContent, setNewContent] = useState('');
  const [newTags, setNewTags] = useState('');
  const [newType, setNewType] = useState<'user' | 'agent' | 'system'>('user');
  const [newWorkflow, setNewWorkflow] = useState('');
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);

  /* State — selection & bulk */
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  /* State — advanced features */
  const [hasAddon, setHasAddon] = useState(false);
  const [insights, setInsights] = useState<MemoryInsights | null>(null);
  const [insightsLoading, setInsightsLoading] = useState(false);
  const [searchMode, setSearchMode] = useState<'keyword' | 'semantic'>('keyword');
  const [semanticResults, setSemanticResults] = useState<{ id: string; content: string; score: number; type: string }[] | null>(null);
  const [semanticLoading, setSemanticLoading] = useState(false);
  const [similarFor, setSimilarFor] = useState<string | null>(null);
  const [similarResults, setSimilarResults] = useState<{ id: string; content: string; score: number; type: string }[]>([]);
  const [similarLoading, setSimilarLoading] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importText, setImportText] = useState('');
  const [importing, setImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [showExportMenu, setShowExportMenu] = useState(false);

  /* State — pagination + sort */
  const [page, setPage] = useState(1);
  const [sortBy, setSortBy] = useState<'newest' | 'oldest' | 'relevance' | 'content_length'>('newest');
  const PAGE_SIZE = 20;

  const fileInputRef = useRef<HTMLInputElement>(null);

  /* ── Data fetching ────────────────────────────────────────── */

  const fetchMemories = useCallback(async () => {
    setError(null);
    try {
      const [items, memStats] = await Promise.all([
        api.memory.list({ type: filter === 'all' ? undefined : filter, search: search || undefined }),
        api.memory.stats(),
      ]);
      setMemories(items);
      setStats(memStats as typeof stats);

      // Determine if addon is active — semantic_search being true is the indicator
      const addonActive = !!(memStats as unknown as Record<string, unknown>).semantic_search;
      setHasAddon(addonActive);
    } catch (e) {
      setError((e as Error).message || 'Failed to load memories');
    } finally {
      setLoading(false);
    }
  }, [filter, search]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setLoading(true);
    setPage(1);
    fetchMemories();
  }, [fetchMemories]);

  // Reset page when sort changes
  useEffect(() => { setPage(1); }, [sortBy]);

  /* Fetch insights when addon is active */
  useEffect(() => {
    if (!hasAddon) return;
    setInsightsLoading(true);
    api.memory.insights().then(setInsights).catch((e: Error) => { if (import.meta.env.DEV) console.error('[Memory] insights:', e); setError(prev => prev || 'Failed to load memory insights'); }).finally(() => setInsightsLoading(false));
  }, [hasAddon]); // eslint-disable-line react-hooks/exhaustive-deps

  /* ── Handlers ─────────────────────────────────────────────── */

  const handleAdd = async () => {
    if (!guardDemo('create memories')) return;
    if (!newContent.trim()) { setAddError('Memory content cannot be empty'); return; }
    setAdding(true);
    setAddError(null);
    try {
      await api.memory.create({
        content: newContent,
        type: newType,
        tags: newTags.split(',').map(t => t.trim()).filter(Boolean),
        workflow_name: newWorkflow || 'Manual',
      });
      setNewContent('');
      setNewTags('');
      setNewType('user');
      setNewWorkflow('');
      setShowAdd(false);
      toast({ title: 'Memory added', variant: 'success' });
      await fetchMemories();
    } catch (e) {
      setAddError((e as Error).message || 'Failed to add memory');
      if (import.meta.env.DEV) console.error('Failed to add memory:', e);
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!guardDemo('delete memories')) return;
    const prev = [...memories];
    setMemories(m => m.filter(x => x.id !== id));
    setConfirmDeleteId(null);
    try {
      await api.memory.delete(id);
      toast({ title: 'Memory deleted', variant: 'default' });
      api.memory.stats().then(s => setStats(s as typeof stats)).catch((e: Error) => { if (import.meta.env.DEV) console.error('[Memory] stats:', e); setError(prev => prev || 'Failed to refresh stats'); });
    } catch (e) {
      setMemories(prev);
      setError(`Failed to delete memory: ${(e as Error).message || 'Unknown error'}`);
      toast({ title: 'Failed to delete memory', variant: 'destructive' });
    }
  };

  const handleBulkDelete = async () => {
    if (!guardDemo('delete memories')) return;
    if (selectedIds.size === 0) return;
    const count = selectedIds.size;
    const prev = [...memories];
    setMemories(m => m.filter(x => !selectedIds.has(x.id)));
    try {
      await Promise.all([...selectedIds].map(id => api.memory.delete(id)));
      setSelectedIds(new Set());
      toast({ title: `${count} ${count === 1 ? 'memory' : 'memories'} deleted`, variant: 'default' });
      api.memory.stats().then(s => setStats(s as typeof stats)).catch((e: Error) => { if (import.meta.env.DEV) console.error('[Memory] stats:', e); setError(prev => prev || 'Failed to refresh stats'); });
    } catch (e) {
      setMemories(prev);
      setError(`Failed to delete ${selectedIds.size} memories: ${(e as Error).message || 'Unknown error'}`);
      toast({ title: 'Bulk delete failed', variant: 'destructive' });
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    if (selectedIds.size === memories.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(memories.map(m => m.id)));
    }
  };

  /* Semantic search */
  const handleSemanticSearch = async () => {
    if (!search.trim() || !hasAddon) return;
    setSemanticLoading(true);
    try {
      const res = await api.memory.semanticSearch(search, 20);
      setSemanticResults(res.results);
    } catch (e) {
      setSemanticResults(null);
      setError(`Semantic search failed: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setSemanticLoading(false);
    }
  };

  useEffect(() => {
    if (searchMode === 'semantic' && search.trim() && hasAddon) {
      const timeout = setTimeout(handleSemanticSearch, 500);
      return () => clearTimeout(timeout);
    } else {
      setSemanticResults(null);
    }
    return undefined;
  }, [search, searchMode]); // eslint-disable-line react-hooks/exhaustive-deps

  /* Find similar */
  const handleFindSimilar = async (memoryId: string) => {
    if (similarFor === memoryId) {
      setSimilarFor(null);
      setSimilarResults([]);
      return;
    }
    setSimilarFor(memoryId);
    setSimilarLoading(true);
    try {
      const res = await api.memory.findSimilar(memoryId, 5);
      setSimilarResults(res.similar);
    } catch (e) {
      setSimilarResults([]);
      setError(`Find similar failed: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setSimilarLoading(false);
    }
  };

  /* Export */
  const handleExport = async (format: 'json' | 'csv') => {
    setShowExportMenu(false);
    setExporting(true);
    try {
      const data = await api.memory.export(format, filter === 'all' ? undefined : filter);
      if (!data || (typeof data === 'string' && data.trim().length === 0)) {
        toast({ title: 'Nothing to export', description: 'No memories match the current filter.', variant: 'default' });
        return;
      }
      const blob = new Blob([data], { type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `memories_export.${format}`;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast({ title: `Exported ${format.toUpperCase()}`, variant: 'success' });
    } catch (e) {
      const msg = (e as Error).message || 'Unknown error';
      setError(`Export failed: ${msg}`);
      toast({ title: 'Export failed', description: msg, variant: 'destructive' });
      if (import.meta.env.DEV) console.error('Export failed:', e);
    } finally {
      setExporting(false);
    }
  };

  /* Import */
  const handleImport = async () => {
    if (!importText.trim()) return;
    setImporting(true);
    try {
      let parsed: unknown;
      try {
        parsed = JSON.parse(importText);
      } catch {
        setError('Invalid JSON. Please check the format and try again.');
        setImporting(false);
        return;
      }
      const items = Array.isArray(parsed) ? parsed : [parsed];
      const memoryItems = items.map((item: Record<string, unknown>) => ({
        content: String(item.content || ''),
        type: String(item.type || 'user'),
        tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
        workflow_name: String(item.workflow_name || 'Import'),
      }));
      await api.memory.bulkImport(memoryItems);
      setImportText('');
      setShowImport(false);
      await fetchMemories();
    } catch (e) {
      setError(`Import failed: ${(e as Error).message || 'Invalid JSON or unknown error'}`);
      if (import.meta.env.DEV) console.error('Import failed:', e);
    } finally {
      setImporting(false);
    }
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setImportText(reader.result as string);
    };
    reader.readAsText(file);
  };

  /* Bulk export selected */
  const handleExportSelected = async () => {
    const selected = memories.filter(m => selectedIds.has(m.id));
    const blob = new Blob([JSON.stringify(selected, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'memories_selected.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  /* ── Derived data ─────────────────────────────────────────── */

  const tagFrequency: Record<string, number> = {};
  memories.forEach(m => (m.tags || []).forEach(t => { tagFrequency[t] = (tagFrequency[t] || 0) + 1; }));
  const topTags = Object.entries(tagFrequency).sort((a, b) => b[1] - a[1]).slice(0, 8);
  const existingTags = Object.keys(tagFrequency);
  const totalMem = stats.total || 1;
  const health = insights ? computeMemoryHealth(insights) : null;

  // Determine what memories to display
  const unsortedMemories = (searchMode === 'semantic' && semanticResults)
    ? semanticResults.map(sr => {
        const found = memories.find(m => m.id === sr.id);
        return found ? { ...found, relevance: sr.score } : null;
      }).filter((m): m is MemoryOut => m !== null)
    : memories;

  const displayMemories = useMemo(() => [...unsortedMemories].sort((a, b) => {
    switch (sortBy) {
      case 'oldest': return (a.created_at || '').localeCompare(b.created_at || '');
      case 'relevance': return (b.relevance ?? 0) - (a.relevance ?? 0);
      case 'content_length': return (b.content?.length ?? 0) - (a.content?.length ?? 0);
      default: return (b.created_at || '').localeCompare(a.created_at || '');
    }
  }), [unsortedMemories, sortBy]);

  /* ── Pagination ──────────────────────────────────────────── */
  const totalPages = Math.max(1, Math.ceil(displayMemories.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedMemories = displayMemories.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  /* ── Tag autocomplete for add dialog ──────────────────────── */
  const [tagSuggestions, setTagSuggestions] = useState<string[]>([]);
  const [showTagSuggestions, setShowTagSuggestions] = useState(false);

  useEffect(() => {
    const parts = newTags.split(',').map(s => s.trim());
    const lastTag = (parts[parts.length - 1] || '').toLowerCase();
    if (lastTag.length > 0) {
      const matches = existingTags.filter(t => t.toLowerCase().includes(lastTag) && !parts.includes(t));
      setTagSuggestions(matches.slice(0, 5));
      setShowTagSuggestions(matches.length > 0);
    } else {
      setShowTagSuggestions(false);
    }
  }, [newTags]); // eslint-disable-line react-hooks/exhaustive-deps

  const acceptTagSuggestion = (tag: string) => {
    const parts = newTags.split(',').map(s => s.trim()).filter(Boolean);
    parts.pop(); // remove partial
    parts.push(tag);
    setNewTags(parts.join(', ') + ', ');
    setShowTagSuggestions(false);
  };

  /* ── Render ───────────────────────────────────────────────── */

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      <style>{pulseKeyframes}</style>

      {/* ── Brain Header ─────────────────────────────────────── */}
      <div className="flex items-start justify-between mb-10">
        <div className="flex items-center gap-5">
          <div
            className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center"
            style={{ animation: 'brain-pulse 3s ease-in-out infinite' }}
          >
            <Brain size={32} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Memory</h1>
            <p className="text-muted-foreground mt-1">
              What your agents remember across runs
              {stats.total > 0 && (
                <span className="ml-2 text-foreground font-medium">&middot; {stats.total} memories stored</span>
              )}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {hasAddon && (
            <>
              <Button variant="outline" size="sm" onClick={() => setShowImport(true)} className="transition-colors">
                <Upload size={14} aria-hidden="true" /> Import
              </Button>
              <div className="relative">
                <Button
                  variant="outline"
                  size="sm"
                  className="transition-colors"
                  disabled={exporting}
                  onClick={() => setShowExportMenu(v => !v)}
                  aria-haspopup="menu"
                  aria-expanded={showExportMenu}
                >
                  {exporting ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <Download size={14} aria-hidden="true" />}
                  Export <ChevronDown size={12} aria-hidden="true" />
                </Button>
                {showExportMenu && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setShowExportMenu(false)} aria-hidden="true" />
                    <div className="absolute right-0 top-full mt-1 bg-card border border-border rounded-lg shadow-lg py-1 z-20 min-w-[120px]" role="menu" aria-label="Export format options">
                      <button onClick={() => handleExport('json')} role="menuitem" className="w-full px-3 py-1.5 text-sm text-left hover:bg-accent transition-colors">JSON</button>
                      <button onClick={() => handleExport('csv')} role="menuitem" className="w-full px-3 py-1.5 text-sm text-left hover:bg-accent transition-colors">CSV</button>
                    </div>
                  </>
                )}
              </div>
            </>
          )}
          <Button onClick={() => setShowAdd(true)} className="transition-colors">
            <Plus size={14} aria-hidden="true" /> Add memory
          </Button>
        </div>
      </div>

      {/* ── Quick Stats Row ──────────────────────────────────── */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
        {[
          { icon: Brain, label: 'Total Memories', value: stats.total, color: 'text-primary', bg: 'bg-primary/10' },
          { icon: User, label: 'User', value: stats.user, color: 'text-blue-500', bg: 'bg-blue-500/10' },
          { icon: Bot, label: 'Agent', value: stats.agent, color: 'text-violet-500', bg: 'bg-violet-500/10' },
          { icon: Shield, label: 'System', value: stats.system, color: 'text-amber-500', bg: 'bg-amber-500/10' },
          ...(insights ? [{
            icon: Database,
            label: 'Storage',
            value: formatBytes(insights.storage_used_bytes),
            color: 'text-emerald-500' as const,
            bg: 'bg-emerald-500/10' as const,
          }] : []),
        ].map(s => (
          <Card key={s.label}>
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className={cn('w-10 h-10 rounded-lg flex items-center justify-center', s.bg)}>
                  <s.icon size={18} className={s.color} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-2xl font-semibold tracking-tight">{s.value}</p>
                  <p className="text-xs text-muted-foreground">{s.label}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* ── Memory Distribution + Health ─────────────────────── */}
      {stats.total > 0 && (
        <Card className="mb-8">
          <CardContent className="p-5">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-sm font-semibold">Memory Distribution</h3>
              {health && (
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">Health</span>
                  <span className={cn('text-xs font-semibold', health.color)}>{health.label}</span>
                  <div className="w-16 h-1.5 bg-muted rounded-full overflow-hidden" role="progressbar" aria-valuenow={health.pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Memory health: ${health.label}, ${health.pct}%`}>
                    <div
                      className={cn(
                        'h-full rounded-full transition-all duration-700',
                        health.pct >= 70 ? 'bg-emerald-500' : health.pct >= 40 ? 'bg-amber-500' : 'bg-red-500',
                      )}
                      style={{ width: `${health.pct}%` }}
                      aria-hidden="true"
                    />
                  </div>
                </div>
              )}
            </div>
            <div className="flex h-3 rounded-full overflow-hidden bg-muted mb-3" role="img" aria-label={`Memory distribution: ${stats.user} user, ${stats.agent} agent, ${stats.system} system`}>
              {stats.user > 0 && <div className="bg-blue-500 transition-all duration-500" style={{ width: `${(stats.user / totalMem) * 100}%` }} aria-hidden="true" />}
              {stats.agent > 0 && <div className="bg-violet-500 transition-all duration-500" style={{ width: `${(stats.agent / totalMem) * 100}%` }} aria-hidden="true" />}
              {stats.system > 0 && <div className="bg-amber-500 transition-all duration-500" style={{ width: `${(stats.system / totalMem) * 100}%` }} aria-hidden="true" />}
            </div>
            <div className="flex items-center gap-4 text-xs">
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-blue-500" /> User ({stats.user})</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-violet-500" /> Agent ({stats.agent})</span>
              <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-full bg-amber-500" /> System ({stats.system})</span>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Insights Panel (Addon) ───────────────────────────── */}
      {hasAddon && insights && !insightsLoading ? (
        <Card className="mb-8 border-primary/20">
          <CardContent className="p-5">
            <div className="flex items-center gap-2 mb-5">
              <Sparkles size={16} className="text-primary" aria-hidden="true" />
              <h3 className="text-sm font-semibold">Advanced Memory Insights</h3>
              <Badge variant="secondary" className="text-[10px] bg-primary/10 text-primary ml-auto">Premium</Badge>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              {/* Most common tags */}
              <div>
                <p className="text-xs text-muted-foreground mb-2 font-medium">Top Tags</p>
                <div className="flex flex-wrap gap-1.5">
                  {(insights.most_common_tags ?? []).slice(0, 6).map((t, i) => (
                    <Badge key={t.tag} variant="secondary" className={cn('text-[10px]', tagColors[i % tagColors.length])}>
                      <Tag size={8} className="mr-1" aria-hidden="true" />{t.tag} ({t.count})
                    </Badge>
                  ))}
                  {(insights.most_common_tags ?? []).length === 0 && <span className="text-xs text-muted-foreground">No tags yet</span>}
                </div>
              </div>

              {/* Memories by workflow */}
              <div>
                <p className="text-xs text-muted-foreground mb-2 font-medium">By Workflow</p>
                <div className="space-y-1.5">
                  {(insights.memories_by_workflow ?? []).slice(0, 4).map(w => {
                    const pct = insights.total_memories > 0 ? (w.count / insights.total_memories) * 100 : 0;
                    return (
                      <div key={w.workflow_name} className="flex items-center gap-2">
                        <span className="text-[10px] text-muted-foreground truncate flex-1">{w.workflow_name}</span>
                        <div className="w-16 h-1.5 bg-muted rounded-full overflow-hidden">
                          <div className="h-full bg-primary/50 rounded-full" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="text-[10px] font-mono text-muted-foreground w-6 text-right">{w.count}</span>
                      </div>
                    );
                  })}
                  {(insights.memories_by_workflow ?? []).length === 0 && <span className="text-xs text-muted-foreground">No workflow data</span>}
                </div>
              </div>

              {/* Age distribution */}
              <div>
                <p className="text-xs text-muted-foreground mb-2 font-medium">Age Distribution</p>
                <div className="flex h-6 rounded-md overflow-hidden bg-muted" role="img" aria-label={`Age distribution: ${insights.memory_age_distribution.last_24h} in last 24h, ${insights.memory_age_distribution.last_7d} in last 7d, ${insights.memory_age_distribution.last_30d} in last 30d, ${insights.memory_age_distribution.older} older`}>
                  {[
                    { key: 'last_24h', label: '24h', color: 'bg-emerald-500', count: insights.memory_age_distribution.last_24h },
                    { key: 'last_7d', label: '7d', color: 'bg-blue-500', count: insights.memory_age_distribution.last_7d },
                    { key: 'last_30d', label: '30d', color: 'bg-amber-500', count: insights.memory_age_distribution.last_30d },
                    { key: 'older', label: '30d+', color: 'bg-muted-foreground/30', count: insights.memory_age_distribution.older },
                  ].map(seg => {
                    const pct = insights.total_memories > 0 ? (seg.count / insights.total_memories) * 100 : 0;
                    return pct > 0 ? (
                      <div
                        key={seg.key}
                        className={cn('h-full flex items-center justify-center text-[9px] font-medium text-white transition-all', seg.color)}
                        style={{ width: `${Math.max(pct, 8)}%` }}
                        title={`${seg.label}: ${seg.count}`}
                      >
                        {pct > 12 ? `${seg.label}` : ''}
                      </div>
                    ) : null;
                  })}
                </div>
                <div className="flex items-center gap-2 mt-1.5 text-[10px] text-muted-foreground">
                  <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />24h</span>
                  <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-blue-500" />7d</span>
                  <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-amber-500" />30d</span>
                  <span className="flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-muted-foreground/30" />Older</span>
                </div>
              </div>

              {/* Recent activity */}
              <div>
                <p className="text-xs text-muted-foreground mb-2 font-medium">Activity (7 days)</p>
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground flex items-center gap-1"><Plus size={10} aria-hidden="true" /> Created</span>
                    <span className="font-semibold">{insights.recent_activity.created_last_7d}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground flex items-center gap-1"><Search size={10} aria-hidden="true" /> Searched</span>
                    <span className="font-semibold">{insights.recent_activity.searched_last_7d}</span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground flex items-center gap-1"><Activity size={10} aria-hidden="true" /> Avg relevance</span>
                    <span className="font-semibold">{(insights.avg_relevance_score * 100).toFixed(0)}%</span>
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      ) : insightsLoading ? (
        <Card className="mb-8">
          <CardContent className="p-5 flex items-center justify-center gap-2">
            <Loader2 size={14} className="animate-spin text-muted-foreground" aria-hidden="true" />
            <span className="text-sm text-muted-foreground">Loading insights...</span>
          </CardContent>
        </Card>
      ) : null}

      {/* ── Addon Upsell (when not active) ───────────────────── */}
      {!hasAddon && stats.total > 0 && (
        <Card className="mb-8 relative overflow-hidden border-dashed border-2 border-primary/20">
          <div className="absolute inset-0 bg-gradient-to-br from-primary/5 to-violet-500/5 pointer-events-none" />
          <CardContent className="p-6 relative">
            <div className="flex items-start gap-5">
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
                <Lock size={24} className="text-primary" aria-hidden="true" />
              </div>
              <div className="flex-1">
                <h3 className="text-lg font-semibold mb-1">Unlock Advanced Memory</h3>
                <p className="text-sm text-muted-foreground mb-4">
                  Supercharge your agents with enterprise-grade memory capabilities for $19/mo.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 mb-5">
                  {[
                    { icon: Search, label: 'Pinecone Semantic Search', desc: 'AI-powered memory retrieval' },
                    { icon: Database, label: 'Unlimited Storage', desc: `Currently limited to ${stats.limit || 50} memories` },
                    { icon: BarChart3, label: 'Memory Insights', desc: 'Analytics, trends, health scoring' },
                    { icon: Upload, label: 'Bulk Import/Export', desc: 'CSV & JSON support' },
                    { icon: Sparkles, label: 'Similar Memory Discovery', desc: 'Find related memories instantly' },
                    { icon: Zap, label: 'Real-time Indexing', desc: 'Memories indexed as they are created' },
                  ].map(f => (
                    <div key={f.label} className="flex items-start gap-2 p-2 rounded-lg bg-card/50">
                      <f.icon size={14} className="text-primary shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="text-xs font-medium">{f.label}</p>
                        <p className="text-[10px] text-muted-foreground">{f.desc}</p>
                      </div>
                    </div>
                  ))}
                </div>
                <Button onClick={() => window.location.href = '/billing'} className="transition-colors">
                  Upgrade to Advanced Memory <ArrowRight size={14} aria-hidden="true" />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Search + Filter ──────────────────────────────────── */}
      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={searchMode === 'semantic' ? 'Search memories semantically...' : 'Search memories by keyword...'}
            className="pl-9 pr-24"
            aria-label="Search memories"
          />
          {/* Search mode toggle */}
          {hasAddon && (
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center">
              <button
                onClick={() => setSearchMode(searchMode === 'keyword' ? 'semantic' : 'keyword')}
                aria-label={`Switch to ${searchMode === 'keyword' ? 'semantic' : 'keyword'} search`}
                className={cn(
                  'text-[10px] font-medium px-2 py-1 rounded-md transition-colors',
                  searchMode === 'semantic'
                    ? 'bg-primary/10 text-primary'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {searchMode === 'semantic' ? (
                  <span className="flex items-center gap-1"><Sparkles size={10} aria-hidden="true" /> Semantic</span>
                ) : (
                  <span className="flex items-center gap-1"><Search size={10} aria-hidden="true" /> Keyword</span>
                )}
              </button>
            </div>
          )}
        </div>

        {/* Sort */}
        <div className="relative">
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort memories"
            className="h-9 pl-8 pr-3 rounded-lg border bg-background text-sm text-foreground appearance-none cursor-pointer hover:border-muted-foreground/50 transition-colors"
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="relevance">Relevance</option>
            <option value="content_length">Longest</option>
          </select>
          <ArrowUpDown size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
        </div>

        {/* Type filter tabs */}
        <div className="flex border border-border rounded-md overflow-hidden" role="tablist" aria-label="Filter by memory type">
          {(['all', 'user', 'agent', 'system'] as const).map(f => {
            const count = f === 'all' ? stats.total : stats[f];
            return (
              <button
                key={f}
                onClick={() => setFilter(f)}
                role="tab"
                aria-selected={filter === f}
                className={cn(
                  'px-3 py-2 text-xs font-medium capitalize transition-colors flex items-center gap-1.5',
                  filter === f ? 'bg-foreground text-background' : 'text-muted-foreground hover:text-foreground hover:bg-accent',
                )}
              >
                {f}
                {count > 0 && (
                  <span className={cn(
                    'text-[9px] px-1.5 py-0.5 rounded-full',
                    filter === f ? 'bg-background/20' : 'bg-muted',
                  )}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Semantic search loading indicator */}
      {semanticLoading && (
        <div className="flex items-center gap-2 mb-4 text-sm text-muted-foreground">
          <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Searching with AI...
        </div>
      )}

      {/* Semantic search info */}
      {searchMode === 'semantic' && semanticResults && semanticResults.length > 0 && (
        <p className="text-xs text-muted-foreground mb-4 flex items-center gap-1">
          <Sparkles size={10} className="text-primary" aria-hidden="true" />
          {semanticResults.length} results ranked by semantic relevance
        </p>
      )}

      {/* ── Bulk Actions Bar ─────────────────────────────────── */}
      {selectedIds.size > 0 && (
        <div className="flex items-center gap-3 mb-4 p-3 bg-muted rounded-lg animate-fade-in" role="toolbar" aria-label="Bulk actions">
          <button onClick={selectAll} aria-label={selectedIds.size === memories.length ? 'Deselect all' : 'Select all'} className="text-muted-foreground hover:text-foreground transition-colors">
            {selectedIds.size === memories.length ? <CheckSquare size={16} className="text-primary" aria-hidden="true" /> : <Square size={16} aria-hidden="true" />}
          </button>
          <span className="text-sm font-medium">{selectedIds.size} selected</span>
          <div className="flex gap-2 ml-auto">
            {hasAddon && (
              <Button size="sm" variant="outline" onClick={handleExportSelected}>
                <Download size={12} aria-hidden="true" /> Export
              </Button>
            )}
            <Button size="sm" variant="destructive" onClick={handleBulkDelete}>
              <Trash2 size={12} aria-hidden="true" /> Delete
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setSelectedIds(new Set())}>Clear</Button>
          </div>
        </div>
      )}

      {/* ── Add Memory Dialog ────────────────────────────────── */}
      {showAdd && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-label="Add memory">
          <Card className="w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6">
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-2">
                  <Brain size={18} className="text-primary" aria-hidden="true" />
                  <h2 className="text-lg font-semibold">Add memory</h2>
                </div>
                <button onClick={() => setShowAdd(false)} aria-label="Close add memory dialog" className="text-muted-foreground hover:text-foreground transition-colors"><X size={16} aria-hidden="true" /></button>
              </div>

              {/* Type selector with descriptions */}
              <div className="mb-4">
                <label className="text-xs font-medium text-muted-foreground mb-2 block">Memory type</label>
                <div className="grid grid-cols-3 gap-2">
                  {(['user', 'agent', 'system'] as const).map(t => {
                    const cfg = typeConfig[t];
                    return (
                      <button
                        key={t}
                        onClick={() => setNewType(t)}
                        aria-pressed={newType === t}
                        aria-label={`Memory type: ${cfg.label} - ${cfg.desc}`}
                        className={cn(
                          'flex flex-col items-center gap-1.5 px-3 py-3 rounded-lg border text-center transition-all',
                          newType === t
                            ? `border-primary bg-primary/5 ${cfg.ring} ring-1`
                            : 'border-border text-muted-foreground hover:text-foreground hover:border-foreground/30',
                        )}
                      >
                        <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center', cfg.bg)}>
                          <cfg.icon size={16} className={cfg.color} aria-hidden="true" />
                        </div>
                        <span className="text-xs font-medium capitalize">{cfg.label}</span>
                        <span className="text-[9px] text-muted-foreground leading-tight">{cfg.desc}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Content */}
              <div className="mb-3">
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="memory-content" className="text-xs font-medium text-muted-foreground">Content</label>
                  <span className="text-[10px] text-muted-foreground">{newContent.length} / 2000</span>
                </div>
                <Textarea
                  id="memory-content"
                  value={newContent}
                  onChange={e => setNewContent(e.target.value.slice(0, 2000))}
                  rows={4}
                  placeholder="What should your agents remember?"
                />
              </div>

              {/* Tags with autocomplete */}
              <div className="mb-3 relative">
                <label htmlFor="memory-tags" className="text-xs font-medium text-muted-foreground mb-1.5 block">Tags (comma-separated)</label>
                <Input
                  id="memory-tags"
                  value={newTags}
                  onChange={e => setNewTags(e.target.value)}
                  placeholder="e.g. customer, preference, important"
                />
                {showTagSuggestions && (
                  <div className="absolute left-0 right-0 top-full mt-1 bg-card border border-border rounded-lg shadow-lg py-1 z-10">
                    {tagSuggestions.map(t => (
                      <button
                        key={t}
                        onClick={() => acceptTagSuggestion(t)}
                        aria-label={`Add tag: ${t}`}
                        className="w-full px-3 py-1.5 text-sm text-left hover:bg-accent transition-colors flex items-center gap-2"
                      >
                        <Tag size={10} className="text-muted-foreground" aria-hidden="true" /> {t}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Workflow name */}
              <div className="mb-4">
                <label htmlFor="memory-workflow" className="text-xs font-medium text-muted-foreground mb-1.5 block">Source workflow (optional)</label>
                <Input
                  id="memory-workflow"
                  value={newWorkflow}
                  onChange={e => setNewWorkflow(e.target.value)}
                  placeholder="e.g. Customer Support, Lead Scoring"
                />
              </div>

              {/* Preview */}
              {newContent.trim() && (
                <div className="mb-4 p-3 bg-muted rounded-lg">
                  <p className="text-[10px] text-muted-foreground font-medium uppercase tracking-wider mb-2">Preview</p>
                  <div className="flex items-start gap-2">
                    <div className={cn('w-7 h-7 rounded-md flex items-center justify-center shrink-0', typeConfig[newType].bg)}>
                      {(() => { const Icon = typeConfig[newType].icon; return <Icon size={12} className={typeConfig[newType].color} aria-hidden="true" />; })()}
                    </div>
                    <div>
                      <p className="text-sm leading-relaxed">{newContent}</p>
                      {newTags.trim() && (
                        <div className="flex flex-wrap gap-1 mt-1.5">
                          {newTags.split(',').map(t => t.trim()).filter(Boolean).map((t, i) => (
                            <Badge key={t} variant="secondary" className={cn('text-[9px]', tagColors[i % tagColors.length])}>
                              <Tag size={7} className="mr-0.5" aria-hidden="true" />{t}
                            </Badge>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {addError && <p role="alert" className="text-xs text-destructive mb-3">{addError}</p>}
              <div className="flex gap-2">
                <Button onClick={handleAdd} disabled={adding || !newContent.trim()} className="flex-1 transition-colors">
                  {adding ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Saving...</> : <><Brain size={14} aria-hidden="true" /> Save memory</>}
                </Button>
                <Button variant="outline" onClick={() => setShowAdd(false)} className="flex-1 transition-colors">Cancel</Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* ── Import Dialog ────────────────────────────────────── */}
      {showImport && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4" role="dialog" aria-modal="true" aria-label="Import memories">
          <Card className="w-full max-w-lg shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="p-6">
              <div className="flex items-center justify-between mb-5">
                <div className="flex items-center gap-2">
                  <Upload size={18} className="text-primary" aria-hidden="true" />
                  <h2 className="text-lg font-semibold">Import Memories</h2>
                </div>
                <button onClick={() => setShowImport(false)} aria-label="Close import dialog" className="text-muted-foreground hover:text-foreground transition-colors"><X size={16} aria-hidden="true" /></button>
              </div>

              <p className="text-sm text-muted-foreground mb-4">
                Paste JSON array or upload a file. Each item should have: <code className="text-xs bg-muted px-1 py-0.5 rounded">content</code>, <code className="text-xs bg-muted px-1 py-0.5 rounded">type</code>, <code className="text-xs bg-muted px-1 py-0.5 rounded">tags</code>.
              </p>

              <div className="mb-3">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.csv"
                  onChange={handleFileImport}
                  className="hidden"
                  aria-label="Choose file to import"
                />
                <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} className="mb-2">
                  <FileText size={14} aria-hidden="true" /> Choose file
                </Button>
              </div>

              <Textarea
                value={importText}
                onChange={e => setImportText(e.target.value)}
                rows={8}
                placeholder='[{"content": "Customer prefers email", "type": "user", "tags": ["customer", "preference"]}]'
                className="font-mono text-xs"
                aria-label="JSON data to import"
              />

              <div className="flex gap-2 mt-4">
                <Button onClick={handleImport} disabled={importing || !importText.trim()} className="flex-1">
                  {importing ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Importing...</> : <><Upload size={14} aria-hidden="true" /> Import</>}
                </Button>
                <Button variant="outline" onClick={() => setShowImport(false)} className="flex-1">Cancel</Button>
              </div>
            </div>
          </Card>
        </div>
      )}

      {/* ── Memory List ──────────────────────────────────────── */}
      {loading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Card key={i} className="rounded-xl border">
              <CardContent className="p-4">
                <div className="flex items-start gap-3">
                  <div className="w-4 h-4 rounded bg-muted animate-pulse shrink-0 mt-0.5" />
                  <div className="w-10 h-10 rounded-xl bg-muted animate-pulse shrink-0" />
                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="h-4 w-full bg-muted animate-pulse rounded" />
                    <div className="h-4 w-3/4 bg-muted animate-pulse rounded" />
                    <div className="flex gap-1.5 mt-1">
                      <div className="h-5 w-14 bg-muted animate-pulse rounded-full" />
                      <div className="h-5 w-16 bg-muted animate-pulse rounded-full" />
                    </div>
                    <div className="flex items-center gap-3 mt-1">
                      <div className="h-4 w-16 bg-muted animate-pulse rounded-full" />
                      <div className="h-3 w-20 bg-muted animate-pulse rounded" />
                      <div className="h-3 w-24 bg-muted animate-pulse rounded" />
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : error ? (
        <div className="text-center py-20" role="alert">
          <Database size={28} className="text-destructive/30 mx-auto mb-4" aria-hidden="true" />
          <h3 className="text-lg font-semibold mb-2">Failed to load</h3>
          <p className="text-sm text-muted-foreground mb-4">{error}</p>
          <Button onClick={fetchMemories}>Try again</Button>
        </div>
      ) : displayMemories.length === 0 ? (
        <div className="text-center py-20 max-w-md mx-auto">
          <div className="w-16 h-16 bg-muted rounded-2xl flex items-center justify-center mx-auto mb-5">
            <Brain size={28} className="text-muted-foreground" aria-hidden="true" />
          </div>
          <h3 className="text-lg font-semibold mb-2">No memories found{search ? ` for "${search}"` : ''}</h3>
          <p className="text-sm text-muted-foreground mb-6">
            {search
              ? 'Try a different search term or clear the filter.'
              : 'Memories help your agents learn and improve over time. Add your first memory or let workflows create them automatically.'}
          </p>
          {!search && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
              {(['user', 'agent', 'system'] as const).map(t => {
                const cfg = typeConfig[t];
                return (
                  <Card key={t}>
                    <CardContent className="p-4">
                      <cfg.icon size={16} className="text-muted-foreground mb-2" aria-hidden="true" />
                      <p className="text-xs font-medium mb-1">{cfg.label} Memory</p>
                      <p className="text-[10px] text-muted-foreground">{cfg.desc}</p>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {paginatedMemories.map((m, i) => {
            const cfg = typeConfig[m.type as keyof typeof typeConfig] || typeConfig.user;
            const Icon = cfg.icon;
            const isSelected = selectedIds.has(m.id);
            const showingSimilar = similarFor === m.id;
            const relevancePct = Math.round((m.relevance || 0) * 100);

            return (
              <div key={m.id}>
                <Card
                  className={cn(
                    'transition-all duration-200 hover:shadow-md',
                    isSelected && 'ring-1 ring-primary',
                    showingSimilar && 'ring-1 ring-primary/50',
                  )}
                  style={{ animation: `fade-up 0.3s ease-out ${i * 30}ms both` }}
                >
                  <CardContent className="p-4">
                    <div className="flex items-start gap-3">
                      {/* Select checkbox */}
                      <button
                        onClick={() => toggleSelect(m.id)}
                        role="checkbox"
                        aria-checked={isSelected}
                        aria-label={`Select memory: ${m.content.slice(0, 40)}`}
                        className="shrink-0 mt-0.5 text-muted-foreground hover:text-foreground transition-colors"
                      >
                        {isSelected ? <CheckSquare size={16} className="text-primary" aria-hidden="true" /> : <Square size={16} aria-hidden="true" />}
                      </button>

                      {/* Type icon with colored background */}
                      <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center shrink-0', cfg.bg)}>
                        <Icon size={18} className={cfg.color} aria-hidden="true" />
                      </div>

                      {/* Center: content */}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm leading-relaxed mb-2">{m.content}</p>

                        {/* Tags as colored pills */}
                        {(m.tags || []).length > 0 && (
                          <div className="flex flex-wrap gap-1.5 mb-2">
                            {m.tags.map((t, ti) => (
                              <Badge key={t} variant="secondary" className={cn('text-[10px]', tagColors[ti % tagColors.length])}>
                                <Tag size={8} className="mr-1" aria-hidden="true" />{t}
                              </Badge>
                            ))}
                          </div>
                        )}

                        {/* Meta row */}
                        <div className="flex items-center gap-3 flex-wrap">
                          <Badge variant="secondary" className={cn('text-[10px]', cfg.pillColor)}>
                            <Icon size={8} className="mr-1" aria-hidden="true" />{cfg.label}
                          </Badge>
                          <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                            <Clock size={9} aria-hidden="true" />{formatDate(m.created_at)}
                          </span>
                          {m.workflow_name && (
                            <span className="text-[10px] text-muted-foreground flex items-center gap-1">
                              <Link size={9} aria-hidden="true" />{m.workflow_name}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Right: relevance + actions */}
                      <div className="flex flex-col items-end gap-2 shrink-0">
                        {/* Circular relevance indicator */}
                        <div className="relative w-10 h-10" aria-label={`Relevance: ${relevancePct}%`} role="img">
                          <svg className="w-10 h-10 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
                            <circle cx="18" cy="18" r="15" fill="none" stroke="currentColor" strokeWidth="2" className="text-muted/50" />
                            <circle
                              cx="18" cy="18" r="15" fill="none"
                              strokeWidth="2.5"
                              strokeDasharray={`${relevancePct * 0.94} 100`}
                              strokeLinecap="round"
                              className={cn(
                                relevancePct > 70 ? 'text-emerald-500' : relevancePct > 40 ? 'text-amber-500' : 'text-red-400',
                              )}
                              stroke="currentColor"
                              style={{ animation: 'relevance-fill 0.8s ease-out' }}
                            />
                          </svg>
                          <span className="absolute inset-0 flex items-center justify-center text-[9px] font-semibold">
                            {relevancePct}
                          </span>
                        </div>

                        {/* Action buttons */}
                        <div className="flex items-center gap-1">
                          {hasAddon && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => handleFindSimilar(m.id)}
                              className={cn(
                                'h-7 w-7 transition-colors',
                                showingSimilar ? 'text-primary' : 'text-muted-foreground hover:text-primary',
                              )}
                              title="Find similar memories"
                              aria-label="Find similar memories"
                            >
                              <Sparkles size={12} aria-hidden="true" />
                            </Button>
                          )}
                          {confirmDeleteId === m.id ? (
                            <div className="flex items-center gap-1">
                              <Button variant="destructive" size="sm" onClick={() => handleDelete(m.id)} className="h-7 text-[10px] px-2">Delete</Button>
                              <Button variant="ghost" size="sm" onClick={() => setConfirmDeleteId(null)} className="h-7 text-[10px] px-2">Cancel</Button>
                            </div>
                          ) : (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setConfirmDeleteId(m.id)}
                              aria-label="Delete memory"
                              className="h-7 w-7 text-muted-foreground hover:text-destructive transition-colors"
                            >
                              <Trash2 size={12} aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                      </div>
                    </div>
                  </CardContent>
                </Card>

                {/* Similar memories inline panel */}
                {showingSimilar && (
                  <div className="ml-14 mt-1 mb-3 space-y-1 animate-fade-in">
                    {similarLoading ? (
                      <div className="flex items-center gap-2 p-3 text-sm text-muted-foreground">
                        <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Finding similar memories...
                      </div>
                    ) : similarResults.length > 0 ? (
                      <>
                        <p className="text-[10px] text-muted-foreground font-medium px-1 mb-1 flex items-center gap-1">
                          <Sparkles size={10} className="text-primary" aria-hidden="true" /> Similar memories
                        </p>
                        {similarResults.map(sr => {
                          const srCfg = typeConfig[sr.type as keyof typeof typeConfig] || typeConfig.user;
                          const SrIcon = srCfg.icon;
                          return (
                            <Card key={sr.id} className="bg-muted/50 border-dashed">
                              <CardContent className="p-3">
                                <div className="flex items-start gap-2">
                                  <div className={cn('w-6 h-6 rounded-md flex items-center justify-center shrink-0', srCfg.bg)}>
                                    <SrIcon size={12} className={srCfg.color} aria-hidden="true" />
                                  </div>
                                  <p className="text-xs leading-relaxed flex-1">{sr.content}</p>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <div className="w-12 h-1.5 bg-muted rounded-full overflow-hidden">
                                      <div
                                        className={cn(
                                          'h-full rounded-full',
                                          sr.score > 0.7 ? 'bg-emerald-500' : sr.score > 0.4 ? 'bg-amber-500' : 'bg-red-400',
                                        )}
                                        style={{ width: `${sr.score * 100}%` }}
                                      />
                                    </div>
                                    <span className="text-[9px] font-mono text-muted-foreground">{(sr.score * 100).toFixed(0)}%</span>
                                  </div>
                                </div>
                              </CardContent>
                            </Card>
                          );
                        })}
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground p-2">No similar memories found.</p>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* ── Pagination ──────────────────────────────────────── */}
      {!loading && displayMemories.length > PAGE_SIZE && (
        <div className="flex items-center justify-between mt-6">
          <p className="text-xs text-muted-foreground">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, displayMemories.length)} of {displayMemories.length}
          </p>
          <nav className="flex items-center gap-1" aria-label="Memory pagination">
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
                  <Button key={item} variant={item === safePage ? 'default' : 'outline'} size="sm" className="h-7 w-7 p-0 text-xs" onClick={() => setPage(item)} aria-label={`Page ${item}`} aria-current={item === safePage ? 'page' : undefined}>
                    {item}
                  </Button>
                )
              )}
            <Button variant="outline" size="sm" className="h-7 w-7 p-0" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)} aria-label="Next page">
              <ChevronRight size={14} aria-hidden="true" />
            </Button>
          </nav>
        </div>
      )}
    </div>
  );
}
