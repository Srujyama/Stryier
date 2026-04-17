import { useState, useEffect, useCallback } from 'react';
import {
  FileText, Download, ShieldCheck, Clock, AlertTriangle,
  CheckCircle2, ChevronRight, Calendar, BarChart3, ChevronLeft,
  Loader2, Circle, CheckCircle, XCircle, MinusCircle, ArrowLeft,
  Sparkles, Lock, RefreshCw,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Progress } from '../components/ui/progress';
import { cn } from '../lib/utils';
import { authedFetch, waitForAuth } from '../lib/authedFetch';
import { auth } from '../lib/firebase';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';

/* ── Types ── */

interface Framework {
  id: string;
  framework_key: string;
  name: string;
  total_requirements: number;
  completed_requirements: number;
  completion_pct: number;
  status: string;
  deadline: string | null;
  last_updated: string;
}

interface Requirement {
  id: string;
  section: string;
  requirement_text: string;
  requirement?: string;
  status: 'met' | 'partial' | 'not_met' | 'not_applicable';
  evidence_notes: string;
  category?: string;
  auto_status?: 'met' | 'partial' | 'not_met' | 'unknown' | null;
  auto_evidence?: string | null;
  manual_override?: boolean;
  last_auto_checked_at?: string | null;
  updated_at: string;
}

/* ── Helpers ── */

function progressColor(percent: number): string {
  if (percent >= 100) return 'bg-emerald-500';
  if (percent >= 80) return 'bg-emerald-400';
  if (percent >= 50) return 'bg-amber-400';
  return 'bg-amber-500';
}

function statusIcon(status: string) {
  switch (status) {
    case 'met': return <CheckCircle size={16} className="text-emerald-500" />;
    case 'partial': return <MinusCircle size={16} className="text-amber-500" />;
    case 'not_applicable': return <Circle size={16} className="text-muted-foreground" />;
    default: return <XCircle size={16} className="text-red-400" />;
  }
}

function statusLabel(status: string) {
  switch (status) {
    case 'met': return 'Met';
    case 'partial': return 'Partial';
    case 'not_applicable': return 'N/A';
    default: return 'Not Met';
  }
}

const BADGE_MAP: Record<string, string> = {
  eu_ai_act: 'EU',
  nist_ai_rmf: 'NIST',
  iso_42001: 'ISO',
  colorado_sb24_205: 'CO',
  soc2: 'SOC2',
  gdpr: 'GDPR',
};

const DEADLINE_MAP: Record<string, string> = {
  eu_ai_act: 'Aug 2, 2026',
  colorado_sb24_205: 'Jun 30, 2026',
};

/* ── Framework Detail View ── */

