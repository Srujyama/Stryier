import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GitBranch, Plus, Play, Shield, DollarSign, Trash2, Clock, Bot, ArrowRight, AlertCircle, Check } from 'lucide-react';
import { useApi } from '../api/useApi';
import type { WorkflowOut } from '../api/client';
import clsx from 'clsx';

export default function WorkflowsPage() {
  const [items, setItems] = useState<WorkflowOut[]>([]);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);
  const [creating, setCreating] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const api = useApi();

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 4000);
  };

  const fetchAll = () => {
    setLoading(true);
    api.workflows.list().then(setItems).finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchAll(); }, []);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    setCreating(true);
    try {
      const wf = await api.workflows.create({
        name: newName,
        description: newDesc,
        canvas_data: { nodes: [], edges: [] },
      });
      setShowCreate(false);
      setNewName('');
      setNewDesc('');
      navigate(`/workflows/${wf.id}`);
    } catch (err) {
      showToast('error', (err as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleRun = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setRunningId(id);
    try {
      await api.workflows.run(id);
      showToast('success', 'Workflow run started');
      fetchAll();
    } catch (err) {
      showToast('error', (err as Error).message);
    } finally {
      setRunningId(null);
    }
  };

  const deleteWorkflow = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setDeletingId(id);
    try {
      await api.workflows.delete(id);
      fetchAll();
    } catch (err) {
      showToast('error', (err as Error).message);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto">
      {/* Toast */}
      {toast && (
        <div className={clsx(
          'fixed top-4 right-4 z-50 flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium shadow-lg animate-fade-in',
          toast.type === 'success' ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400' : 'bg-red-500/10 border border-red-500/20 text-red-400',
        )}>
          {toast.type === 'success' ? <Check size={14} /> : <AlertCircle size={14} />}
          {toast.message}
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-8 animate-fade-in">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-3">
            <div className="w-9 h-9 bg-gradient-to-br from-indigo-500 to-violet-600 rounded-xl flex items-center justify-center shadow-lg shadow-indigo-600/20">
              <GitBranch size={16} className="text-white" />
            </div>
            Workflows
          </h1>
          <p className="text-sm text-zinc-500 mt-1 ml-12">Build, deploy, and manage your AI agent workflows</p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="flex items-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all"
        >
          <Plus size={16} />
          New Workflow
        </button>
      </div>

      {/* Create dialog */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 animate-fade-in">
          <div className="bg-zinc-900 border border-white/10 rounded-2xl p-6 w-full max-w-md shadow-2xl animate-scale-in">
            <h2 className="text-lg font-bold text-white mb-4">Create New Workflow</h2>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-1.5">Name</label>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white placeholder-zinc-600 focus:ring-2 focus:ring-violet-500 outline-none"
                  placeholder="e.g., Customer Refund Agent"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-zinc-400 mb-1.5">Description</label>
                <textarea
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white placeholder-zinc-600 focus:ring-2 focus:ring-violet-500 outline-none resize-none"
                  rows={2}
                  placeholder="What does this workflow do?"
                />
              </div>
            </div>
            <div className="flex gap-2 mt-5">
              <button onClick={handleCreate} disabled={creating || !newName.trim()} className="flex-1 bg-gradient-to-r from-violet-600 to-indigo-600 text-white py-2.5 rounded-xl font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2">
                {creating ? <><div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" /> Creating...</> : 'Create'}
              </button>
              <button onClick={() => setShowCreate(false)} disabled={creating} className="flex-1 bg-zinc-800 text-zinc-300 py-2.5 rounded-xl font-medium hover:bg-zinc-700 transition-colors disabled:opacity-50">
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {loading && (
        <div className="flex items-center justify-center h-64">
          <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {!loading && items.length === 0 ? (
        <div className="text-center py-20 animate-fade-in">
          <div className="w-16 h-16 bg-zinc-800 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <GitBranch size={28} className="text-zinc-600" />
          </div>
          <h3 className="text-lg font-semibold text-white mb-2">No workflows yet</h3>
          <p className="text-sm text-zinc-500 mb-8 max-w-md mx-auto">
            Create your first AI agent workflow or start from a battle-tested template
          </p>
          <div className="flex gap-3 justify-center">
            <button onClick={() => setShowCreate(true)} className="flex items-center gap-2 bg-gradient-to-r from-violet-600 to-indigo-600 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all">
              <Plus size={16} /> Create Workflow
            </button>
            <button onClick={() => navigate('/templates')} className="flex items-center gap-2 bg-zinc-800 text-zinc-300 px-5 py-2.5 rounded-xl text-sm font-medium hover:bg-zinc-700 border border-white/5 transition-colors">
              Browse Templates <ArrowRight size={14} />
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((wf, i) => {
            const nodeCount = wf.canvas_data?.nodes?.length || 0;
            const hitlCount = wf.canvas_data?.nodes?.filter((n) => n.data.requiresApproval).length || 0;
            const aiCount = wf.canvas_data?.nodes?.filter((n) => ['ai_action', 'ai_decision', 'ai_transform'].includes(n.data.type)).length || 0;
            return (
              <div
                key={wf.id}
                onClick={() => navigate(`/workflows/${wf.id}`)}
                className="group bg-zinc-900/50 border border-white/5 rounded-2xl p-5 hover:border-violet-500/20 hover:shadow-lg hover:shadow-violet-600/5 transition-all cursor-pointer animate-fade-in-up"
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <div className="flex items-start justify-between mb-4">
                  <div className="flex-1 min-w-0">
                    <h3 className="font-semibold text-white group-hover:text-violet-300 transition-colors truncate">
                      {wf.name}
                    </h3>
                    <p className="text-xs text-zinc-600 mt-1 line-clamp-2">{wf.description || 'No description'}</p>
                  </div>
                  <span className={clsx(
                    'text-[10px] px-2 py-1 rounded-full font-semibold border shrink-0 ml-2',
                    wf.is_active ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' : 'bg-zinc-800 text-zinc-500 border-zinc-700'
                  )}>
                    {wf.is_active ? 'Active' : 'Draft'}
                  </span>
                </div>

                {/* Stats */}
                <div className="flex items-center gap-3 text-[11px] text-zinc-500 mb-4">
                  <span className="flex items-center gap-1">
                    <GitBranch size={11} /> {nodeCount} nodes
                  </span>
                  {aiCount > 0 && (
                    <span className="flex items-center gap-1 text-indigo-400">
                      <Bot size={11} /> {aiCount} AI
                    </span>
                  )}
                  {hitlCount > 0 && (
                    <span className="flex items-center gap-1 text-amber-400">
                      <Shield size={11} /> {hitlCount}
                    </span>
                  )}
                  <span className="flex items-center gap-1">
                    <DollarSign size={11} /> ${wf.budget_limit_per_run.toFixed(2)}
                  </span>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={(e) => handleRun(wf.id, e)}
                    disabled={runningId === wf.id}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs rounded-lg hover:bg-emerald-500/20 font-medium transition-colors disabled:opacity-50"
                  >
                    {runningId === wf.id ? <><div className="w-3 h-3 border-2 border-emerald-400/30 border-t-emerald-400 rounded-full animate-spin" /> Running...</> : <><Play size={11} /> Run</>}
                  </button>
                  <span className="flex items-center gap-1 text-[10px] text-zinc-600 ml-auto">
                    <Clock size={10} />
                    {new Date(wf.updated_at).toLocaleDateString()}
                  </span>
                  <button
                    onClick={(e) => deleteWorkflow(wf.id, e)}
                    disabled={deletingId === wf.id}
                    className="p-1.5 text-zinc-700 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors disabled:opacity-50"
                  >
                    {deletingId === wf.id ? <div className="w-3 h-3 border-2 border-red-400/30 border-t-red-400 rounded-full animate-spin" /> : <Trash2 size={13} />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
