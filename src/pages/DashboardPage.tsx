import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, GitBranch, Play, Shield, DollarSign,
  AlertTriangle, CheckCircle, Clock, XCircle, ArrowRight,
} from 'lucide-react';
import { dashboard, approvals as approvalsApi, type DashboardStats, type ApprovalOut } from '../api/client';
import clsx from 'clsx';

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    dashboard.get().then(setStats).finally(() => setLoading(false));
  }, []);

  const handleApproval = async (id: string, action: 'approve' | 'reject') => {
    await approvalsApi.decide(id, action);
    const updated = await dashboard.get();
    setStats(updated);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <div className="animate-spin w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full" />
      </div>
    );
  }

  if (!stats) return null;

  const statusColors: Record<string, string> = {
    running: 'text-blue-600 bg-blue-50',
    completed: 'text-emerald-600 bg-emerald-50',
    failed: 'text-red-600 bg-red-50',
    cancelled: 'text-slate-600 bg-slate-100',
    paused_hitl: 'text-amber-600 bg-amber-50',
    paused_budget: 'text-orange-600 bg-orange-50',
  };

  const StatusIcon = ({ status }: { status: string }) => {
    switch (status) {
      case 'running': return <Play size={12} />;
      case 'completed': return <CheckCircle size={12} />;
      case 'failed': return <XCircle size={12} />;
      case 'paused_hitl': return <Shield size={12} />;
      case 'paused_budget': return <DollarSign size={12} />;
      default: return <Clock size={12} />;
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="flex items-center gap-3 mb-8">
        <div className="p-2 bg-indigo-100 rounded-lg">
          <LayoutDashboard size={20} className="text-indigo-600" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Dashboard</h1>
          <p className="text-sm text-slate-500">Everything about your AI agents, in one view</p>
        </div>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-4 gap-4 mb-8">
        {[
          { label: 'Workflows', value: stats.total_workflows, sub: `${stats.active_workflows} active`, icon: GitBranch, color: 'text-indigo-600 bg-indigo-100' },
          { label: 'Runs Today', value: stats.runs_today, sub: `${stats.total_runs} total`, icon: Play, color: 'text-emerald-600 bg-emerald-100' },
          { label: 'Pending Approvals', value: stats.pending_approvals, sub: 'waiting for you', icon: Shield, color: stats.pending_approvals > 0 ? 'text-amber-600 bg-amber-100' : 'text-slate-600 bg-slate-100' },
          { label: 'Spend This Month', value: `$${stats.total_spend_this_month.toFixed(2)}`, sub: `$${stats.budget_remaining.toFixed(2)} remaining`, icon: DollarSign, color: stats.budget_utilization_pct > 80 ? 'text-red-600 bg-red-100' : 'text-emerald-600 bg-emerald-100' },
        ].map((card) => (
          <div key={card.label} className="bg-white rounded-xl border border-slate-200 p-5">
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm text-slate-500">{card.label}</span>
              <div className={clsx('p-1.5 rounded-lg', card.color)}>
                <card.icon size={14} />
              </div>
            </div>
            <p className="text-2xl font-bold text-slate-900">{card.value}</p>
            <p className="text-xs text-slate-500 mt-1">{card.sub}</p>
          </div>
        ))}
      </div>

      {/* Budget utilization bar */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 mb-8">
        <div className="flex items-center justify-between mb-2">
          <span className="text-sm font-medium text-slate-700">Budget Utilization</span>
          <span className="text-sm font-mono text-slate-500">{stats.budget_utilization_pct.toFixed(1)}%</span>
        </div>
        <div className="h-3 bg-slate-100 rounded-full overflow-hidden">
          <div
            className={clsx(
              'h-full rounded-full transition-all',
              stats.budget_utilization_pct > 90 ? 'bg-red-500' :
              stats.budget_utilization_pct > 70 ? 'bg-amber-500' : 'bg-emerald-500'
            )}
            style={{ width: `${Math.min(stats.budget_utilization_pct, 100)}%` }}
          />
        </div>
        {stats.budget_utilization_pct > 80 && (
          <div className="flex items-center gap-1.5 text-xs text-amber-600 mt-2">
            <AlertTriangle size={12} />
            You've used {stats.budget_utilization_pct.toFixed(0)}% of your monthly budget
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* Pending approvals */}
        <div className="bg-white rounded-xl border border-slate-200">
          <div className="flex items-center justify-between p-4 border-b border-slate-100">
            <h2 className="font-semibold text-slate-900 flex items-center gap-2">
              <Shield size={16} className="text-amber-600" />
              Pending Approvals
            </h2>
            <button
              onClick={() => navigate('/approvals')}
              className="text-xs text-indigo-600 hover:text-indigo-700 flex items-center gap-1"
            >
              View all <ArrowRight size={12} />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {stats.pending_approval_items.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No pending approvals
              </div>
            ) : (
              stats.pending_approval_items.map((a: ApprovalOut) => (
                <div key={a.id} className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">
                      {(a.context_data as Record<string, string>).node_label || a.node_id}
                    </p>
                    <p className="text-xs text-slate-500">
                      {a.reason === 'hitl_gate' ? 'Human approval required' : 'Budget limit exceeded'}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => handleApproval(a.id, 'approve')}
                      className="px-3 py-1.5 bg-emerald-600 text-white text-xs rounded-lg hover:bg-emerald-700"
                    >
                      Approve
                    </button>
                    <button
                      onClick={() => handleApproval(a.id, 'reject')}
                      className="px-3 py-1.5 bg-red-100 text-red-700 text-xs rounded-lg hover:bg-red-200"
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recent runs */}
        <div className="bg-white rounded-xl border border-slate-200">
          <div className="flex items-center justify-between p-4 border-b border-slate-100">
            <h2 className="font-semibold text-slate-900 flex items-center gap-2">
              <Play size={16} className="text-emerald-600" />
              Recent Runs
            </h2>
          </div>
          <div className="divide-y divide-slate-100">
            {stats.recent_runs.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                No runs yet. Create a workflow to get started.
              </div>
            ) : (
              stats.recent_runs.slice(0, 5).map((r) => (
                <div key={r.id} className="p-4 flex items-center justify-between">
                  <div>
                    <p className="text-sm font-medium text-slate-900">{r.workflow_id.slice(0, 8)}...</p>
                    <p className="text-xs text-slate-500">
                      {new Date(r.started_at).toLocaleString()}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono text-slate-500">${r.total_cost.toFixed(4)}</span>
                    <span className={clsx('flex items-center gap-1 text-xs px-2 py-1 rounded-full font-medium', statusColors[r.status] || 'text-slate-600 bg-slate-100')}>
                      <StatusIcon status={r.status} />
                      {r.status.replace('_', ' ')}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
