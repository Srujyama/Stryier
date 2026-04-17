import { useState, useEffect, useCallback } from 'react';
import {
  AlertTriangle, Shield, Clock, Activity, Eye,
  BarChart3, ShieldAlert, Lock, Scale, Brain, FileWarning,
  Loader2,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Progress } from '../components/ui/progress';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from '../components/ui/dialog';
import { cn } from '../lib/utils';
import { authedFetch } from '../lib/authedFetch';
import { useApi } from '../api/useApi';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { guardDemo } from '../lib/demoGuard';

/* ── Types ── */

interface RiskStats {
  total_assessed: number;
  avg_score: number;
  distribution: Record<string, number>;
}

interface CategoryData {
  score: number;
  label: string;
  description: string;
}

interface RiskAssessment {
  id: string;
  system_type: string;
  system_id: string;
  system_name: string;
  overall_score: number;
  risk_level: string;
  category_scores: Record<string, number>;
  created_at: string;
}

const CATEGORY_ICONS: Record<string, { icon: React.ElementType; color: string; bg: string }> = {
  bias: { icon: Scale, color: 'text-amber-600 dark:text-amber-400', bg: 'bg-amber-500/10' },
  privacy: { icon: Lock, color: 'text-blue-600 dark:text-blue-400', bg: 'bg-blue-500/10' },
  operational: { icon: Activity, color: 'text-orange-600 dark:text-orange-400', bg: 'bg-orange-500/10' },
  regulatory: { icon: Shield, color: 'text-emerald-600 dark:text-emerald-400', bg: 'bg-emerald-500/10' },
  security: { icon: ShieldAlert, color: 'text-green-600 dark:text-green-400', bg: 'bg-green-500/10' },
  transparency: { icon: Eye, color: 'text-violet-600 dark:text-violet-400', bg: 'bg-violet-500/10' },
};

/* ── Helpers ── */

function scoreColor(score: number): string {
  if (score >= 85) return 'text-green-600 dark:text-green-400';
  if (score >= 70) return 'text-amber-600 dark:text-amber-400';
  return 'text-red-600 dark:text-red-400';
}

function scoreBarColor(score: number): string {
  if (score >= 85) return 'bg-green-500';
  if (score >= 70) return 'bg-amber-500';
  return 'bg-red-500';
}

function scoreLabel(score: number): string {
  if (score === 0) return 'Not Assessed';
  if (score >= 85) return 'Low';
  if (score >= 70) return 'Medium';
  return 'High';
}

/* ── Component ── */

type SystemType = 'workflow' | 'agent' | 'chatbot';

interface SystemOption {
  id: string;
  name: string;
  type: SystemType;
}

