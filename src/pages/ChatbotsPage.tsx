import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bot, Plus, Loader2, Search, Trash2, MessageSquare, Sparkles } from 'lucide-react';
import { guardDemo } from '../lib/demoGuard';
import { auth } from '../lib/firebase';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Input } from '../components/ui/input';
import { Textarea } from '../components/ui/textarea';

interface Chatbot {
  id: string;
  name: string;
  instructions: string;
  model: string;
  is_active: boolean;
  conversation_count: number;
  created_at: string;
}

const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Not authenticated');
  const res = await fetch(`${backendUrl}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error(body || `Request failed (${res.status})`);
  }
  return res.json();
}

export default function ChatbotsPage() {
  const [items, setItems] = useState<Chatbot[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newInstructions, setNewInstructions] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [showCopilot, setShowCopilot] = useState(false);
  const [copilotPrompt, setCopilotPrompt] = useState('');
  const [copilotLoading, setCopilotLoading] = useState(false);
  const navigate = useNavigate();

  const handleCopilotGenerate = async () => {
    if (!copilotPrompt.trim()) return;
    setCopilotLoading(true);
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
      if (import.meta.env.DEV) console.error('[Copilot] generate failed:', e);
    } finally {
      setCopilotLoading(false);
    }
  };

  const fetchAll = () => {
    setLoading(true);
    apiFetch<Chatbot[]>('/api/chatbots')
      .then(setItems)
      .catch((e) => {
        if (import.meta.env.DEV) console.warn('[Chatbots] fetch failed:', e);
        setItems([]);
      })
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchAll(); }, []);

  const filteredItems = searchQuery.trim()
    ? items.filter(c =>
        c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        c.instructions.toLowerCase().includes(searchQuery.toLowerCase())
      )
    : items;

  const handleCreate = async () => {
    if (!guardDemo('create chatbots')) return;
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const chatbot = await apiFetch<Chatbot>('/api/chatbots', {
        method: 'POST',
        body: JSON.stringify({ name: newName, instructions: newInstructions }),
      });
      setShowCreate(false);
      setNewName('');
      setNewInstructions('');
      navigate(`/chatbots/${chatbot.id}`);
    } finally {
      setCreating(false);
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
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground">Chatbots</h1>
          <p className="text-muted-foreground mt-1">Build, deploy, and manage AI chatbots for your users</p>
        </div>
        <div className="flex items-center gap-3">
          <Button variant="outline" onClick={() => { if (!guardDemo('use AI Copilot')) return; setShowCopilot(true); }} className="gap-1.5 transition-colors">
            <Sparkles size={14} className="text-primary" /> AI Copilot
          </Button>
          <Button onClick={() => setShowCreate(true)} className="gap-1.5 shadow-sm">
            <Plus size={14} /> New Chatbot
          </Button>
        </div>
      </div>

      {/* Search bar */}
      <div className="relative mb-8">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={searchQuery}
          onChange={e => setSearchQuery(e.target.value)}
          placeholder="Search chatbots by name or instructions..."
          className="pl-9"
        />
      </div>

      {/* Create dialog */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4">
            <div className="p-6">
              <h2 className="text-lg font-semibold text-foreground mb-4">New Chatbot</h2>
              <div className="space-y-3">
                <Input
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  placeholder="Chatbot name"
                  autoFocus
                />
                <Textarea
                  value={newInstructions}
                  onChange={e => setNewInstructions(e.target.value)}
                  placeholder="Instructions (system prompt, persona, behavior...)"
                  rows={4}
                />
              </div>
              <div className="flex gap-2 mt-5">
                <Button onClick={handleCreate} disabled={creating || !newName.trim()} className="flex-1">
                  {creating ? <><Loader2 size={14} className="animate-spin" /> Creating...</> : 'Create'}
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
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setConfirmDeleteId(null)}>
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4" onClick={e => e.stopPropagation()}>
            <div className="p-6">
              <div className="flex items-center gap-3 mb-4">
                <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                  <Trash2 size={18} className="text-destructive" />
                </div>
                <div>
                  <h2 className="text-lg font-semibold text-foreground">Delete chatbot</h2>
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
                  <Trash2 size={14} /> Delete
                </Button>
                <Button variant="outline" onClick={() => setConfirmDeleteId(null)} className="flex-1">
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-20">
          <Loader2 size={20} className="animate-spin text-muted-foreground" />
        </div>
      ) : items.length === 0 ? (
        <div className="text-center py-20">
          <Bot size={28} className="text-muted-foreground/30 mx-auto mb-4" />
          <h3 className="text-lg font-semibold text-foreground mb-2">No chatbots yet</h3>
          <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
            Create your first AI chatbot to embed on your website or app
          </p>
          <Button onClick={() => setShowCreate(true)} className="gap-1.5 shadow-sm">
            <Plus size={14} /> Create chatbot
          </Button>
        </div>
      ) : (
        <div className="space-y-0 bg-card border border-border rounded-xl overflow-hidden">
          {/* Table header */}
          <div className="grid grid-cols-12 gap-4 px-5 py-3 text-xs text-muted-foreground uppercase tracking-widest font-medium border-b border-border bg-muted/50">
            <div className="col-span-4">Name</div>
            <div className="col-span-2">Status</div>
            <div className="col-span-2">Conversations</div>
            <div className="col-span-2">Model</div>
            <div className="col-span-2 text-right">Actions</div>
          </div>
          {filteredItems.map((chatbot, i) => (
            <div
              key={chatbot.id}
              onClick={() => navigate(`/chatbots/${chatbot.id}`)}
              className="grid grid-cols-12 gap-4 px-5 py-4 border-b border-border last:border-b-0 hover:bg-accent/50 cursor-pointer transition-colors animate-fade-in"
              style={{ animationDelay: `${i * 30}ms` }}
            >
              <div className="col-span-4 min-w-0 flex items-center gap-3">
                <div className="w-9 h-9 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
                  <Bot size={15} className="text-primary" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-foreground truncate">{chatbot.name}</p>
                  <p className="text-xs text-muted-foreground truncate mt-0.5">
                    {chatbot.instructions ? chatbot.instructions.slice(0, 60) + (chatbot.instructions.length > 60 ? '...' : '') : 'No instructions'}
                  </p>
                </div>
              </div>
              <div className="col-span-2 flex items-center">
                <Badge variant={chatbot.is_active ? 'success' : 'secondary'}>
                  {chatbot.is_active ? 'Active' : 'Inactive'}
                </Badge>
              </div>
              <div className="col-span-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                <MessageSquare size={12} />
                {chatbot.conversation_count ?? 0}
              </div>
              <div className="col-span-2 flex items-center text-xs text-muted-foreground font-mono">
                {chatbot.model || 'claude-sonnet-4-20250514'}
              </div>
              <div className="col-span-2 flex items-center justify-end gap-1">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={(e) => handleDeleteClick(chatbot.id, e)}
                  disabled={deletingId === chatbot.id}
                  className="text-muted-foreground hover:text-destructive transition-colors"
                  title="Delete"
                >
                  {deletingId === chatbot.id ? <Loader2 size={12} className="animate-spin" /> : <Trash2 size={12} />}
                </Button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* AI Copilot dialog */}
      {showCopilot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50">
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md mx-4 p-6">
            <div className="flex items-center gap-2 mb-4">
              <Sparkles size={16} className="text-primary" />
              <h2 className="text-sm font-semibold text-foreground">AI Copilot</h2>
            </div>
            <textarea
              value={copilotPrompt}
              onChange={e => setCopilotPrompt(e.target.value)}
              placeholder="Describe the chatbot you want to build..."
              rows={3}
              className="w-full px-3 py-2 bg-muted/50 border border-border rounded-lg text-sm text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-ring outline-none resize-none mb-4 transition-colors"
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
