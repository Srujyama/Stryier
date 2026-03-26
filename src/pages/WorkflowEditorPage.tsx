import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Play, Settings } from 'lucide-react';
import { useWorkflowStore } from '../stores/workflowStore';
import { workflows as wfApi, type CanvasNode, type CanvasEdge } from '../api/client';
import WorkflowCanvas from '../components/workflow/WorkflowCanvas';

export default function WorkflowEditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { current, fetchOne, updateWorkflow } = useWorkflowStore();
  const [saving, setSaving] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [name, setName] = useState('');
  const [monthlyBudget, setMonthlyBudget] = useState(50);

  useEffect(() => {
    if (id) fetchOne(id);
  }, [id, fetchOne]);

  useEffect(() => {
    if (current) {
      setName(current.name);
      setMonthlyBudget(current.monthly_budget);
    }
  }, [current]);

  const handleSave = async (nodes: CanvasNode[], edges: CanvasEdge[], budgetLimit: number) => {
    if (!id) return;
    setSaving(true);
    try {
      await updateWorkflow(id, {
        canvas_data: { nodes, edges },
        budget_limit_per_run: budgetLimit,
        name,
        monthly_budget: monthlyBudget,
      });
    } finally {
      setSaving(false);
    }
  };

  const handleRun = async () => {
    if (!id) return;
    try {
      const run = await wfApi.run(id);
      alert(`Workflow started! Run ID: ${run.id}\nStatus: ${run.status}`);
    } catch (err) {
      alert((err as Error).message);
    }
  };

  if (!current) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="animate-spin w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full" />
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col">
      {/* Header bar */}
      <div className="bg-white border-b border-slate-200 px-4 py-3 flex items-center gap-4">
        <button
          onClick={() => navigate('/workflows')}
          className="p-1.5 hover:bg-slate-100 rounded-lg text-slate-500"
        >
          <ArrowLeft size={18} />
        </button>

        <div className="flex-1">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="text-lg font-semibold text-slate-900 bg-transparent border-none outline-none w-full"
          />
          <p className="text-xs text-slate-500">{current.description || 'Click to edit on canvas'}</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowSettings(!showSettings)}
            className="flex items-center gap-1.5 px-3 py-2 text-sm text-slate-600 hover:bg-slate-100 rounded-lg"
          >
            <Settings size={14} />
            Settings
          </button>
          <button
            onClick={handleRun}
            className="flex items-center gap-1.5 bg-emerald-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-emerald-700"
          >
            <Play size={14} />
            Run Workflow
          </button>
        </div>
      </div>

      {/* Settings panel */}
      {showSettings && (
        <div className="bg-slate-50 border-b border-slate-200 px-6 py-4">
          <div className="flex items-center gap-8">
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Monthly Budget</label>
              <div className="flex items-center gap-2">
                <span className="text-sm text-slate-600">$</span>
                <input
                  type="number"
                  value={monthlyBudget}
                  onChange={(e) => setMonthlyBudget(Number(e.target.value))}
                  className="w-24 px-2 py-1.5 border border-slate-300 rounded text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Status</label>
              <span className="text-sm text-slate-700">
                {current.is_active ? 'Active' : 'Draft'}
              </span>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-500 mb-1">Created</label>
              <span className="text-sm text-slate-700">
                {new Date(current.created_at).toLocaleDateString()}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* Canvas */}
      <div className="flex-1">
        <WorkflowCanvas
          initialNodes={current.canvas_data?.nodes || []}
          initialEdges={current.canvas_data?.edges || []}
          budgetLimit={current.budget_limit_per_run}
          onSave={handleSave}
          saving={saving}
        />
      </div>
    </div>
  );
}
