import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import {
  ArrowRight, ArrowLeft, X, CheckCircle, Pause, Play,
  LayoutDashboard, GitBranch, Shield, DollarSign, Database,
  BookTemplate, Plug, Settings, Sparkles,
} from 'lucide-react';
import { Button } from '../ui/button';
import { cn } from '../../lib/utils';

interface TourStep {
  title: string;
  body: string;
  icon: typeof LayoutDashboard;
  route: string;
  /** CSS selector to spotlight. If null, shows centered overlay. */
  spotlight?: string;
  /** Position of the tooltip relative to the spotlight */
  position?: 'bottom' | 'top' | 'right' | 'left' | 'center';
  /** Auto-advance delay in ms (default 5000) */
  duration?: number;
}

const STEPS: TourStep[] = [
  {
    title: 'Welcome to Stryda',
    body: 'Your AI agent command center. Let us show you around — this tour auto-advances, or use the arrows to navigate.',
    icon: Sparkles,
    route: '/dashboard',
    position: 'center',
    duration: 5000,
  },
  {
    title: 'Dashboard',
    body: 'See all your workflows, runs, spend, and pending approvals at a glance. Numbers update in real time as your agents work.',
    icon: LayoutDashboard,
    route: '/dashboard',
    position: 'center',
    duration: 5000,
  },
  {
    title: 'Workflows',
    body: 'Each row is an AI agent workflow. We pre-loaded three examples: customer refunds, content moderation, and lead qualification. Click any to open the visual canvas editor.',
    icon: GitBranch,
    route: '/workflows',
    position: 'center',
    duration: 6000,
  },
  {
    title: 'Human-in-the-Loop',
    body: 'Your agents pause and ask permission before sensitive actions. The refund agent is waiting for you to approve a $289 refund. Approve or reject with one click.',
    icon: Shield,
    route: '/approvals',
    position: 'center',
    duration: 6000,
  },
  {
    title: 'Cost Control',
    body: 'Every API call is tracked. See spend by workflow, by model, by day. Set budgets — when an agent exceeds them, it auto-pauses and creates an approval request.',
    icon: DollarSign,
    route: '/costs',
    position: 'center',
    duration: 5500,
  },
  {
    title: 'Agent Memory',
    body: 'Your agents remember past interactions, customer preferences, and learned patterns. Memory persists across runs and workflows.',
    icon: Database,
    route: '/memory',
    position: 'center',
    duration: 5000,
  },
  {
    title: 'Templates',
    body: 'Start from battle-tested workflow templates. Clone, customize, and deploy in minutes. Customer support, content moderation, lead qualification, and more.',
    icon: BookTemplate,
    route: '/templates',
    position: 'center',
    duration: 5000,
  },
  {
    title: 'Connections',
    body: '46 integrations across 12 categories. Connect Slack, Gmail, Notion, HubSpot, Stripe, GitHub, and more. OAuth or API key — your choice.',
    icon: Plug,
    route: '/connections',
    position: 'center',
    duration: 5500,
  },
  {
    title: 'Settings',
    body: 'Manage your profile, API keys (bring your own Anthropic or OpenAI key), team members, and account preferences.',
    icon: Settings,
    route: '/settings',
    position: 'center',
    duration: 5000,
  },
  {
    title: 'You\'re all set',
    body: 'That\'s Stryda — visual workflows, human approval gates, real-time cost tracking, agent memory, and 46 integrations. Start building or explore more.',
    icon: CheckCircle,
    route: '/dashboard',
    position: 'center',
    duration: 6000,
  },
];