export default function RiskPage() {
  usePageTitle('Risk Assessment');
  const api = useApi();
  const [stats, setStats] = useState<RiskStats | null>(null);
  const [categories, setCategories] = useState<Record<string, CategoryData>>({});
  const [assessments, setAssessments] = useState<RiskAssessment[]>([]);
  const [loading, setLoading] = useState(true);
  const [eventFilter, setEventFilter] = useState<string>('All');

  // New Assessment modal state
  const [assessOpen, setAssessOpen] = useState(false);
  const [assessType, setAssessType] = useState<SystemType>('workflow');
  const [assessSystemId, setAssessSystemId] = useState<string>('');
  const [availableSystems, setAvailableSystems] = useState<SystemOption[]>([]);
  const [systemsLoading, setSystemsLoading] = useState(false);
  const [assessing, setAssessing] = useState(false);

  const fetchData = useCallback(async () => {
    try {
      const [statsData, catData] = await Promise.allSettled([
        authedFetch<RiskStats>('/api/governance/risk/stats'),
        authedFetch<{ categories: Record<string, CategoryData> }>('/api/governance/risk/categories'),
      ]);

      if (statsData.status === 'fulfilled') setStats(statsData.value);
      if (catData.status === 'fulfilled') {
        const raw = catData.value as Record<string, unknown>;
        const cats = (raw?.categories ?? raw) as Record<string, CategoryData>;
        setCategories(cats);
      }
    } catch (e) {
      console.error('Failed to load risk data:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchData(); }, [fetchData]);

  // Load the user's systems of the selected type whenever the modal opens
  // or the type picker changes. Workflows come from the main Firestore
  // list; agents/chatbots come from the backend `/api/agents` and
  // `/api/chatbots` endpoints.
  const loadSystemsForType = useCallback(async (type: SystemType) => {
    setSystemsLoading(true);
    setAvailableSystems([]);
    setAssessSystemId('');
    try {
      if (type === 'workflow') {
        const wfs = await api.workflows.list();
        setAvailableSystems(wfs.map(w => ({ id: w.id, name: w.name || 'Untitled workflow', type: 'workflow' })));
      } else if (type === 'agent') {
        const resp = await authedFetch<{ agents?: { id: string; name: string }[] } | { id: string; name: string }[]>('/api/agents').catch(() => ({ agents: [] }));
        const agents = Array.isArray(resp) ? resp : resp.agents ?? [];
        setAvailableSystems(agents.map(a => ({ id: a.id, name: a.name || 'Untitled agent', type: 'agent' })));
      } else {
        const resp = await authedFetch<{ chatbots?: { id: string; name: string }[] } | { id: string; name: string }[]>('/api/chatbots').catch(() => ({ chatbots: [] }));
        const bots = Array.isArray(resp) ? resp : resp.chatbots ?? [];
        setAvailableSystems(bots.map(c => ({ id: c.id, name: c.name || 'Untitled chatbot', type: 'chatbot' })));
      }
    } catch (e) {
      toast({ title: 'Failed to load systems', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setSystemsLoading(false);
    }
  }, [api.workflows]);

  useEffect(() => {
    if (assessOpen) loadSystemsForType(assessType);
  }, [assessOpen, assessType, loadSystemsForType]);

  const submitAssessment = useCallback(async () => {
    if (!assessSystemId || assessing) return;
    if (!guardDemo('run risk assessment')) return;
    setAssessing(true);
    try {
      await authedFetch(`/api/governance/risk/assess/${assessType}/${assessSystemId}`, {
        method: 'POST',
      });
      toast({ title: 'Assessment complete', description: 'Risk score updated.', variant: 'success' });
      setAssessOpen(false);
      setAssessSystemId('');
      await fetchData();
    } catch (e) {
      toast({ title: 'Assessment failed', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setAssessing(false);
    }
  }, [assessType, assessSystemId, assessing, fetchData]);

  const catEntries = Object.entries(categories);
  const overallScore = stats?.avg_score ?? 0;
  const dist = stats?.distribution ?? {};

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader2 size={24} className="animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col gap-8 p-6 md:p-8 max-w-7xl mx-auto w-full animate-fade-in">
      {/* Header */}
      <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">Risk Assessment</h1>
          <p className="text-muted-foreground mt-1">Evaluate and mitigate AI system risks</p>
        </div>
        <div className="flex items-center gap-2 mt-4 md:mt-0">
          <Button variant="outline" size="sm">
            <FileWarning className="mr-2 h-4 w-4" />
            Export Report
          </Button>
          <Button size="sm" onClick={() => setAssessOpen(true)}>
            <Brain className="mr-2 h-4 w-4" />
            New Assessment
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardContent className="p-6">
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/10">
                <BarChart3 className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              </div>
              {overallScore > 0 && (
                <Badge variant={overallScore >= 70 ? 'success' : 'warning'}>
                  {scoreLabel(overallScore)}
                </Badge>
              )}
            </div>
            <div className="mt-4">
              <p className={cn('text-3xl font-bold tabular-nums', scoreColor(overallScore))}>
                {overallScore}<span className="text-lg text-muted-foreground font-normal">/100</span>
              </p>
              <p className="text-sm text-muted-foreground mt-0.5">Overall Risk Score</p>
            </div>
            <Progress value={overallScore} className={cn('mt-3', scoreBarColor(overallScore))} />
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-500/10">
              <AlertTriangle className="h-5 w-5 text-red-600 dark:text-red-400" />
            </div>
            <div className="mt-4">
              <p className="text-3xl font-bold text-red-600 dark:text-red-400">{dist.critical ?? 0}</p>
              <p className="text-sm text-muted-foreground">Critical Issues</p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500/10">
              <Shield className="h-5 w-5 text-blue-600 dark:text-blue-400" />
            </div>
            <div className="mt-4">
              <p className="text-3xl font-bold">{(dist.high ?? 0) + (dist.medium ?? 0)}</p>
              <p className="text-sm text-muted-foreground">Open Mitigations</p>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-6">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-emerald-500/10">
              <Clock className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="mt-4">
              <p className="text-3xl font-bold">{stats?.total_assessed ?? 0}</p>
              <p className="text-sm text-muted-foreground">Systems Assessed</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Risk Categories */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-primary" />
            Risk Categories
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {catEntries.map(([key, cat]) => {
              const meta = CATEGORY_ICONS[key] || CATEGORY_ICONS.operational;
              const Icon = meta.icon;
              return (
                <Card key={key} className="border border-border/60">
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div className={cn('h-9 w-9 rounded-lg flex items-center justify-center', meta.bg)}>
                          <Icon className={cn('h-4 w-4', meta.color)} />
                        </div>
                        <div>
                          <p className="font-medium text-sm">{cat.label}</p>
                          <p className="text-xs text-muted-foreground">{cat.description}</p>
                        </div>
                      </div>
                      <p className={cn('text-lg font-bold tabular-nums', scoreColor(cat.score))}>
                        {cat.score}
                      </p>
                    </div>
                    <Progress value={cat.score} className={cn('mt-3 h-1.5', scoreBarColor(cat.score))} />
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {catEntries.length === 0 && (
            <div className="text-center py-8 text-muted-foreground">
              <AlertTriangle className="h-8 w-8 mx-auto mb-2 opacity-30" />
              <p>No risk categories loaded. Run an assessment to see results.</p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Recent Risk Events */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <Activity className="h-5 w-5 text-primary" />
              Recent Risk Events
            </CardTitle>
            <div className="flex gap-1">
              {['All', 'Critical', 'High', 'Medium'].map(f => (
                <Button
                  key={f}
                  variant={eventFilter === f ? 'default' : 'ghost'}
                  size="sm"
                  className="h-7 text-xs"
                  onClick={() => setEventFilter(f)}
                >
                  {f}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="text-center py-6 text-muted-foreground">
            <p className="text-sm">No risk events recorded yet.</p>
            <p className="text-xs mt-1">Events appear as your AI systems are assessed and monitored.</p>
          </div>
        </CardContent>
      </Card>

      <Dialog open={assessOpen} onOpenChange={setAssessOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Brain className="h-5 w-5 text-primary" />
              New Risk Assessment
            </DialogTitle>
            <DialogDescription>
              Pick a system to score across bias, privacy, security, transparency,
              operational and regulatory risk categories.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                System type
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(['workflow', 'agent', 'chatbot'] as SystemType[]).map(t => (
                  <Button
                    key={t}
                    type="button"
                    variant={assessType === t ? 'default' : 'outline'}
                    size="sm"
                    className="capitalize"
                    onClick={() => setAssessType(t)}
                  >
                    {t}
                  </Button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                System
              </label>
              {systemsLoading ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground py-3">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading {assessType}s…
                </div>
              ) : availableSystems.length === 0 ? (
                <p className="text-xs text-muted-foreground py-3">
                  No {assessType}s found. Create one first and then run an assessment.
                </p>
              ) : (
                <select
                  value={assessSystemId}
                  onChange={e => setAssessSystemId(e.target.value)}
                  className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm focus:outline-none focus:ring-2 focus:ring-ring"
                >
                  <option value="">Select a {assessType}…</option>
                  {availableSystems.map(s => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              )}
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setAssessOpen(false)} disabled={assessing}>
              Cancel
            </Button>
            <Button size="sm" onClick={submitAssessment} disabled={!assessSystemId || assessing}>
              {assessing ? (
                <><Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Scoring…</>
              ) : (
                <><Brain className="mr-2 h-3.5 w-3.5" /> Run assessment</>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
