import clsx from 'clsx';

interface ApprovalTabsProps {
  tab: 'pending' | 'history';
  onTabChange: (tab: 'pending' | 'history') => void;
  pendingCount: number;
  historyCount: number;
}

export default function ApprovalTabs({ tab, onTabChange, pendingCount, historyCount }: ApprovalTabsProps) {
  return (
    <div className="flex gap-1 bg-background/50 border border-border rounded-xl p-1 mb-6 w-fit animate-fade-in">
      <button
        onClick={() => onTabChange('pending')}
        className={clsx(
          'px-4 py-2 text-sm font-medium rounded-lg transition-all',
          tab === 'pending' ? 'bg-zinc-600 text-foreground shadow-sm' : 'text-zinc-500 hover:text-zinc-300',
        )}
      >
        Pending ({pendingCount})
      </button>
      <button
        onClick={() => onTabChange('history')}
        className={clsx(
          'px-4 py-2 text-sm font-medium rounded-lg transition-all',
          tab === 'history' ? 'bg-zinc-600 text-foreground shadow-sm' : 'text-zinc-500 hover:text-zinc-300',
        )}
      >
        History ({historyCount})
      </button>
    </div>
  );
}
