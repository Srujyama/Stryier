/**
 * Static mock data for the demo/guest mode.
 * No backend calls needed — everything renders from this.
 */

import type { WorkflowOut, RunOut, ApprovalOut, DashboardStats, SpendSummary, BudgetConfigOut, TemplateOut, MemoryOut } from '../api/types';

const ago = (hours: number) => new Date(Date.now() - hours * 3600000).toISOString();

export const DEMO_WORKFLOWS: WorkflowOut[] = [
  {
    id: 'wf-refund', name: 'Customer Refund Agent', description: 'Automatically processes customer refund requests. AI reads the ticket, decides validity, processes with human approval.',
    budget_limit_per_run: 0.50, monthly_budget: 25.0, is_active: true, is_template: false, template_category: '', trigger_type: 'manual', cron_expression: '',
    created_at: ago(480), updated_at: ago(2),
    canvas_data: {
      nodes: [
        { id: 'trigger-1', type: 'custom', position: { x: 250, y: 50 }, data: { type: 'trigger', label: 'Refund Request Received', description: 'Triggered when a customer submits a refund request' } },
        { id: 'ai-1', type: 'custom', position: { x: 250, y: 200 }, data: { type: 'ai_action', label: 'Read & Classify Ticket', description: 'AI reads the ticket and extracts key details', prompt: 'Read this customer refund request and extract: customer name, order ID, refund amount, reason.', model: 'claude-sonnet-4-20250514', systemPrompt: 'You are a customer service AI agent.', maxTokens: 1024 } },
        { id: 'ai-2', type: 'custom', position: { x: 250, y: 380 }, data: { type: 'ai_decision', label: 'Validate Refund', description: 'AI decides if refund is valid based on policy', prompt: 'Decide if this refund should be approved based on our policy.', model: 'claude-3-haiku-20240307', maxTokens: 512 } },
        { id: 'action-1', type: 'custom', position: { x: 250, y: 560 }, data: { type: 'ai_action', label: 'Process Refund', description: 'Execute the refund', prompt: 'Generate a refund confirmation message.', model: 'claude-3-haiku-20240307', requiresApproval: true, approvalMessage: 'Review this refund before processing', maxTokens: 512 } },
        { id: 'output-1', type: 'custom', position: { x: 250, y: 730 }, data: { type: 'output', label: 'Notify Customer', description: 'Send confirmation', message: 'Refund processed' } },
      ],
      edges: [
        { id: 'e1', source: 'trigger-1', target: 'ai-1' }, { id: 'e2', source: 'ai-1', target: 'ai-2' },
        { id: 'e3', source: 'ai-2', target: 'action-1' }, { id: 'e4', source: 'action-1', target: 'output-1' },
      ],
    },
  },
  {
    id: 'wf-moderation', name: 'Content Moderation Pipeline', description: 'AI reviews user-generated content for policy violations. Flags borderline content for human review.',
    budget_limit_per_run: 0.25, monthly_budget: 50.0, is_active: true, is_template: false, template_category: '', trigger_type: 'manual', cron_expression: '',
    created_at: ago(360), updated_at: ago(5),
    canvas_data: {
      nodes: [
        { id: 'trigger-1', type: 'custom', position: { x: 250, y: 50 }, data: { type: 'trigger', label: 'New Content Submitted', description: 'Triggered when user submits content' } },
        { id: 'ai-1', type: 'custom', position: { x: 250, y: 200 }, data: { type: 'ai_action', label: 'Content Analysis', description: 'AI analyzes content for policy violations', model: 'claude-sonnet-4-20250514', maxTokens: 1024 } },
        { id: 'ai-2', type: 'custom', position: { x: 250, y: 380 }, data: { type: 'ai_decision', label: 'Decision Gate', description: 'Route based on severity', model: 'claude-3-haiku-20240307', requiresApproval: true, approvalMessage: 'Content flagged for human review', maxTokens: 512 } },
        { id: 'output-1', type: 'custom', position: { x: 250, y: 550 }, data: { type: 'output', label: 'Apply Decision', message: 'Content moderation complete' } },
      ],
      edges: [
        { id: 'e1', source: 'trigger-1', target: 'ai-1' }, { id: 'e2', source: 'ai-1', target: 'ai-2' },
        { id: 'e3', source: 'ai-2', target: 'output-1' },
      ],
    },
  },
  {
    id: 'wf-leads', name: 'Lead Qualification Agent', description: 'AI scores incoming leads, enriches data, and routes qualified leads to sales with human approval.',
    budget_limit_per_run: 0.75, monthly_budget: 100.0, is_active: false, is_template: false, template_category: '', trigger_type: 'manual', cron_expression: '',
    created_at: ago(240), updated_at: ago(12),
    canvas_data: {
      nodes: [
        { id: 'trigger-1', type: 'custom', position: { x: 250, y: 50 }, data: { type: 'trigger', label: 'New Lead Submitted', description: 'New lead enters the system' } },
        { id: 'ai-1', type: 'custom', position: { x: 250, y: 200 }, data: { type: 'ai_action', label: 'Enrich Lead Data', model: 'claude-sonnet-4-20250514', maxTokens: 1024 } },
        { id: 'ai-2', type: 'custom', position: { x: 250, y: 380 }, data: { type: 'ai_decision', label: 'Score & Qualify', model: 'claude-3-haiku-20240307', maxTokens: 512 } },
        { id: 'action-1', type: 'custom', position: { x: 250, y: 560 }, data: { type: 'ai_action', label: 'Draft Outreach', model: 'claude-sonnet-4-20250514', requiresApproval: true, maxTokens: 1024 } },
        { id: 'output-1', type: 'custom', position: { x: 250, y: 730 }, data: { type: 'output', label: 'Route to CRM', message: 'Lead qualified' } },
      ],
      edges: [
        { id: 'e1', source: 'trigger-1', target: 'ai-1' }, { id: 'e2', source: 'ai-1', target: 'ai-2' },
        { id: 'e3', source: 'ai-2', target: 'action-1' }, { id: 'e4', source: 'action-1', target: 'output-1' },
      ],
    },
  },
];

