import { useState } from 'react';
import {
  Shield, AlertTriangle, CheckCircle2, XCircle, DollarSign,
  Clock, ChevronDown, Bot,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { Badge } from '../ui/badge';

interface ActivityEvent {
  id: string;
  type: 'authorized' | 'denied' | 'escalated' | 'policy_created' | 'budget_alert' | 'agent_registered';
  agent_name?: string;
  action?: string;
  detail?: string;
  cost?: number;
  timestamp: string;
}

const EVENT_CONFIG: Record<string, { icon: React.ElementType; color: string; bg: string; label: string }> = {
  authorized: { icon: CheckCircle2, color: 'text-emerald-500', bg: 'bg-emerald-500', label: 'Authorized' },
  denied: { icon: XCircle, color: 'text-red-500', bg: 'bg-red-500', label: 'Denied' },
  escalated: { icon: AlertTriangle, color: 'text-amber-500', bg: 'bg-amber-500', label: 'Escalated' },
  policy_created: { icon: Shield, color: 'text-blue-500', bg: 'bg-blue-500', label: 'Policy Created' },
  budget_alert: { icon: DollarSign, color: 'text-orange-500', bg: 'bg-orange-500', label: 'Budget Alert' },
  agent_registered: { icon: Bot, color: 'text-violet-500', bg: 'bg-violet-500', label: 'Agent Registered' },
};

function relativeTime(ts: string): string {
  const diff = Date.now() - new Date(ts).getTime();
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return 'just now';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

interface ActivityTimelineProps {
  events: ActivityEvent[];
  maxVisible?: number;
}

export default function ActivityTimeline({ events, maxVisible = 5 }: ActivityTimelineProps) {
  const [showAll, setShowAll] = useState(false);
  const visible = showAll ? events : events.slice(0, maxVisible);

  if (events.length === 0) {
    return (
      <div className="text-center py-8">
        <Clock size={20} className="mx-auto text-muted-foreground/40 mb-2" />
        <p className="text-xs text-muted-foreground">No recent activity</p>
      </div>
    );
  }

  return (
    <div className="space-y-0">
      {visible.map((event, i) => {
        const config = EVENT_CONFIG[event.type] || EVENT_CONFIG.authorized;
        const Icon = config.icon;
        const isLast = i === visible.length - 1;

        return (
          <div key={event.id} className="relative flex gap-3 pb-4">
            {/* Timeline line */}
            {!isLast && (
              <div className="absolute left-[9px] top-6 w-px h-[calc(100%-12px)] bg-border" />
            )}

            {/* Dot */}
            <div className={cn('w-[18px] h-[18px] rounded-full flex items-center justify-center shrink-0 mt-0.5', config.bg + '/15')}>
              <div className={cn('w-2 h-2 rounded-full', config.bg)} />
            </div>

            {/* Content */}
            <div className="flex-1 min-w-0">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground truncate">
                    {event.agent_name && <span className="font-semibold">{event.agent_name}</span>}
                    {event.agent_name && event.action && ' — '}
                    {event.action || config.label}
                  </p>
                  {event.detail && (
                    <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{event.detail}</p>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {event.cost != null && event.cost > 0 && (
                    <span className="text-[10px] text-muted-foreground/60 font-mono">${event.cost.toFixed(2)}</span>
                  )}
                  <span className="text-[10px] text-muted-foreground/50">{relativeTime(event.timestamp)}</span>
                </div>
              </div>
            </div>
          </div>
        );
      })}

      {events.length > maxVisible && !showAll && (
        <button
          onClick={() => setShowAll(true)}
          className="flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors w-full justify-center py-2"
        >
          <ChevronDown size={12} />
          Show {events.length - maxVisible} more
        </button>
      )}
    </div>
  );
}

export type { ActivityEvent };
