import { useEffect, useState } from 'react';
import { LayoutDashboard, AlertCircle, RefreshCw } from 'lucide-react';
import { useApi } from '../api/useApi';
import type { DashboardStats } from '../api/client';
import { StatsGrid, BudgetUtilization, PendingApprovalsPanel, RecentRunsPanel } from '../components/dashboard';

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const api = useApi();

  const fetchDashboard = () => {
    setLoading(true);
    setError(null);
    api.dashboard.get()
      .then(setStats)
      .catch((e: unknown) => setError((e as Error).message))
      .finally(() => setLoading(false));
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { fetchDashboard(); }, []);

  const handleApproval = async (id: string, action: 'approve' | 'reject') => {
    await api.approvals.decide(id, action);
    const updated = await api.dashboard.get();
    setStats(updated);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-zinc-500">Loading dashboard...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="flex flex-col items-center gap-4 text-center max-w-md">
          <div className="w-12 h-12 bg-red-500/10 rounded-xl flex items-center justify-center">
            <AlertCircle size={24} className="text-red-400" />
          </div>
          <h3 className="text-lg font-semibold text-white">Failed to load dashboard</h3>
          <p className="text-sm text-zinc-500">{error}</p>
          <button
            onClick={fetchDashboard}
            className="flex items-center gap-2 bg-violet-600 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:bg-violet-500 transition-colors"
          >
            <RefreshCw size={14} /> Try Again
          </button>
        </div>
      </div>
    );
  }

  if (!stats) return null;

  return (
    <div className="p-8 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-8 animate-fade-in">
        <div>
          <h1 className="text-2xl font-bold text-white flex items-center gap-3">
            <div className="w-9 h-9 bg-gradient-to-br from-violet-500 to-indigo-600 rounded-xl flex items-center justify-center shadow-lg shadow-violet-600/20">
              <LayoutDashboard size={16} className="text-white" />
            </div>
            Dashboard
          </h1>
          <p className="text-sm text-zinc-500 mt-1 ml-12">Everything about your AI agents, in one view</p>
        </div>
        <div className="flex items-center gap-2 text-xs text-zinc-600">
          <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
          All systems operational
        </div>
      </div>

      <StatsGrid stats={stats} />
      <BudgetUtilization stats={stats} />

      <div className="grid grid-cols-2 gap-6">
        <PendingApprovalsPanel
          approvals={stats.pending_approval_items}
          onDecision={handleApproval}
        />
        <RecentRunsPanel runs={stats.recent_runs} />
      </div>
    </div>
  );
}