export const DEMO_RUNS: RunOut[] = [
  { id: 'run-1', workflow_id: 'wf-refund', workflow_name: 'Customer Refund Agent', status: 'completed', current_node_id: 'output-1', input_data: { ticket_id: 'TK-4821' }, output_data: { result: 'Refund $127.00 approved' }, node_results: {}, total_cost: 0.034, total_input_tokens: 820, total_output_tokens: 340, started_at: ago(1), completed_at: ago(0.9) },
  { id: 'run-2', workflow_id: 'wf-refund', workflow_name: 'Customer Refund Agent', status: 'completed', current_node_id: 'output-1', input_data: { ticket_id: 'TK-3019' }, output_data: { result: 'Refund $45.00 approved' }, node_results: {}, total_cost: 0.028, total_input_tokens: 650, total_output_tokens: 280, started_at: ago(3), completed_at: ago(2.9) },
  { id: 'run-3', workflow_id: 'wf-refund', workflow_name: 'Customer Refund Agent', status: 'paused_hitl', current_node_id: 'action-1', input_data: { ticket_id: 'TK-5512' }, output_data: {}, node_results: {}, total_cost: 0.019, total_input_tokens: 480, total_output_tokens: 190, started_at: ago(0.5), completed_at: null },
  { id: 'run-4', workflow_id: 'wf-moderation', workflow_name: 'Content Moderation', status: 'completed', current_node_id: 'output-1', input_data: { content_id: 'C-881' }, output_data: { result: 'Auto-approved' }, node_results: {}, total_cost: 0.021, total_input_tokens: 520, total_output_tokens: 210, started_at: ago(2), completed_at: ago(1.9) },
  { id: 'run-5', workflow_id: 'wf-moderation', workflow_name: 'Content Moderation', status: 'completed', current_node_id: 'output-1', input_data: { content_id: 'C-902' }, output_data: { result: 'Rejected' }, node_results: {}, total_cost: 0.018, total_input_tokens: 410, total_output_tokens: 180, started_at: ago(6), completed_at: ago(5.9) },
  { id: 'run-6', workflow_id: 'wf-refund', workflow_name: 'Customer Refund Agent', status: 'paused_budget', current_node_id: 'ai-2', input_data: { ticket_id: 'TK-7721' }, output_data: {}, node_results: {}, total_cost: 0.48, total_input_tokens: 2100, total_output_tokens: 900, started_at: ago(0.25), completed_at: null },
  { id: 'run-7', workflow_id: 'wf-leads', workflow_name: 'Lead Qualification', status: 'completed', current_node_id: 'output-1', input_data: { lead: 'Acme Corp' }, output_data: { result: 'Score: 87/100' }, node_results: {}, total_cost: 0.045, total_input_tokens: 1100, total_output_tokens: 450, started_at: ago(8), completed_at: ago(7.9) },
];

