import { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Play, Settings, Zap } from 'lucide-react';
import { useApi } from '../api/useApi';
import type { WorkflowOut, CanvasNode, CanvasEdge } from '../api/client';
import WorkflowCanvas from '../components/workflow/WorkflowCanvas';

export default function WorkflowEditorPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const api = useApi();
  const [current, setCurrent] = useState<WorkflowOut | null>(null);
  const [saving, setSaving] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [name, setName] = useState('');
  const [monthlyBudget, setMonthlyBudget] = useState(50);
  const [runStatus, setRunStatus] = useState<string | null>(null);

  useEffect(() => { if (id) api.workflows.get(id).then(setCurrent); }, [id]);
  useEffect(() => { if (current) { setName(current.name); setMonthlyBudget(current.monthly_budget); } }, [current]);

  const handleSave = async (nodes: CanvasNode[], edges: CanvasEdge[], budgetLimit: number) => {
    if (!id) return;
    setSaving(true);
    try {
      const updated = await api.workflows.update(id, { canvas_data: { nodes, edges }, budget_limit_per_run: budgetLimit, name, monthly_budget: monthlyBudget });
      setCurrent(updated);
    } finally { setSaving(false); }
  };

  const handleRun = async () => {
    if (!id) return;
    try {
      const run = await api.workflows.run(id);
      setRunStatus(run.status);
      setTimeout(() => setRunStatus(null), 3000);
    } catch (err) { alert((err as Error).message); }
  };

  if (!current) {
    return (
      <div className="flex items-center justify-center h-screen bg-[#0f0f17]">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-zinc-500">Loading workflow...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="h-screen flex flex-col bg-[#0d0d14]">
      {/* Header bar */}
      <div className="bg-[#0c0c14] border-b border-white/5 px-4 py-3 flex items-center gap-4 shrink-0">
        <button onClick={() => navigate('/workflows')} className="p-1.5 hover:bg-white/5 rounded-lg text-zinc-500 hover:text-white transition-colors">
          <ArrowLeft size={18} />
        </button>

        <div className="flex items-center gap-2">
          <div className="w-7 h-7 bg-gradient-to-br from-violet-500 to-indigo-600 rounded-lg flex items-center justify-center">
            <Zap size={12} className="text-white" />
          </div>
        </div>

        <div className="flex-1">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="text-base font-semibold text-white bg-transparent border-none outline-none w-full"
          />
          <p className="text-[11px] text-zinc-600">{current.description || 'Visual workflow editor'}</p>
        </div>

        {/* Run status toast */}
        {runStatus && (
          <div className="flex items-center gap-2 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 px-3 py-1.5 rounded-lg text-xs font-medium animate-slide-in-right">
            <div className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse" />
            Run started: {runStatus}
          </div>
        )}

        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowSettings(!showSettings)}
            className="flex items-center gap-1.5 px-3 py-2 text-xs text-zinc-500 hover:text-zinc-200 hover:bg-white/5 rounded-lg transition-colors"
          >
            <Settings size={13} /> Settings
          </button>
          <button
            onClick={handleRun}
            className="flex items-center gap-1.5 bg-gradient-to-r from-emerald-600 to-teal-600 text-white px-4 py-2 rounded-lg text-xs font-semibold hover:shadow-lg hover:shadow-emerald-600/25 transition-all"
          >
            <Play size={13} /> Run
          </button>
        </div>
      </div>

      {/* Settings panel */}
      {showSettings && (
        <div className="bg-zinc-900/80 border-b border-white/5 px-6 py-4 animate-slide-in-right">
          <div className="flex items-center gap-8">
            <div>
              <label className="block text-[10px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Monthly Budget</label>
              <div className="flex items-center gap-2">
                <span className="text-sm text-zinc-400">$</span>
                <input type="number" value={monthlyBudget} onChange={(e) => setMonthlyBudget(Number(e.target.value))}
                  className="w-24 px-3 py-1.5 bg-zinc-800 border border-white/10 rounded-lg text-sm text-white focus:ring-2 focus:ring-violet-500 outline-none" />
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Status</label>
              <span className={`text-sm font-medium ${current.is_active ? 'text-emerald-400' : 'text-zinc-500'}`}>
                {current.is_active ? 'Active' : 'Draft'}
              </span>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Created</label>
              <span className="text-sm text-zinc-400">{new Date(current.created_at).toLocaleDateString()}</span>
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
