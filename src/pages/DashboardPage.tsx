import { useEffect, useState } from 'react';
import {
  AlertCircle, RefreshCw,
  GitBranch, Play, Shield, DollarSign, Clock, ChevronRight,
  MessageSquare, Cpu, Database, BookOpen,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useApi } from '../api/useApi';
import type { DashboardStats } from '../api/client';
import { Card, CardContent } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Separator } from '../components/ui/separator';
import { cn } from '../lib/utils';

export default function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const api = useApi();
  const navigate = useNavigate();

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
    try {
      await api.approvals.decide(id, action);
      fetchDashboard();
    } catch (e) {
      console.error('Approval action failed:', e);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="w-6 h-6 border-2 border-foreground/20 border-t-foreground rounded-full animate-spin" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center max-w-sm">
          <AlertCircle size={24} className="text-destructive mx-auto mb-4" />
          <h3 className="text-lg font-semibold mb-2">Failed to load</h3>
          <p className="text-sm text-muted-foreground mb-6">{error}</p>
          <Button onClick={fetchDashboard}><RefreshCw size={14} /> Try again</Button>
        </div>
      </div>
    );
  }

  if (!stats) return null;

  const formatCost = (n: number) => `$${n.toFixed(2)}`;
  const isNewUser = stats.total_workflows === 0 && stats.total_runs === 0;

  // ── Welcome state for brand-new users ──
  if (isNewUser) {
    return (
      <div className="p-8 lg:p-12 max-w-3xl mx-auto animate-fade-in">
        <div className="text-center py-16">
          <div className="w-16 h-16 bg-primary/10 border border-primary/20 rounded-2xl flex items-center justify-center mx-auto mb-6">
            <GitBranch size={28} className="text-primary" />
          </div>
          <h1 className="text-3xl font-semibold tracking-tight text-foreground mb-3">Welcome to Stryda</h1>
          <p className="text-muted-foreground text-lg mb-2">Your AI agent command center</p>
          <p className="text-sm text-muted-foreground max-w-md mx-auto mb-10">
            Create your first workflow to get started. Build chains of AI actions, add human approval gates, and track every dollar spent.
          </p>
          <div className="flex gap-3 justify-center mb-12">
            <Button size="lg" onClick={() => navigate('/workflows')}>
              <GitBranch size={16} /> Create your first workflow
            </Button>
            <Button size="lg" variant="outline" onClick={() => navigate('/templates')}>
              Browse templates <ChevronRight size={14} />
            </Button>
          </div>

          <Separator className="mb-10" />

          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-5 gap-6 text-left">
            {[
              { icon: GitBranch, title: 'Workflows', desc: 'Drag-and-drop AI agent workflows with triggers, actions, decisions, and outputs.' },
              { icon: MessageSquare, title: 'Chatbots', desc: 'Build and deploy conversational AI chatbots powered by your workflows and data.' },
              { icon: Cpu, title: 'Agents', desc: 'Autonomous AI agents that reason, plan, and execute multi-step tasks on your behalf.' },
              { icon: Database, title: 'Memory', desc: 'Persistent context and conversation history so your agents remember past interactions.' },
              { icon: BookOpen, title: 'Knowledge Base', desc: 'Upload documents and data sources to give your agents domain-specific expertise.' },
            ].map((feature) => (
              <Card key={feature.title}>
                <CardContent className="p-5">
                  <feature.icon size={20} className="text-primary mb-3" />
                  <h3 className="text-sm font-semibold text-foreground mb-1">{feature.title}</h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">{feature.desc}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 lg:p-12 max-w-6xl mx-auto animate-fade-in">
      {/* Header */}
      <div className="mb-12">
        <h1 className="text-3xl font-semibold tracking-tight text-foreground">Dashboard</h1>
        <p className="text-muted-foreground mt-1">Overview of your workflows and spend</p>
      </div>

      {/* Stats — clean, typographic */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
        {[
          { label: 'Workflows', value: stats.total_workflows, sub: `${stats.active_workflows} active`, icon: GitBranch },
          { label: 'Runs', value: stats.total_runs, sub: `${stats.runs_today} today`, icon: Play },
          { label: 'Pending', value: stats.pending_approvals, sub: 'approvals', icon: Shield },
          { label: 'Spend', value: formatCost(stats.total_spend_this_month), sub: `of ${formatCost(stats.total_spend_this_month + stats.budget_remaining)}`, icon: DollarSign },
        ].map((s, i) => (
          <div key={s.label} className="animate-fade-in-up" style={{ animationDelay: `${i * 60}ms` }}>
            <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium mb-2">{s.label}</p>
            <p className="text-3xl font-semibold text-foreground tracking-tight">{s.value}</p>
            <p className="text-sm text-muted-foreground mt-0.5">{s.sub}</p>
          </div>
        ))}
      </div>

      {/* Budget bar — minimal */}
      <div className="mb-12 animate-fade-in-up" style={{ animationDelay: '200ms' }}>
        <div className="flex items-baseline justify-between mb-3">
          <p className="text-xs text-muted-foreground uppercase tracking-widest font-medium">Budget utilization</p>
          <p className="text-sm text-muted-foreground">{stats.budget_utilization_pct.toFixed(0)}%</p>
        </div>
        <div className="h-1.5 bg-secondary rounded-full overflow-hidden">
          <div
            className={cn(
              'h-full rounded-full transition-all duration-1000',
              stats.budget_utilization_pct > 80 ? 'bg-destructive' : 'bg-foreground',
            )}
            style={{ width: `${Math.min(stats.budget_utilization_pct, 100)}%` }}
          />
        </div>
        <div className="flex justify-between mt-2 text-xs text-muted-foreground">
          <span>{formatCost(stats.total_spend_this_month)} spent</span>
          <span>{formatCost(stats.budget_remaining)} remaining</span>
        </div>
      </div>

      <Separator className="mb-12" />

      {/* Two columns: Recent runs + Pending approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-12">
        {/* Recent runs */}
        <div className="animate-fade-in-up" style={{ animationDelay: '300ms' }}>
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-widest">Recent runs</h2>
            <Button variant="ghost" size="sm" onClick={() => navigate('/workflows')}>
              View all <ChevronRight size={12} />
            </Button>
          </div>
          {stats.recent_runs.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">No runs yet</p>
          ) : (
            <div className="space-y-0">
              {stats.recent_runs.slice(0, 6).map((run) => {
                const STATUS_MAP: Record<string, { label: string; variant: 'success' | 'warning' | 'destructive' | 'secondary' }> = {
                  completed: { label: 'Completed', variant: 'success' },
                  running: { label: 'Running', variant: 'secondary' },
                  failed: { label: 'Failed', variant: 'destructive' },
                  paused_hitl: { label: 'Awaiting', variant: 'warning' },
                  paused_budget: { label: 'Budget', variant: 'warning' },
                  cancelled: { label: 'Cancelled', variant: 'secondary' },
                };
                const status = STATUS_MAP[run.status] || { label: run.status, variant: 'secondary' as const };
                return (
                  <div key={run.id} onClick={() => navigate(`/workflows/${run.workflow_id}`)} className="flex items-center py-3.5 border-b border-border last:border-0 group cursor-pointer hover:bg-accent/50 transition-colors -mx-2 px-2 rounded-lg">
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">
                        {run.workflow_name || run.workflow_id.slice(0, 12)}
                      </p>
                      <div className="flex items-center gap-3 mt-0.5">
                        <span className="text-xs text-muted-foreground flex items-center gap-1">
                          <Clock size={10} />
                          {new Date(run.started_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                        </span>
                        <span className="text-xs text-muted-foreground">{formatCost(run.total_cost)}</span>
                      </div>
                    </div>
                    <Badge variant={status.variant}>{status.label}</Badge>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Pending approvals */}
        <div className="animate-fade-in-up" style={{ animationDelay: '400ms' }}>
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-sm font-medium text-muted-foreground uppercase tracking-widest">Pending approvals</h2>
            <Button variant="ghost" size="sm" onClick={() => navigate('/approvals')}>
              View all <ChevronRight size={12} />
            </Button>
          </div>
          {stats.pending_approval_items.length === 0 ? (
            <div className="text-center py-8">
              <p className="text-sm text-muted-foreground">No pending approvals</p>
              <p className="text-xs text-muted-foreground mt-1">Your agents are running smoothly</p>
            </div>
          ) : (
            <div className="space-y-3">
              {stats.pending_approval_items.map((approval) => (
                <Card key={approval.id}>
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between mb-2">
                      <div>
                        <p className="text-sm font-medium text-foreground">
                          {String(approval.context_data?.node_label || 'Approval needed')}
                        </p>
                        <p className="text-xs text-muted-foreground mt-0.5">
                          {String(approval.context_data?.workflow_name || approval.run_id.slice(0, 12))}
                        </p>
                      </div>
                      <Badge variant={approval.reason === 'budget_exceeded' ? 'warning' : 'secondary'}>
                        {approval.reason === 'budget_exceeded' ? 'Budget' : 'Review'}
                      </Badge>
                    </div>
                    <div className="flex gap-2 mt-3">
                      <Button size="sm" onClick={() => handleApproval(approval.id, 'approve')} className="flex-1">
                        Approve
                      </Button>
                      <Button size="sm" variant="outline" onClick={() => handleApproval(approval.id, 'reject')} className="flex-1">
                        Reject
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
