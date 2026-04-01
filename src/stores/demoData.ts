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
  { id: 'appr-1', run_id: 'run-3', node_id: 'action-1', reason: 'hitl_gate', context_data: { node_label: 'Process Refund', workflow_name: 'Customer Refund Agent', accumulated_context: { ticket_id: 'TK-5512', customer: 'Acme Corp', amount: '$289.00', reason: 'Product defect within warranty' } }, status: 'pending', decided_by: null, decided_at: null, created_at: ago(0.5) },
  { id: 'appr-2', run_id: 'run-6', node_id: 'ai-2', reason: 'budget_exceeded', context_data: { current_cost: 0.48, estimated_additional: 0.15, projected_total: 0.63, budget_limit: 0.50, node_label: 'Validate Refund', workflow_name: 'Customer Refund Agent' }, status: 'pending', decided_by: null, decided_at: null, created_at: ago(0.25) },
  { id: 'appr-3', run_id: 'run-1', node_id: 'action-1', reason: 'hitl_gate', context_data: { node_label: 'Process Refund', workflow_name: 'Customer Refund Agent' }, status: 'approved', decided_by: 'you@company.com', decided_at: ago(0.95), created_at: ago(1) },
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

export const DEMO_TEMPLATES: TemplateOut[] = DEMO_WORKFLOWS.map(w => ({
  id: `tmpl-${w.id}`, name: w.name, description: w.description,
  canvas_data: w.canvas_data, template_category: categoryMap[w.id] || 'general',
  created_at: w.created_at,
}));

export const DEMO_MEMORIES: MemoryOut[] = [
  { id: 'm1', type: 'user', content: 'Acme Corp prefers email over Slack for refund notifications. Contact: sarah@acme.com', tags: ['customer-pref', 'acme-corp'], workflow_id: 'wf-refund', workflow_name: 'Customer Refund Agent', created_at: ago(2), relevance: 0.95 },
  { id: 'm2', type: 'agent', content: 'Order #4821 was flagged for manual review due to amount exceeding $200. Approved by ops team.', tags: ['refund', 'high-value'], workflow_id: 'wf-refund', workflow_name: 'Customer Refund Agent', created_at: ago(5), relevance: 0.88 },
  { id: 'm3', type: 'system', content: 'Claude Haiku performs 23% faster than Sonnet for classification tasks in the moderation pipeline with no accuracy loss.', tags: ['performance', 'model-selection'], workflow_id: 'wf-moderation', workflow_name: 'Content Moderation', created_at: ago(24), relevance: 0.82 },
  { id: 'm4', type: 'user', content: "BetaCorp's lead scoring threshold should be 70+ (not 80+). They have a lower conversion bar for enterprise deals.", tags: ['lead-scoring', 'betacorp'], workflow_id: 'wf-leads', workflow_name: 'Lead Qualification', created_at: ago(48), relevance: 0.79 },
  { id: 'm5', type: 'agent', content: 'Support tickets from *.edu domains are 3x more likely to be feature requests vs bug reports. Route accordingly.', tags: ['pattern', 'routing'], workflow_id: 'wf-refund', workflow_name: 'Customer Support Triage', created_at: ago(72), relevance: 0.75 },
  { id: 'm6', type: 'system', content: 'Average cost per refund workflow run dropped from $0.08 to $0.03 after switching classification step to Haiku.', tags: ['cost', 'optimization'], workflow_id: 'wf-refund', workflow_name: 'Customer Refund Agent', created_at: ago(120), relevance: 0.71 },
];