function FrameworkDetail({
  framework,
  onBack,
}: {
  framework: Framework;
  onBack: () => void;
}) {
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [rechecking, setRechecking] = useState(false);

  const fetchRequirements = useCallback(async () => {
    try {
      const data = await authedFetch<{ requirements: Requirement[] } | Requirement[]>(
        `/api/governance/compliance/${framework.framework_key}`
      );
      const reqs = Array.isArray(data) ? data : (data as { requirements: Requirement[] })?.requirements ?? [];
      setRequirements(reqs);
    } catch (e) {
      console.error('Failed to load requirements:', e);
    } finally {
      setLoading(false);
    }
  }, [framework.framework_key]);

  useEffect(() => { fetchRequirements(); }, [fetchRequirements]);

  const updateRequirement = async (reqId: string, newStatus: string, notes?: string) => {
    setUpdatingId(reqId);
    try {
      await authedFetch(
        `/api/governance/compliance/${framework.framework_key}/requirements/${reqId}`,
        {
          method: 'PUT',
          body: JSON.stringify({ status: newStatus, evidence_notes: notes || '' }),
        }
      );
      setRequirements(prev =>
        prev.map(r => r.id === reqId
          ? { ...r, status: newStatus as Requirement['status'], manual_override: true }
          : r)
      );
      toast({ title: `Requirement marked as ${newStatus.replace('_', ' ')}`, variant: newStatus === 'met' ? 'success' : 'default' });
    } catch (e) {
      console.error('Failed to update requirement:', e);
      toast({ title: 'Failed to update requirement', variant: 'destructive' });
    } finally {
      setUpdatingId(null);
    }
  };

  const runRecheck = async () => {
    setRechecking(true);
    try {
      const data = await authedFetch<{ requirements: Requirement[]; summary: { updated: number; met: number; partial: number; not_met: number; unknown: number; respected_manual_overrides: number } }>(
        `/api/governance/compliance/${framework.framework_key}/recheck`,
        { method: 'POST' }
      );
      setRequirements(data.requirements ?? []);
      const s = data.summary;
      toast({
        title: 'Compliance recheck complete',
        description: `${s.updated} updated · ${s.met} met · ${s.partial} partial · ${s.not_met} not met · ${s.unknown} need manual review` +
          (s.respected_manual_overrides ? ` (${s.respected_manual_overrides} manual overrides kept)` : ''),
        variant: 'success',
      });
    } catch (e) {
      console.error('Recheck failed:', e);
      toast({ title: 'Recheck failed', description: (e as Error)?.message, variant: 'destructive' });
    } finally {
      setRechecking(false);
    }
  };

  const clearOverride = async (reqId: string) => {
    setUpdatingId(reqId);
    try {
      const data = await authedFetch<{ requirement: Requirement }>(
        `/api/governance/compliance/${framework.framework_key}/requirements/${reqId}/clear-override`,
        { method: 'POST' }
      );
      setRequirements(prev => prev.map(r => r.id === reqId ? data.requirement : r));
      toast({ title: 'Manual override cleared', variant: 'success' });
    } catch (e) {
      console.error('Failed to clear override:', e);
      toast({ title: 'Failed to clear override', variant: 'destructive' });
    } finally {
      setUpdatingId(null);
    }
  };

  const metCount = requirements.filter(r => r.status === 'met').length;
  const partialCount = requirements.filter(r => r.status === 'partial').length;
  const completion = requirements.length > 0 ? Math.round((metCount / requirements.length) * 100) : 0;

  // Group requirements by category (developer/deployer) or section
  const sections = new Map<string, Requirement[]>();
  requirements.forEach(r => {
    const key = r.category
      ? r.category.charAt(0).toUpperCase() + r.category.slice(1) + ' Obligations'
      : r.section || 'General';
    if (!sections.has(key)) sections.set(key, []);
    sections.get(key)!.push(r);
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <Loader2 size={24} className="animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Back + Header */}
      <div className="flex items-center gap-4">
        <Button variant="ghost" size="sm" onClick={onBack} className="gap-1">
          <ArrowLeft size={16} /> Back
        </Button>
        <div className="flex-1">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className="font-mono text-xs">
              {BADGE_MAP[framework.framework_key] || framework.framework_key}
            </Badge>
            <h2 className="text-xl font-bold">{framework.name}</h2>
          </div>
          {DEADLINE_MAP[framework.framework_key] && (
            <p className="text-sm text-muted-foreground mt-1 flex items-center gap-1">
              <Calendar size={14} /> Deadline: {DEADLINE_MAP[framework.framework_key]}
            </p>
          )}
        </div>
        <Button
          variant="default"
          size="sm"
          onClick={runRecheck}
          disabled={rechecking || loading}
          className="gap-1.5"
          title="Re-evaluate every requirement against your current governance state. Manual statuses are preserved."
        >
          {rechecking
            ? <Loader2 size={14} className="animate-spin" />
            : <RefreshCw size={14} />}
          Recheck
        </Button>
      </div>

      {/* Progress summary */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-4 text-center">
            <p className="text-3xl font-bold text-foreground">{completion}%</p>
            <p className="text-xs text-muted-foreground">Complete</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <p className="text-3xl font-bold text-emerald-600 dark:text-emerald-400">{metCount}</p>
            <p className="text-xs text-muted-foreground">Met</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <p className="text-3xl font-bold text-amber-600 dark:text-amber-400">{partialCount}</p>
            <p className="text-xs text-muted-foreground">Partial</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 text-center">
            <p className="text-3xl font-bold text-red-600 dark:text-red-400">
              {requirements.length - metCount - partialCount}
            </p>
            <p className="text-xs text-muted-foreground">Remaining</p>
          </CardContent>
        </Card>
      </div>

      <Progress value={completion} className={progressColor(completion)} />

      {/* Requirements by section */}
      {Array.from(sections.entries()).map(([sectionName, reqs]) => (
        <Card key={sectionName}>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
              {sectionName}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            {reqs.map((req) => (
              <div
                key={req.id}
                className={cn(
                  'flex items-start gap-3 py-3 px-3 rounded-lg transition-colors',
                  req.status === 'met' && 'bg-emerald-50 dark:bg-emerald-500/5',
                  updatingId === req.id && 'opacity-50',
                )}
              >
                {/* Status icon */}
                <div className="mt-0.5 shrink-0">
                  {updatingId === req.id
                    ? <Loader2 size={16} className="animate-spin text-muted-foreground" />
                    : statusIcon(req.status)}
                </div>

                {/* Requirement text */}
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <p className="text-xs font-medium text-muted-foreground">{req.section}</p>
                    {req.manual_override ? (
                      <button
                        onClick={() => clearOverride(req.id)}
                        disabled={updatingId === req.id}
                        className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground bg-muted/60 hover:bg-muted px-1.5 py-0.5 rounded"
                        title="Manual override active. Click to clear and let auto-checker update this requirement."
                      >
                        <Lock size={10} /> Manual
                      </button>
                    ) : req.auto_status && req.auto_status !== 'unknown' ? (
                      <span
                        className="inline-flex items-center gap-1 text-[10px] text-primary bg-primary/10 px-1.5 py-0.5 rounded"
                        title={req.auto_evidence || 'Auto-scored from governance signals'}
                      >
                        <Sparkles size={10} /> Auto
                      </span>
                    ) : null}
                  </div>
                  <p className={cn(
                    'text-sm',
                    req.status === 'met' ? 'text-muted-foreground line-through' : 'text-foreground',
                  )}>
                    {req.requirement_text || req.requirement || req.section}
                  </p>
                  {req.auto_evidence && !req.manual_override && (
                    <p className="text-xs text-muted-foreground mt-1">
                      {req.auto_evidence}
                    </p>
                  )}
                  {req.evidence_notes && (
                    <p className="text-xs text-muted-foreground mt-1 italic">
                      Evidence: {req.evidence_notes}
                    </p>
                  )}
                </div>

                {/* Status toggle buttons */}
                <div className="flex items-center gap-1 shrink-0">
                  {['not_met', 'partial', 'met'].map((s) => (
                    <button
                      key={s}
                      onClick={() => updateRequirement(req.id, s)}
                      disabled={updatingId === req.id || req.status === s}
                      className={cn(
                        'px-2 py-1 text-xs rounded-md transition-colors',
                        req.status === s
                          ? s === 'met' ? 'bg-emerald-500 text-white' : s === 'partial' ? 'bg-amber-500 text-white' : 'bg-red-500/80 text-white'
                          : 'text-muted-foreground hover:bg-accent',
                      )}
                    >
                      {statusLabel(s)}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/* ── Main Component ── */

export default function CompliancePage() {
  usePageTitle('Compliance');
  const [frameworks, setFrameworks] = useState<Framework[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedFramework, setSelectedFramework] = useState<Framework | null>(null);
  const [generating, setGenerating] = useState(false);

  const fetchFrameworks = useCallback(async () => {
    try {
      const data = await authedFetch<{ frameworks: Framework[] } | Framework[]>('/api/governance/compliance');
      const list = Array.isArray(data) ? data : (data as { frameworks: Framework[] })?.frameworks ?? [];
      setFrameworks(list);
    } catch (e) {
      console.error('Failed to load frameworks:', e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchFrameworks(); }, [fetchFrameworks]);

  const handleGenerateReport = async () => {
    setGenerating(true);
    try {
      await waitForAuth();
      const token = await auth.currentUser?.getIdToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const res = await fetch(`${backendUrl}/api/governance/reports/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ report_type: 'executive' }),
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'compliance-report.pdf';
        a.click();
        URL.revokeObjectURL(url);
        toast({ title: 'Compliance report downloaded', variant: 'success' });
      } else {
        const errText = await res.text().catch(() => res.statusText);
        toast({ title: 'Failed to generate report', description: errText || `Server returned ${res.status}`, variant: 'destructive' });
      }
    } catch (e) {
      toast({ title: 'Failed to generate report', description: (e as Error).message, variant: 'destructive' });
    } finally {
      setGenerating(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-96">
        <Loader2 size={24} className="animate-spin text-muted-foreground" />
      </div>
    );
  }

  // Detail view
  if (selectedFramework) {
    return (
      <div className="min-h-screen bg-background">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <FrameworkDetail
            framework={selectedFramework}
            onBack={() => { setSelectedFramework(null); fetchFrameworks(); }}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8 animate-fade-in">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground flex items-center gap-2">
              <ShieldCheck className="h-8 w-8 text-primary" />
              Compliance
            </h1>
            <p className="mt-1 text-muted-foreground">Regulatory framework tracking and audit-ready reporting</p>
          </div>
          <Button onClick={handleGenerateReport} disabled={generating}>
            {generating ? (
              <><Loader2 className="mr-2 h-4 w-4 animate-spin" />Generating...</>
            ) : (
              <><Download className="mr-2 h-4 w-4" />Generate Report</>
            )}
          </Button>
        </div>

        {/* Framework cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {frameworks.map((fw) => (
            <Card
              key={fw.id || fw.framework_key}
              className="rounded-xl border border-border/60 hover:shadow-md hover:border-primary/30 transition-all cursor-pointer"
              onClick={() => setSelectedFramework(fw)}
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="font-mono text-xs">
                      {BADGE_MAP[fw.framework_key] || fw.framework_key}
                    </Badge>
                    <CardTitle className="text-base font-semibold">{fw.name}</CardTitle>
                  </div>
                  <Badge variant={fw.completion_pct >= 100 ? 'success' : 'warning'}>
                    {fw.completion_pct >= 100 ? <CheckCircle2 className="mr-1 h-3 w-3" /> : <Clock className="mr-1 h-3 w-3" />}
                    {fw.completion_pct >= 100 ? 'Compliant' : 'In Progress'}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="flex items-center gap-4">
                  {/* Mini progress ring */}
                  <div className="relative w-14 h-14 shrink-0">
                    <svg className="w-full h-full -rotate-90" viewBox="0 0 48 48">
                      <circle cx="24" cy="24" r="20" fill="none" strokeWidth="4" className="stroke-muted/40" />
                      <circle
                        cx="24" cy="24" r="20"
                        fill="none" strokeWidth="4" strokeLinecap="round"
                        className={progressColor(fw.completion_pct).replace('bg-', 'stroke-')}
                        strokeDasharray={`${2 * Math.PI * 20}`}
                        strokeDashoffset={`${2 * Math.PI * 20 * (1 - fw.completion_pct / 100)}`}
                        style={{ transition: 'stroke-dashoffset 0.8s ease-out' }}
                      />
                    </svg>
                    <span className="absolute inset-0 flex items-center justify-center text-xs font-bold text-foreground">
                      {Math.round(fw.completion_pct)}%
                    </span>
                  </div>
                  <div className="flex-1 space-y-1">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">Requirements met</span>
                      <span className="font-medium text-foreground">
                        {fw.completed_requirements}/{fw.total_requirements}
                      </span>
                    </div>
                    <Progress value={fw.completion_pct} className={progressColor(fw.completion_pct)} />
                  </div>
                </div>
                {DEADLINE_MAP[fw.framework_key] && (
                  <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>Deadline: {DEADLINE_MAP[fw.framework_key]}</span>
                  </div>
                )}
                <div className="flex items-center justify-end text-xs text-muted-foreground">
                  <ChevronRight className="h-4 w-4" /> View requirements
                </div>
              </CardContent>
            </Card>
          ))}
        </div>

        {frameworks.length === 0 && (
          <Card className="text-center py-12">
            <CardContent>
              <ShieldCheck className="h-12 w-12 mx-auto text-muted-foreground/30 mb-3" />
              <p className="text-foreground font-medium">No compliance frameworks initialized yet.</p>
              <p className="text-sm text-muted-foreground mt-1 mb-4">
                Initialize EU AI Act, NIST AI RMF, ISO 42001, Colorado SB24-205, SOC 2, and GDPR frameworks.
              </p>
              <Button onClick={async () => {
                setLoading(true);
                try {
                  await authedFetch('/api/governance/compliance/initialize', { method: 'POST' });
                  await fetchFrameworks();
                } catch (e) {
                  console.error('Failed to initialize:', e);
                }
                setLoading(false);
              }} className="gap-2">
                <ShieldCheck size={16} />
                Initialize Compliance Frameworks
              </Button>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
