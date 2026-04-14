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
    { title: 'Welcome to Stryda!', body: 'This is your AI command center. The dashboard shows live stats — workflow runs, pending approvals, spending, and shortcuts to every tool.', target: 'h1', position: 'bottom' },
    { title: 'KPI Cards', body: 'These cards update in real time. Track total workflows, runs today, success rate, and active agents at a glance. Click any card to drill in.', target: 'main .grid', position: 'bottom' },
    { title: 'Recent Activity', body: 'Every workflow run appears here with its status (completed, waiting, failed) and cost. Click a run to jump to the workflow editor and inspect it.', position: 'bottom' },
    { title: 'Quick Create', body: 'These shortcuts let you jump straight into building. Start with Workflows — it\'s the core of Stryda.', position: 'bottom', action: 'Click "Workflows" to create your first automation' },
    { title: 'Sidebar Navigation', body: 'Everything is organized in the sidebar: Core (workflows, agents, chatbots), Data (tables, forms, CRM), Tools (email, scheduling, knowledge), and Platform (marketplace, API gateway, import).', target: 'aside', position: 'right' },
    { title: 'Your Account', body: 'You\'re exploring in demo mode. Create a free account anytime to save your work and unlock AI features. Your data carries over!', target: 'aside nav a[href="/settings"]', position: 'right', action: 'Visit Settings to add your API key' },
  ],
  '/workflows': [
    { title: 'Your Workflows', body: 'Workflows are the core of Stryda. Each one is a pipeline: trigger → AI steps → approval gates → actions. They run automatically when triggered.', target: 'h1', position: 'bottom' },
    { title: 'Demo Workflows', body: 'We\'ve set up 3 example workflows to show you what\'s possible. Click any card to open it in the visual editor and explore how it\'s built.', position: 'bottom' },
    { title: 'Create Your First Workflow', body: 'Click "New Workflow" to start from scratch, or try "AI Copilot" to describe what you want in plain English and let AI build it for you.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Workflow to start building' },
    { title: 'AI Copilot', body: 'Don\'t know where to start? Click AI Copilot, describe what you need (e.g., "when a form is submitted, classify it and send a Slack notification"), and AI will generate the workflow.', position: 'bottom' },
    { title: 'Templates', body: 'Or browse 100+ pre-built templates across sales, marketing, engineering, HR, and more. Clone any template and customize it for your use case.', target: 'aside nav a[href="/templates"]', position: 'right', action: 'Browse templates for inspiration' },
  ],
  '/workflows/': [
    { title: '🎨 Welcome to the Editor!', body: 'This is where you build your workflow visually. Let\'s walk through how to create one step by step.', position: 'bottom' },
    { title: 'Step 1: The Canvas', body: 'The dark area is your canvas. Nodes represent steps in your pipeline. They\'re connected by edges that show the flow of data from one step to the next.', position: 'bottom' },
    { title: 'Step 2: Add Nodes', body: 'The left panel has all available node types. Drag any node onto the canvas to add it. Start with a Trigger (how the workflow starts), then add AI steps.', position: 'right' },
    { title: 'Step 3: Node Types', body: '• Triggers: webhook, schedule, email, form submit\n• AI Nodes: action, decision, transform, summarize, classify, extract\n• Logic: condition, switch, loop, delay, filter\n• Output: send results, notify', position: 'right' },
    { title: 'Step 4: Connect Nodes', body: 'Drag from the dot at the bottom of one node to the dot at the top of another to connect them. Data flows through these connections.', position: 'bottom' },
    { title: 'Step 5: Configure AI', body: 'Click any AI node to configure it in the right panel. Choose a model (Claude, GPT, Gemini), write your prompt, set temperature, and max tokens. Use {{nodeId.output}} to reference data from earlier steps.', position: 'left' },
    { title: 'Step 6: Add Approval Gates', body: 'Toggle "Human Approval Required" on any AI node. When the workflow reaches that step, it pauses and sends a notification. A human reviews and approves before it continues.', position: 'left' },
    { title: 'Step 7: Set Budget', body: 'The cost panel on the right shows estimated per-run costs. Set a budget cap to automatically pause workflows that exceed your limit — no surprise bills.', position: 'left' },
    { title: 'Step 8: Test It!', body: 'Click the green "Run" button in the top-right to execute a test run. Watch each node light up as it processes. Check the Runs panel to see full execution details.', position: 'bottom', action: 'Click Run to test your workflow' },
    { title: 'Step 9: Publish & Integrate', body: 'When you\'re happy, click "Publish" to activate your workflow. Then use the "Integrate" tab to get API endpoints, cURL commands, or webhook URLs.', position: 'bottom', action: 'Click Publish when ready' },
  ],
  '/chatbots': [
    { title: 'AI Chatbots', body: 'Build chatbots trained on your data. Deploy them on your website with a single script tag, or use the REST API.', target: 'h1', position: 'bottom' },
    { title: 'How Chatbots Work', body: '1. Write system instructions (personality, rules)\n2. Add knowledge (paste docs, URLs, PDFs)\n3. Customize the look (colors, avatar, welcome message)\n4. Deploy with an embed code or API', position: 'bottom' },
    { title: 'Create Your First Bot', body: 'Click "New Chatbot" to start. You\'ll choose a name, write instructions, and pick an AI model. Your bot is ready to test in under a minute.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Chatbot to get started' },
  ],
  '/agents': [
    { title: 'AI Agents', body: 'Agents are autonomous — they think, decide, and take actions on their own. Unlike workflows, agents can loop, adapt, and handle unexpected situations.', target: 'h1', position: 'bottom' },
    { title: 'Agent Capabilities', body: '• Use tools (Slack, email, databases, web search)\n• Run on a schedule or trigger\n• Remember context across runs\n• Guardrails prevent unwanted actions\n• Kill switch for emergencies', position: 'bottom' },
    { title: 'Create an Agent', body: 'Give it a clear goal (e.g., "monitor inbox and triage tickets"), choose tools, set guardrails, and optionally add a schedule. The agent handles the rest.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Agent to build one' },
  ],
  '/tables': [
    { title: 'Tables', body: 'Structured data storage — like spreadsheets your workflows can read and write. Use them to store leads, orders, tickets, feedback, or any structured data.', target: 'h1', position: 'bottom' },
    { title: 'Columns & Types', body: 'Each table has typed columns: text, number, email, date, boolean, select. Workflows can insert, update, and query rows automatically.', position: 'bottom' },
    { title: 'Create a Table', body: 'Click "New Table" to define your columns. Or use AI Copilot to describe the table you need and let AI set it up for you.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Table to get started' },
  ],
  '/forms': [
    { title: 'Forms', body: 'Collect data from users and trigger workflows automatically. Each form gets a shareable public URL and an optional QR code.', target: 'h1', position: 'bottom' },
    { title: 'How Forms Connect', body: 'Forms can:\n• Store submissions in a Table\n• Trigger a Workflow on submit\n• Send email confirmations\n• Feed data into your CRM automatically', position: 'bottom' },
    { title: 'Create a Form', body: 'Click "New Form" to add fields, connect to a table, and optionally trigger a workflow. Share the public URL or embed on your site.', target: 'main button:has(svg)', position: 'bottom', action: 'Click New Form to build one' },
  ],
  '/settings': [
    { title: 'Settings', body: 'Configure your account, API keys, team, notifications, and security preferences.', target: 'h1', position: 'bottom' },
    { title: '⚡ Important: API Keys', body: 'To use AI features, you need to add at least one API key (Anthropic, OpenAI, or Google). Go to the API Keys tab, paste your key, and click Save. Keys are encrypted at rest.', position: 'bottom', action: 'Click the API Keys tab to add your key' },
    { title: 'Team & Security', body: 'Invite team members, set up 2FA, manage sessions, and configure notification preferences. The Danger Zone tab has data export and account deletion.', position: 'bottom' },
  ],
  '/costs': [
    { title: 'Cost Control', body: 'Track AI spending across all workflows in real time. See per-run costs, daily/monthly totals, and model breakdowns.', target: 'h1', position: 'bottom' },
    { title: 'Budget Protection', body: 'Set monthly budget caps and alert thresholds. When a workflow exceeds its budget, it auto-pauses and sends you a notification. No surprise bills.', position: 'bottom' },
    { title: 'Optimization Tips', body: 'The model breakdown shows which models cost the most. Switch classification tasks to cheaper models (e.g., Haiku or GPT-4o mini) for 70-80% savings.', position: 'bottom' },
  ],
  '/approvals': [
    { title: 'Approvals', body: 'This is your review queue. When a workflow hits an approval gate, it pauses here until a human reviews and decides.', target: 'h1', position: 'bottom' },
    { title: 'How Approvals Work', body: '1. AI generates output (draft email, refund decision, etc.)\n2. Workflow pauses at the approval gate\n3. You get a notification (Slack, email, or in-app)\n4. Review the output, then Approve or Reject\n5. Workflow resumes (or stops) based on your decision', position: 'bottom' },
    { title: 'Review a Decision', body: 'Click "Review" to expand the full context — see the AI output, input data, workflow name, and cost. Then click Approve or Reject.', position: 'bottom', action: 'Try reviewing a pending approval' },
  ],
  '/crm': [
    { title: 'CRM', body: 'Track contacts, companies, and deals all in one place. Workflows and forms can auto-create contacts whenever someone interacts with your business.', target: 'h1', position: 'bottom' },
    { title: 'Three Views', body: 'Switch between Contacts (people), Companies (organizations), and Deals (revenue pipeline). Everything links together — contacts belong to companies, deals track revenue.', position: 'bottom' },
    { title: 'Add a Contact', body: 'Click "Add Contact" to create one manually, or let your workflows create them automatically from form submissions, chatbot conversations, or email interactions.', target: 'main button:has(svg)', position: 'bottom', action: 'Click Add Contact to create one' },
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
