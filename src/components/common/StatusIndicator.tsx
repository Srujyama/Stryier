import { useState, useEffect, useCallback } from 'react';
import { cn } from '../../lib/utils';

type Status = 'connected' | 'degraded' | 'disconnected' | 'checking';

const STATUS_CONFIG: Record<Status, { label: string; color: string; dotColor: string }> = {
  connected: { label: 'All systems operational', color: 'text-emerald-500', dotColor: 'bg-emerald-500' },
  degraded: { label: 'Degraded performance', color: 'text-amber-500', dotColor: 'bg-amber-500' },
  disconnected: { label: 'Connection issues', color: 'text-red-500', dotColor: 'bg-red-500' },
  checking: { label: 'Checking...', color: 'text-muted-foreground', dotColor: 'bg-muted-foreground' },
};

export default function StatusIndicator({ collapsed }: { collapsed: boolean }) {
  const [status, setStatus] = useState<Status>('checking');

  const checkStatus = useCallback(async () => {
    const start = Date.now();
    try {
      const res = await fetch('/api/health', { signal: AbortSignal.timeout(5000) });
      const latency = Date.now() - start;
      if (res.ok) {
        setStatus(latency > 2000 ? 'degraded' : 'connected');
      } else {
        setStatus('degraded');
      }
    } catch {
      setStatus('disconnected');
    }
  }, []);

  useEffect(() => {
    checkStatus();
    const interval = setInterval(checkStatus, 60000); // Check every 60s
    return () => clearInterval(interval);
  }, [checkStatus]);

  const config = STATUS_CONFIG[status];

  if (collapsed) {
    return (
      <div className="flex justify-center py-1" title={config.label}>
        <div className={cn('w-2 h-2 rounded-full', config.dotColor)} />
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 px-3 py-1">
      <div className="relative">
        <div className={cn('w-1.5 h-1.5 rounded-full', config.dotColor)} />
        {status === 'connected' && (
          <div className={cn('absolute inset-0 w-1.5 h-1.5 rounded-full animate-ping opacity-75', config.dotColor)} />
        )}
      </div>
      <span className={cn('text-[10px]', config.color)}>{config.label}</span>
    </div>
  );
}