export const DEMO_APPROVALS: ApprovalOut[] = [
  { id: 'appr-1', run_id: 'run-3', node_id: 'action-1', reason: 'hitl_gate', context_data: { node_label: 'Process Refund', workflow_name: 'Customer Refund Agent', ai_output_preview: 'Refund of $289.00 approved for Acme Corp (Order #ORD-8834). Reason: Product defect confirmed within 30-day warranty period. Processing via original payment method.', accumulated_context: { ticket_id: 'TK-5512', customer: 'Acme Corp', amount: '$289.00', reason: 'Product defect within warranty', order_id: 'ORD-8834' } }, status: 'pending', decided_by: null, decided_at: null, created_at: ago(0.5) },
  { id: 'appr-2', run_id: 'run-6', node_id: 'ai-2', reason: 'budget_exceeded', context_data: { current_cost: 0.48, estimated_additional: 0.15, projected_total: 0.63, budget_limit: 0.50, node_label: 'Validate Refund', workflow_name: 'Customer Refund Agent' }, status: 'pending', decided_by: null, decided_at: null, created_at: ago(2.5) },
  { id: 'appr-4', run_id: 'run-7', node_id: 'action-1', reason: 'hitl_gate', context_data: { node_label: 'Draft Outreach', workflow_name: 'Lead Qualification Agent', approval_message: 'AI drafted a cold outreach email for review before sending', ai_output_preview: 'Subject: Quick question about your data pipeline\n\nHi Sarah, I noticed your team at TechCorp recently expanded...', accumulated_context: { lead_name: 'Sarah Chen', company: 'TechCorp', lead_score: '87/100' }, projected_total: 12.50 }, status: 'pending', decided_by: null, decided_at: null, created_at: ago(5.2) },
  { id: 'appr-3', run_id: 'run-1', node_id: 'action-1', reason: 'hitl_gate', context_data: { node_label: 'Process Refund', workflow_name: 'Customer Refund Agent', decision_notes: 'Verified with warehouse team, product was indeed defective. Approved per policy.' }, status: 'approved', decided_by: 'you@company.com', decided_at: ago(0.95), created_at: ago(1) },
  { id: 'appr-5', run_id: 'run-4', node_id: 'ai-2', reason: 'budget_exceeded', context_data: { current_cost: 1.20, estimated_additional: 0.80, projected_total: 2.00, budget_limit: 0.75, node_label: 'Content Analysis', workflow_name: 'Content Moderation Bot', decision_notes: 'Budget too high for this content type. Rejected to save costs.' }, status: 'rejected', decided_by: 'admin@company.com', decided_at: ago(3.5), created_at: ago(4) },
];

export const DEMO_DASHBOARD: DashboardStats = {
  total_workflows: 3, active_workflows: 2, total_runs: 7, runs_today: 3, pending_approvals: 2,
  total_spend_this_month: 47.23, budget_remaining: 52.77, budget_utilization_pct: 47.2,
  recent_runs: DEMO_RUNS.slice(0, 6),
  pending_approval_items: DEMO_APPROVALS.filter(a => a.status === 'pending'),
};

// Generate dynamic daily spend data relative to today
const dailySpend = Array.from({ length: 7 }, (_, i) => {
  const d = new Date(Date.now() - (6 - i) * 86400000);
  return { date: d.toISOString().slice(0, 10), spend: +(3 + Math.random() * 7).toFixed(2) };
});

export const DEMO_SPEND: SpendSummary = {
  total_month_spend: 47.23, budget_limit: 100.0, budget_remaining: 52.77, utilization_pct: 47.2, alert_triggered: false,
  per_workflow: [
    { workflow_id: 'wf-refund', workflow_name: 'Customer Refund Agent', spend: 28.41, run_count: 142 },
    { workflow_id: 'wf-moderation', workflow_name: 'Content Moderation Pipeline', spend: 12.87, run_count: 89 },
    { workflow_id: 'wf-leads', workflow_name: 'Lead Qualification Agent', spend: 5.95, run_count: 34 },
  ],
  per_model: [
    { provider: 'anthropic', model: 'claude-sonnet-4-20250514', spend: 34.12, input_tokens: 285000, output_tokens: 142000 },
    { provider: 'anthropic', model: 'claude-3-haiku-20240307', spend: 13.11, input_tokens: 520000, output_tokens: 310000 },
  ],
  daily_spend: dailySpend,
};