export default function DemoTour() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [step, setStep] = useState(0);
  const [dismissed, setDismissed] = useState(() => !!sessionStorage.getItem('tour_dismissed'));
  const [paused, setPaused] = useState(false);
  const [progress, setProgress] = useState(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const startTimeRef = useRef(Date.now());

  const visible = !!(user?.isGuest && !dismissed);
  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  const dismiss = useCallback(() => {
    setDismissed(true);
    sessionStorage.setItem('tour_dismissed', '1');
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  const goTo = useCallback((newStep: number) => {
    setStep(newStep);
    setProgress(0);
    startTimeRef.current = Date.now();
  }, []);

  const next = useCallback(() => {
    if (isLast) { dismiss(); return; }
    goTo(step + 1);
  }, [step, isLast, dismiss, goTo]);

  const prev = useCallback(() => {
    if (step > 0) goTo(step - 1);
  }, [step, goTo]);

  // Navigate to step's route
  useEffect(() => {
    if (visible && current && location.pathname !== current.route) {
      navigate(current.route);
    }
  }, [step, visible, current, navigate, location.pathname]);

  // Auto-advance timer with progress bar
  useEffect(() => {
    if (!visible || paused) {
      if (timerRef.current) clearInterval(timerRef.current);
      return;
    }

    const duration = current?.duration || 5000;
    startTimeRef.current = Date.now();

    timerRef.current = setInterval(() => {
      const elapsed = Date.now() - startTimeRef.current;
      const pct = Math.min((elapsed / duration) * 100, 100);
      setProgress(pct);

      if (pct >= 100) {
        if (timerRef.current) clearInterval(timerRef.current);
        next();
      }
    }, 50);

    return () => { if (timerRef.current) clearInterval(timerRef.current); };
  }, [step, visible, paused, current, next]);

  if (!visible) return null;

  const Icon = current.icon;

  return (
    <div className="fixed inset-0 z-[100] pointer-events-none">
      {/* Soft overlay */}
      <div
        className="absolute inset-0 pointer-events-auto transition-opacity duration-500"
        style={{ background: 'radial-gradient(ellipse at center, rgba(0,0,0,0.15) 0%, rgba(0,0,0,0.4) 100%)' }}
        onClick={dismiss}
      />

      {/* Tour card — bottom center */}
      <div className="absolute bottom-8 left-1/2 -translate-x-1/2 w-full max-w-xl pointer-events-auto animate-fade-in-up">
        <div className="bg-card border border-border rounded-xl shadow-2xl overflow-hidden">
          {/* Progress bar — continuous, auto-advancing */}
          <div className="h-0.5 bg-border">
            <div
              className="h-full bg-foreground transition-[width] duration-100 ease-linear"
              style={{ width: `${progress}%` }}
            />
          </div>

          {/* Step indicators */}
          <div className="flex gap-1 px-5 pt-4">
            {STEPS.map((_, i) => (
              <button
                key={i}
                onClick={() => goTo(i)}
                className={cn(
                  'h-1 rounded-full transition-all duration-300 flex-1',
                  i < step ? 'bg-foreground' : i === step ? 'bg-foreground/60' : 'bg-border',
                )}
              />
            ))}
          </div>

          <div className="p-5 pt-4">
            {/* Header */}
            <div className="flex items-start justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 bg-secondary rounded-lg flex items-center justify-center">
                  <Icon size={16} className="text-foreground" />
                </div>
                <div>
                  <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-medium">
                    {step + 1} / {STEPS.length}
                  </p>
                  <h3 className="text-base font-semibold text-foreground leading-tight">{current.title}</h3>
                </div>
              </div>
              <button onClick={dismiss} className="p-1 text-muted-foreground hover:text-foreground rounded transition-colors">
                <X size={14} />
              </button>
            </div>

            {/* Body */}
            <p className="text-sm text-muted-foreground leading-relaxed mb-5">{current.body}</p>

            {/* Controls */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={prev} disabled={step === 0}>
                  <ArrowLeft size={14} />
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => setPaused(!paused)}>
                  {paused ? <Play size={14} /> : <Pause size={14} />}
                </Button>
                <Button variant="ghost" size="icon" className="h-8 w-8" onClick={next}>
                  <ArrowRight size={14} />
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <button onClick={dismiss} className="text-xs text-muted-foreground hover:text-foreground transition-colors px-2 py-1">
                  Skip tour
                </button>
                <Button size="sm" onClick={next}>
                  {isLast ? <><CheckCircle size={12} /> Start building</> : <>Next <ArrowRight size={12} /></>}
                </Button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
