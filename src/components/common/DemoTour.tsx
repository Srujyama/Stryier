import { useState, useEffect, useCallback, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { X, ArrowRight, ArrowLeft, MousePointer } from 'lucide-react';
import { Button } from '../ui/button';
import { useAuthStore } from '../../stores/authStore';

interface TourStep {
  title: string;
  body: string;
  /** CSS selector to highlight — the tooltip will point to this element */
  target?: string;
  /** Where to position the tooltip relative to the target */
  position?: 'top' | 'bottom' | 'left' | 'right';
  /** Action hint shown with a pointer icon */
  action?: string;
  /** Navigate to this route before showing */
  navigateTo?: string;
}

const TOURS: Record<string, TourStep[]> = {
  '/dashboard': [
    { title: 'Your Dashboard', body: 'This is your command center. Stats, recent runs, and pending approvals all live here.', target: 'h1', position: 'bottom' },
    { title: 'Sidebar Navigation', body: 'Everything you need is in the sidebar. Workflows, chatbots, agents, tables, forms, and more.', target: 'aside', position: 'right' },
    { title: 'Create Something', body: 'Head to Workflows to build your first automation, or try AI Copilot to generate one from a description.', target: 'aside nav a[href="/workflows"]', position: 'right', action: 'Click Workflows to get started' },
  ],
  '/workflows': [
    { title: 'Your Workflows', body: 'This is where all your automations live. Each workflow is a pipeline of AI actions, logic, and integrations.', target: 'h1', position: 'bottom' },
    { title: 'Create a Workflow', body: 'Click this button to create a new blank workflow, or use AI Copilot to generate one automatically.', target: 'button:has(svg)', position: 'bottom', action: 'Click New Workflow or AI Copilot' },
    { title: 'Templates', body: 'Check out the Templates page in the sidebar for 29 pre-built workflows you can clone and customize.', target: 'aside nav a[href="/templates"]', position: 'right', action: 'Browse templates for inspiration' },
  ],
  '/chatbots': [
    { title: 'AI Chatbots', body: 'Build chatbots trained on your data. They remember customer history and get smarter over time.', target: 'h1', position: 'bottom' },
    { title: 'Create a Chatbot', body: 'Click to create one. You will write instructions, add knowledge, customize the look, and get an embed code.', target: 'button:has(svg)', position: 'bottom', action: 'Click New Chatbot to start' },
  ],
  '/agents': [
    { title: 'AI Agents', body: 'Autonomous agents that think, decide, and take actions across your connected apps.', target: 'h1', position: 'bottom' },
    { title: 'Create an Agent', body: 'Give it a goal, select which tools it can use, set guardrails, and let it work autonomously.', target: 'button:has(svg)', position: 'bottom', action: 'Click New Agent to start' },
  ],
  '/tables': [
    { title: 'Tables', body: 'Structured data storage — like spreadsheets that power your automations. Workflows and agents can read and write rows.', target: 'h1', position: 'bottom' },
    { title: 'Create a Table', body: 'Define columns with types (text, number, email, date, etc.) and start adding records.', target: 'button:has(svg)', position: 'bottom', action: 'Click New Table' },
  ],
  '/forms': [
    { title: 'Forms', body: 'Collect data from users and trigger workflows automatically. Each form gets a public URL and embed code.', target: 'h1', position: 'bottom' },
    { title: 'Create a Form', body: 'Add fields, connect to a table for storage, connect to a workflow for automation.', target: 'button:has(svg)', position: 'bottom', action: 'Click New Form' },
  ],
};

export default function DemoTour() {
  const { user } = useAuthStore();
  const location = useLocation();
  const navigate = useNavigate();
  const path = location.pathname;
  const tooltipRef = useRef<HTMLDivElement>(null);

  const tourKey = Object.keys(TOURS).find(k => path === k || path.startsWith(k + '/'));
  const steps = tourKey ? TOURS[tourKey] : null;
  const storageKey = `tour_seen_${tourKey}`;
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);

  useEffect(() => {
    if (!steps) return;
    if (user?.isGuest) {
      setVisible(true);
      setStep(0);
    } else {
      const seen = localStorage.getItem(storageKey);
      if (!seen) {
        setVisible(true);
        setStep(0);
      }
    }
  }, [tourKey, steps, storageKey, user]);

  // Find and highlight the target element
  useEffect(() => {
    if (!visible || !steps) return;
    const current = steps[step];
    if (!current?.target) {
      setTargetRect(null);
      return;
    }

    // Small delay to let the page render
    const timer = setTimeout(() => {
      const el = document.querySelector(current.target!);
      if (el) {
        const rect = el.getBoundingClientRect();
        setTargetRect(rect);
        // Scroll element into view if needed
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else {
        setTargetRect(null);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [visible, step, steps]);

  const dismiss = useCallback(() => {
    setVisible(false);
    setTargetRect(null);
    if (tourKey && !user?.isGuest) localStorage.setItem(storageKey, '1');
  }, [tourKey, storageKey, user]);

  const next = useCallback(() => {
    if (!steps) return;
    if (step >= steps.length - 1) {
      dismiss();
    } else {
      const nextStep = step + 1;
      if (steps[nextStep]?.navigateTo) {
        navigate(steps[nextStep].navigateTo!);
      }
      setStep(nextStep);
    }
  }, [step, steps, dismiss, navigate]);

  const prev = useCallback(() => {
    if (step > 0) {
      const prevStep = step - 1;
      if (steps && steps[prevStep]?.navigateTo) {
        navigate(steps[prevStep].navigateTo!);
      }
      setStep(prevStep);
    }
  }, [step, steps, navigate]);

  if (!visible || !steps) return null;

  const current = steps[step];
  const isLast = step === steps.length - 1;
  const pos = current.position || 'bottom';

  // Calculate tooltip position based on target element
  let tooltipStyle: React.CSSProperties = {};
  if (targetRect) {
    const padding = 12;
    if (pos === 'bottom') {
      tooltipStyle = { position: 'fixed', top: targetRect.bottom + padding, left: Math.max(16, Math.min(targetRect.left, window.innerWidth - 380)), zIndex: 99999 };
    } else if (pos === 'top') {
      tooltipStyle = { position: 'fixed', bottom: window.innerHeight - targetRect.top + padding, left: Math.max(16, Math.min(targetRect.left, window.innerWidth - 380)), zIndex: 99999 };
    } else if (pos === 'right') {
      tooltipStyle = { position: 'fixed', top: targetRect.top, left: targetRect.right + padding, zIndex: 99999 };
    } else {
      tooltipStyle = { position: 'fixed', top: targetRect.top, right: window.innerWidth - targetRect.left + padding, zIndex: 99999 };
    }
  } else {
    // No target — center at bottom
    tooltipStyle = { position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)', zIndex: 99999 };
  }

  return (
    <>
      {/* Highlight overlay — dims everything except the target */}
      {targetRect && (
        <div className="fixed inset-0 z-[99998]" style={{ pointerEvents: 'none' }} aria-hidden="true">
          {/* Semi-transparent overlay with a cutout for the target */}
          <svg width="100%" height="100%" className="absolute inset-0">
            <defs>
              <mask id="tour-mask">
                <rect width="100%" height="100%" fill="white" />
                <rect
                  x={targetRect.left - 6} y={targetRect.top - 6}
                  width={targetRect.width + 12} height={targetRect.height + 12}
                  rx="8" fill="black"
                />
              </mask>
            </defs>
            <rect width="100%" height="100%" fill="rgba(0,0,0,0.4)" mask="url(#tour-mask)" />
          </svg>
          {/* Highlight border around target */}
          <div
            className="absolute border-2 border-violet-500 rounded-lg transition-all duration-300"
            style={{
              top: targetRect.top - 6, left: targetRect.left - 6,
              width: targetRect.width + 12, height: targetRect.height + 12,
              boxShadow: '0 0 0 4px rgba(139, 92, 246, 0.15)',
              pointerEvents: 'none',
            }}
          />
        </div>
      )}

      {/* Tooltip */}
      <div ref={tooltipRef} style={tooltipStyle} className="w-[340px]" role="dialog" aria-modal="false" aria-label={`Tour step ${step + 1} of ${steps.length}: ${current.title}`}>
        <div className="bg-card border border-border rounded-xl shadow-2xl p-4 animate-fade-in">
          <div className="flex items-start justify-between gap-2 mb-1.5">
            <h3 className="text-sm font-semibold text-foreground">{current.title}</h3>
            <button onClick={dismiss} aria-label="Dismiss tour" className="p-0.5 text-muted-foreground hover:text-foreground transition-colors rounded shrink-0">
              <X size={14} />
            </button>
          </div>

          <p className="text-xs text-muted-foreground leading-relaxed mb-3">{current.body}</p>

          {current.action && (
            <div className="flex items-center gap-1.5 text-[11px] text-violet-500 mb-3" role="status">
              <MousePointer size={12} aria-hidden="true" />
              <span>{current.action}</span>
            </div>
          )}

          <div className="flex items-center justify-between">
            <span className="text-[10px] text-muted-foreground" aria-live="polite">{step + 1} of {steps.length}</span>
            <div className="flex gap-1.5" role="group" aria-label="Tour navigation">
              {step > 0 && (
                <Button variant="ghost" size="sm" onClick={prev} aria-label="Previous step" className="h-7 px-2 text-xs">
                  <ArrowLeft size={11} />
                </Button>
              )}
              {isLast && user?.isGuest ? (
                <Button size="sm" onClick={() => { dismiss(); navigate('/login'); }} aria-label="Sign up free" className="h-7 px-3 text-xs">
                  Sign up free <ArrowRight size={11} />
                </Button>
              ) : (
                <Button size="sm" onClick={next} aria-label={isLast ? 'Finish tour' : 'Next step'} className="h-7 px-3 text-xs">
                  {isLast ? 'Done' : <>Next <ArrowRight size={11} /></>}
                </Button>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

export function resetAllTours() {
  Object.keys(TOURS).forEach(k => localStorage.removeItem(`tour_seen_${k}`));
}