export const DEMO_BUDGET: BudgetConfigOut = {
  id: 'bc-1', global_monthly_budget: 100.0, alert_threshold_pct: 80, current_month_spend: 47.23,
};

const categoryMap: Record<string, string> = {
  'wf-refund': 'customer-support',
  'wf-moderation': 'content-moderation',
  'wf-leads': 'sales',
};

const EXTRA_TEMPLATES: TemplateOut[] = [
  { id: 'tmpl-lead-router', name: 'Inbound Lead Router', description: 'AI scores and routes incoming leads to the right sales rep based on territory and deal size.', template_category: 'sales', canvas_data: { nodes: [], edges: [] }, created_at: ago(200) },
  { id: 'tmpl-crm-enrich', name: 'CRM Data Enrichment', description: 'Periodically scan CRM contacts, research and update missing company data using AI.', template_category: 'sales', canvas_data: { nodes: [], edges: [] }, created_at: ago(190) },
  { id: 'tmpl-follow-up', name: 'Deal Follow-Up Drafter', description: 'After a sales call, AI drafts a personalized follow-up email. Human reviews before sending.', template_category: 'sales', canvas_data: { nodes: [], edges: [] }, created_at: ago(180) },
  { id: 'tmpl-blog', name: 'Blog Post Generator', description: 'Generate full blog posts with SEO-optimized titles, outlines, and structured content.', template_category: 'marketing', canvas_data: { nodes: [], edges: [] }, created_at: ago(170) },
  { id: 'tmpl-social', name: 'Social Media Post Creator', description: 'Turn blog posts into platform-specific social media content for Twitter, LinkedIn, and Instagram.', template_category: 'marketing', canvas_data: { nodes: [], edges: [] }, created_at: ago(160) },
  { id: 'tmpl-email-campaign', name: 'Email Campaign Writer', description: 'AI writes multi-email nurture sequences with subject lines, body copy, and CTAs.', template_category: 'marketing', canvas_data: { nodes: [], edges: [] }, created_at: ago(150) },
  { id: 'tmpl-ticket-triage', name: 'Support Ticket Triage', description: 'Classify incoming tickets by urgency, category, and sentiment. Route to the right team.', template_category: 'customer-support', canvas_data: { nodes: [], edges: [] }, created_at: ago(140) },
  { id: 'tmpl-auto-reply', name: 'Auto-Reply to Common Questions', description: 'AI checks if a ticket matches FAQ and drafts a reply, or escalates to human.', template_category: 'customer-support', canvas_data: { nodes: [], edges: [] }, created_at: ago(130) },
  { id: 'tmpl-csat', name: 'CSAT Survey Analyzer', description: 'Analyze CSAT/NPS responses, identify sentiment trends, generate weekly summary reports.', template_category: 'customer-support', canvas_data: { nodes: [], edges: [] }, created_at: ago(120) },
  { id: 'tmpl-pr-review', name: 'PR Review Assistant', description: 'AI reviews GitHub pull requests, posts summary comments with code suggestions.', template_category: 'engineering', canvas_data: { nodes: [], edges: [] }, created_at: ago(110) },
  { id: 'tmpl-incident', name: 'Incident Response Bot', description: 'Analyze PagerDuty alerts, suggest fixes, and post to the incident Slack channel.', template_category: 'engineering', canvas_data: { nodes: [], edges: [] }, created_at: ago(100) },
  { id: 'tmpl-resume', name: 'Resume Screener', description: 'Screen resumes against job requirements, score candidates, flag top applicants.', template_category: 'hr', canvas_data: { nodes: [], edges: [] }, created_at: ago(90) },
  { id: 'tmpl-onboarding', name: 'Employee Onboarding Checklist', description: 'Generate personalized 30-day onboarding tasks and send welcome emails for new hires.', template_category: 'hr', canvas_data: { nodes: [], edges: [] }, created_at: ago(80) },
  { id: 'tmpl-invoice', name: 'Invoice Processor', description: 'Extract invoice data with AI, validate amounts, route for approval based on thresholds.', template_category: 'finance', canvas_data: { nodes: [], edges: [] }, created_at: ago(70) },
  { id: 'tmpl-expense', name: 'Expense Report Auditor', description: 'AI reviews expense reports for policy violations, duplicates, and missing receipts.', template_category: 'finance', canvas_data: { nodes: [], edges: [] }, created_at: ago(60) },
  { id: 'tmpl-kpi', name: 'Weekly KPI Report Generator', description: 'Analyze trends and anomalies in KPI data, generate PDF executive summaries.', template_category: 'analytics', canvas_data: { nodes: [], edges: [] }, created_at: ago(50) },
  { id: 'tmpl-data-clean', name: 'Data Cleaner Pipeline', description: 'Standardize formats, fix typos, deduplicate, and output clean structured data from messy CSVs.', template_category: 'analytics', canvas_data: { nodes: [], edges: [] }, created_at: ago(40) },
  { id: 'tmpl-contract', name: 'Contract Reviewer', description: 'AI reviews contracts for risky clauses, missing terms, and compliance issues.', template_category: 'legal', canvas_data: { nodes: [], edges: [] }, created_at: ago(30) },
  { id: 'tmpl-competitive', name: 'Competitive Intelligence Monitor', description: 'Weekly research on competitors with analysis of moves, threats, and opportunities.', template_category: 'product', canvas_data: { nodes: [], edges: [] }, created_at: ago(20) },
  { id: 'tmpl-feedback', name: 'User Feedback Synthesizer', description: 'Aggregate feedback from multiple channels, identify themes, produce product insights.', template_category: 'product', canvas_data: { nodes: [], edges: [] }, created_at: ago(15) },
  { id: 'tmpl-product-desc', name: 'Product Description Writer', description: 'Generate SEO-optimized product descriptions, bullet points, and meta tags.', template_category: 'ecommerce', canvas_data: { nodes: [], edges: [] }, created_at: ago(12) },
  { id: 'tmpl-order', name: 'Order Fulfillment Tracker', description: 'Monitor orders, check inventory, calculate shipping, send confirmation emails.', template_category: 'ecommerce', canvas_data: { nodes: [], edges: [] }, created_at: ago(10) },
  { id: 'tmpl-course', name: 'Course Outline Generator', description: 'Create structured course outlines with modules, lessons, objectives, and assessments.', template_category: 'education', canvas_data: { nodes: [], edges: [] }, created_at: ago(8) },
  { id: 'tmpl-meeting', name: 'Meeting Notes Summarizer', description: 'Extract action items, decisions, and key points from meeting transcripts.', template_category: 'general', canvas_data: { nodes: [], edges: [] }, created_at: ago(5) },
  { id: 'tmpl-translate', name: 'Document Translator', description: 'Translate documents while preserving formatting, tone, and technical terminology.', template_category: 'general', canvas_data: { nodes: [], edges: [] }, created_at: ago(3) },
  { id: 'tmpl-news', name: 'Daily News Briefing', description: 'Curate top industry news every morning, summarize key stories, deliver via Slack or email.', template_category: 'general', canvas_data: { nodes: [], edges: [] }, created_at: ago(1) },
];

