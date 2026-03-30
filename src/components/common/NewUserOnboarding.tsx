/**
 * Interactive onboarding walkthrough for new authenticated (non-guest) users.
 * Guides them through the platform and helps them create their first workflow.
 * Persists completion status to Firestore so it only shows once.
 */

import { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import {
  ArrowRight, ArrowLeft, X, CheckCircle, Sparkles,
  GitBranch, MousePointerClick, Plus, Zap, Shield,
  DollarSign, Rocket,
} from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';
import { getOnboardingStatus, completeOnboarding } from '../../api/firestoreApi';

interface OnboardingStep {
  title: string;
  body: string;
  icon: typeof Sparkles;
  route: string;
  /** What the user should do on this step */
  action?: string;
  /** Whether to highlight a specific area */
  highlight?: 'create-btn' | 'canvas' | 'node-palette' | 'run-btn' | null;
}

const STEPS: OnboardingStep[] = [
  {
    title: 'Welcome to Stryda',
    body: 'Let\'s get you set up with your first AI workflow. This quick guide walks you through the key features and helps you build something real.',
    icon: Sparkles,
    route: '/dashboard',
  },
  {
    title: 'Your Dashboard',
    body: 'This is your command center. Right now it\'s empty because you\'re just getting started. As you create workflows and run them, you\'ll see stats, recent runs, and pending approvals here.',
    icon: Zap,
    route: '/dashboard',
  },
  {
    title: 'Create Your First Workflow',
    body: 'Workflows are the core of Stryda. Each workflow is a chain of AI actions, decisions, and integrations. Let\'s head to the Workflows page where you can create one.',
    icon: GitBranch,
    route: '/workflows',
    action: 'Click "New workflow" to create your first workflow',
    highlight: 'create-btn',
  },
  {
    title: 'The Visual Editor',
    body: 'When you create a workflow, you\'ll land in the visual canvas editor. Here you can drag nodes from the palette on the left: triggers, AI actions, decisions, approval gates, and more. Connect them by dragging between nodes.',
    icon: MousePointerClick,
    route: '/workflows',
  },
  {
    title: 'Node Types',
    body: 'Trigger nodes start your workflow (manual, webhook, or API). AI Action nodes call language models. AI Decision nodes route based on AI judgment. Approval gates pause for human review. Output nodes deliver results.',
    icon: Plus,
    route: '/workflows',
  },
  {
    title: 'Human-in-the-Loop',
    body: 'Any AI node can have an approval gate. When enabled, the workflow pauses and sends a review request to the Approvals page. You decide whether to approve, reject, or edit before the workflow continues.',
    icon: Shield,
    route: '/approvals',
  },
  {
    title: 'Cost Control',
    body: 'Every AI call is tracked with token counts and costs. Set monthly budgets and per-run limits. If a workflow exceeds its budget, it auto-pauses and creates an approval request instead of running up costs.',
    icon: DollarSign,
    route: '/costs',
  },
  {
    title: 'You\'re Ready',
    body: 'Head to Workflows and create your first workflow. Start simple: a trigger node, one AI action, and an output. You can always add more nodes, approval gates, and integrations later.',
    icon: Rocket,
    route: '/workflows',
    action: 'Click "New workflow" to start building',
    highlight: 'create-btn',
  },
];

export default function NewUserOnboarding() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [step, setStep] = useState(0);
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(true);

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  // Check Firestore for onboarding status
  useEffect(() => {
    if (!user || user.isGuest) {
      setLoading(false);
      return;
    }

    getOnboardingStatus()
      .then((completed) => {
        if (!completed) setVisible(true);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, [user]);

  const dismiss = useCallback(async () => {
    setVisible(false);
    try {
      await completeOnboarding();
    } catch {
      // non-fatal
    }
  }, []);

  const goTo = useCallback((newStep: number) => {
    setStep(newStep);
  }, []);

  const next = useCallback(() => {
    if (isLast) {
      dismiss();
      navigate('/workflows');
      return;
    }
    const nextStep = step + 1;
    goTo(nextStep);
    // Navigate to the next step's route
    if (STEPS[nextStep].route !== location.pathname) {
      navigate(STEPS[nextStep].route);
    }
  }, [step, isLast, dismiss, goTo, navigate, location.pathname]);

  const prev = useCallback(() => {
    if (step > 0) {
      const prevStep = step - 1;
      goTo(prevStep);
      if (STEPS[prevStep].route !== location.pathname) {
        navigate(STEPS[prevStep].route);
      }
    }
  }, [step, goTo, navigate, location.pathname]);

  // Navigate when step changes
  useEffect(() => {
    if (visible && current && location.pathname !== current.route) {
      navigate(current.route);
    }
  }, [step, visible, current, navigate, location.pathname]);

  if (loading || !visible || !user || user.isGuest) return null;

  const Icon = current.icon;
  const progressPct = ((step + 1) / STEPS.length) * 100;

  return (
    <div className="fixed inset-0 z-[100] pointer-events-none">
      {/* Overlay */}
      <div
        className="absolute inset-0 pointer-events-auto transition-opacity duration-500"
        style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,0.1) 0%, rgba(0,0,0,0.35) 100%)' }}
        onClick={dismiss}
      />

      {/* Card */}
      <div className="absolute bottom-8 left-1/2 -translate-x-1/2 w-full max-w-lg pointer-events-auto animate-fade-in-up">
        <div className="bg-card border border-border rounded-xl shadow-2xl overflow-hidden">
          {/* Progress bar */}
          <div className="h-1 bg-border">
            <div
              className="h-full bg-primary transition-all duration-500 ease-out"
              style={{ width: `${progressPct}%` }}
            />
          </div>

          <div className="p-5">
            {/* Header */}
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 bg-primary/10 border border-primary/20 rounded-lg flex items-center justify-center">
                  <Icon size={18} className="text-primary" />
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">
                    Step {step + 1} of {STEPS.length}
                  </p>
                  <h3 className="text-base font-semibold text-foreground leading-tight">{current.title}</h3>
                </div>
              </div>
              <button
                onClick={dismiss}
                className="p-1.5 text-muted-foreground hover:text-foreground rounded-lg hover:bg-accent transition-colors"
              >
                <X size={14} />
              </button>
            </div>

            {/* Body */}
            <p className="text-sm text-muted-foreground leading-relaxed mb-2">{current.body}</p>

            {/* Action hint */}
            {current.action && (
              <div className="flex items-center gap-2 bg-primary/5 border border-primary/10 rounded-lg px-3 py-2 mb-4">
                <MousePointerClick size={14} className="text-primary shrink-0" />
                <p className="text-xs text-primary font-medium">{current.action}</p>
              </div>
            )}

            {/* Step dots */}
            <div className="flex gap-1.5 mb-4">
              {STEPS.map((_, i) => (
                <button
                  key={i}
                  onClick={() => {
                    goTo(i);
                    if (STEPS[i].route !== location.pathname) navigate(STEPS[i].route);
                  }}
                  className={cn(
                    'h-1.5 rounded-full transition-all duration-300',
                    i < step ? 'bg-primary flex-1' :
                    i === step ? 'bg-primary/60 flex-[2]' :
                    'bg-border flex-1',
                  )}
                />
              ))}
            </div>

            {/* Controls */}
            <div className="flex items-center justify-between">
              <Button
                variant="ghost"
                size="sm"
                onClick={prev}
                disabled={step === 0}
                className="gap-1"
              >
                <ArrowLeft size={14} /> Back
              </Button>

              <div className="flex items-center gap-2">
                <button
                  onClick={dismiss}
                  className="text-xs text-muted-foreground hover:text-foreground transition-colors px-2 py-1"
                >
                  Skip
                </button>
                <Button size="sm" onClick={next} className="gap-1">
                  {isLast ? (
                    <><CheckCircle size={12} /> Start building</>
                  ) : (
                    <>Next <ArrowRight size={12} /></>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
