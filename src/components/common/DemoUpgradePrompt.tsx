/**
 * Shows a signup prompt to demo/guest users after they've been exploring.
 * Appears after 60 seconds of usage, dismissable but comes back after 5 minutes.
 */
import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import { X, ArrowRight } from 'lucide-react';
import { Button } from '../ui/button';

export default function DemoUpgradePrompt() {
  const { user } = useAuthStore();
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (!user?.isGuest || dismissed) return;

    // Show after 60 seconds
    const timer = setTimeout(() => setVisible(true), 60000);
    return () => clearTimeout(timer);
  }, [user, dismissed]);

  useEffect(() => {
    if (!dismissed) return;
    // Re-show after 5 minutes if still guest
    const timer = setTimeout(() => { setDismissed(false); setVisible(true); }, 300000);
    return () => clearTimeout(timer);
  }, [dismissed]);

  if (!visible || !user?.isGuest) return null;

  return (
    <div className="fixed bottom-6 right-6 z-[100000] max-w-sm animate-fade-in" role="dialog" aria-modal="false" aria-labelledby="upgrade-prompt-title">
      <div className="bg-card border border-border rounded-xl shadow-2xl p-5">
        <div className="flex items-start justify-between mb-2">
          <h3 id="upgrade-prompt-title" className="text-sm font-semibold text-foreground">ready to build for real?</h3>
          <button onClick={() => { setVisible(false); setDismissed(true); }} aria-label="Dismiss upgrade prompt" className="p-1 text-muted-foreground hover:text-foreground rounded-md">
            <X size={14} aria-hidden="true" />
          </button>
        </div>
        <p className="text-xs text-muted-foreground mb-3 leading-relaxed">
          You're exploring in demo mode — nothing you see here actually runs. Create a free account to unlock the full platform.
        </p>
        <ul className="text-xs text-muted-foreground mb-4 space-y-1.5 leading-relaxed">
          <li className="flex items-start gap-1.5"><span className="text-violet-400 mt-0.5 shrink-0">&#8226;</span>Build and run AI workflows end-to-end</li>
          <li className="flex items-start gap-1.5"><span className="text-violet-400 mt-0.5 shrink-0">&#8226;</span>Deploy chatbots to your own website</li>
          <li className="flex items-start gap-1.5"><span className="text-violet-400 mt-0.5 shrink-0">&#8226;</span>Launch autonomous agents that act on your behalf</li>
          <li className="flex items-start gap-1.5"><span className="text-violet-400 mt-0.5 shrink-0">&#8226;</span>Connect your own AI keys — your data stays yours</li>
        </ul>
        <div className="flex gap-2">
          <Button asChild size="sm" className="flex-1">
            <Link to="/login" aria-label="Create free account">create free account <ArrowRight size={12} aria-hidden="true" /></Link>
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setVisible(false); setDismissed(true); }} aria-label="Dismiss, remind me later">
            later
          </Button>
        </div>
      </div>
    </div>
  );
}
