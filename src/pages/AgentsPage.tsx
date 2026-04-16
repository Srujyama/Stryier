import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bot, Plus, Loader2, Search, Trash2, Clock, Cpu, Plug, Sparkles, ChevronLeft, ChevronRight, ArrowUpDown, Download, Copy } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { authedFetch as apiFetch } from '../lib/authedFetch';
import AiKeyGate from '../components/common/AiKeyGate';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';
import { cn } from '../lib/utils';

interface Agent {
  id: string;
  name: string;
  goal: string;
  instructions: string;
  model: string;
  status: 'idle' | 'running' | 'error';
  enabled_tools: string[];
  require_approval: boolean;
  max_actions: number;
  cost_limit: number;
  last_run_at: string | null;
  created_at: string;
}

function formatRelativeTime(iso: string | null) {
  if (!iso) return 'Never';
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60000) return 'Just now';
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  if (diff < 172800000) return 'Yesterday';
  return `${Math.floor(diff / 86400000)}d ago`;
}

export default function AgentsPage() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newGoal, setNewGoal] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<string | null>(null);
  const [showCopilot, setShowCopilot] = useState(false);
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const [copilotError, setCopilotError] = useState<string | null>(null);
  const [sortBy, setSortBy] = useState<'newest' | 'name' | 'last_run'>('newest');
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
      const config = await apiFetch<Record<string, unknown>>('/api/agents/generate', {
        method: 'POST',
        body: JSON.stringify({ description: copilotPrompt }),
      });
      const agent = await apiFetch<Agent>('/api/agents', {
        method: 'POST',
        body: JSON.stringify(config),
      });
      setShowCopilot(false);
      setCopilotPrompt('');
      navigate(`/agents/${agent.id}`);
    } catch (e) {
      setCopilotError((e as Error).message || 'Failed to generate agent');
      if (import.meta.env.DEV) console.error('[Copilot] generate failed:', e);
    } finally {
      setCopilotLoading(false);
    }
  };

  const fetchAgents = () => {
    setLoading(true);
    setError(null);
    apiFetch<{ agents: Agent[]; total: number } | Agent[]>('/api/agents')
      .then(res => {
        const list = Array.isArray(res) ? res : res.agents ?? [];
        if (list.length > 0) { setAgents(list); return; }
        import('../api/firestoreApi').then(({ getAllDocs }) => getAllDocs<Agent>('agents')).then(docs => { if (docs.length > 0) setAgents(docs); }).catch(() => {});
      })
      .catch((e: Error) => {
        setError(e.message || 'Failed to load agents');
        setAgents([]);
        import('../api/firestoreApi').then(({ getAllDocs }) => getAllDocs<Agent>('agents')).then(docs => { if (docs.length > 0) { setAgents(docs); setError(null); } }).catch(() => {});
        if (import.meta.env.DEV) console.error('[AgentsPage] Fetch error:', e);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchAgents(); }, []);

  // Reset page when filters/sort change
  useEffect(() => { setPage(1); }, [searchQuery, statusFilter, sortBy]);

  const sortedFilteredAgents = agents.filter(a => {
    if (statusFilter && a.status !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      return (a.name || '').toLowerCase().includes(q) || (a.goal || '').toLowerCase().includes(q);
    }
    return true;
  }).sort((a, b) => {
    switch (sortBy) {
      case 'name': return a.name.localeCompare(b.name);
      case 'last_run': return (b.last_run_at || '').localeCompare(a.last_run_at || '');
      default: return (b.created_at || '').localeCompare(a.created_at || '');
    }
  });

  const totalPages = Math.max(1, Math.ceil(sortedFilteredAgents.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const filteredAgents = sortedFilteredAgents.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const statusCounts = {
    all: agents.length,
    idle: agents.filter(a => a.status === 'idle').length,
    running: agents.filter(a => a.status === 'running').length,
    error: agents.filter(a => a.status === 'error').length,
  };

  const [createError, setCreateError] = useState<string | null>(null);

  const handleCreate = async () => {
    if (!guardDemo('create agents')) return;
    if (!newName.trim()) return;
    setCreating(true);
    setCreateError(null);
    try {
      const agent = await apiFetch<Agent>('/api/agents', {
        method: 'POST',
        body: JSON.stringify({ name: newName, goal: newGoal }),
      });
      setShowCreate(false);
      setNewName('');
      setNewGoal('');
      navigate(`/agents/${agent.id}`);
    } catch (e) {
      setCreateError((e as Error).message || 'Failed to create agent');
      if (import.meta.env.DEV) console.error('[AgentsPage] Create error:', e);
    } finally {
      setCreating(false);
    }
  };

  const handleDeleteClick = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setConfirmDeleteId(id);
  };

  const handleDeleteConfirm = async () => {
    if (!guardDemo('delete agents')) return;
    if (!confirmDeleteId) return;
    setDeletingId(confirmDeleteId);
    setConfirmDeleteId(null);
    try {
      await apiFetch(`/api/agents/${confirmDeleteId}`, { method: 'DELETE' });
      fetchAgents();
    } catch (e) {
      setError(`Failed to delete agent: ${(e as Error).message || 'Unknown error'}`);
      if (import.meta.env.DEV) console.error('[AgentsPage] Delete error:', e);
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportAgents = () => {
    const data = sortedFilteredAgents;
    if (data.length === 0) return;
    const headers = ['Name', 'Goal', 'Model', 'Status', 'Tools', 'Require Approval', 'Max Actions', 'Cost Limit', 'Last Run', 'Created'];
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = data.map(a => [
      esc(a.name),
      esc(a.goal),
      esc(a.model),
      esc(a.status),
      esc((a.enabled_tools || []).join(', ')),
      esc(a.require_approval ? 'Yes' : 'No'),
      a.max_actions ?? '',
      a.cost_limit ?? '',
      esc(a.last_run_at ? new Date(a.last_run_at).toLocaleString() : ''),
      esc(a.created_at ? new Date(a.created_at).toLocaleString() : ''),
    ].join(','));
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `agents-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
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
    if (!guardDemo('delete agents')) return;
    if (selectedIds.size === 0) return;
    setBulkDeleting(true);
    try {
      await Promise.all([...selectedIds].map(id =>
        apiFetch(`/api/agents/${id}`, { method: 'DELETE' })
      ));
      setSelectedIds(new Set());
      fetchAgents();
    } catch (e) {
      setError(`Bulk delete failed: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setBulkDeleting(false);
    }
  };

  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);

  const handleDuplicate = async (agent: Agent, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!guardDemo('duplicate agents')) return;
    setDuplicatingId(agent.id);
    try {
      await apiFetch<Agent>(`/api/agents/${agent.id}/duplicate`, { method: 'POST' });
      fetchAgents();
    } catch (e) {
      setError(`Failed to duplicate: ${(e as Error).message || 'Unknown error'}`);
    } finally {
      setDuplicatingId(null);
    }
  };

  const statusConfig = (s: string) => {
    if (s === 'running') return { variant: 'info' as const, dot: 'bg-blue-400', label: 'Running' };
    if (s === 'error') return { variant: 'destructive' as const, dot: 'bg-red-400', label: 'Error' };
    return { variant: 'secondary' as const, dot: 'bg-muted-foreground/50', label: 'Idle' };
  };

  return (
    <div className="p-4 sm:p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      <AiKeyGate>{null}</AiKeyGate>
      {/* Page header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center shrink-0">
            <Bot size={20} className="text-primary" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Agents</h1>
            <p className="text-xs sm:text-sm text-muted-foreground">Autonomous AI teammates that act across your apps</p>
          </div>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {sortedFilteredAgents.length > 0 && (
            <Button variant="outline" size="sm" onClick={handleExportAgents} className="gap-1.5">
              <Download size={14} aria-hidden="true" /> <span className="hidden sm:inline">Export</span> ({sortedFilteredAgents.length})
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={() => { if (!guardDemo('use AI Copilot')) return; setShowCopilot(true); }} className="gap-1.5">
            <Sparkles size={14} className="text-primary" aria-hidden="true" /> <span className="hidden sm:inline">AI</span> Copilot
          </Button>
          <Button size="sm" onClick={() => setShowCreate(true)} className="gap-1.5">
            <Plus size={14} aria-hidden="true" /> New Agent
          </Button>
        </div>
      </div>

      {/* Search + Sort */}
      <div className="flex flex-col sm:flex-row gap-2 mb-4">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="Search agents..."
            aria-label="Search agents"
            className="pl-9"
          />
        </div>
        <div className="relative shrink-0">
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as typeof sortBy)}
            aria-label="Sort agents"
            className="h-9 w-full sm:w-auto pl-8 pr-3 rounded-lg border bg-background text-sm text-foreground appearance-none cursor-pointer hover:border-muted-foreground/50 transition-colors"
          >
            <option value="newest">Newest</option>
            <option value="name">Name A–Z</option>
            <option value="last_run">Last Run</option>
          </select>
          <ArrowUpDown size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
        </div>
      </div>

      {/* Status filter tabs */}
      {agents.length > 0 && (
        <div className="flex gap-1 mb-8 overflow-x-auto" role="radiogroup" aria-label="Filter agents by status">
          {([
            { key: null, label: 'All', count: statusCounts.all },
            { key: 'idle', label: 'Idle', count: statusCounts.idle },
            { key: 'running', label: 'Running', count: statusCounts.running },
            { key: 'error', label: 'Error', count: statusCounts.error },
          ] as const).map(tab => (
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
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" role="dialog" aria-modal="true" aria-labelledby="create-agent-title" onClick={() => { setShowCreate(false); setNewName(''); setNewGoal(''); }}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
                  <Bot size={20} className="text-primary" aria-hidden="true" />
                </div>
                <h2 id="create-agent-title" className="text-lg font-semibold">New Agent</h2>
              </div>
              <div className="space-y-3">
                <Input
                  value={newName}
                  onChange={e => { setNewName(e.target.value); setCreateError(null); }}
                  placeholder="Agent name (e.g. Sales Outreach Bot)"
                  autoFocus
                />
                <Textarea
                  value={newGoal}
                  onChange={e => setNewGoal(e.target.value)}
                  placeholder="What should this agent accomplish?"
                  rows={3}
                />
                {createError && <p role="alert" className="text-xs text-destructive">{createError}</p>}
              </div>
              <div className="flex gap-2 mt-5">
                <Button onClick={handleCreate} disabled={creating || !newName.trim()} className="flex-1">
                  {creating ? <><Loader2 size={14} className="animate-spin" aria-hidden="true" /> Creating...</> : 'Create Agent'}
                </Button>
                <Button variant="outline" onClick={() => setShowCreate(false)} disabled={creating} className="flex-1">
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Delete confirmation */}
      {confirmDeleteId && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" role="alertdialog" aria-modal="true" aria-labelledby="delete-agent-title" onClick={() => setConfirmDeleteId(null)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" aria-hidden="true" />
                </div>
                <div>
                  <h2 id="delete-agent-title" className="text-lg font-semibold">Delete agent</h2>
                  <p className="text-xs text-muted-foreground">
                    {agents.find(a => a.id === confirmDeleteId)?.name || 'This agent'}
                  </p>
                </div>
              </div>
              <p className="text-sm text-muted-foreground mb-5">
                Are you sure you want to delete this agent? This will also delete all run history and cannot be undone.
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

      {/* Error state */}
      {error && !loading && (
        <div className="flex flex-col items-center justify-center py-16 text-muted-foreground">
          <div className="w-14 h-14 rounded-2xl bg-destructive/10 flex items-center justify-center mb-3">
            <Bot size={24} className="text-destructive" aria-hidden="true" />
          </div>
          <p className="text-sm font-medium text-foreground">Failed to load agents</p>
          <p className="text-xs mt-1" role="alert">{error}</p>
          <Button size="sm" variant="outline" onClick={fetchAgents} className="mt-4 rounded-lg">Try again</Button>
        </div>
      )}

      {/* Loading state */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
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
      ) : agents.length === 0 ? (
        /* Empty state */
        <div className="text-center py-20">
          <Bot size={48} className="text-muted-foreground/20 mx-auto mb-4" aria-hidden="true" />
          <h3 className="text-lg font-semibold mb-2">No agents yet</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-md mx-auto">
            Agents are autonomous AI assistants that can use tools, remember context, and take actions. Example: a support agent that reads tickets, looks up orders, and drafts responses.
          </p>
          <Button onClick={() => setShowCreate(true)}>
            <Plus size={14} aria-hidden="true" /> Create Agent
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
        {sortedFilteredAgents.length > 1 && selectedIds.size === 0 && (
          <div className="flex items-center mb-3">
            <button onClick={() => setSelectedIds(new Set(sortedFilteredAgents.map(a => a.id)))} className="text-xs text-muted-foreground hover:text-foreground transition-colors">
              Select all ({sortedFilteredAgents.length})
            </button>
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {filteredAgents.length === 0 && sortedFilteredAgents.length === 0 && (
            <div className="col-span-full text-center py-12 text-muted-foreground">
              <Search size={32} className="mx-auto mb-3 opacity-30" aria-hidden="true" />
              <p className="text-sm font-medium">No agents match your filters</p>
              <p className="text-xs mt-1">Try adjusting your search or status filter</p>
            </div>
          )}
          {filteredAgents.map((agent, i) => {
            const sc = statusConfig(agent.status);
            return (
              <Card
                key={agent.id}
                className={`group cursor-pointer rounded-xl border p-5 space-y-3 hover:-translate-y-0.5 hover:shadow-md transition-all duration-200 animate-fade-in ${agent.status === 'running' ? 'border-l-2 border-l-blue-500' : agent.status === 'error' ? 'border-l-2 border-l-red-500' : ''}`}
                style={{ animationDelay: `${i * 40}ms` }}
                onClick={() => navigate(`/agents/${agent.id}`)}
              >
                {/* Card header */}
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3 min-w-0">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(agent.id)}
                      onChange={() => {/* handled by onClick */}}
                      onClick={e => toggleSelect(agent.id, e)}
                      aria-label={`Select agent ${agent.name}`}
                      className="w-4 h-4 rounded border-border accent-primary shrink-0 cursor-pointer"
                    />
                    <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                      <Bot size={16} className="text-primary" aria-hidden="true" />
                    </div>
                    <h3 className="text-sm font-semibold truncate">{agent.name}</h3>
                  </div>
                  <Badge variant={sc.variant} className="text-[10px] shrink-0 flex items-center gap-1 capitalize">
                    <span className={`w-1.5 h-1.5 rounded-full ${sc.dot}`} />
                    {sc.label}
                  </Badge>
                </div>

                {/* Card body */}
                <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                  {agent.goal || 'No goal defined'}
                </p>

                {/* Card footer */}
                <div className="border-t border-border pt-3 flex items-center justify-between">
                  <div className="flex items-center gap-2 sm:gap-3 text-[11px] text-muted-foreground flex-wrap">
                    <span className="flex items-center gap-1">
                      <Clock size={10} aria-hidden="true" /> {formatRelativeTime(agent.last_run_at)}
                    </span>
                    <span className="flex items-center gap-1 hidden sm:flex">
                      <Cpu size={10} aria-hidden="true" /> {agent.model || 'gpt-4o'}
                    </span>
                    <span className="flex items-center gap-1">
                      <Plug size={10} aria-hidden="true" /> {agent.enabled_tools?.length || 0}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={e => handleDuplicate(agent, e)}
                      disabled={duplicatingId === agent.id}
                      aria-label={`Duplicate agent ${agent.name}`}
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-muted-foreground/80"
                    >
                      {duplicatingId === agent.id
                        ? <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                        : <Copy size={12} aria-hidden="true" />}
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={e => handleDeleteClick(agent.id, e)}
                      disabled={deletingId === agent.id}
                      aria-label={`Delete agent ${agent.name}`}
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                    >
                      {deletingId === agent.id
                        ? <Loader2 size={12} className="animate-spin" aria-hidden="true" />
                        : <Trash2 size={12} aria-hidden="true" />}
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
      {!loading && sortedFilteredAgents.length > PAGE_SIZE && (
        <div className="flex items-center justify-between mt-6">
          <p className="text-xs text-muted-foreground">
            Showing {(safePage - 1) * PAGE_SIZE + 1}–{Math.min(safePage * PAGE_SIZE, sortedFilteredAgents.length)} of {sortedFilteredAgents.length}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" role="dialog" aria-modal="true" aria-labelledby="copilot-agent-title" onClick={() => setShowCopilot(false)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4 p-6" onClick={e => e.stopPropagation()}>
            <div className="flex items-center gap-2 mb-4">
              <Sparkles size={16} className="text-primary" aria-hidden="true" />
              <h2 id="copilot-agent-title" className="text-sm font-semibold">AI Copilot</h2>
            </div>
            <textarea
              value={copilotPrompt}
              onChange={e => setCopilotPrompt(e.target.value)}
              placeholder="Describe the agent you want to build..."
              aria-label="Agent description for AI Copilot"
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
