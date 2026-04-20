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
          <h3 id="upgrade-prompt-title" className="text-sm font-semibold text-foreground">Ready to govern for real?</h3>
          <button onClick={() => { setVisible(false); setDismissed(true); }} aria-label="Dismiss upgrade prompt" className="p-1 text-muted-foreground hover:text-foreground rounded-md">
            <X size={14} aria-hidden="true" />
          </button>
        </div>
        <p className="text-xs text-muted-foreground mb-3 leading-relaxed">
          You're exploring in demo mode. Create a free account to connect your real AI agents and start enforcing governance.
        </p>
        <ul className="text-xs text-muted-foreground mb-4 space-y-1.5 leading-relaxed">
          <li className="flex items-start gap-1.5"><span className="text-violet-400 mt-0.5 shrink-0">&#8226;</span>Connect Zapier, n8n, or Make agents</li>
          <li className="flex items-start gap-1.5"><span className="text-violet-400 mt-0.5 shrink-0">&#8226;</span>Enforce policies and approval gates at runtime</li>
          <li className="flex items-start gap-1.5"><span className="text-violet-400 mt-0.5 shrink-0">&#8226;</span>Track compliance for EU AI Act, SOC 2, and more</li>
          <li className="flex items-start gap-1.5"><span className="text-violet-400 mt-0.5 shrink-0">&#8226;</span>14-day free trial — no credit card required</li>
        </ul>
        <div className="flex gap-2">
          <Button asChild size="sm" className="flex-1">
            <Link to="/signup" aria-label="Create free account">Create Free Account <ArrowRight size={12} aria-hidden="true" /></Link>
          </Button>
          <Button variant="outline" size="sm" onClick={() => { setVisible(false); setDismissed(true); }} aria-label="Dismiss, remind me later">
            Later
          </Button>
        </div>
      </div>
    </div>
  );
}
