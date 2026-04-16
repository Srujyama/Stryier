import { useState } from 'react';
import { Check, X, ChevronDown, ChevronUp, Clock, Bot, Loader2 } from 'lucide-react';
import { Card, CardContent } from '../ui/card';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Textarea } from '../ui/textarea';
import { cn } from '../../lib/utils';
import { toast } from '../../hooks/useToast';

/* ── Types ── */

export interface Escalation {
  id: string;
  agent_name: string;
  action_type: string;
  action_summary: string;
  action_detail?: Record<string, unknown>;
  cost_estimate?: number;
  scope_rule?: string;
  reason?: string;
  created_at: string;
  status: 'pending' | 'approved' | 'rejected';
  /** Additional fields the backend may include */
  recipient?: string;
  subject?: string;
}

interface EscalationCardProps {
  escalation: Escalation;
  onApprove: (id: string, notes: string) => Promise<void>;
  onReject: (id: string, notes: string) => Promise<void>;
}

/* ── Helpers ── */

function formatWaitTime(createdAt: string): string {
  const diffMs = Date.now() - new Date(createdAt).getTime();
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `Waiting ${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Waiting ${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `Waiting ${days}d ${hours % 24}h`;
}

function formatCost(n: number | undefined | null): string {
  if (n == null) return '--';
  return `$${n.toFixed(4)}`;
}

/* ── Component ── */

export default function EscalationCard({ escalation, onApprove, onReject }: EscalationCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState<'approve' | 'reject' | null>(null);
  const [decided, setDecided] = useState<'approved' | 'rejected' | null>(null);

  const handleDecision = async (action: 'approve' | 'reject') => {
    setSubmitting(action);
    try {
      if (action === 'approve') {
        await onApprove(escalation.id, notes);
      } else {
        await onReject(escalation.id, notes);
      }
      setDecided(action === 'approve' ? 'approved' : 'rejected');
    } catch (err) {
      toast({ title: `Failed to ${action} escalation`, description: (err as Error).message || 'Please try again', variant: 'destructive' });
    } finally {
      setSubmitting(null);
    }
  };

  /* ── Decided state ── */
  if (decided) {
    return (
      <Card className={cn(
        'rounded-xl border-2 transition-all duration-300',
        decided === 'approved'
          ? 'border-emerald-500/40 bg-emerald-500/5'
          : 'border-red-500/40 bg-red-500/5',
      )}>
        <CardContent className="p-5 text-center">
          <div className={cn(
            'w-12 h-12 rounded-full flex items-center justify-center mx-auto mb-3',
            decided === 'approved' ? 'bg-emerald-500/15' : 'bg-red-500/15',
          )}>
            {decided === 'approved'
              ? <Check size={24} className="text-emerald-500" />
              : <X size={24} className="text-red-500" />}
          </div>
          <p className="text-sm font-semibold text-foreground">
            {decided === 'approved' ? 'Approved' : 'Rejected'}
          </p>
          <p className="text-xs text-muted-foreground mt-1">
            {escalation.agent_name} - {escalation.action_type}
          </p>
        </CardContent>
      </Card>
    );
  }

  const waitText = formatWaitTime(escalation.created_at);
  const isUrgent = (Date.now() - new Date(escalation.created_at).getTime()) > 3_600_000; // > 1 hour

  return (
    <Card className={cn(
      'rounded-xl border transition-all duration-200',
      isUrgent
        ? 'border-amber-500/60 shadow-amber-500/10 shadow-md'
        : 'border-border/60',
    )}>
      <CardContent className="p-5">
        {/* Agent & action header */}
        <div className="flex items-start gap-3 mb-3">
          <div className="w-10 h-10 rounded-full bg-violet-500/10 flex items-center justify-center shrink-0">
            <Bot size={20} className="text-violet-500" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-foreground truncate">
              {escalation.agent_name}
            </p>
            <p className="text-sm text-muted-foreground">
              wants to <span className="font-medium text-foreground">{escalation.action_type}</span>
            </p>
          </div>
          <Badge
            variant="warning"
            className="shrink-0 text-[11px] px-2 py-0.5 rounded-full"
          >
            Pending
          </Badge>
        </div>

        {/* Action details */}
        <div className="space-y-2 mb-4 pl-[52px]">
          {escalation.action_summary && (
            <p className="text-sm text-foreground/80">{escalation.action_summary}</p>
          )}
          {escalation.recipient && (
            <p className="text-xs text-muted-foreground">
              To: <span className="text-foreground/70">{escalation.recipient}</span>
            </p>
          )}
          {escalation.subject && (
            <p className="text-xs text-muted-foreground">
              Subject: <span className="text-foreground/70">{escalation.subject}</span>
            </p>
          )}
          {escalation.cost_estimate != null && (
            <p className="text-xs text-muted-foreground">
              Cost: <span className="font-medium text-foreground/70">{formatCost(escalation.cost_estimate)}</span>
            </p>
          )}
          {escalation.scope_rule && (
            <p className="text-xs text-muted-foreground">
              Rule: <span className="text-amber-500 font-medium">{escalation.scope_rule}</span>
            </p>
          )}
          {escalation.reason && (
            <p className="text-xs text-muted-foreground">
              Reason: <span className="text-foreground/70">{escalation.reason}</span>
            </p>
          )}
        </div>

        {/* Wait time */}
        <div className="flex items-center gap-1.5 mb-4 pl-[52px]">
          <Clock size={13} className={cn(
            isUrgent ? 'text-amber-500' : 'text-muted-foreground/60',
          )} aria-hidden="true" />
          <span className={cn(
            'text-xs font-medium',
            isUrgent ? 'text-amber-500' : 'text-muted-foreground',
          )}>
            {waitText}
          </span>
        </div>

        {/* Expand full details */}
        {escalation.action_detail && Object.keys(escalation.action_detail).length > 0 && (
          <div className="mb-4 pl-[52px]">
            <button
              onClick={() => setExpanded(!expanded)}
              className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground transition-colors"
              aria-expanded={expanded}
              aria-label="Toggle full action details"
            >
              {expanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              {expanded ? 'Hide full details' : 'Show full details'}
            </button>
            {expanded && (
              <pre className="mt-2 p-3 rounded-lg bg-muted/50 text-xs text-foreground/70 overflow-x-auto max-h-60 whitespace-pre-wrap break-words font-mono">
                {JSON.stringify(escalation.action_detail, null, 2)}
              </pre>
            )}
          </div>
        )}

        {/* Notes input */}
        <div className="mb-4 pl-[52px]">
          <Textarea
            placeholder="Decision notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="min-h-[40px] text-sm"
            rows={2}
            disabled={submitting !== null}
          />
        </div>

        {/* Action buttons -- large touch targets for mobile */}
        <div className="grid grid-cols-2 gap-3 pl-[52px]">
          <Button
            onClick={() => handleDecision('approve')}
            disabled={submitting !== null}
            className="h-12 text-sm font-semibold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg gap-2"
          >
            {submitting === 'approve' ? (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <Check size={16} aria-hidden="true" />
            )}
            Approve
          </Button>
          <Button
            onClick={() => handleDecision('reject')}
            disabled={submitting !== null}
            variant="destructive"
            className="h-12 text-sm font-semibold rounded-lg gap-2"
          >
            {submitting === 'reject' ? (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <X size={16} aria-hidden="true" />
            )}
            Reject
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
