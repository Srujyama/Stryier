import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GitBranch, Plus, Play, Shield, DollarSign, Trash2, Clock } from 'lucide-react';
import { useWorkflowStore } from '../stores/workflowStore';
import { workflows as wfApi } from '../api/client';
import clsx from 'clsx';

export default function WorkflowsPage() {
  const { items, loading, fetchAll, deleteWorkflow, createWorkflow } = useWorkflowStore();
  const navigate = useNavigate();
  const [showCreate, setShowCreate] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const handleCreate = async () => {
    if (!newName.trim()) return;
    const wf = await createWorkflow({
      name: newName,
      description: newDesc,
      canvas_data: { nodes: [], edges: [] },
    });
    setShowCreate(false);
    setNewName('');
    setNewDesc('');
    navigate(`/workflows/${wf.id}`);
  };

  const handleRun = async (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      await wfApi.run(id);
      // Refresh the list
      fetchAll();
    } catch (err) {
      alert((err as Error).message);
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-8">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-indigo-100 rounded-lg">
            <GitBranch size={20} className="text-indigo-600" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Workflows</h1>
            <p className="text-sm text-slate-500">Build, deploy, and manage your AI agent workflows</p>
          </div>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="flex items-center gap-2 bg-indigo-600 text-white px-4 py-2.5 rounded-lg font-medium hover:bg-indigo-700 transition-colors"
        >
          <Plus size={16} />
          New Workflow
        </button>
      </div>

      {/* Create dialog */}
      {showCreate && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50">
          <div className="bg-white rounded-xl p-6 w-full max-w-md shadow-xl">
            <h2 className="text-lg font-semibold text-slate-900 mb-4">Create New Workflow</h2>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Name</label>
                <input
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none"
                  placeholder="e.g., Customer Refund Agent"
                  autoFocus
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
                <textarea
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                  rows={2}
                  placeholder="What does this workflow do?"
                />
              </div>
            </div>
            <div className="flex gap-2 mt-4">
              <button
                onClick={handleCreate}
                className="flex-1 bg-indigo-600 text-white py-2 rounded-lg font-medium hover:bg-indigo-700"
              >
                Create
              </button>
              <button
                onClick={() => setShowCreate(false)}
                className="flex-1 bg-slate-100 text-slate-700 py-2 rounded-lg font-medium hover:bg-slate-200"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Loading */}
      {loading && (
        <div className="flex items-center justify-center h-64">
          <div className="animate-spin w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full" />
        </div>
      )}

      {/* Workflow list */}
      {!loading && items.length === 0 ? (
        <div className="text-center py-16">
          <GitBranch size={48} className="text-slate-300 mx-auto mb-4" />
          <h3 className="text-lg font-medium text-slate-700 mb-2">No workflows yet</h3>
          <p className="text-sm text-slate-500 mb-6">Create your first workflow or start from a template</p>
          <div className="flex gap-3 justify-center">
            <button
              onClick={() => setShowCreate(true)}
              className="bg-indigo-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-indigo-700"
            >
              Create Workflow
            </button>
            <button
              onClick={() => navigate('/templates')}
              className="bg-slate-100 text-slate-700 px-4 py-2 rounded-lg text-sm font-medium hover:bg-slate-200"
            >
              Browse Templates
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {items.map((wf) => {
            const nodeCount = wf.canvas_data?.nodes?.length || 0;
            const hitlCount = wf.canvas_data?.nodes?.filter((n) => n.data.requiresApproval).length || 0;
            return (
              <div
                key={wf.id}
                onClick={() => navigate(`/workflows/${wf.id}`)}
                className="bg-white rounded-xl border border-slate-200 p-5 hover:shadow-md hover:border-indigo-200 transition-all cursor-pointer group"
              >
                <div className="flex items-start justify-between mb-3">
                  <div>
                    <h3 className="font-semibold text-slate-900 group-hover:text-indigo-600 transition-colors">
                      {wf.name}
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5 line-clamp-2">{wf.description || 'No description'}</p>
                  </div>
                  <span className={clsx(
                    'text-xs px-2 py-1 rounded-full font-medium',
                    wf.is_active ? 'bg-emerald-100 text-emerald-700' : 'bg-slate-100 text-slate-600'
                  )}>
                    {wf.is_active ? 'Active' : 'Draft'}
                  </span>
                </div>

                {/* Stats */}
                <div className="flex items-center gap-4 text-xs text-slate-500 mb-4">
                  <span className="flex items-center gap-1">
                    <GitBranch size={12} /> {nodeCount} nodes
                  </span>
                  {hitlCount > 0 && (
                    <span className="flex items-center gap-1 text-amber-600">
                      <Shield size={12} /> {hitlCount} approvals
                    </span>
                  )}
                  <span className="flex items-center gap-1">
                    <DollarSign size={12} /> ${wf.budget_limit_per_run.toFixed(2)}/run
                  </span>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={(e) => handleRun(wf.id, e)}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-emerald-100 text-emerald-700 text-xs rounded-lg hover:bg-emerald-200 font-medium"
                  >
                    <Play size={12} /> Run
                  </button>
                  <span className="flex items-center gap-1 text-xs text-slate-400 ml-auto">
                    <Clock size={12} />
                    {new Date(wf.updated_at).toLocaleDateString()}
                  </span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (confirm('Delete this workflow?')) deleteWorkflow(wf.id);
                    }}
                    className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded"
                  >
                    <Trash2 size={14} />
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
