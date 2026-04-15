import { useState } from 'react';
import {
  AlertTriangle, Shield, TrendingDown, Clock, CheckCircle2,
  XCircle, Activity, Eye, Search, Filter, ChevronRight,
  BarChart3, ShieldAlert, Lock, Scale, Brain, FileWarning,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Progress } from '../components/ui/progress';
import { cn } from '../lib/utils';

/* ── Data ── */

interface RiskCategory {
  name: string;
  score: number;
  description: string;
  icon: React.ElementType;
  color: string;
  bg: string;
}

interface RiskEvent {
  id: string;
  title: string;
  severity: 'Critical' | 'High' | 'Medium' | 'Low';
  timeAgo: string;
  status: string;
  statusVariant: 'destructive' | 'warning' | 'success' | 'info' | 'secondary' | 'default';
}

const RISK_CATEGORIES: RiskCategory[] = [
  {
    name: 'Bias & Fairness',
    score: 78,
    description: '2 systems flagged for demographic bias',
    icon: Scale,
    color: 'text-amber-600 dark:text-amber-400',
    bg: 'bg-amber-500/10',
  },
  {
    name: 'Data Privacy',
    score: 85,
    description: 'PII handling compliant across 94% of systems',
    icon: Lock,
    color: 'text-blue-600 dark:text-blue-400',
    bg: 'bg-blue-500/10',
  },
  {
    name: 'Operational Risk',
    score: 65,
    description: '3 agents exceeded runtime limits this week',
    icon: Activity,
    color: 'text-orange-600 dark:text-orange-400',
    bg: 'bg-orange-500/10',
  },
  {
    name: 'Regulatory Compliance',
    score: 87,
    description: 'EU AI Act readiness at 87%',
    icon: Shield,
    color: 'text-emerald-600 dark:text-emerald-400',
    bg: 'bg-emerald-500/10',
  },
  {
    name: 'Security',
    score: 91,
    description: 'No prompt injection incidents detected',
    icon: ShieldAlert,
    color: 'text-green-600 dark:text-green-400',
    bg: 'bg-green-500/10',
  },
  {
    name: 'Transparency',
    score: 70,
    description: '5 systems missing model cards',
    icon: Eye,
    color: 'text-violet-600 dark:text-violet-400',
    bg: 'bg-violet-500/10',
  },
];

const RISK_EVENTS: RiskEvent[] = [
  {
    id: '1',
    title: 'Resume Screening Agent flagged for age bias',
    severity: 'Critical',
    timeAgo: '3 hours ago',
    status: 'Investigating',
    statusVariant: 'destructive',
  },
  {
    id: '2',
    title: 'Fraud Detection Model drift detected',
    severity: 'High',
    timeAgo: '1 day ago',
    status: 'Mitigated',
    statusVariant: 'success',
  },
  {
    id: '3',
    title: 'Sales Agent exceeded $200 budget in single run',
    severity: 'Medium',
    timeAgo: '1 day ago',
    status: 'Policy updated',
    statusVariant: 'info',
  },
  {
    id: '4',
    title: 'Content Moderation AI false positive rate spike',
    severity: 'High',
    timeAgo: '2 days ago',
    status: 'Under review',
    statusVariant: 'warning',
  },
  {
    id: '5',
    title: 'New model deployment without impact assessment',
    severity: 'Medium',
    timeAgo: '3 days ago',
    status: 'Blocked',
    statusVariant: 'destructive',
  },
];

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
  if (score >= 85) return 'Low';
  if (score >= 70) return 'Medium';
  return 'High';
}

function severityBadgeVariant(severity: string): 'destructive' | 'warning' | 'secondary' | 'default' {
  switch (severity) {
    case 'Critical': return 'destructive';
    case 'High': return 'warning';
    case 'Medium': return 'secondary';
    default: return 'default';
  }
}

/* ── Component ── */

