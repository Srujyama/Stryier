import { useState, useEffect, useCallback } from 'react';
import { Database, Search, Plus, Trash2, Clock, User, Bot, Tag, Brain, AlertCircle } from 'lucide-react';
import { useApi } from '../api/useApi';
import type { MemoryOut } from '../api/client';
import clsx from 'clsx';

export default function MemoryPage() {
  const api = useApi();
  const [memories, setMemories] = useState<MemoryOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'user' | 'agent' | 'system'>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [newContent, setNewContent] = useState('');
  const [newTags, setNewTags] = useState('');
  const [adding, setAdding] = useState(false);

  const fetchMemories = useCallback(async () => {
    try {
      setError(null);
      const items = await api.memory.list({
        type: filter === 'all' ? undefined : filter,
        search: search || undefined,
      });
      setMemories(items);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [filter, search]);

  useEffect(() => {
    setLoading(true);
    fetchMemories();
  }, [fetchMemories]);

  const handleAdd = async () => {
    if (!newContent.trim()) return;
    setAdding(true);
    try {
      await api.memory.create({
        content: newContent,
        type: 'user',
        tags: newTags.split(',').map(t => t.trim()).filter(Boolean),
        workflow_name: 'Manual',
      });
      setNewContent('');
      setNewTags('');
      setShowAdd(false);
      await fetchMemories();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.memory.delete(id);
      setMemories(prev => prev.filter(m => m.id !== id));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const stats = {
    total: memories.length,
    user: memories.filter(m => m.type === 'user').length,
    agent: memories.filter(m => m.type === 'agent').length,
    system: memories.filter(m => m.type === 'system').length,
  };

  const typeIcons = { user: User, agent: Bot, system: Brain };
  const typeColors = {
    user: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
    agent: 'text-violet-400 bg-violet-500/10 border-violet-500/20',
    system: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  };

  const formatDate = (iso: string) => {
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'Just now';
    if (mins < 60) return `${mins}m ago`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    return `${days}d ago`;
  };

  return (
    <div className="p-8 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-8 animate-fade-in">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-3">
            <div className="w-9 h-9 bg-gradient-to-br from-blue-500 to-cyan-600 rounded-xl flex items-center justify-center shadow-lg shadow-blue-600/20">
              <Database size={16} className="text-white" />
            </div>
            Memory
          </h1>
          <p className="text-sm text-zinc-500 mt-1 ml-12">Your agents remember. Every interaction, every preference, every pattern.</p>
        </div>
        <button onClick={() => setShowAdd(true)} className="flex items-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all">
          <Plus size={16} /> Add Memory
        </button>
      </div>

      {/* Error banner */}
      {error && (
        <div className="mb-6 flex items-center gap-2 bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-xl text-sm animate-fade-in">
          <AlertCircle size={16} />
          {error}
          <button onClick={() => setError(null)} className="ml-auto text-red-400/60 hover:text-red-400">Dismiss</button>
        </div>
      )}

      {/* Search + Filters */}
      <div className="flex items-center gap-3 mb-6">
        <div className="flex-1 relative">
          <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search memories, tags, content..."
            className="w-full pl-10 pr-4 py-2.5 bg-zinc-900/50 border border-white/5 rounded-xl text-sm text-white placeholder-zinc-600 focus:ring-2 focus:ring-violet-500 outline-none" />
        </div>
        <div className="flex bg-zinc-900/50 border border-white/5 rounded-xl p-0.5">
          {(['all', 'user', 'agent', 'system'] as const).map(f => (
            <button key={f} onClick={() => setFilter(f)}
              className={clsx('px-3 py-2 text-xs font-medium rounded-lg transition-colors capitalize', filter === f ? 'bg-violet-600 text-white' : 'text-zinc-500 hover:text-zinc-300')}>
              {f}
            </button>
          ))}
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-4 mb-6">
        {[
          { label: 'Total Memories', value: stats.total, color: 'border-blue-500/10' },
          { label: 'User Created', value: stats.user, color: 'border-blue-500/10' },
          { label: 'Agent Learned', value: stats.agent, color: 'border-violet-500/10' },
          { label: 'System Insights', value: stats.system, color: 'border-emerald-500/10' },
        ].map(s => (
          <div key={s.label} className={`bg-zinc-900/50 border ${s.color} rounded-xl p-4`}>
            <p className="text-xs text-zinc-500">{s.label}</p>
            <p className="text-xl font-bold text-white mt-1">{s.value}</p>
          </div>
        ))}
      </div>

      {/* Add Memory Modal */}
      {showAdd && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50">
          <div className="bg-zinc-900 border border-white/10 rounded-2xl p-6 w-full max-w-lg">
            <h2 className="text-lg font-bold text-white mb-4">Add Memory</h2>
            <textarea value={newContent} onChange={e => setNewContent(e.target.value)} rows={4} placeholder="What should your agents remember?"
              className="w-full px-4 py-3 bg-zinc-800/50 border border-white/10 rounded-xl text-white placeholder-zinc-600 focus:ring-2 focus:ring-violet-500 outline-none resize-none mb-3" />
            <input value={newTags} onChange={e => setNewTags(e.target.value)} placeholder="Tags (comma-separated): customer-pref, acme-corp"
              className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-sm text-white placeholder-zinc-600 focus:ring-2 focus:ring-violet-500 outline-none mb-4" />
            <div className="flex gap-2">
              <button onClick={handleAdd} disabled={adding || !newContent.trim()} className="flex-1 bg-gradient-to-r from-violet-600 to-indigo-600 text-white py-2.5 rounded-xl font-semibold disabled:opacity-50">
                {adding ? 'Saving...' : 'Save Memory'}
              </button>
              <button onClick={() => setShowAdd(false)} className="flex-1 bg-zinc-800 text-zinc-300 py-2.5 rounded-xl font-medium">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div className="flex items-center justify-center h-64">
          <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {/* Memory List */}
      {!loading && (
        <div className="space-y-3">
          {memories.map((m, i) => {
            const Icon = typeIcons[m.type];
            return (
              <div key={m.id} className="bg-zinc-900/50 border border-white/5 rounded-xl p-5 hover:border-white/10 transition-all animate-fade-in-up" style={{ animationDelay: `${i * 40}ms` }}>
                <div className="flex items-start gap-4">
                  <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 border ${typeColors[m.type]}`}>
                    <Icon size={14} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-zinc-200 leading-relaxed mb-2">{m.content}</p>
                    <div className="flex items-center gap-3 flex-wrap">
                      {m.tags.map(t => (
                        <span key={t} className="flex items-center gap-1 text-[10px] bg-zinc-800 text-zinc-400 px-2 py-0.5 rounded-full border border-white/5">
                          <Tag size={8} /> {t}
                        </span>
                      ))}
                      <span className="text-[10px] text-zinc-600 flex items-center gap-1"><Clock size={8} /> {formatDate(m.created_at)}</span>
                      <span className="text-[10px] text-zinc-600">· {m.workflow_name}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs text-zinc-500 font-mono">{(m.relevance * 100).toFixed(0)}%</span>
                    <button onClick={() => handleDelete(m.id)} className="p-1.5 text-zinc-700 hover:text-red-400 rounded-lg hover:bg-red-500/10 transition-colors">
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!loading && memories.length === 0 && (
        <div className="text-center py-16">
          <Database size={40} className="text-zinc-700 mx-auto mb-4" />
          <p className="text-zinc-500">No memories found{search ? ` for "${search}"` : ''}</p>
        </div>
      )}
    </div>
  );
}
