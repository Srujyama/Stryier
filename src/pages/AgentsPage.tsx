import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bot, Plus, Loader2, Search, Trash2, Clock, Cpu, Plug, Sparkles } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { auth } from '../lib/firebase';
import { Button } from '../components/ui/button';
import { Card } from '../components/ui/card';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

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

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const user = auth.currentUser;
  const token = user ? await user.getIdToken() : null;
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`Backend error ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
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
  const [showCopilot, setShowCopilot] = useState(false);
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const navigate = useNavigate();

  const handleCopilotGenerate = async () => {
    if (!copilotPrompt.trim()) return;
    setCopilotLoading(true);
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
      if (import.meta.env.DEV) console.error('[Copilot] generate failed:', e);
    } finally {
      setCopilotLoading(false);
    }
  };

  const fetchAgents = () => {
    setLoading(true);
    setError(null);
    apiFetch<Agent[]>('/api/agents')
      .then(setAgents)
      .catch((e: Error) => {
        setError(e.message || 'Failed to load agents');
        setAgents([]);
        if (import.meta.env.DEV) console.error('[AgentsPage] Fetch error:', e);
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => { fetchAgents(); }, []);

  const filteredAgents = searchQuery.trim()
    ? agents.filter(a =>
        a.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        a.goal.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : agents;

  const handleCreate = async () => {
    if (!guardDemo('create agents')) return;
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const agent = await apiFetch<Agent>('/api/agents', {
        method: 'POST',
        body: JSON.stringify({ name: newName, goal: newGoal }),
      });
      setShowCreate(false);
      setNewName('');
      setNewGoal('');
      navigate(`/agents/${agent.id}`);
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
    } finally {
      setDeletingId(null);
    }
  };

  const statusConfig = (s: string) => {
    if (s === 'running') return { variant: 'info' as const, dot: 'bg-blue-400', label: 'Running' };
    if (s === 'error') return { variant: 'destructive' as const, dot: 'bg-red-400', label: 'Error' };
    return { variant: 'secondary' as const, dot: 'bg-muted-foreground/50', label: 'Idle' };
  };

  return (
    <div className="p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      {/* Page header */}
      <div className="flex items-center justify-between mb-6">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
            <Bot size={20} className="text-primary" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Agents</h1>
            <p className="text-sm text-muted-foreground">Autonomous AI teammates that act across your apps</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => { if (!guardDemo('use AI Copilot')) return; setShowCopilot(true); }} className="gap-1.5">
            <Sparkles size={14} className="text-primary" /> AI Copilot
          </Button>
          <Button onClick={() => setShowCreate(true)} className="gap-1.5">
            <Plus size={14} /> New Agent
          </Button>
        </div>
      </div>

      {/* Search */}
      <div className="relative mb-8">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search agents by name or goal..."
          className="pl-9"
        />
      </div>

      {/* Create dialog */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4">
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center">
                  <Bot size={20} className="text-primary" />
                </div>
                <h2 className="text-lg font-semibold">New Agent</h2>
              </div>
              <div className="space-y-3">
                <Input
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  placeholder="Agent name (e.g. Sales Outreach Bot)"
                  autoFocus
                />
                <Textarea
                  value={newGoal}
                  onChange={e => setNewGoal(e.target.value)}
                  placeholder="What should this agent accomplish?"
                  rows={3}
                />
              </div>
              <div className="flex gap-2 mt-5">
                <Button onClick={handleCreate} disabled={creating || !newName.trim()} className="flex-1">
                  {creating ? <><Loader2 size={14} className="animate-spin" /> Creating...</> : 'Create Agent'}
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
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setConfirmDeleteId(null)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold">Delete agent</h2>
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
                  <Trash2 size={14} /> Delete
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
            <Bot size={24} className="text-destructive" />
          </div>
          <p className="text-sm font-medium text-foreground">Failed to load agents</p>
          <p className="text-xs mt-1">{error}</p>
          <Button size="sm" variant="outline" onClick={fetchAgents} className="mt-4 rounded-lg">Try again</Button>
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
      ) : agents.length === 0 ? (
        /* Empty state */
        <div className="text-center py-20">
          <Bot size={48} className="text-muted-foreground/20 mx-auto mb-4" />
          <h3 className="text-lg font-semibold mb-2">No agents yet</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
            Create your first AI agent to automate tasks across your connected apps
          </p>
          <Button onClick={() => setShowCreate(true)}>
            <Plus size={14} /> Create Agent
          </Button>
        </div>
      ) : (
        /* Card grid */
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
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
                    <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                      <Bot size={16} className="text-primary" />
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
                  <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Clock size={10} /> {formatRelativeTime(agent.last_run_at)}
                    </span>
                    <span className="flex items-center gap-1">
                      <Cpu size={10} /> {agent.model || 'gpt-4o'}
                    </span>
                    <span className="flex items-center gap-1">
                      <Plug size={10} /> {agent.enabled_tools?.length || 0}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={e => handleDeleteClick(agent.id, e)}
                      disabled={deletingId === agent.id}
                      className="h-7 w-7 p-0 text-muted-foreground hover:text-destructive"
                    >
                      {deletingId === agent.id
                        ? <Loader2 size={12} className="animate-spin" />
                        : <Trash2 size={12} />}
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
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
              placeholder="Describe the agent you want to build..."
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
