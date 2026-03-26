import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, GitBranch, Play, Shield, DollarSign,
  AlertTriangle, CheckCircle, Clock, XCircle, ArrowRight, TrendingUp, Zap, Activity,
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
      <div className="flex items-center justify-center h-screen">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-sm text-zinc-500">Loading dashboard...</p>
        </div>
      </div>
    );
  }

  if (!stats) return null;

  const statusColors: Record<string, string> = {
    running: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
    completed: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    failed: 'text-red-400 bg-red-500/10 border-red-500/20',
    cancelled: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/20',
    paused_hitl: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
    paused_budget: 'text-orange-400 bg-orange-500/10 border-orange-500/20',
  };

  const StatusIcon = ({ status }: { status: string }) => {
    switch (status) {
      case 'running': return <Activity size={12} />;
      case 'completed': return <CheckCircle size={12} />;
      case 'failed': return <XCircle size={12} />;
      case 'paused_hitl': return <Shield size={12} />;
      case 'paused_budget': return <DollarSign size={12} />;
      default: return <Clock size={12} />;
    }
  };

  return (
    <div className="p-8 max-w-7xl mx-auto">
      {/* Header */}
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

      {/* Stat cards */}
      <div className="grid grid-cols-4 gap-4 mb-8">
        {[
          { label: 'Workflows', value: stats.total_workflows, sub: `${stats.active_workflows} active`, icon: GitBranch, gradient: 'from-violet-500/20 to-indigo-500/20', iconColor: 'text-violet-400', borderColor: 'border-violet-500/10' },
          { label: 'Runs Today', value: stats.runs_today, sub: `${stats.total_runs} total`, icon: Zap, gradient: 'from-emerald-500/20 to-cyan-500/20', iconColor: 'text-emerald-400', borderColor: 'border-emerald-500/10' },
          { label: 'Pending Approvals', value: stats.pending_approvals, sub: 'waiting for you', icon: Shield, gradient: stats.pending_approvals > 0 ? 'from-amber-500/20 to-orange-500/20' : 'from-zinc-500/10 to-zinc-500/10', iconColor: stats.pending_approvals > 0 ? 'text-amber-400' : 'text-zinc-500', borderColor: stats.pending_approvals > 0 ? 'border-amber-500/10' : 'border-zinc-800' },
          { label: 'Month Spend', value: `$${stats.total_spend_this_month.toFixed(2)}`, sub: `$${stats.budget_remaining.toFixed(2)} remaining`, icon: DollarSign, gradient: stats.budget_utilization_pct > 80 ? 'from-red-500/20 to-orange-500/20' : 'from-emerald-500/20 to-teal-500/20', iconColor: stats.budget_utilization_pct > 80 ? 'text-red-400' : 'text-emerald-400', borderColor: stats.budget_utilization_pct > 80 ? 'border-red-500/10' : 'border-emerald-500/10' },
        ].map((card, i) => (
          <div
            key={card.label}
            className={clsx(
              'relative overflow-hidden bg-zinc-900/50 border rounded-2xl p-5 animate-fade-in-up',
              card.borderColor,
            )}
            style={{ animationDelay: `${i * 80}ms` }}
          >
            <div className={clsx('absolute inset-0 bg-gradient-to-br opacity-50', card.gradient)} />
            <div className="relative">
              <div className="flex items-center justify-between mb-4">
                <span className="text-xs text-zinc-500 font-medium uppercase tracking-wider">{card.label}</span>
                <card.icon size={16} className={card.iconColor} />
              </div>
              <p className="text-2xl font-bold text-white">{card.value}</p>
              <p className="text-xs text-zinc-500 mt-1">{card.sub}</p>
            </div>
          </div>
        ))}
      </div>

      {/* Budget utilization */}
      <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-5 mb-8 animate-fade-in-up delay-300">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <TrendingUp size={16} className="text-violet-400" />
            <span className="text-sm font-semibold text-white">Budget Utilization</span>
          </div>
          <span className="text-sm font-mono text-zinc-400">{stats.budget_utilization_pct.toFixed(1)}%</span>
        </div>
        <div className="h-2.5 bg-zinc-800 rounded-full overflow-hidden">
          <div
            className={clsx(
              'h-full rounded-full transition-all duration-1000',
              stats.budget_utilization_pct > 90 ? 'bg-gradient-to-r from-red-500 to-orange-500' :
              stats.budget_utilization_pct > 70 ? 'bg-gradient-to-r from-amber-500 to-orange-500' :
              'bg-gradient-to-r from-violet-500 to-indigo-500'
            )}
            style={{ width: `${Math.min(stats.budget_utilization_pct, 100)}%` }}
          />
        </div>
        {stats.budget_utilization_pct > 80 && (
          <div className="flex items-center gap-1.5 text-xs text-amber-400 mt-2">
            <AlertTriangle size={12} />
            {stats.budget_utilization_pct.toFixed(0)}% of monthly budget consumed
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-6">
        {/* Pending approvals */}
        <div className="bg-zinc-900/50 border border-white/5 rounded-2xl overflow-hidden animate-fade-in-up delay-400">
          <div className="flex items-center justify-between p-5 border-b border-white/5">
            <h2 className="font-semibold text-white flex items-center gap-2 text-sm">
              <Shield size={14} className="text-amber-400" />
              Pending Approvals
            </h2>
            <button
              onClick={() => navigate('/approvals')}
              className="text-xs text-violet-400 hover:text-violet-300 flex items-center gap-1 transition-colors"
            >
              View all <ArrowRight size={10} />
            </button>
          </div>
          <div className="divide-y divide-white/5">
            {stats.pending_approval_items.length === 0 ? (
              <div className="p-10 text-center">
                <CheckCircle size={32} className="text-emerald-500/30 mx-auto mb-3" />
                <p className="text-sm text-zinc-500">All clear — no pending approvals</p>
              </div>
            ) : (
              stats.pending_approval_items.map((a: ApprovalOut) => (
                <div key={a.id} className="p-4 hover:bg-white/[0.02] transition-colors">
                  <div className="flex items-start justify-between">
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <span className={clsx(
                          'text-[10px] font-semibold px-1.5 py-0.5 rounded-full',
                          a.reason === 'hitl_gate' ? 'bg-amber-500/10 text-amber-400' : 'bg-red-500/10 text-red-400'
                        )}>
                          {a.reason === 'hitl_gate' ? 'HITL' : 'BUDGET'}
                        </span>
                      </div>
                      <p className="text-sm font-medium text-zinc-200 truncate">
                        {(a.context_data as Record<string, string>).node_label || a.node_id}
                      </p>
                      <p className="text-[11px] text-zinc-600 mt-0.5">
                        {(a.context_data as Record<string, string>).workflow_name}
                      </p>
                    </div>
                    <div className="flex gap-1.5 ml-3 shrink-0">
                      <button
                        onClick={() => handleApproval(a.id, 'approve')}
                        className="px-3 py-1.5 bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs rounded-lg hover:bg-emerald-500/20 font-medium transition-colors"
                      >
                        Approve
                      </button>
                      <button
                        onClick={() => handleApproval(a.id, 'reject')}
                        className="px-3 py-1.5 bg-red-500/10 text-red-400 border border-red-500/20 text-xs rounded-lg hover:bg-red-500/20 font-medium transition-colors"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recent runs */}
        <div className="bg-zinc-900/50 border border-white/5 rounded-2xl overflow-hidden animate-fade-in-up delay-500">
          <div className="flex items-center justify-between p-5 border-b border-white/5">
            <h2 className="font-semibold text-white flex items-center gap-2 text-sm">
              <Activity size={14} className="text-emerald-400" />
              Recent Runs
            </h2>
          </div>
          <div className="divide-y divide-white/5">
            {stats.recent_runs.length === 0 ? (
              <div className="p-10 text-center">
                <Play size={32} className="text-violet-500/30 mx-auto mb-3" />
                <p className="text-sm text-zinc-500">No runs yet — create a workflow to get started</p>
              </div>
            ) : (
              stats.recent_runs.slice(0, 6).map((r) => (
                <div key={r.id} className="p-4 flex items-center justify-between hover:bg-white/[0.02] transition-colors">
                  <div className="flex items-center gap-3">
                    <div className={clsx('w-8 h-8 rounded-lg flex items-center justify-center border', statusColors[r.status] || 'bg-zinc-800 border-zinc-700')}>
                      <StatusIcon status={r.status} />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-zinc-200">{r.workflow_id.slice(0, 8)}</p>
                      <p className="text-[10px] text-zinc-600">
                        {new Date(r.started_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-mono text-zinc-500">${r.total_cost.toFixed(4)}</span>
                    <span className={clsx('flex items-center gap-1 text-[10px] px-2 py-1 rounded-full font-medium border', statusColors[r.status])}>
                      <StatusIcon status={r.status} />
                      {r.status.replace(/_/g, ' ')}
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