export default function RiskPage() {
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [eventFilter, setEventFilter] = useState<string>('all');

  const overallScore = 72;

  const filteredEvents = eventFilter === 'all'
    ? RISK_EVENTS
    : RISK_EVENTS.filter((e) => e.severity === eventFilter);

  return (
    <div className="flex flex-1 flex-col gap-8 p-6 md:p-8 max-w-7xl mx-auto w-full">
      {/* ── Header ── */}
      <div className="flex flex-col gap-1 md:flex-row md:items-center md:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight md:text-3xl">
            Risk Assessment
          </h1>
          <p className="text-muted-foreground mt-1">
            Evaluate and mitigate AI system risks
          </p>
        </div>
        <div className="flex items-center gap-2 mt-4 md:mt-0">
          <Button variant="outline" size="sm">
            <FileWarning className="mr-2 h-4 w-4" />
            Export Report
          </Button>
          <Button size="sm">
            <Brain className="mr-2 h-4 w-4" />
            New Assessment
          </Button>
        </div>
      </div>

      {/* ── Summary Cards ── */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Overall Risk Score */}
        <Card className="rounded-xl border border-border/60">
          <CardContent className="p-6">
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-amber-500/10">
                <BarChart3 className="h-5 w-5 text-amber-600 dark:text-amber-400" />
              </div>
              <Badge variant="warning">Medium</Badge>
            </div>
            <div className="mt-4">
              <p className="text-3xl font-bold tracking-tight">
                <span className={scoreColor(overallScore)}>{overallScore}</span>
                <span className="text-lg text-muted-foreground font-normal">/100</span>
              </p>
              <p className="text-sm text-muted-foreground mt-1">Overall Risk Score</p>
            </div>
            <Progress value={overallScore} className="mt-3 h-2" />
          </CardContent>
        </Card>

        {/* Critical Issues */}
        <Card className="rounded-xl border border-border/60">
          <CardContent className="p-6">
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-red-500/10">
                <XCircle className="h-5 w-5 text-red-600 dark:text-red-400" />
              </div>
              <Badge variant="destructive">Urgent</Badge>
            </div>
            <div className="mt-4">
              <p className="text-3xl font-bold tracking-tight text-red-600 dark:text-red-400">3</p>
              <p className="text-sm text-muted-foreground mt-1">Critical Issues</p>
            </div>
          </CardContent>
        </Card>

        {/* Open Mitigations */}
        <Card className="rounded-xl border border-border/60">
          <CardContent className="p-6">
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-500/10">
                <Shield className="h-5 w-5 text-blue-600 dark:text-blue-400" />
              </div>
              <Badge variant="info">In Progress</Badge>
            </div>
            <div className="mt-4">
              <p className="text-3xl font-bold tracking-tight">8</p>
              <p className="text-sm text-muted-foreground mt-1">Open Mitigations</p>
            </div>
          </CardContent>
        </Card>

        {/* Assessments Due */}
        <Card className="rounded-xl border border-border/60">
          <CardContent className="p-6">
            <div className="flex items-start justify-between">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-violet-500/10">
                <Clock className="h-5 w-5 text-violet-600 dark:text-violet-400" />
              </div>
              <Badge variant="secondary">Upcoming</Badge>
            </div>
            <div className="mt-4">
              <p className="text-3xl font-bold tracking-tight">4</p>
              <p className="text-sm text-muted-foreground mt-1">Assessments Due</p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ── Risk Categories ── */}
      <Card className="rounded-xl border border-border/60">
        <CardHeader className="pb-4">
          <CardTitle className="text-lg font-semibold flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-muted-foreground" />
            Risk Categories
          </CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {RISK_CATEGORIES.map((cat) => {
            const Icon = cat.icon;
            return (
              <button
                key={cat.name}
                onClick={() =>
                  setSelectedCategory(selectedCategory === cat.name ? null : cat.name)
                }
                className={cn(
                  'flex flex-col gap-3 rounded-lg border p-4 text-left transition-colors hover:bg-muted/50',
                  selectedCategory === cat.name && 'border-primary bg-muted/40',
                )}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className={cn('flex h-8 w-8 items-center justify-center rounded-md', cat.bg)}>
                      <Icon className={cn('h-4 w-4', cat.color)} />
                    </div>
                    <span className="font-medium text-sm">{cat.name}</span>
                  </div>
                  <span className={cn('text-lg font-bold', scoreColor(cat.score))}>
                    {cat.score}
                  </span>
                </div>
                <div className="w-full rounded-full bg-muted h-2 overflow-hidden">
                  <div
                    className={cn('h-full rounded-full transition-all', scoreBarColor(cat.score))}
                    style={{ width: `${cat.score}%` }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">{cat.description}</p>
              </button>
            );
          })}
        </CardContent>
      </Card>

      {/* ── Recent Risk Events ── */}
      <Card className="rounded-xl border border-border/60">
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <Activity className="h-5 w-5 text-muted-foreground" />
              Recent Risk Events
            </CardTitle>
            <div className="flex items-center gap-2">
              {['all', 'Critical', 'High', 'Medium'].map((f) => (
                <Button
                  key={f}
                  variant={eventFilter === f ? 'default' : 'outline'}
                  size="sm"
                  onClick={() => setEventFilter(f)}
                  className="text-xs"
                >
                  {f === 'all' ? 'All' : f}
                </Button>
              ))}
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="divide-y divide-border">
            {filteredEvents.map((event) => (
              <div
                key={event.id}
                className="flex flex-col gap-2 py-4 sm:flex-row sm:items-center sm:justify-between first:pt-0 last:pb-0"
              >
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <div className="mt-0.5">
                    {event.severity === 'Critical' ? (
                      <XCircle className="h-4 w-4 text-red-500" />
                    ) : event.severity === 'High' ? (
                      <AlertTriangle className="h-4 w-4 text-orange-500" />
                    ) : (
                      <TrendingDown className="h-4 w-4 text-amber-500" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{event.title}</p>
                    <p className="text-xs text-muted-foreground flex items-center gap-1 mt-0.5">
                      <Clock className="h-3 w-3" />
                      {event.timeAgo}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 pl-7 sm:pl-0">
                  <Badge variant={severityBadgeVariant(event.severity)} className="text-xs">
                    {event.severity}
                  </Badge>
                  <Badge variant={event.statusVariant} className="text-xs">
                    {event.status}
                  </Badge>
                  <Button variant="ghost" size="sm" className="h-7 w-7 p-0">
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </div>
            ))}
            {filteredEvents.length === 0 && (
              <div className="py-8 text-center text-sm text-muted-foreground">
                No events match the selected filter.
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
