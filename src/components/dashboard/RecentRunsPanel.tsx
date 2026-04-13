import {
  Activity, CheckCircle, XCircle, Shield, DollarSign, Clock, Play,
} from 'lucide-react';
import type { RunOut } from '../../api/client';
import clsx from 'clsx';

interface RecentRunsPanelProps {
  runs: RunOut[];
}

const statusColors: Record<string, string> = {
  running: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
  completed: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  failed: 'text-red-400 bg-red-500/10 border-red-500/20',
  cancelled: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/20',
  paused_hitl: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
  paused_budget: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
};

function StatusIcon({ status }: { status: string }) {
  switch (status) {
    case 'running': return <Activity size={12} />;
    case 'completed': return <CheckCircle size={12} />;
    case 'failed': return <XCircle size={12} />;
    case 'paused_hitl': return <Shield size={12} />;
    case 'paused_budget': return <DollarSign size={12} />;
    default: return <Clock size={12} />;
  }
}

export default function RecentRunsPanel({ runs }: RecentRunsPanelProps) {
  return (
    <div className="bg-background/50 border border-border rounded-2xl overflow-hidden animate-fade-in-up delay-500">
      <div className="p-5 border-b border-border">
        <h2 className="font-semibold text-foreground flex items-center gap-2 text-sm">
          <Activity size={14} className="text-zinc-400" />
          Recent Runs
        </h2>
      </div>
      <div className="divide-y divide-white/5">
        {runs.length === 0 ? (
          <div className="p-10 text-center">
            <Play size={32} className="text-zinc-500/30 mx-auto mb-3" />
            <p className="text-sm text-zinc-500">No runs yet</p>
          </div>
        ) : (
          runs.slice(0, 6).map((r) => (
            <div key={r.id} className="p-4 flex items-center justify-between hover:bg-white/[0.02] transition-colors">
              <div className="flex items-center gap-3">
                <div
                  className={clsx(
                    'w-8 h-8 rounded-lg flex items-center justify-center border',
                    statusColors[r.status] || 'bg-muted border-border',
                  )}
                  role="img"
                  aria-label={`Status: ${r.status.replace(/_/g, ' ')}`}
                >
                  <StatusIcon status={r.status} />
                </div>
                <div>
                  <p className="text-sm font-medium text-zinc-200">{r.workflow_id.replace('wf-', '')}</p>
                  <p className="text-[10px] text-zinc-600">
                    {new Date(r.started_at).toLocaleString(undefined, {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-xs font-mono text-zinc-500">${(r.total_cost ?? 0).toFixed(4)}</span>
                <span
                  className={clsx(
                    'flex items-center gap-1 text-[10px] px-2 py-1 rounded-full font-medium border',
                    statusColors[r.status],
                  )}
                >
                  <StatusIcon status={r.status} />
                  {r.status.replace(/_/g, ' ')}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