export const DEMO_TEMPLATES: TemplateOut[] = [
  ...DEMO_WORKFLOWS.map(w => ({
    id: `tmpl-${w.id}`, name: w.name, description: w.description,
    canvas_data: w.canvas_data, template_category: categoryMap[w.id] || 'general',
    created_at: w.created_at,
  })),
  ...EXTRA_TEMPLATES,
];

// ── Chatbots ──
export const DEMO_CHATBOTS = [
  {
    id: 'cb-support', name: 'Support Bot', instructions: 'You are a friendly customer support agent for a SaaS company. Answer questions about billing, features, and troubleshooting. Be concise and helpful. If you don\'t know the answer, say so and offer to escalate.',
    model: 'claude-sonnet-4-20250514', is_active: true, welcome_message: 'Hi! How can I help you today?',
    knowledge_text: 'Our product has three plans: Free ($0), Cloud ($5/mo), and Self-Hosted ($10/mo). Refunds are available within 30 days. Support hours: Mon-Fri 9am-5pm EST.',
    primary_color: '#8b5cf6', conversation_count: 47, max_tokens: 1024, temperature: 0.7,
    created_at: ago(336), updated_at: ago(4),
  },
  {
    id: 'cb-sales', name: 'Sales Assistant', instructions: 'You are a knowledgeable sales assistant. Help visitors understand the product, answer pricing questions, and guide them to the right plan. Be persuasive but honest.',
    model: 'gpt-4o', is_active: true, welcome_message: 'Welcome! Looking to automate your AI workflows?',
    knowledge_text: '', primary_color: '#3b82f6', conversation_count: 23, max_tokens: 1024, temperature: 0.8,
    created_at: ago(200), updated_at: ago(12),
  },
  {
    id: 'cb-internal', name: 'HR Policy Bot', instructions: 'You are an internal HR assistant. Answer employee questions about PTO, benefits, expenses, and company policies. Always cite the relevant policy section.',
    model: 'claude-sonnet-4-20250514', is_active: false, welcome_message: 'Hi! I can help with HR and policy questions.',
    knowledge_text: 'PTO: 20 days/year. Sick leave: 10 days. Remote work: up to 3 days/week. Expense limit: $500 without manager approval.',
    primary_color: '#10b981', conversation_count: 8, max_tokens: 512, temperature: 0.5,
    created_at: ago(100), updated_at: ago(48),
  },
];

