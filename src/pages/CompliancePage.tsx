import { useState } from 'react';
import {
  FileText, Download, ShieldCheck, Clock, AlertTriangle,
  CheckCircle2, ChevronRight, Calendar, BarChart3,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '../components/ui/card';
import { Button } from '../components/ui/button';
import { Badge } from '../components/ui/badge';
import { Progress } from '../components/ui/progress';

/* ── Types ── */

interface Framework {
  name: string;
  badge: string;
  percent: number;
  met: number;
  total: number;
  label: string;
  status: 'Compliant' | 'In Progress';
  deadline?: string;
}

interface ComplianceEvent {
  message: string;
  time: string;
}

/* ── Data ── */

const frameworks: Framework[] = [
  {
    name: 'EU AI Act',
    badge: 'EU',
    percent: 87,
    met: 31,
    total: 36,
    label: 'requirements',
    status: 'In Progress',
    deadline: 'Aug 2, 2026',
  },
  {
    name: 'NIST AI RMF',
    badge: 'NIST',
    percent: 94,
    met: 47,
    total: 50,
    label: 'controls',
    status: 'Compliant',
  },
  {
    name: 'ISO 42001',
    badge: 'ISO',
    percent: 72,
    met: 29,
    total: 40,
    label: 'controls',
    status: 'In Progress',
  },
  {
    name: 'Colorado SB24-205',
    badge: 'CO',
    percent: 100,
    met: 12,
    total: 12,
    label: 'requirements',
    status: 'Compliant',
    deadline: 'Jun 30, 2026',
  },
  {
    name: 'SOC 2 Type II',
    badge: 'SOC2',
    percent: 91,
    met: 64,
    total: 70,
    label: 'controls',
    status: 'In Progress',
  },
  {
    name: 'GDPR (AI provisions)',
    badge: 'GDPR',
    percent: 95,
    met: 19,
    total: 20,
    label: 'requirements',
    status: 'Compliant',
  },
];

const recentEvents: ComplianceEvent[] = [
  { message: 'EU AI Act documentation updated for Model Registry', time: '2 hours ago' },
  { message: 'Bias assessment completed for Hiring Agent', time: '5 hours ago' },
  { message: 'NIST control MAP-2.1 evidence uploaded', time: '1 day ago' },
  { message: 'Quarterly compliance report generated', time: '2 days ago' },
  { message: 'New high-risk AI system flagged for review', time: '3 days ago' },
];

/* ── Helpers ── */

function statusVariant(status: Framework['status']): 'success' | 'warning' {
  return status === 'Compliant' ? 'success' : 'warning';
}

function progressColor(percent: number): string {
  if (percent === 100) return 'bg-emerald-500';
  if (percent >= 90) return 'bg-emerald-400';
  if (percent >= 80) return 'bg-amber-400';
  return 'bg-amber-500';
}

/* ── Component ── */

export default function CompliancePage() {
  const [generating, setGenerating] = useState(false);

  const handleGenerateReport = () => {
    setGenerating(true);
    setTimeout(() => setGenerating(false), 2000);
  };

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">

        {/* ── Header ── */}
        <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight text-foreground flex items-center gap-2">
              <ShieldCheck className="h-8 w-8 text-primary" />
              Compliance
            </h1>
            <p className="mt-1 text-muted-foreground">
              Regulatory framework tracking and audit-ready reporting
            </p>
          </div>
          <Button onClick={handleGenerateReport} disabled={generating}>
            {generating ? (
              <>
                <Clock className="mr-2 h-4 w-4 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <Download className="mr-2 h-4 w-4" />
                Generate Report
              </>
            )}
          </Button>
        </div>

        {/* ── Framework cards ── */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {frameworks.map((fw) => (
            <Card
              key={fw.name}
              className="rounded-xl border border-border/60 hover:shadow-md transition-shadow"
            >
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="font-mono text-xs">
                      {fw.badge}
                    </Badge>
                    <CardTitle className="text-base font-semibold">{fw.name}</CardTitle>
                  </div>
                  <Badge variant={statusVariant(fw.status)}>
                    {fw.status === 'Compliant' ? (
                      <CheckCircle2 className="mr-1 h-3 w-3" />
                    ) : (
                      <Clock className="mr-1 h-3 w-3" />
                    )}
                    {fw.status}
                  </Badge>
                </div>
              </CardHeader>

              <CardContent className="space-y-4">
                {/* Progress */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">Compliance</span>
                    <span className="font-semibold text-foreground">{fw.percent}%</span>
                  </div>
                  <Progress value={fw.percent} className={progressColor(fw.percent)} />
                </div>

                {/* Requirements met */}
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">
                    {fw.label.charAt(0).toUpperCase() + fw.label.slice(1)} met
                  </span>
                  <span className="font-medium text-foreground">
                    {fw.met}/{fw.total}
                  </span>
                </div>

                {/* Deadline */}
                {fw.deadline && (
                  <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Calendar className="h-3.5 w-3.5" />
                    <span>Deadline: {fw.deadline}</span>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>

        {/* ── Recent Compliance Events ── */}
        <Card className="rounded-xl border border-border/60">
          <CardHeader>
            <CardTitle className="text-lg font-semibold flex items-center gap-2">
              <BarChart3 className="h-5 w-5 text-primary" />
              Recent Compliance Events
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y divide-border">
              {recentEvents.map((event, i) => {
                const isWarning = event.message.toLowerCase().includes('flagged');
                return (
                  <li
                    key={i}
                    className="flex items-start sm:items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                  >
                    <div className="flex items-start gap-3">
                      {isWarning ? (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                      ) : (
                        <FileText className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
                      )}
                      <span className="text-sm text-foreground">{event.message}</span>
                    </div>
                    <span className="shrink-0 text-xs text-muted-foreground flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {event.time}
                    </span>
                  </li>
                );
              })}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
