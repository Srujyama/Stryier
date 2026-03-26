import { useState } from 'react';
import { Database, Search, Plus, Trash2, Clock, User, Bot, Tag, Filter, Brain } from 'lucide-react';
import clsx from 'clsx';

interface MemoryEntry {
  id: string;
  type: 'user' | 'agent' | 'system';
  content: string;
  tags: string[];
  workflow: string;
  created: string;
  relevance: number;
}

const DEMO_MEMORIES: MemoryEntry[] = [
  { id: 'm1', type: 'user', content: 'Acme Corp prefers email over Slack for refund notifications. Contact: sarah@acme.com', tags: ['customer-pref', 'acme-corp'], workflow: 'Customer Refund Agent', created: '2 hours ago', relevance: 0.95 },
  { id: 'm2', type: 'agent', content: 'Order #4821 was flagged for manual review due to amount exceeding $200. Approved by ops team.', tags: ['refund', 'high-value'], workflow: 'Customer Refund Agent', created: '5 hours ago', relevance: 0.88 },
  { id: 'm3', type: 'system', content: 'Claude Haiku performs 23% faster than Sonnet for classification tasks in the moderation pipeline with no accuracy loss.', tags: ['performance', 'model-selection'], workflow: 'Content Moderation', created: '1 day ago', relevance: 0.82 },
  { id: 'm4', type: 'user', content: 'BetaCorp\'s lead scoring threshold should be 70+ (not 80+). They have a lower conversion bar for enterprise deals.', tags: ['lead-scoring', 'betacorp'], workflow: 'Lead Qualification', created: '2 days ago', relevance: 0.79 },
  { id: 'm5', type: 'agent', content: 'Support tickets from *.edu domains are 3x more likely to be feature requests vs bug reports. Route accordingly.', tags: ['pattern', 'routing'], workflow: 'Customer Support Triage', created: '3 days ago', relevance: 0.75 },
  { id: 'm6', type: 'system', content: 'Average cost per refund workflow run dropped from $0.08 to $0.03 after switching classification step to Haiku.', tags: ['cost', 'optimization'], workflow: 'Customer Refund Agent', created: '5 days ago', relevance: 0.71 },
];

export default function MemoryPage() {
  const [memories, setMemories] = useState(DEMO_MEMORIES);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'user' | 'agent' | 'system'>('all');
  const [showAdd, setShowAdd] = useState(false);
  const [newContent, setNewContent] = useState('');
  const [newTags, setNewTags] = useState('');

  const filtered = memories
    .filter(m => filter === 'all' || m.type === filter)
    .filter(m => !search || m.content.toLowerCase().includes(search.toLowerCase()) || m.tags.some(t => t.includes(search.toLowerCase())));

  const handleAdd = () => {
    if (!newContent.trim()) return;
    const entry: MemoryEntry = {
      id: `m${Date.now()}`, type: 'user', content: newContent,
      tags: newTags.split(',').map(t => t.trim()).filter(Boolean),
      workflow: 'Manual', created: 'Just now', relevance: 1.0,
    };
    setMemories([entry, ...memories]);
    setNewContent(''); setNewTags(''); setShowAdd(false);
  };

  const typeIcons = { user: User, agent: Bot, system: Brain };
  const typeColors = { user: 'text-blue-400 bg-blue-500/10 border-blue-500/20', agent: 'text-violet-400 bg-violet-500/10 border-violet-500/20', system: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20' };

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
          { label: 'Total Memories', value: memories.length, color: 'border-blue-500/10' },
          { label: 'User Created', value: memories.filter(m => m.type === 'user').length, color: 'border-blue-500/10' },
          { label: 'Agent Learned', value: memories.filter(m => m.type === 'agent').length, color: 'border-violet-500/10' },
          { label: 'System Insights', value: memories.filter(m => m.type === 'system').length, color: 'border-emerald-500/10' },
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
              <button onClick={handleAdd} className="flex-1 bg-gradient-to-r from-violet-600 to-indigo-600 text-white py-2.5 rounded-xl font-semibold">Save Memory</button>
              <button onClick={() => setShowAdd(false)} className="flex-1 bg-zinc-800 text-zinc-300 py-2.5 rounded-xl font-medium">Cancel</button>
            </div>
          </div>
        </div>
      )}

      {/* Memory List */}
      <div className="space-y-3">
        {filtered.map((m, i) => {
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
                    <span className="text-[10px] text-zinc-600 flex items-center gap-1"><Clock size={8} /> {m.created}</span>
                    <span className="text-[10px] text-zinc-600">· {m.workflow}</span>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="text-xs text-zinc-500 font-mono">{(m.relevance * 100).toFixed(0)}%</span>
                  <button onClick={() => setMemories(memories.filter(x => x.id !== m.id))} className="p-1.5 text-zinc-700 hover:text-red-400 rounded-lg hover:bg-red-500/10 transition-colors">
                    <Trash2 size={12} />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div className="text-center py-16">
          <Database size={40} className="text-zinc-700 mx-auto mb-4" />
          <p className="text-zinc-500">No memories found{search ? ` for "${search}"` : ''}</p>
        </div>
      )}
    </div>
  );
}