// ── Agents ──
export const DEMO_AGENTS = [
  {
    id: 'agent-inbox', name: 'Inbox Monitor', goal: 'Monitor support inbox and auto-triage tickets by urgency and category',
    instructions: 'Check the support inbox every 15 minutes. Classify each new ticket as bug, feature request, billing, or general. Assign priority (P0-P3) based on keywords and sentiment. Post a summary to #support-triage on Slack.',
    model: 'claude-sonnet-4-20250514', status: 'idle' as const, enabled_tools: ['email_read', 'slack_post', 'db_query'],
    require_approval: true, max_actions: 20, cost_limit: 1.00,
    last_run_at: ago(0.5), created_at: ago(400), trigger_type: 'schedule', cron_expression: '*/15 * * * *',
  },
  {
    id: 'agent-research', name: 'Competitor Researcher', goal: 'Weekly competitive analysis of top 5 competitors',
    instructions: 'Every Monday, research competitor websites, blogs, and social media for product updates, pricing changes, and new features. Compile a structured report and save to the knowledge base.',
    model: 'claude-sonnet-4-20250514', status: 'idle' as const, enabled_tools: ['web_search', 'file_write', 'slack_post'],
    require_approval: false, max_actions: 50, cost_limit: 5.00,
    last_run_at: ago(48), created_at: ago(300), trigger_type: 'schedule', cron_expression: '0 9 * * 1',
  },
];

// ── Tables ──
export const DEMO_TABLES = [
  {
    id: 'tbl-leads', name: 'Customer Leads', description: 'Inbound leads from website and campaigns',
    fields: [
      { id: 'f1', name: 'name', type: 'text' },
      { id: 'f2', name: 'email', type: 'email' },
      { id: 'f3', name: 'company', type: 'text' },
      { id: 'f4', name: 'score', type: 'number' },
      { id: 'f5', name: 'status', type: 'text' },
    ],
    row_count: 142, created_at: ago(500), updated_at: ago(2),
  },
  {
    id: 'tbl-feedback', name: 'Product Feedback', description: 'User feedback from surveys and support',
    fields: [
      { id: 'f1', name: 'user', type: 'text' },
      { id: 'f2', name: 'rating', type: 'number' },
      { id: 'f3', name: 'comment', type: 'text' },
      { id: 'f4', name: 'category', type: 'text' },
    ],
    row_count: 89, created_at: ago(350), updated_at: ago(8),
  },
];

