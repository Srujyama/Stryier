import { Link } from 'react-router-dom';
import { docsPath } from '../../lib/docsHost';
import { useState } from 'react';
import {
  Zap,
  Brain,
  GitBranch,
  ArrowRightLeft,
  Filter,
  Send,
  Webhook,
  Clock,
  MousePointerClick,
  GripVertical,
  ArrowRight,
  ArrowLeft,
  UserCheck,
  DollarSign,
  Database,
  Info,
  Lightbulb,
  AlertTriangle,
  Settings,
  Play,
  Eye,
  Layers,
  Sparkles,
  CheckCircle2,
  Mail,
  FileText,
  CalendarClock,
  Repeat,
  Globe,
  Bell,
  Table2,
  Image,
  MessageSquare,
  Tag,
  Search,
  BarChart3,
  SlidersHorizontal,
} from 'lucide-react';

/* ── Shared components ── */

function CodeBlock({ code, language = 'json', title }: { code: string; language?: string; title?: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className="relative rounded-xl border border-border overflow-hidden bg-zinc-950 dark:bg-zinc-950">
      <div className="flex items-center justify-between px-4 py-2 border-b border-white/[0.06] bg-white/[0.03]">
        <span className="text-xs font-medium text-zinc-500 uppercase tracking-wide">{title || language}</span>
        <button
          onClick={handleCopy}
          className="text-xs text-zinc-500 hover:text-zinc-300 transition-colors px-2 py-0.5 rounded hover:bg-white/[0.06]"
        >
          {copied ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <pre className="p-4 overflow-x-auto text-sm leading-relaxed text-zinc-300">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function Callout({ type = 'info', title, children }: { type?: 'info' | 'tip' | 'warning'; title?: string; children: React.ReactNode }) {
  const styles = {
    info: {
      border: 'border-blue-500/20',
      bg: 'bg-blue-500/5',
      icon: <Info size={16} className="text-blue-400 shrink-0 mt-0.5" />,
      titleColor: 'text-blue-400',
    },
    tip: {
      border: 'border-emerald-500/20',
      bg: 'bg-emerald-500/5',
      icon: <Lightbulb size={16} className="text-emerald-400 shrink-0 mt-0.5" />,
      titleColor: 'text-emerald-400',
    },
    warning: {
      border: 'border-amber-500/20',
      bg: 'bg-amber-500/5',
      icon: <AlertTriangle size={16} className="text-amber-400 shrink-0 mt-0.5" />,
      titleColor: 'text-amber-400',
    },
  };
  const s = styles[type];
  return (
    <div className={`rounded-xl border ${s.border} ${s.bg} p-4 flex gap-3`}>
      {s.icon}
      <div className="min-w-0">
        {title && <p className={`text-sm font-semibold ${s.titleColor} mb-1`}>{title}</p>}
        <div className="text-sm text-muted-foreground leading-relaxed">{children}</div>
      </div>
    </div>
  );
}

/* ── Data ── */

const nodeTypes = [
  {
    name: 'Trigger',
    icon: Zap,
    color: 'text-yellow-400',
    bgColor: 'bg-yellow-500/10',
    borderColor: 'border-yellow-500/20',
    description: 'The entry point of every workflow. Defines how and when the workflow is invoked.',
    details: 'Supports four trigger modes: Manual (one-click from dashboard), API call (POST to a unique endpoint), Cron schedule (standard cron syntax), and Webhook (listens on a public URL for incoming JSON payloads).',
    example: `// Trigger node configuration
{
  "type": "trigger",
  "mode": "webhook",
  "config": {
    "path": "/wf_q8k2m1n4",
    "hmac_secret": "{{$secrets.WEBHOOK_SECRET}}",
    "allowed_ips": ["0.0.0.0/0"]
  }
}`,
  },
  {
    name: 'AI Action',
    icon: Brain,
    color: 'text-violet-400',
    bgColor: 'bg-violet-500/10',
    borderColor: 'border-violet-500/20',
    description: 'Sends a prompt to an LLM and returns the raw response text.',
    details: 'Configure the model (Claude Opus 4, Sonnet 4.5, GPT-4.1, Gemini 2.5 Pro, and 21 more), system prompt, temperature (0.0-2.0), and max tokens. The prompt can reference outputs from upstream nodes via {{node_id.output}} template syntax. Common uses: drafting replies, scoring leads, generating summaries, and any freeform LLM task.',
    example: `// AI Action: score a lead 1-10
{
  "type": "ai_action",
  "config": {
    "model": "claude-sonnet-4-5",
    "system_prompt": "You are a lead-scoring expert. Return only a JSON object with score (1-10) and reason.",
    "prompt": "Score this lead 1-10 based on: {{trigger.data}}",
    "temperature": 0.3,
    "max_tokens": 200
  }
  // Output: { "score": 8, "reason": "Enterprise buyer, high intent signals" }
}`,
  },
  {
    name: 'AI Decision',
    icon: GitBranch,
    color: 'text-emerald-400',
    bgColor: 'bg-emerald-500/10',
    borderColor: 'border-emerald-500/20',
    description: 'Uses an LLM to choose between two or more branches based on input data.',
    details: 'Write a decision prompt like "Should this support ticket be escalated?" and define labeled output branches (e.g. "escalate", "auto-reply"). The model returns a structured JSON choice, and execution continues down the matching branch.',
    example: `// AI Decision node configuration
{
  "type": "ai_decision",
  "config": {
    "model": "gpt-4o-mini",
    "prompt": "Classify this ticket: {{trigger.output}}",
    "branches": [
      { "label": "urgent", "description": "Needs immediate human attention" },
      { "label": "normal", "description": "Can be auto-replied" },
      { "label": "spam", "description": "Junk or irrelevant" }
    ]
  }
}`,
  },
  {
    name: 'AI Transform',
    icon: ArrowRightLeft,
    color: 'text-blue-400',
    bgColor: 'bg-blue-500/10',
    borderColor: 'border-blue-500/20',
    description: 'Transforms input data using an LLM -- summarize, extract, translate, or reformat.',
    details: 'Unlike AI Action, AI Transform enforces a JSON schema on the output. Define the expected shape and Stryda validates the LLM response automatically, retrying on schema violations up to 3 times.',
    example: `// AI Transform node configuration
{
  "type": "ai_transform",
  "config": {
    "model": "claude-sonnet-4-5",
    "prompt": "Extract key data from: {{trigger.output}}",
    "output_schema": {
      "summary": "string",
      "sentiment": "positive | negative | neutral",
      "priority": "number (1-5)",
      "action_items": "string[]"
    }
  }
}`,
  },
  {
    name: 'Condition',
    icon: Filter,
    color: 'text-orange-400',
    bgColor: 'bg-orange-500/10',
    borderColor: 'border-orange-500/20',
    description: 'Deterministic if/else branching without calling an LLM. Zero cost.',
    details: 'Evaluate expressions against upstream data. Supports operators: equals, not equals, contains, greater than, less than, regex match, is empty, and is not empty. Conditions are free -- they do not consume any AI tokens.',
    example: `// Condition: route high-score leads to sales
{
  "type": "condition",
  "config": {
    "rules": [
      {
        "field": "{{ai-1.output.score}}",
        "operator": "greater_than",
        "value": 7
      }
    ],
    "true_branch": "send_to_sales",
    "false_branch": "add_to_nurture"
  }
  // If ai-1.score > 7 then continue to sales, else nurture
}`,
  },
  {
    name: 'Output',
    icon: Send,
    color: 'text-rose-400',
    bgColor: 'bg-rose-500/10',
    borderColor: 'border-rose-500/20',
    description: 'The terminal node that defines what the workflow returns.',
    details: 'Map any upstream node outputs to the final result shape. Output nodes also control delivery: return via API response, send to a webhook, post to Slack, send an email, or store in the execution log.',
    example: `// Output node with Slack delivery
{
  "type": "output",
  "config": {
    "delivery": {
      "type": "slack",
      "channel": "#customer-alerts",
      "message": "*New ticket*\\nPriority: {{classify.output.priority}}\\nSummary: {{summarize.output}}"
    },
    "return_data": {
      "summary": "{{summarize.output}}",
      "priority": "{{classify.output.priority}}"
    }
  }
}`,
  },
  {
    name: 'Webhook',
    icon: Webhook,
    color: 'text-cyan-400',
    bgColor: 'bg-cyan-500/10',
    borderColor: 'border-cyan-500/20',
    description: 'Makes an HTTP request to an external service mid-workflow.',
    details: 'Configure method (GET, POST, PUT, PATCH, DELETE), URL, headers, and body. The body supports template syntax to inject upstream data. Responses are parsed as JSON and made available to downstream nodes.',
    example: `// Webhook node for CRM update
{
  "type": "webhook",
  "config": {
    "method": "POST",
    "url": "https://api.hubspot.com/contacts",
    "headers": {
      "Authorization": "Bearer {{$secrets.HUBSPOT_KEY}}"
    },
    "body": {
      "email": "{{trigger.output.email}}",
      "lead_score": "{{score.output.value}}"
    },
    "retry": { "max_attempts": 3, "backoff": "exponential" }
  }
}`,
  },
  {
    name: 'Delay',
    icon: Clock,
    color: 'text-gray-400',
    bgColor: 'bg-gray-500/10',
    borderColor: 'border-gray-500/20',
    description: 'Pauses execution for a fixed duration or until a specific time.',
    details: 'Set a delay in seconds, minutes, hours, or days -- or specify an absolute timestamp. Useful for rate-limiting API calls, scheduling follow-up actions, or implementing retry patterns with exponential backoff.',
    example: `// Delay node configuration
{
  "type": "delay",
  "config": {
    "duration": 300,
    "unit": "seconds"
  }
}`,
  },
  {
    name: 'Schedule',
    icon: CalendarClock,
    color: 'text-indigo-400',
    bgColor: 'bg-indigo-500/10',
    borderColor: 'border-indigo-500/20',
    description: 'Triggers the workflow on a recurring cron schedule.',
    details: 'Define a cron expression to run the workflow automatically. Supports standard 5-field cron syntax with timezone awareness. The schedule trigger injects a timestamp and run count into downstream nodes.',
    example: `// Schedule trigger: every weekday at 9am
{
  "type": "schedule",
  "config": {
    "cron": "0 9 * * 1-5",
    "timezone": "America/New_York"
  }
}`,
  },
  {
    name: 'Email Trigger',
    icon: Mail,
    color: 'text-sky-400',
    bgColor: 'bg-sky-500/10',
    borderColor: 'border-sky-500/20',
    description: 'Starts the workflow when an email arrives at a designated inbox.',
    details: 'Stryda provisions a unique inbound email address for the workflow. Incoming emails are parsed into structured fields: from, to, subject, body (text and HTML), and attachments. Filter by sender, subject pattern, or header values.',
    example: `// Email Trigger configuration
{
  "type": "email_trigger",
  "config": {
    "address": "wf-support@inbound.stryda.ai",
    "filters": {
      "subject_contains": "urgent"
    }
  }
  // Output: { from, to, subject, body, attachments[] }
}`,
  },
  {
    name: 'Form Submit',
    icon: FileText,
    color: 'text-teal-400',
    bgColor: 'bg-teal-500/10',
    borderColor: 'border-teal-500/20',
    description: 'Triggers the workflow when a Stryda-hosted form is submitted.',
    details: 'Build a form in the Stryda form editor with typed fields (text, email, number, select, file upload). Each submission triggers the workflow with all field values available as structured data to downstream nodes.',
    example: `// Form Submit trigger
{
  "type": "form_submit",
  "config": {
    "form_id": "form_contact_us",
    "fields": ["name", "email", "message", "priority"]
  }
  // Output: { name, email, message, priority }
}`,
  },
  {
    name: 'AI Summarize',
    icon: FileText,
    color: 'text-purple-400',
    bgColor: 'bg-purple-500/10',
    borderColor: 'border-purple-500/20',
    description: 'Condenses long text into a concise summary using an LLM.',
    details: 'Configure summary length (short, medium, long), style (bullet points, paragraph, executive brief), and focus areas. Handles inputs up to 128k tokens by automatic chunking and hierarchical summarization.',
    example: `// AI Summarize configuration
{
  "type": "ai_summarize",
  "config": {
    "model": "claude-sonnet-4-5",
    "input": "{{trigger.output.body}}",
    "style": "bullet_points",
    "max_length": "short"
  }
}`,
  },
  {
    name: 'AI Classify',
    icon: Tag,
    color: 'text-pink-400',
    bgColor: 'bg-pink-500/10',
    borderColor: 'border-pink-500/20',
    description: 'Categorizes input data into predefined labels using an LLM.',
    details: 'Define your categories with optional descriptions. The model returns a label, confidence score, and reasoning. Supports multi-label classification and hierarchical categories. Ideal for ticket routing, content tagging, and intent detection.',
    example: `// AI Classify: categorize support tickets
{
  "type": "ai_classify",
  "config": {
    "model": "gpt-4o-mini",
    "input": "{{trigger.output.message}}",
    "categories": ["billing", "technical", "feature_request", "general"],
    "multi_label": false
  }
  // Output: { label: "technical", confidence: 0.92 }
}`,
  },
  {
    name: 'AI Extract',
    icon: Search,
    color: 'text-lime-400',
    bgColor: 'bg-lime-500/10',
    borderColor: 'border-lime-500/20',
    description: 'Pulls structured fields out of unstructured text using an LLM.',
    details: 'Define an output schema specifying the fields to extract (names, dates, amounts, addresses, etc.). The model parses freeform input and returns validated structured data. Supports extraction from emails, documents, and chat transcripts.',
    example: `// AI Extract: pull order details from an email
{
  "type": "ai_extract",
  "config": {
    "model": "claude-sonnet-4-5",
    "input": "{{email-trigger.output.body}}",
    "output_schema": {
      "order_id": "string",
      "customer_name": "string",
      "total_amount": "number",
      "items": "string[]"
    }
  }
}`,
  },
  {
    name: 'AI Sentiment',
    icon: BarChart3,
    color: 'text-amber-400',
    bgColor: 'bg-amber-500/10',
    borderColor: 'border-amber-500/20',
    description: 'Analyzes the emotional tone of text and returns a sentiment score.',
    details: 'Returns sentiment (positive, negative, neutral, mixed), a numeric score from -1.0 to 1.0, and optionally a breakdown by aspect (e.g., product quality: positive, shipping: negative). Useful for monitoring customer feedback and social mentions.',
    example: `// AI Sentiment: analyze customer feedback
{
  "type": "ai_sentiment",
  "config": {
    "model": "gpt-4o-mini",
    "input": "{{trigger.output.review_text}}",
    "aspect_analysis": true
  }
  // Output: { sentiment: "negative", score: -0.7, aspects: {...} }
}`,
  },
  {
    name: 'AI Image Gen',
    icon: Image,
    color: 'text-fuchsia-400',
    bgColor: 'bg-fuchsia-500/10',
    borderColor: 'border-fuchsia-500/20',
    description: 'Generates images from text prompts using AI image models.',
    details: 'Supports DALL-E 3, Stable Diffusion XL, and Flux models. Configure size, quality, and style. Output is a URL to the generated image that can be passed to downstream nodes for embedding in emails, Slack messages, or stored in your asset library.',
    example: `// AI Image Gen: create a product thumbnail
{
  "type": "ai_image_gen",
  "config": {
    "model": "dall-e-3",
    "prompt": "Professional product photo of: {{trigger.output.product_name}}",
    "size": "1024x1024",
    "quality": "hd"
  }
  // Output: { url: "https://...", revised_prompt: "..." }
}`,
  },
  {
    name: 'Switch',
    icon: SlidersHorizontal,
    color: 'text-cyan-400',
    bgColor: 'bg-cyan-500/10',
    borderColor: 'border-cyan-500/20',
    description: 'Multi-way branching based on a value -- like a switch/case statement.',
    details: 'Unlike Condition (binary if/else), Switch supports many branches. Define cases that match against a field value. Includes a default fallback branch. Useful for routing by category, status, region, or any discrete value.',
    example: `// Switch: route by ticket category
{
  "type": "switch",
  "config": {
    "field": "{{classify.output.label}}",
    "cases": {
      "billing": "billing_team_node",
      "technical": "engineering_node",
      "feature_request": "product_node"
    },
    "default": "general_support_node"
  }
}`,
  },
  {
    name: 'Loop',
    icon: Repeat,
    color: 'text-green-400',
    bgColor: 'bg-green-500/10',
    borderColor: 'border-green-500/20',
    description: 'Iterates over an array and runs a sub-workflow for each item.',
    details: 'Pass an array from an upstream node and Loop executes its child nodes once per item. Supports concurrency limits, error handling per iteration (continue or abort), and aggregates results into an output array.',
    example: `// Loop: process each line item in an order
{
  "type": "loop",
  "config": {
    "items": "{{extract.output.items}}",
    "concurrency": 3,
    "on_error": "continue"
  }
  // Each iteration receives {{loop.current_item}}
}`,
  },
  {
    name: 'HTTP Request',
    icon: Globe,
    color: 'text-blue-400',
    bgColor: 'bg-blue-500/10',
    borderColor: 'border-blue-500/20',
    description: 'Makes an HTTP request to any external API or service.',
    details: 'Full control over method, URL, headers, query params, and body. Supports authentication helpers (Bearer, Basic, API key, OAuth2). Responses are auto-parsed as JSON when possible. Includes configurable retries with exponential backoff.',
    example: `// HTTP Request: enrich lead data from Clearbit
{
  "type": "http_request",
  "config": {
    "method": "GET",
    "url": "https://person.clearbit.com/v2/people/find",
    "params": { "email": "{{trigger.output.email}}" },
    "headers": {
      "Authorization": "Bearer {{$secrets.CLEARBIT_KEY}}"
    },
    "retry": { "max_attempts": 3, "backoff": "exponential" }
  }
}`,
  },
  {
    name: 'Send Email',
    icon: Mail,
    color: 'text-red-400',
    bgColor: 'bg-red-500/10',
    borderColor: 'border-red-500/20',
    description: 'Sends an email to one or more recipients from your verified domain.',
    details: 'Configure to, cc, bcc, subject, and body (HTML or plain text). Supports template syntax in all fields. Attachments can be passed from upstream nodes. Emails are sent via your connected email provider (SMTP, SendGrid, or Amazon SES).',
    example: `// Send Email: weekly report to the team
{
  "type": "send_email",
  "config": {
    "to": ["team@company.com"],
    "subject": "Weekly AI Report - {{$run.started_at}}",
    "body_html": "<h2>Summary</h2>{{summarize.output.html}}",
    "from": "reports@company.com"
  }
}`,
  },
  {
    name: 'Send Notification',
    icon: Bell,
    color: 'text-yellow-400',
    bgColor: 'bg-yellow-500/10',
    borderColor: 'border-yellow-500/20',
    description: 'Pushes a notification to Slack, Teams, Discord, or the Stryda dashboard.',
    details: 'Choose the channel type and configure the message. Supports rich formatting, mentions, and threading. Dashboard notifications appear in the Stryda inbox with configurable priority levels.',
    example: `// Send Notification: alert Slack on high-priority leads
{
  "type": "send_notification",
  "config": {
    "channel_type": "slack",
    "channel": "#sales-alerts",
    "message": "New high-score lead: {{trigger.output.name}} (Score: {{ai-1.output.score}})"
  }
}`,
  },
  {
    name: 'CRM Action',
    icon: Database,
    color: 'text-emerald-400',
    bgColor: 'bg-emerald-500/10',
    borderColor: 'border-emerald-500/20',
    description: 'Creates, updates, or queries records in your connected CRM.',
    details: 'Supports HubSpot, Salesforce, Pipedrive, and Stryda CRM. Operations include create contact, update deal, add note, and search records. Field mapping uses template syntax to inject upstream data.',
    example: `// CRM Action: create a contact in HubSpot
{
  "type": "crm_action",
  "config": {
    "provider": "hubspot",
    "operation": "create_contact",
    "fields": {
      "email": "{{trigger.output.email}}",
      "lead_score": "{{ai-1.output.score}}"
    }
  }
}`,
  },
  {
    name: 'Table Action',
    icon: Table2,
    color: 'text-sky-400',
    bgColor: 'bg-sky-500/10',
    borderColor: 'border-sky-500/20',
    description: 'Reads from or writes to a Stryda Table (built-in database).',
    details: 'Stryda Tables are schemaless key-value stores with query support. Use Table Action to insert rows, update by ID, query with filters, or delete records. Tables are ideal for storing workflow state, lookup data, and form submissions.',
    example: `// Table Action: save form submission
{
  "type": "table_action",
  "config": {
    "table": "contact_submissions",
    "operation": "insert",
    "data": {
      "name": "{{trigger.output.name}}",
      "email": "{{trigger.output.email}}",
      "submitted_at": "{{$run.started_at}}"
    }
  }
}`,
  },
  {
    name: 'Approval (HITL)',
    icon: UserCheck,
    color: 'text-amber-400',
    bgColor: 'bg-amber-500/10',
    borderColor: 'border-amber-500/20',
    description: 'Pauses the workflow until a human approves, rejects, or edits the pending output.',
    details: 'Blocks execution until a designated reviewer acts. Reviewers are notified via the Stryda dashboard, email, or Slack. Supports configurable timeouts (auto-approve or auto-reject), edit-before-approve, and escalation chains. Critical for high-stakes outputs like customer emails, financial decisions, and content publishing.',
    example: `// Approval: require human sign-off before sending
{
  "type": "approval",
  "config": {
    "prompt": "Review this AI-drafted email before sending",
    "data": "{{ai-1.output}}",
    "reviewers": ["sales-managers"],
    "notify_via": ["dashboard", "slack"],
    "timeout": { "hours": 4, "action": "escalate" }
  }
  // Blocks until a human approves in the dashboard or via Slack
}`,
  },
];

/* ── Page ── */

export default function WorkflowBuilder() {
  return (
    <div className="space-y-14">
      {/* ── Header ── */}
      <div>
        <div className="flex items-center gap-2.5 mb-4">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-semibold bg-violet-500/10 text-violet-400 rounded-full border border-violet-500/20">
            <Layers size={12} />
            Core Product
          </span>
        </div>
        <h1 className="text-3xl sm:text-4xl font-bold text-foreground tracking-tight">
          Workflow Builder
        </h1>
        <p className="mt-3 text-lg text-muted-foreground leading-relaxed max-w-2xl">
          The visual drag-and-drop editor is the core of Stryda. Compose AI-powered workflows by
          placing nodes on a canvas and connecting them with edges. No code required -- but fully
          controllable via API.
        </p>
      </div>

      {/* ── Canvas Overview ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Canvas Overview</h2>
        <p className="text-muted-foreground leading-relaxed">
          The workflow editor is built on a node-graph canvas. You interact with it using standard
          gestures:
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {[
            { icon: MousePointerClick, title: 'Click to select', desc: 'Click a node to open its configuration panel on the right.' },
            { icon: GripVertical, title: 'Drag to move', desc: 'Drag nodes to reposition them. Layout auto-saves in real time.' },
            { icon: ArrowRight, title: 'Connect nodes', desc: 'Drag from an output port to an input port to create an edge.' },
          ].map((item) => (
            <div key={item.title} className="flex gap-3 p-4 rounded-xl border border-border">
              <item.icon size={18} className="text-muted-foreground shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
                <p className="text-xs text-muted-foreground mt-0.5">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
        <Callout type="tip" title="Canvas shortcuts">
          Scroll wheel to zoom, click-drag on background to pan, Shift+click or selection rectangle
          for multi-select. Press <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">Ctrl+Z</code> to
          undo and <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">Ctrl+Shift+Z</code> to redo.
        </Callout>
      </section>

      {/* ── Node Types ── */}
      <section className="space-y-6">
        <h2 className="text-2xl font-semibold text-foreground">Node Types</h2>
        <p className="text-muted-foreground leading-relaxed">
          Stryda provides 25 node types across triggers, AI actions, logic, integrations, and outputs.
          Every workflow starts with a <strong className="text-foreground">Trigger</strong> and
          ends with one or more <strong className="text-foreground">Output</strong> nodes. The nodes in between define your logic.
        </p>

        <div className="space-y-5">
          {nodeTypes.map((node) => (
            <div
              key={node.name}
              className={`rounded-xl border ${node.borderColor} overflow-hidden`}
            >
              <div className="p-5 space-y-3">
                <div className="flex items-center gap-3">
                  <div className={`w-10 h-10 rounded-lg ${node.bgColor} flex items-center justify-center`}>
                    <node.icon size={20} className={node.color} />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-foreground">{node.name}</h3>
                    <p className="text-sm text-muted-foreground">{node.description}</p>
                  </div>
                </div>
                <p className="text-sm text-muted-foreground leading-relaxed">{node.details}</p>
              </div>
              <div className="border-t border-border">
                <CodeBlock code={node.example} language="json" title={`${node.name} Example`} />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── Human-in-the-Loop ── */}
      <section className="space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-amber-500/10 flex items-center justify-center">
            <UserCheck size={20} className="text-amber-400" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Human-in-the-Loop in Workflows</h2>
        </div>
        <p className="text-muted-foreground leading-relaxed">
          Any AI node can have an approval gate. When enabled, execution pauses at that node until a
          human reviewer approves, rejects, or edits the output. This is critical for high-stakes
          outputs like customer-facing emails, financial decisions, or content publishing.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {[
            { title: 'Enable on any node', desc: 'Toggle "Require Approval" in the node config panel.' },
            { title: 'Choose reviewers', desc: 'Assign specific users, roles, or allow any team member.' },
            { title: 'Set timeouts', desc: 'Auto-approve or auto-reject after a configurable deadline.' },
            { title: 'Edit before approve', desc: 'Reviewers can modify AI output before it flows downstream.' },
          ].map((item) => (
            <div key={item.title} className="flex gap-3 p-3 rounded-lg border border-border">
              <CheckCircle2 size={16} className="text-amber-400 shrink-0 mt-0.5" />
              <div>
                <h4 className="text-sm font-semibold text-foreground">{item.title}</h4>
                <p className="text-xs text-muted-foreground">{item.desc}</p>
              </div>
            </div>
          ))}
        </div>

        <Callout type="info">
          For full details on approval flows, notifications, and the approval API, see the{' '}
          <Link to={docsPath('/docs/human-in-the-loop')} className="text-blue-400 underline underline-offset-2 hover:text-blue-300">
            Human-in-the-Loop
          </Link>{' '}
          documentation.
        </Callout>
      </section>

      {/* ── Cost Tracking ── */}
      <section className="space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-emerald-500/10 flex items-center justify-center">
            <DollarSign size={20} className="text-emerald-400" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Cost Tracking & Budget Controls</h2>
        </div>
        <p className="text-muted-foreground leading-relaxed">
          Every AI node reports its token usage and cost after execution. Stryda aggregates costs at
          the node, execution, and workflow level. You can set per-run and monthly budget caps that
          automatically halt execution when reached.
        </p>

        <CodeBlock
          language="json"
          title="Cost breakdown in execution response"
          code={`{
  "execution_id": "exec_abc123",
  "total_cost": 0.0847,
  "nodes": [
    { "node_id": "classify", "model": "gpt-4o-mini", "cost": 0.0006 },
    { "node_id": "analyze", "model": "claude-sonnet-4-5", "cost": 0.0606 },
    { "node_id": "summarize", "model": "gpt-4o", "cost": 0.0153 }
  ]
}`}
        />

        <Callout type="tip" title="Cost optimization">
          Use cheaper models for simple tasks (GPT-4o Mini for classification) and reserve premium
          models (Claude Opus 4) for complex reasoning. A single workflow can mix models across nodes.
        </Callout>
      </section>

      {/* ── Memory Integration ── */}
      <section className="space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-cyan-500/10 flex items-center justify-center">
            <Database size={20} className="text-cyan-400" />
          </div>
          <h2 className="text-2xl font-semibold text-foreground">Memory Integration</h2>
        </div>
        <p className="text-muted-foreground leading-relaxed">
          Workflows can read from and write to the shared Memory store. This enables context-aware AI
          calls that reference past interactions, user preferences, or domain knowledge.
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-4 rounded-xl border border-border space-y-2">
            <h4 className="text-sm font-semibold text-foreground">Reading memories</h4>
            <p className="text-xs text-muted-foreground">
              Enable "Inject Memories" on any AI node. Stryda searches your memory store (keyword or
              semantic) and injects relevant context into the system prompt automatically.
            </p>
          </div>
          <div className="p-4 rounded-xl border border-border space-y-2">
            <h4 className="text-sm font-semibold text-foreground">Writing memories</h4>
            <p className="text-xs text-muted-foreground">
              Add a "Save to Memory" action on any node output. The result is persisted to the memory
              store with configurable tags for future retrieval.
            </p>
          </div>
        </div>
      </section>

      {/* ── Template Syntax ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Template Syntax</h2>
        <p className="text-muted-foreground leading-relaxed">
          Node prompts and configurations support a template syntax for referencing data from
          upstream nodes. Use double curly braces to inject values:
        </p>

        <CodeBlock
          language="handlebars"
          title="Template examples"
          code={`# Reference a node's output by its ID
Summarize the following text: {{trigger.output}}

# Access nested fields in structured outputs
The customer sentiment is {{analyze.output.sentiment}}.
Draft a {{analyze.output.sentiment}} response.

# Use the special $run variable for execution metadata
Run ID: {{$run.id}}
Started at: {{$run.started_at}}

# Reference secrets (never exposed in logs)
API Key: {{$secrets.HUBSPOT_KEY}}`}
        />

        <Callout type="warning" title="Unresolved templates">
          If a referenced node hasn't run yet (e.g., due to branching), the template resolves
          to <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">null</code>.
          Use Condition nodes to guard against null values in branched workflows.
        </Callout>
      </section>

      {/* ── Variable Reference ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Variable Reference</h2>
        <p className="text-muted-foreground leading-relaxed">
          Every node in a workflow produces an output object. Downstream nodes reference these outputs
          using the <code className="px-1.5 py-0.5 bg-muted/50 rounded text-xs font-mono text-foreground">{'{{nodeId.output}}'}</code> syntax.
          Here is how data flows through a real workflow:
        </p>

        <CodeBlock
          language="text"
          title="Data flow example: Lead scoring pipeline"
          code={`Step 1: Webhook Trigger (id: "trigger")
  Output: { "name": "Jane Smith", "email": "jane@acme.co", "company": "Acme Inc", "message": "Interested in enterprise plan" }

Step 2: AI Action (id: "ai-1")
  Prompt:  "Score this lead 1-10 based on: {{trigger.data}}"
  Output:  { "score": 8, "reason": "Enterprise buyer, high intent" }

Step 3: Condition (id: "cond-1")
  Rule:    {{ai-1.output.score}} > 7   →  true branch

Step 4: Send Notification (id: "notify-1")
  Message: "Hot lead: {{trigger.data.name}} ({{trigger.data.email}}) — Score: {{ai-1.output.score}}/10"
  Result:  "Hot lead: Jane Smith (jane@acme.co) — Score: 8/10"`}
        />

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="p-4 rounded-xl border border-border space-y-2">
            <h4 className="text-sm font-semibold text-foreground">Referencing node outputs</h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Use <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">{'{{nodeId.output}}'}</code> for
              the full output or <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">{'{{nodeId.output.field}}'}</code> for
              a specific field. Node IDs are shown in the canvas (e.g., "ai-1", "cond-2", "trigger").
            </p>
          </div>
          <div className="p-4 rounded-xl border border-border space-y-2">
            <h4 className="text-sm font-semibold text-foreground">Special variables</h4>
            <p className="text-xs text-muted-foreground leading-relaxed">
              <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">{'{{$run.id}}'}</code> -- execution
              ID. <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">{'{{$run.started_at}}'}</code> -- timestamp.{' '}
              <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">{'{{$secrets.KEY}}'}</code> -- secret
              value (never logged). <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">{'{{loop.current_item}}'}</code> -- current
              item inside a Loop node.
            </p>
          </div>
        </div>

        <Callout type="warning" title="Null safety">
          If a referenced node has not executed (e.g., it was on a different branch), the variable
          resolves to <code className="px-1 py-0.5 bg-muted/50 rounded text-xs font-mono">null</code>. Always
          use a Condition node to check for null before using values from branched paths.
        </Callout>
      </section>

      {/* ── Common Patterns ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Common Patterns</h2>
        <p className="text-muted-foreground leading-relaxed">
          These battle-tested patterns cover the most frequent automation scenarios. Use them as
          starting points and customize to your needs.
        </p>

        <div className="space-y-4">
          {/* Pattern 1: Approval Pipeline */}
          <div className="rounded-xl border border-amber-500/20 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-foreground">The Approval Pipeline</h3>
              <span className="text-xs font-medium text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-full border border-amber-500/20">
                Most popular
              </span>
            </div>
            <p className="text-sm text-muted-foreground">
              Receive data via webhook, process it with AI, require human approval before taking action.
              Ideal for customer-facing emails, content publishing, and financial decisions.
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {['Webhook', 'AI Action', 'Approval (HITL)', 'Send Email'].map((node, i, arr) => (
                <span key={i} className="flex items-center gap-1">
                  <span className="inline-flex px-2.5 py-1 text-xs font-medium bg-muted/50 text-foreground rounded-md border border-border">
                    {node}
                  </span>
                  {i < arr.length - 1 && <ArrowRight size={12} className="text-muted-foreground/40" />}
                </span>
              ))}
            </div>
            <CodeBlock
              language="text"
              title="Flow"
              code={`Webhook receives support ticket
  → AI Action drafts a response
  → Approval node blocks until a human reviews in dashboard or Slack
  → On approve: Send Email delivers the response to the customer`}
            />
          </div>

          {/* Pattern 2: Report Generator */}
          <div className="rounded-xl border border-border p-5 space-y-3">
            <h3 className="text-base font-semibold text-foreground">The Report Generator</h3>
            <p className="text-sm text-muted-foreground">
              Run on a schedule, use AI to analyze or summarize data, and email the results. Perfect for
              daily standups, weekly metrics, and executive briefs.
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {['Schedule', 'HTTP Request', 'AI Summarize', 'Send Email'].map((node, i, arr) => (
                <span key={i} className="flex items-center gap-1">
                  <span className="inline-flex px-2.5 py-1 text-xs font-medium bg-muted/50 text-foreground rounded-md border border-border">
                    {node}
                  </span>
                  {i < arr.length - 1 && <ArrowRight size={12} className="text-muted-foreground/40" />}
                </span>
              ))}
            </div>
            <CodeBlock
              language="text"
              title="Flow"
              code={`Schedule fires every weekday at 9am
  → HTTP Request pulls metrics from your analytics API
  → AI Summarize creates an executive brief with key trends
  → Send Email delivers the report to team@company.com`}
            />
          </div>

          {/* Pattern 3: Data Collection Pipeline */}
          <div className="rounded-xl border border-border p-5 space-y-3">
            <h3 className="text-base font-semibold text-foreground">The Data Collection Pipeline</h3>
            <p className="text-sm text-muted-foreground">
              Capture form submissions, store them in a table, and notify the team. The simplest
              automation pattern -- no AI required.
            </p>
            <div className="flex flex-wrap items-center gap-1.5">
              {['Form Submit', 'Table Action', 'Send Notification'].map((node, i, arr) => (
                <span key={i} className="flex items-center gap-1">
                  <span className="inline-flex px-2.5 py-1 text-xs font-medium bg-muted/50 text-foreground rounded-md border border-border">
                    {node}
                  </span>
                  {i < arr.length - 1 && <ArrowRight size={12} className="text-muted-foreground/40" />}
                </span>
              ))}
            </div>
            <CodeBlock
              language="text"
              title="Flow"
              code={`Form Submit captures contact info (name, email, message)
  → Table Action inserts the record into the "submissions" table
  → Send Notification posts to #new-leads in Slack`}
            />
          </div>
        </div>
      </section>

      {/* ── Scheduling ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Scheduling & Cron Triggers</h2>
        <p className="text-muted-foreground leading-relaxed">
          Set your workflow to run on a recurring schedule using standard cron syntax. Open the
          Trigger node configuration and select "Schedule" as the trigger type.
        </p>

        <CodeBlock
          language="cron"
          title="Common cron patterns"
          code={`# Every weekday at 9am UTC
0 9 * * 1-5

# Every 30 minutes
*/30 * * * *

# First day of each month at midnight
0 0 1 * *

# Every Sunday at 6pm
0 18 * * 0`}
        />
      </section>

      {/* ── Example Workflows ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Example Workflows</h2>
        <p className="text-muted-foreground leading-relaxed">
          Here are common workflow patterns to get you started:
        </p>

        <div className="space-y-4">
          {[
            {
              title: 'Customer Support Triage',
              desc: 'Classify incoming tickets, draft a response with AI, and route to the right team.',
              nodes: ['Webhook Trigger', 'AI Decision (classify)', 'Condition (priority)', 'AI Action (draft reply)', 'HITL Gate', 'Output (Slack + email)'],
              cost: '~$0.003/run',
            },
            {
              title: 'Content Moderation Pipeline',
              desc: 'Review user-generated content for policy violations with multi-category flagging.',
              nodes: ['Webhook Trigger', 'AI Transform (extract)', 'AI Decision (flag)', 'Condition (severity)', 'AI Action (explain)', 'Output (approve/flag)'],
              cost: '~$0.012/run',
            },
            {
              title: 'Lead Scoring & Routing',
              desc: 'Score inbound leads and route high-value ones to sales instantly.',
              nodes: ['Form Trigger', 'Webhook (enrich)', 'AI Transform (score)', 'Condition (threshold)', 'Output (sales/nurture)'],
              cost: '~$0.008/run',
            },
          ].map((wf) => (
            <div key={wf.title} className="rounded-xl border border-border p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-foreground">{wf.title}</h3>
                <span className="text-xs font-medium text-muted-foreground bg-muted/50 px-2 py-0.5 rounded-full">
                  {wf.cost}
                </span>
              </div>
              <p className="text-sm text-muted-foreground">{wf.desc}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                {wf.nodes.map((node, i) => (
                  <span key={i} className="flex items-center gap-1">
                    <span className="inline-flex px-2.5 py-1 text-xs font-medium bg-muted/50 text-foreground rounded-md border border-border">
                      {node}
                    </span>
                    {i < wf.nodes.length - 1 && (
                      <ArrowRight size={12} className="text-muted-foreground/40" />
                    )}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* ── API Usage ── */}
      <section className="space-y-5">
        <h2 className="text-2xl font-semibold text-foreground">Managing Workflows via API</h2>
        <p className="text-muted-foreground leading-relaxed">
          Every workflow operation is available programmatically through the REST API.
        </p>

        <div className="space-y-4">
          <CodeBlock
            language="bash"
            title="List all workflows"
            code={`curl https://stryda.ai/api/v1/workflows \\
  -H "x-api-key: YOUR_API_KEY"`}
          />

          <CodeBlock
            language="bash"
            title="Create a new workflow"
            code={`curl -X POST https://stryda.ai/api/v1/workflows \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "Support Triage v2",
    "description": "Classify and route support tickets"
  }'`}
          />

          <CodeBlock
            language="bash"
            title="Trigger a workflow run"
            code={`curl -X POST https://stryda.ai/api/v1/workflows/wf_abc123/run \\
  -H "x-api-key: YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "input_data": {
      "ticket_subject": "Cannot access dashboard",
      "ticket_body": "I have been unable to log in since yesterday..."
    }
  }'`}
          />
        </div>

        <Callout type="info">
          For the complete endpoint reference including CRUD operations, run status, and node
          configuration, see the{' '}
          <Link to={docsPath('/docs/api')} className="text-blue-400 underline underline-offset-2 hover:text-blue-300">
            API Reference
          </Link>.
        </Callout>
      </section>

      {/* ── Navigation ── */}
      <div className="border-t border-border pt-6 flex justify-between items-center">
        <Link
          to={docsPath('/docs')}
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft size={14} />
          Introduction
        </Link>
        <Link
          to={docsPath('/docs/human-in-the-loop')}
          className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors group"
        >
          Next: Human-in-the-Loop
          <ArrowRight size={14} className="group-hover:translate-x-0.5 transition-transform" />
        </Link>
      </div>
    </div>
  );
}
