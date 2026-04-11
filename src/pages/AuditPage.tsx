import { useEffect, useState } from 'react';
import { Shield, Search, ChevronDown, ChevronRight, Clock, Activity, Calendar, Layers, Hash } from 'lucide-react';
import { Input } from '../components/ui/input';
import { Badge } from '../components/ui/badge';
import { Card, CardContent } from '../components/ui/card';
import { auth } from '../lib/firebase';
import { cn } from '../lib/utils';

interface AuditEntry {
  id: string;
  action: string;
  resource_type: string;
  resource_id: string;
  resource_name: string;
  details: Record<string, unknown>;
  created_at: string;
}

interface AuditStats {
  total: number;
  today: number;
  this_week: number;
  by_resource_type: Record<string, number>;
  by_action: Record<string, number>;
}

const ACTION_LABELS: Record<string, string> = {
  run: 'Executed', created: 'Created', updated: 'Updated', deleted: 'Deleted',
  approved: 'Approved', rejected: 'Rejected', published: 'Published',
};

const ACTION_COLORS: Record<string, string> = {
  run: 'text-blue-600 dark:text-blue-400 bg-blue-500/10 border-blue-500/20',
  created: 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
  updated: 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border-amber-500/20',
  deleted: 'text-red-600 dark:text-red-400 bg-red-500/10 border-red-500/20',
  approved: 'text-violet-600 dark:text-violet-400 bg-violet-500/10 border-violet-500/20',
  rejected: 'text-red-600 dark:text-red-400 bg-red-500/10 border-red-500/20',
  published: 'text-violet-600 dark:text-violet-400 bg-violet-500/10 border-violet-500/20',
};

const STAT_ICONS = [Hash, Calendar, Activity, Layers];

export default function AuditPage() {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [stats, setStats] = useState<AuditStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

  useEffect(() => {
    const fetchData = async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
        const [logsRes, statsRes] = await Promise.all([
          fetch(`${backendUrl}/api/audit?limit=100`, { headers }),
          fetch(`${backendUrl}/api/audit/stats`, { headers }),
        ]);
        if (logsRes.ok) {
          const data = await logsRes.json();
          setLogs(data.logs || []);
        }
        if (statsRes.ok) setStats(await statsRes.json());
      } catch {}
      setLoading(false);
    };
    fetchData();
  }, [backendUrl]);

  const filteredLogs = filter
    ? logs.filter(l =>
        l.resource_name.toLowerCase().includes(filter.toLowerCase()) ||
        l.action.toLowerCase().includes(filter.toLowerCase()) ||
        l.resource_type.toLowerCase().includes(filter.toLowerCase())
      )
    : logs;

  return (
    <div className="p-8 lg:p-12 max-w-5xl mx-auto animate-fade-in">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">Audit Trail</h1>
          <p className="text-muted-foreground mt-1">Complete activity log for compliance and transparency</p>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="secondary">{stats?.total || 0} total events</Badge>
        </div>
      </div>

      {/* Stats */}
      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          {[
            { label: 'Total Events', value: stats.total },
            { label: 'Today', value: stats.today },
            { label: 'This Week', value: stats.this_week },
            { label: 'Resource Types', value: Object.keys(stats.by_resource_type).length },
          ].map((s, i) => {
            const Icon = STAT_ICONS[i];
            return (
              <Card key={s.label} className="shadow-sm hover:shadow-md transition-shadow">
                <CardContent className="p-4">
                  <div className="flex items-center gap-1.5 mb-1">
                    <Icon size={12} className="text-muted-foreground" />
                    <p className="text-xs text-muted-foreground uppercase tracking-widest">{s.label}</p>
                  </div>
                  <p className="text-2xl font-semibold">{s.value}</p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Search */}
      <div className="relative mb-6">
        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={filter}
          onChange={e => setFilter(e.target.value)}
          placeholder="Filter by action, resource type, or name..."
          className="pl-9"
        />
      </div>

      {/* Log entries */}
      <div className="space-y-1.5">
        {loading && (
          <div className="text-center py-12">
            <Activity size={24} className="text-muted-foreground mx-auto mb-3 animate-pulse" />
            <p className="text-sm text-muted-foreground">Loading audit trail...</p>
          </div>
        )}

        {!loading && filteredLogs.length === 0 && (
          <div className="text-center py-12">
            <Shield size={24} className="text-muted-foreground mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">No audit events yet</p>
            <p className="text-xs text-muted-foreground mt-1">Activity will appear here as you use the platform</p>
          </div>
        )}

        {filteredLogs.map(log => {
          const expanded = expandedId === log.id;
          return (
            <button
              key={log.id}
              onClick={() => setExpandedId(expanded ? null : log.id)}
              className={cn(
                'w-full text-left bg-card border border-border rounded-lg p-3 transition-colors',
                expanded ? 'bg-accent/20 border-border' : 'hover:bg-accent/30'
              )}
            >
              <div className="flex items-center gap-3">
                <span className="text-muted-foreground shrink-0">
                  {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </span>

                <Badge className={cn('text-[10px] border', ACTION_COLORS[log.action] || 'text-muted-foreground bg-muted border-border')}>
                  {ACTION_LABELS[log.action] || log.action}
                </Badge>

                <span className="text-xs text-muted-foreground capitalize">{log.resource_type}</span>

                <span className="text-sm text-foreground font-medium truncate flex-1">{log.resource_name || log.resource_id}</span>

                <span className="text-[11px] text-muted-foreground flex items-center gap-1 shrink-0">
                  <Clock size={10} />
                  {new Date(log.created_at).toLocaleString()}
                </span>
              </div>

              {expanded && log.details && Object.keys(log.details).length > 0 && (
                <div className="mt-3 ml-7 p-3 bg-muted/50 rounded-lg border border-border/50">
                  <p className="text-[10px] text-muted-foreground uppercase tracking-widest mb-2 font-medium">Details</p>
                  <div className="grid grid-cols-2 gap-2">
                    {Object.entries(log.details).map(([k, v]) => (
                      <div key={k}>
                        <span className="text-[10px] text-muted-foreground">{k.replace(/_/g, ' ')}</span>
                        <span className="text-xs text-foreground ml-2 font-mono">
                          {typeof v === 'number' && k.includes('cost') ? `$${(v as number).toFixed(4)}` : String(v)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
