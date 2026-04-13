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
    { title: 'Welcome to Stryda', body: 'This is your command center. You can see workflow runs, pending approvals, spending, and quick-create shortcuts.', target: 'h1', position: 'bottom' },
    { title: 'Sidebar Navigation', body: 'All your tools are in the sidebar — workflows, agents, chatbots, tables, forms, CRM, and more. Start with Workflows.', target: 'aside', position: 'right' },
    { title: 'Quick Create', body: 'Jump straight into building. Click Workflows to create your first AI automation, or browse Templates for pre-built ones.', target: 'aside nav a[href="/workflows"]', position: 'right', action: 'Click Workflows to get started' },
  ],
  '/workflows': [
    { title: 'Your Workflows', body: 'Each workflow is a pipeline: trigger → AI steps → approval gates → actions. They run automatically when triggered.', target: 'h1', position: 'bottom' },
    { title: 'Create or Clone', body: 'Create a blank workflow, use AI Copilot to generate one from a description, or clone a template.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Workflow to start' },
    { title: 'Templates Library', body: 'Browse 100+ pre-built workflows — customer support, sales, marketing, engineering. Clone and customize.', target: 'aside nav a[href="/templates"]', position: 'right', action: 'Browse templates' },
  ],
  '/workflows/': [
    { title: 'Workflow Editor', body: 'This is the canvas. Drag nodes from the left panel to build your pipeline. Connect them by dragging between ports.', position: 'bottom' },
    { title: 'Node Palette', body: 'Triggers start your workflow (webhook, schedule, manual). AI nodes process data. Gates require human approval before continuing.', position: 'right' },
    { title: 'Configure Nodes', body: 'Click any node to configure it in the right panel. Set the AI model, write prompts, set budgets, and toggle approval requirements.', position: 'left' },
    { title: 'Run Your Workflow', body: 'Click the Run button in the top-right to test. You can see real-time execution, costs, and approve/reject at approval gates.', position: 'bottom', action: 'Click Run to test your workflow' },
    { title: 'Cost Estimate', body: 'The cost panel on the right shows estimated per-run costs based on your model choices. Set budget caps to prevent overspending.', position: 'left' },
  ],
  '/chatbots': [
    { title: 'AI Chatbots', body: 'Build chatbots trained on your data. They remember customer history and get smarter over time.', target: 'h1', position: 'bottom' },
    { title: 'Create a Chatbot', body: 'Write instructions, upload knowledge documents, customize colors, and get an embed code for your website.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Chatbot' },
  ],
  '/agents': [
    { title: 'AI Agents', body: 'Autonomous agents that think, decide, and take actions. They can use tools, search the web, read databases, and more.', target: 'h1', position: 'bottom' },
    { title: 'Create an Agent', body: 'Give it a goal, select which tools it can use, set guardrails (what it can and cannot do), and let it work.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Agent' },
  ],
  '/tables': [
    { title: 'Tables', body: 'Structured data storage — like spreadsheets your workflows can read and write. Use them to store leads, orders, tickets, etc.', target: 'h1', position: 'bottom' },
    { title: 'Create a Table', body: 'Define columns (text, number, email, date, boolean) and start adding records. Connect tables to workflows and forms.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Table' },
  ],
  '/forms': [
    { title: 'Forms', body: 'Collect data from users and trigger workflows automatically. Each form gets a shareable public URL.', target: 'h1', position: 'bottom' },
    { title: 'Create a Form', body: 'Add fields, connect to a table for storage, and optionally trigger a workflow when someone submits.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Form' },
  ],
  '/settings': [
    { title: 'Settings', body: 'Configure your account, add AI provider API keys, manage your team, and set security preferences.', target: 'h1', position: 'bottom' },
    { title: 'API Keys', body: 'Add your Anthropic, OpenAI, or Google API key to use AI features. Keys are encrypted at rest. You can test them before saving.', position: 'bottom', action: 'Click API Keys tab' },
  ],
  '/costs': [
    { title: 'Cost Control', body: 'Track AI spending across all workflows. See per-run costs, daily/monthly totals, and set budget limits to prevent overspending.', target: 'h1', position: 'bottom' },
  ],
  '/approvals': [
    { title: 'Approvals', body: 'Review and approve/reject AI decisions. When a workflow hits an approval gate, it pauses here until you decide.', target: 'h1', position: 'bottom' },
  ],
  '/crm': [
    { title: 'CRM', body: 'CRM helps you track contacts, companies, and deals. Workflows can auto-create contacts.', target: 'h1', position: 'bottom' },
    { title: 'Manage Contacts', body: 'Add contacts manually or let workflows create them automatically from form submissions, emails, or chatbot conversations.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Contact to add one' },
  ],
  '/email': [
    { title: 'Email', body: 'Send transactional emails, create templates, and run campaigns from your workflows.', target: 'h1', position: 'bottom' },
    { title: 'Email Templates', body: 'Design reusable email templates with variables that your workflows fill in at send time.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Template to get started' },
  ],
  '/knowledge': [
    { title: 'Knowledge Base', body: 'Upload documents for your AI agents and chatbots to reference. Supports PDFs, text, and web scraping.', target: 'h1', position: 'bottom' },
    { title: 'Add Sources', body: 'Upload files, paste text, or enter URLs to scrape. Your AI will search this knowledge when answering questions.', target: 'main button:has(svg)', position: 'bottom', action: 'Click Add Source to upload' },
  ],
  '/marketplace': [
    { title: 'Marketplace', body: 'Browse and install pre-built integrations, workflow templates, and plugins.', target: 'h1', position: 'bottom' },
    { title: 'Install & Customize', body: 'Find a template or plugin that fits your use case, install it with one click, and customize it for your needs.', action: 'Browse the marketplace to find integrations' },
  ],
  '/import': [
    { title: 'Import', body: 'Import workflows from Zapier or n8n. Paste your export JSON and we\'ll convert it.', target: 'h1', position: 'bottom' },
    { title: 'Paste & Convert', body: 'Export your Zap or n8n workflow as JSON, paste it here, and we\'ll map it to Stryda nodes automatically.', action: 'Paste your exported JSON to start' },
  ],
  '/billing': [
    { title: 'Billing', body: 'Manage your plan, add-ons, and view invoices.', target: 'h1', position: 'bottom' },
    { title: 'Plans & Usage', body: 'See your current plan, usage limits, and upgrade options. View past invoices and update payment methods.', action: 'Review your plan details' },
  ],
  '/memory': [
    { title: 'Agent Memory', body: 'View and manage what your AI agents remember across runs.', target: 'h1', position: 'bottom' },
    { title: 'Memory Entries', body: 'Agents store facts, preferences, and context here. You can review, edit, or delete memories to keep your agents accurate.', action: 'Browse stored memories' },
  ],
  '/connections': [
    { title: 'Connections', body: 'Connect external services to Stryda — Slack, Gmail, HubSpot, GitHub, and more. Connections let your workflows send and receive data from other tools.', target: 'h1', position: 'bottom' },
    { title: 'Add a Connection', body: 'Click New Connection, pick a service, and authenticate with OAuth or paste an API key. Once connected, any workflow can use it.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Connection to link a service' },
  ],
  '/audit': [
    { title: 'Audit Log', body: 'Every action in Stryda is logged here — workflow runs, approvals, setting changes, API calls. Use filters to drill into specific events.', target: 'h1', position: 'bottom' },
    { title: 'Filter & Export', body: 'Filter by date range, user, or event type. Export logs as CSV for compliance or debugging.', action: 'Use the filters to narrow down events' },
  ],
  '/deploy': [
    { title: 'Deploy', body: 'Manage deployment environments for your workflows — staging, production, and custom. Promote workflows between environments safely.', target: 'h1', position: 'bottom' },
    { title: 'Environment Management', body: 'Test workflows in staging before pushing to production. Roll back to previous versions if something goes wrong.', action: 'Select an environment to manage deployments' },
  ],
  '/dashboard-builder': [
    { title: 'Dashboard Builder', body: 'Create custom dashboards with real-time widgets. Drag KPI cards, charts, and tables onto the canvas to visualize your data.', target: 'h1', position: 'bottom' },
    { title: 'Add Widgets', body: 'Click Add Widget to choose from KPI cards, bar charts, line charts, tables, and counters. Each widget can pull from different data sources.', target: 'main button:has(svg)', position: 'bottom', action: 'Click Add Widget to start building' },
  ],
  '/scheduling': [
    { title: 'Scheduling', body: 'Manage booking pages and appointments. Customers can self-schedule, and Stryda handles the calendar logic and confirmations.', target: 'h1', position: 'bottom' },
    { title: 'Booking Pages', body: 'Create a booking page with available time slots, set buffer times between meetings, and share the public link with clients.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Booking Page to set one up' },
  ],
  '/api-gateway': [
    { title: 'API Gateway', body: 'Create custom API endpoints that trigger your workflows. Each endpoint gets a unique URL, rate limiting, and optional auth.', target: 'h1', position: 'bottom' },
    { title: 'Create an Endpoint', body: 'Define the path, method (GET/POST/PUT/DELETE), authentication type, and connect it to a workflow. Test it with the built-in Try It panel.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Endpoint to create one' },
  ],
};

export default function DemoTour() {
  const { user } = useAuthStore();
  const location = useLocation();
  const navigate = useNavigate();
  const path = location.pathname;
  const tooltipRef = useRef<HTMLDivElement>(null);

  // Match longest key first so /workflows/xxx matches /workflows/ (editor tour) not /workflows (list tour)
  const tourKey = Object.keys(TOURS).sort((a, b) => b.length - a.length).find(k => path === k || path.startsWith(k));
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
