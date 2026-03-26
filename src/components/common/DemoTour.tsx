import { useState, useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import {
  Zap, GitBranch, Shield, DollarSign, ArrowRight, ArrowLeft, X,
  CheckCircle, Play, LayoutDashboard, BookTemplate, Sparkles,
} from 'lucide-react';

interface TourStep {
  title: string;
  description: string;
  icon: typeof Zap;
  color: string;
  route: string;
  highlight?: string;
}

const TOUR_STEPS: TourStep[] = [
  {
    title: 'Welcome to Stryda',
    description: 'This is your command center. You can see all your AI agents, pending approvals, and spending — in one view. No more switching between three tools.',
    icon: LayoutDashboard,
    color: 'from-violet-500 to-indigo-600',
    route: '/dashboard',
  },
  {
    title: 'Your AI Workflows',
    description: 'Each card is an AI agent workflow. We pre-loaded three real-world examples: customer refunds, content moderation, and lead qualification. Click any to edit it on the visual canvas.',
    icon: GitBranch,
    color: 'from-indigo-500 to-violet-600',
    route: '/workflows',
  },
  {
    title: 'Human-in-the-Loop',
    description: 'These are real approval requests from your agents. The refund agent is paused, waiting for you to approve a $127 refund. The budget system caught an overspend. Approve or reject right here.',
    icon: Shield,
    color: 'from-amber-500 to-orange-600',
    route: '/approvals',
  },
  {
    title: 'Cost Control',
    description: 'Every API call your agents make is tracked in real time. See spend by workflow, by model, by day. Set budgets — when an agent exceeds them, it auto-pauses and asks you.',
    icon: DollarSign,
    color: 'from-emerald-500 to-cyan-600',
    route: '/costs',
  },
  {
    title: 'Template Library',
    description: 'Start from battle-tested workflows. Clone a template, customize it, deploy in 5 minutes. Every workflow your team builds can become a reusable template.',
    icon: BookTemplate,
    color: 'from-purple-500 to-pink-600',
    route: '/templates',
  },
];

export default function DemoTour() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const location = useLocation();
  const [step, setStep] = useState(0);
  const [visible, setVisible] = useState(false);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    // Show tour for guest users who haven't dismissed it
    if (user?.isGuest && !dismissed && !sessionStorage.getItem('tour_dismissed')) {
      setVisible(true);
    }
  }, [user, dismissed]);

  // Navigate to the step's route when step changes
  useEffect(() => {
    if (visible && TOUR_STEPS[step]) {
      navigate(TOUR_STEPS[step].route);
    }
  }, [step, visible]);

  const dismiss = () => {
    setVisible(false);
    setDismissed(true);
    sessionStorage.setItem('tour_dismissed', '1');
  };

  const next = () => {
    if (step < TOUR_STEPS.length - 1) {
      setStep(step + 1);
    } else {
      dismiss();
    }
  };

  const prev = () => {
    if (step > 0) setStep(step - 1);
  };

  if (!visible) return null;

  const current = TOUR_STEPS[step];
  const Icon = current.icon;
  const isLast = step === TOUR_STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-[100] pointer-events-none">
      {/* Overlay */}
      <div className="absolute inset-0 bg-black/40 backdrop-blur-[2px] pointer-events-auto" onClick={dismiss} />

      {/* Tour card */}
      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 w-full max-w-lg pointer-events-auto animate-fade-in-up">
        <div className="bg-zinc-900 border border-white/10 rounded-2xl shadow-2xl overflow-hidden">
          {/* Progress */}
          <div className="flex gap-1 p-3 pb-0">
            {TOUR_STEPS.map((_, i) => (
              <div
                key={i}
                className={`flex-1 h-1 rounded-full transition-all ${i <= step ? 'bg-gradient-to-r from-violet-500 to-indigo-500' : 'bg-zinc-800'}`}
              />
            ))}
          </div>

          <div className="p-6">
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <div className={`w-10 h-10 bg-gradient-to-br ${current.color} rounded-xl flex items-center justify-center shadow-lg`}>
                  <Icon size={18} className="text-white" />
                </div>
                <div>
                  <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-semibold">
                    Step {step + 1} of {TOUR_STEPS.length}
                  </p>
                  <h3 className="text-lg font-bold text-white">{current.title}</h3>
                </div>
              </div>
              <button onClick={dismiss} className="p-1 text-zinc-600 hover:text-white rounded-lg hover:bg-white/5 transition-colors">
                <X size={16} />
              </button>
            </div>

            <p className="text-sm text-zinc-400 leading-relaxed mb-6">{current.description}</p>

            <div className="flex items-center justify-between">
              <button
                onClick={prev}
                disabled={step === 0}
                className="flex items-center gap-1.5 text-sm text-zinc-500 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors"
              >
                <ArrowLeft size={14} /> Back
              </button>

              <div className="flex items-center gap-2">
                <button onClick={dismiss} className="text-xs text-zinc-600 hover:text-zinc-400 transition-colors px-3 py-2">
                  Skip tour
                </button>
                <button
                  onClick={next}
                  className="flex items-center gap-1.5 bg-gradient-to-r from-violet-600 to-indigo-600 text-white px-5 py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all"
                >
                  {isLast ? (
                    <><CheckCircle size={14} /> Start building</>
                  ) : (
                    <>Next <ArrowRight size={14} /></>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
