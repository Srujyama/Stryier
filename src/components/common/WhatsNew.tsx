import { useState, useEffect } from 'react';
import { X, Sparkles, Command, Bell, Shield, ArrowRight } from 'lucide-react';
import { Button } from '../ui/button';

const CURRENT_VERSION = '3.1.0';
const STORAGE_KEY = 'stryda-whats-new-seen';

interface ChangelogEntry {
  icon: React.ElementType;
  title: string;
  description: string;
  color: string;
}

const CHANGELOG: ChangelogEntry[] = [
  {
    icon: Command,
    title: 'Command Palette',
    description: 'Press Cmd+K (or Ctrl+K) to quickly navigate anywhere in the app. Search by page name, description, or keywords.',
    color: 'text-blue-500',
  },
  {
    icon: Bell,
    title: 'Toast Notifications',
    description: 'Actions now give you instant feedback. Approve an escalation, create a policy, or export data — you\'ll see a confirmation.',
    color: 'text-emerald-500',
  },
  {
    icon: Shield,
    title: 'Quick Start Checklist',
    description: 'New accounts now see a 3-step getting started guide on the dashboard: Connect, Policy, Comply.',
    color: 'text-violet-500',
  },
  {
    icon: Sparkles,
    title: 'Keyboard Shortcuts',
    description: 'Navigate with G+D (Dashboard), G+P (Policies), G+A (Approvals), and more. Press G then a key within 500ms.',
    color: 'text-amber-500',
  },
];

export default function WhatsNew() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const seen = localStorage.getItem(STORAGE_KEY);
    if (seen !== CURRENT_VERSION) {
      // Small delay so it doesn't compete with other modals
      const timer = setTimeout(() => setOpen(true), 2000);
      return () => clearTimeout(timer);
    }
  }, []);

  const handleDismiss = () => {
    setOpen(false);
    localStorage.setItem(STORAGE_KEY, CURRENT_VERSION);
  };

  if (!open) return null;

  return (
    <>
      <div className="fixed inset-0 z-[55] bg-black/40 backdrop-blur-sm animate-fade-in" onClick={handleDismiss} aria-hidden="true" />
      <div className="fixed inset-0 z-[55] flex items-center justify-center p-4 pointer-events-none">
        <div
          className="pointer-events-auto w-full max-w-md bg-card border border-border rounded-2xl shadow-2xl overflow-hidden animate-scale-in"
          role="dialog"
          aria-label="What's new in Stryda"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-6 pt-6 pb-2">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
                <Sparkles size={16} className="text-primary" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-foreground">What's New</h2>
                <p className="text-[11px] text-muted-foreground">v{CURRENT_VERSION}</p>
              </div>
            </div>
            <button onClick={handleDismiss} className="text-muted-foreground hover:text-foreground p-1 rounded-md transition-colors" aria-label="Close">
              <X size={16} />
            </button>
          </div>

          {/* Changelog entries */}
          <div className="px-6 py-4 space-y-4 max-h-[60vh] overflow-y-auto">
            {CHANGELOG.map((entry) => (
              <div key={entry.title} className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-muted flex items-center justify-center shrink-0 mt-0.5">
                  <entry.icon size={15} className={entry.color} aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">{entry.title}</p>
                  <p className="text-xs text-muted-foreground mt-0.5 leading-relaxed">{entry.description}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Footer */}
          <div className="px-6 py-4 border-t border-border">
            <Button onClick={handleDismiss} className="w-full gap-2">
              Got it <ArrowRight size={14} />
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
