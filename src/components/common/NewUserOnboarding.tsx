/**
 * Account onboarding for new authenticated users.
 * Step 1: Welcome
 * Step 2: Choose what to build first
 * Persists completion to Firestore.
 */

import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import {
  ArrowRight, Sparkles, GitBranch, FileText,
} from 'lucide-react';
import { Button } from '../ui/button';
import { getOnboardingStatus, completeOnboarding } from '../../api/firestoreApi';

type Step = 'welcome' | 'choose';

export default function NewUserOnboarding() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('welcome');
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user || user.isGuest) { setLoading(false); return; }
    getOnboardingStatus()
      .then(completed => { if (!completed) setVisible(true); })
      .catch(e => { if (import.meta.env.DEV) console.error('[Onboarding] status check failed:', e); })
      .finally(() => setLoading(false));
  }, [user]);

  const handleFinish = useCallback(async (route: string) => {
    setVisible(false);
    try { await completeOnboarding(); } catch (e) { if (import.meta.env.DEV) console.error('[Onboarding] Failed to persist completion:', e); }
    navigate(route);
  }, [navigate]);

  if (loading || !visible || !user || user.isGuest) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60" role="dialog" aria-modal="true" aria-label="Account onboarding">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg mx-4 overflow-hidden">

        {/* ── Step 1: Welcome ── */}
        {step === 'welcome' && (
          <div className="p-8 text-center">
            <div className="w-12 h-12 rounded-xl bg-violet-500/15 flex items-center justify-center mx-auto mb-4">
              <Sparkles size={24} className="text-violet-400" />
            </div>
            <h2 className="text-xl font-semibold text-foreground mb-2">Welcome to Stryda</h2>
            <p className="text-sm text-muted-foreground mb-2 max-w-sm mx-auto">
              Stryda sits at Layer 3 of the agent stack — between your MCP-compatible agent and the tool it calls. Every stryda.check_action is validated, budgeted, attested, and hash-chained.
            </p>
            <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
              Under a minute to connect. Register an MCP client and your agent's tool calls flow through the pipeline — Stryda never holds your provider credentials.
            </p>
            <Button onClick={() => setStep('choose')} className="w-full max-w-xs mx-auto">
              Get started <ArrowRight size={14} />
            </Button>
          </div>
        )}

        {/* ── Step 2: Choose what to do first ── */}
        {step === 'choose' && (
          <div className="p-8">
            <h2 className="text-lg font-semibold text-foreground mb-1">What would you like to do first?</h2>
            <p className="text-xs text-muted-foreground mb-6">Pick one to get started. You can always explore the others later.</p>

            <div className="grid grid-cols-2 gap-2">
              {[
                { icon: GitBranch, label: 'Register MCP client', desc: 'Connect Claude Desktop, Cursor, or any MCP-compatible agent — one bearer, two tools.', route: '/register-agent', color: 'text-violet-400' },
                { icon: FileText, label: 'Review policies', desc: 'Your starter refund policies are seeded. Edit tiers or add cost caps, approval gates, and PII rules.', route: '/policies', color: 'text-emerald-400' },
                { icon: Sparkles, label: 'Open dashboard', desc: 'Watch stryda.check_action decisions land in real time — hash-chained, attested, live.', route: '/dashboard', color: 'text-amber-400' },
              ].map(opt => (
                <button
                  key={opt.label}
                  onClick={() => handleFinish(opt.route)}
                  className="flex items-start gap-3 p-3 rounded-lg border border-border hover:border-violet-500/30 hover:bg-accent/50 transition-all text-left group"
                >
                  <opt.icon size={18} className={`${opt.color} mt-0.5 shrink-0`} />
                  <div>
                    <span className="text-sm font-medium text-foreground block">{opt.label}</span>
                    <span className="text-[11px] text-muted-foreground">{opt.desc}</span>
                  </div>
                </button>
              ))}
            </div>

            <button
              onClick={() => handleFinish('/dashboard')}
              className="w-full mt-3 text-xs text-muted-foreground hover:text-foreground text-center py-2 transition-colors"
            >
              Skip — take me to the dashboard
            </button>
          </div>
        )}

        {/* Progress dots */}
        <div className="px-8 pb-4 flex justify-center gap-1.5" role="group" aria-label={`Step ${step === 'welcome' ? 1 : 2} of 2`}>
          {(['welcome', 'choose'] as Step[]).map(s => (
            <div key={s} className={`w-1.5 h-1.5 rounded-full transition-colors ${s === step ? 'bg-violet-500' : 'bg-muted'}`} aria-hidden="true" />
          ))}
        </div>
      </div>
    </div>
  );
}