// ── Forms ──
export const DEMO_FORMS = [
  {
    id: 'frm-contact', name: 'Contact Us', description: 'Public contact form on the website',
    slug: 'contact', is_active: true, submission_count: 234,
    fields: [
      { id: 'f1', name: 'Name', type: 'text', required: true },
      { id: 'f2', name: 'Email', type: 'email', required: true },
      { id: 'f3', name: 'Message', type: 'textarea', required: true },
    ],
    created_at: ago(600), updated_at: ago(1),
  },
  {
    id: 'frm-bug', name: 'Bug Report', description: 'Internal bug reporting form',
    slug: 'bug-report', is_active: true, submission_count: 67,
    fields: [
      { id: 'f1', name: 'Title', type: 'text', required: true },
      { id: 'f2', name: 'Severity', type: 'select', required: true },
      { id: 'f3', name: 'Steps to Reproduce', type: 'textarea', required: true },
    ],
    created_at: ago(400), updated_at: ago(24),
  },
];

// ── CRM Contacts ──
export const DEMO_CONTACTS = [
  { id: 'ct-1', name: 'Sarah Chen', email: 'sarah@acme.com', phone: '+1-555-0101', company_name: 'Acme Corp', title: 'VP of Engineering', status: 'active', created_at: ago(200) },
  { id: 'ct-2', name: 'James Wilson', email: 'james@globex.io', phone: '+1-555-0102', company_name: 'Globex Industries', title: 'CTO', status: 'active', created_at: ago(180) },
  { id: 'ct-3', name: 'Maria Garcia', email: 'maria@techstart.co', phone: '+1-555-0103', company_name: 'TechStart', title: 'Head of Product', status: 'lead', created_at: ago(72) },
  { id: 'ct-4', name: 'Alex Kim', email: 'alex@dataflow.dev', phone: '', company_name: 'DataFlow', title: 'Senior Engineer', status: 'active', created_at: ago(48) },
  { id: 'ct-5', name: 'Priya Patel', email: 'priya@cloudnine.io', phone: '+1-555-0105', company_name: 'CloudNine', title: 'CEO', status: 'lead', created_at: ago(24) },
];

export const DEMO_COMPANIES = [
  { id: 'co-1', name: 'Acme Corp', domain: 'acme.com', industry: 'SaaS', size: '200-500', contact_count: 1, deal_value: 45000, created_at: ago(200) },
  { id: 'co-2', name: 'Globex Industries', domain: 'globex.io', industry: 'Manufacturing', size: '1000+', contact_count: 1, deal_value: 120000, created_at: ago(180) },
  { id: 'co-3', name: 'TechStart', domain: 'techstart.co', industry: 'Startup', size: '10-50', contact_count: 1, deal_value: 8000, created_at: ago(72) },
];

// ── Memories ──
export const DEMO_MEMORIES: MemoryOut[] = [
  { id: 'm1', type: 'user', content: 'Acme Corp prefers email over Slack for refund notifications. Contact: sarah@acme.com', tags: ['customer-pref', 'acme-corp'], workflow_id: 'wf-refund', workflow_name: 'Customer Refund Agent', created_at: ago(2), relevance: 0.95 },
  { id: 'm2', type: 'agent', content: 'Order #4821 was flagged for manual review due to amount exceeding $200. Approved by ops team.', tags: ['refund', 'high-value'], workflow_id: 'wf-refund', workflow_name: 'Customer Refund Agent', created_at: ago(5), relevance: 0.88 },
  { id: 'm3', type: 'system', content: 'Claude Haiku performs 23% faster than Sonnet for classification tasks in the moderation pipeline with no accuracy loss.', tags: ['performance', 'model-selection'], workflow_id: 'wf-moderation', workflow_name: 'Content Moderation', created_at: ago(24), relevance: 0.82 },
  { id: 'm4', type: 'user', content: "BetaCorp's lead scoring threshold should be 70+ (not 80+). They have a lower conversion bar for enterprise deals.", tags: ['lead-scoring', 'betacorp'], workflow_id: 'wf-leads', workflow_name: 'Lead Qualification', created_at: ago(48), relevance: 0.79 },
  { id: 'm5', type: 'agent', content: 'Support tickets from *.edu domains are 3x more likely to be feature requests vs bug reports. Route accordingly.', tags: ['pattern', 'routing'], workflow_id: 'wf-refund', workflow_name: 'Customer Support Triage', created_at: ago(72), relevance: 0.75 },
  { id: 'm6', type: 'system', content: 'Average cost per refund workflow run dropped from $0.08 to $0.03 after switching classification step to Haiku.', tags: ['cost', 'optimization'], workflow_id: 'wf-refund', workflow_name: 'Customer Refund Agent', created_at: ago(120), relevance: 0.71 },
];
