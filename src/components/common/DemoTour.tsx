import { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { X, ArrowRight, ArrowLeft } from 'lucide-react';
import { Button } from '../ui/button';
import { useAuthStore } from '../../stores/authStore';

interface TourStep {
  title: string;
  body: string;
}

// ── Per-page tour steps ──
const TOURS: Record<string, TourStep[]> = {
  '/dashboard': [
    { title: 'welcome to stryda', body: 'your AI automation command center. this is your dashboard — see workflows, runs, costs, and approvals at a glance.' },
    { title: 'navigation', body: 'use the sidebar to switch between products: workflows, chatbots, agents, tables, forms, and more.' },
    { title: 'get started', body: 'create your first workflow, deploy a chatbot, or let AI Copilot build something for you. explore the sidebar to begin.' },
  ],
  '/workflows': [
    { title: 'workflows', body: 'visual drag-and-drop automation builder. connect triggers, AI actions, logic, and integrations into automated pipelines.' },
    { title: 'AI copilot', body: 'click "AI Copilot" to describe a workflow in plain English — Claude will generate the entire thing for you.' },
    { title: 'templates', body: 'browse 29 pre-built templates for sales, marketing, support, engineering, finance, and more in the Templates page.' },
  ],
  '/chatbots': [
    { title: 'chatbots', body: 'build AI chatbots trained on your data. embed them on any website with one line of code.' },
    { title: 'setup', body: 'create a chatbot, write instructions for its persona, add knowledge from text or URLs, then deploy.' },
    { title: 'embed', body: 'copy the embed snippet from the Deploy tab and paste it into your website. your chatbot goes live instantly.' },
  ],
  '/agents': [
    { title: 'agents', body: 'autonomous AI agents that think, decide, and act across your connected apps.' },
    { title: 'tools', body: 'give your agent access to specific integrations. it can browse the web, send emails, post to Slack, and more.' },
    { title: 'guardrails', body: 'set max actions per run and cost limits. optionally require human approval before the agent takes action.' },
  ],
  '/tables': [
    { title: 'tables', body: 'structured data storage for your automations. think spreadsheets that power your workflows.' },
    { title: 'fields', body: 'define columns with types: text, number, email, URL, date, boolean, select. add records manually or via workflows.' },
    { title: 'connect', body: 'forms can auto-insert records. workflows can read and write rows. agents can query your tables.' },
  ],
  '/forms': [
    { title: 'forms', body: 'build forms that collect data and trigger actions. public URLs, embeds, QR codes.' },
    { title: 'build', body: 'drag and drop 10 field types. connect to a table to auto-store submissions. connect to a workflow to auto-trigger.' },
    { title: 'share', body: 'each form gets a public URL. embed via iframe. generate a QR code. no submission limits.' },
  ],
};

export default function DemoTour() {
  const { user } = useAuthStore();
  const location = useLocation();
  const navigate = useNavigate();
  const path = location.pathname;

  // Find matching tour for current path
  const tourKey = Object.keys(TOURS).find(k => path === k || path.startsWith(k + '/'));
  const steps = tourKey ? TOURS[tourKey] : null;

  const storageKey = `tour_seen_${tourKey}`;
  const [visible, setVisible] = useState(false);
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (!steps) return;
    if (user?.isGuest) {
      // Demo: always play tour on every page visit
      setVisible(true);
      setStep(0);
    } else {
      // Real users: show once per page
      const seen = localStorage.getItem(storageKey);
      if (!seen) {
        setVisible(true);
        setStep(0);
      }
    }
  }, [tourKey, steps, storageKey, user]);

  const dismiss = useCallback(() => {
    setVisible(false);
    // Only persist for real users — demo users see it again next time
    if (tourKey && !user?.isGuest) localStorage.setItem(storageKey, '1');
  }, [tourKey, storageKey, user]);

  const next = useCallback(() => {
    if (!steps) return;
    if (step >= steps.length - 1) {
      dismiss();
    } else {
      setStep(s => s + 1);
    }
  }, [step, steps, dismiss]);

  const prev = useCallback(() => {
    setStep(s => Math.max(0, s - 1));
  }, []);

  if (!visible || !steps) return null;

  const current = steps[step];
  const isLast = step === steps.length - 1;

  return (
    <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-[9999] w-full max-w-md mx-4">
      <div className="bg-card border border-border rounded-xl shadow-2xl p-5 animate-fade-in">
        {/* Header */}
        <div className="flex items-center justify-between mb-2">
          <h3 className="text-sm font-semibold text-foreground">{current.title}</h3>
          <button onClick={dismiss} className="p-1 text-muted-foreground hover:text-foreground transition-colors rounded-md hover:bg-accent">
            <X size={14} />
          </button>
        </div>

        {/* Body */}
        <p className="text-xs text-muted-foreground leading-relaxed mb-4">{current.body}</p>

        {/* Footer */}
        <div className="flex items-center justify-between">
          {/* Step indicator */}
          <div className="flex gap-1">
            {steps.map((_, i) => (
              <div key={i} className={`w-1.5 h-1.5 rounded-full transition-colors ${i === step ? 'bg-violet-500' : 'bg-muted'}`} />
            ))}
          </div>

          {/* Buttons */}
          <div className="flex gap-2">
            {step > 0 && (
              <Button variant="ghost" size="sm" onClick={prev}>
                <ArrowLeft size={12} /> back
              </Button>
            )}
            {isLast && user?.isGuest ? (
              <Button size="sm" onClick={() => { dismiss(); navigate('/login'); }}>
                Sign up free <ArrowRight size={12} />
              </Button>
            ) : (
            <Button size="sm" onClick={next}>
              {isLast ? 'got it' : <>next <ArrowRight size={12} /></>}
            </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Call this to reset all tour states so they replay */
export function resetAllTours() {
  Object.keys(TOURS).forEach(k => localStorage.removeItem(`tour_seen_${k}`));
}
