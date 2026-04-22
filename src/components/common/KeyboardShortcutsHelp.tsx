import { useState, useEffect } from 'react';
import { X, Keyboard } from 'lucide-react';

const SHORTCUTS = [
  { section: 'Navigation', items: [
    { keys: ['⌘', 'K'], desc: 'Open command palette' },
    { keys: ['G', 'D'], desc: 'Go to Dashboard' },
    { keys: ['G', 'I'], desc: 'Go to Agents' },
    { keys: ['G', 'S'], desc: 'Go to Scopes' },
    { keys: ['G', 'P'], desc: 'Go to Policies' },
    { keys: ['G', 'A'], desc: 'Go to Escalations' },
    { keys: ['G', 'L'], desc: 'Go to Decisions' },
    { keys: ['G', 'O'], desc: 'Go to Compliance' },
    { keys: ['G', 'K'], desc: 'Go to Risk' },
    { keys: ['G', 'N'], desc: 'Go to MCP clients' },
    { keys: ['G', 'B'], desc: 'Go to Billing' },
  ]},
  { section: 'Escalations queue', items: [
    { keys: ['J'], desc: 'Next escalation' },
    { keys: ['K'], desc: 'Previous escalation' },
    { keys: ['A'], desc: 'Approve selected' },
    { keys: ['R'], desc: 'Reject selected (requires note)' },
    { keys: ['/'], desc: 'Focus search' },
  ]},
  { section: 'General', items: [
    { keys: ['?'], desc: 'Show keyboard shortcuts' },
    { keys: ['Esc'], desc: 'Close modal / palette' },
  ]},
];

export default function KeyboardShortcutsHelp() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '?' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setOpen(prev => !prev);
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, []);

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-[58] bg-black/40 backdrop-blur-sm animate-fade-in" onClick={() => setOpen(false)} />
      <div className="fixed inset-0 z-[58] flex items-center justify-center p-4 pointer-events-none">
        <div className="pointer-events-auto w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl overflow-hidden animate-scale-in" role="dialog" aria-label="Keyboard shortcuts">
          <div className="flex items-center justify-between px-5 py-4 border-b border-border">
            <div className="flex items-center gap-2">
              <Keyboard size={16} className="text-muted-foreground" />
              <h2 className="text-sm font-semibold text-foreground">Keyboard Shortcuts</h2>
            </div>
            <button onClick={() => setOpen(false)} className="text-muted-foreground hover:text-foreground p-1 rounded-md transition-colors" aria-label="Close">
              <X size={16} />
            </button>
          </div>
          <div className="px-5 py-4 max-h-[60vh] overflow-y-auto space-y-5">
            {SHORTCUTS.map(section => (
              <div key={section.section}>
                <p className="text-[10px] font-semibold uppercase tracking-widest text-muted-foreground/70 mb-2">
                  {section.section}
                </p>
                <div className="space-y-1.5">
                  {section.items.map(item => (
                    <div key={item.desc} className="flex items-center justify-between py-1">
                      <span className="text-xs text-muted-foreground">{item.desc}</span>
                      <div className="flex items-center gap-1">
                        {item.keys.map((key, i) => (
                          <span key={i}>
                            <kbd className="inline-flex items-center justify-center min-w-[22px] h-[22px] px-1.5 text-[10px] font-mono font-medium text-foreground bg-muted border border-border rounded">
                              {key}
                            </kbd>
                            {i < item.keys.length - 1 && (
                              <span className="text-[10px] text-muted-foreground/40 mx-0.5">+</span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="px-5 py-3 border-t border-border text-center">
            <p className="text-[10px] text-muted-foreground/50">Press <kbd className="px-1 py-0.5 text-[9px] bg-muted rounded font-mono">?</kbd> to toggle this dialog</p>
          </div>
        </div>
      </div>
    </>
  );
}
