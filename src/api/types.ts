/**
 * Shared type definitions for the API layer.
 * Used by firestoreApi.ts, client.ts (legacy), and all pages/components.
 */

// ── Auth ──
export interface UserOut {
  id: string;
  email: string;
  name: string;
}

// ── Workflows ──
export interface WorkflowOut {
  id: string;
  name: string;
  description: string;
  canvas_data: CanvasData;
  budget_limit_per_run: number;
  monthly_budget: number;
  is_active: boolean;
  is_template: boolean;
  template_category: string;
  trigger_type: string;
  cron_expression: string;
  status?: string;
  published_canvas_data?: CanvasData;
  created_at: string;
  updated_at: string;
}

export interface CanvasData {
  nodes: CanvasNode[];
  edges: CanvasEdge[];
}

export interface CanvasNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data: NodeData;
}

export interface NodeData {
  type: string;
  label: string;
  description?: string;
  // Trigger fields
  triggerType?: 'manual' | 'webhook' | 'api';
  // AI node fields
  prompt?: string;
  model?: string;
  systemPrompt?: string;
  maxTokens?: number;
  // HITL approval gate
  requiresApproval?: boolean;
  approvalMessage?: string;
  timeoutMinutes?: number;
  timeoutAction?: 'approve' | 'reject' | 'skip';
  // Condition fields
  conditionField?: string;
  conditionOp?: string;
  conditionValue?: string;
  // Webhook fields
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  // Delay fields
  seconds?: number;
  // Output fields
  message?: string;
  [key: string]: unknown;
}

export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
}

// ── Runs ──
export interface RunOut {
  id: string;
  workflow_id: string;
  workflow_name: string;
  status: string;
  current_node_id: string;
  input_data: Record<string, unknown>;
  output_data: Record<string, unknown>;
  node_results: Record<string, unknown>;
  total_cost: number;
  total_input_tokens: number;
  total_output_tokens: number;
  started_at: string;
  completed_at: string | null;
}

// ── Notifications ──
export interface NotificationOut {
  id: string;
  type: string;
  title: string;
  body: string;
  link: string;
  is_read: boolean;
  metadata: Record<string, unknown>;
  created_at: string;
}

// ── Approvals ──
type ContextValue = string | number | boolean | null | undefined | Record<string, string | number | boolean | null | undefined>;
export interface ApprovalOut {
  id: string;
  run_id: string;
  node_id: string;
  reason: string;
  context_data: Record<string, ContextValue>;
  status: string;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
  notes?: string;
  reject_reason?: string;
}

// ── Budget ──
// Legacy shape served by GET /api/budget — kept so the old single-budget
// call sites (dashboard, firestoreApi) still compile. The fields are
// synthesized from the account-scope Budget row now.
export interface BudgetConfigOut {
  id: string;
  global_monthly_budget: number;
  alert_threshold_pct: number;
  current_month_spend: number;
}

// Three scopes: per-run (per-task), per-workflow, account. Evaluated
// most-specific-first; the strictest enforcement_action wins when
// multiple scopes trigger.
export type BudgetScope = 'account' | 'workflow' | 'run';
export type EnforcementAction =
  | 'alert_only'
  | 'pause_new_runs'
  | 'require_approval'
  | 'hard_stop';
export type ResetCadence = 'monthly';

export interface Budget {
  id: string;
  scope: BudgetScope;
  scope_id: string | null;          // null for account, workflow.id for 'workflow'/'run'
  amount: number;                   // cap, USD
  alert_threshold_pct: number;      // 1–100
  enforcement_action: EnforcementAction;
  reset_cadence: ResetCadence;
  updated_at?: string;
}

export interface PerWorkflowSpend {
  workflow_id: string;
  workflow_name: string;
  spend: number;
  run_count: number;
  // When a workflow has no Budget row of its own, these are computed
  // against the account fallback and `budget_inherited` is true.
  budget_amount: number;
  budget_inherited: boolean;
  utilization_pct: number;
  alert_threshold_pct: number;
  alert_triggered: boolean;
  enforcement_action: EnforcementAction;
}

export interface PerRunDefaults {
  workflow_id: string;
  workflow_name: string;
  amount: number;                   // 0 = inherited (no run-scope Budget row)
  alert_threshold_pct: number;
  enforcement_action: EnforcementAction;
  inherited: boolean;
  avg_run_cost: number;
  max_run_cost: number;
  run_count: number;
}

export interface BudgetReservationsSummary {
  held_usd: number;
  settled_usd: number;
  period_start: string;
}

export interface SpendSummary {
  total_month_spend: number;
  budget_limit: number;
  budget_remaining: number;
  utilization_pct: number;
  alert_triggered: boolean;
  account_budget: {
    id: string;
    amount: number;
    alert_threshold_pct: number;
    enforcement_action: EnforcementAction;
    reset_cadence: ResetCadence;
  };
  reservations?: BudgetReservationsSummary;
  per_workflow: PerWorkflowSpend[];
  per_run: PerRunDefaults[];
  per_model: { provider: string; model: string; spend: number; input_tokens: number; output_tokens: number }[];
  daily_spend: { date: string; spend: number }[];
}

// ── Advanced Analytics ──
export interface AnalyticsData {
  forecast: {
    projected_month_end: number;
    daily_avg: number;
    days_remaining: number;
    projected_over_budget: boolean;
    confidence: number;
  };
  trends: {
    week_over_week_change: number;
    month_over_month_change: number;
    direction: 'up' | 'down' | 'flat';
    daily_trend: { date: string; spend: number; runs: number }[];
  };
  model_comparison: {
    model: string;
    total_spend: number;
    total_runs: number;
    avg_cost_per_run: number;
    avg_tokens_per_run: number;
    avg_latency_ms: number;
    cost_efficiency: number;
  }[];
  workflow_roi: {
    workflow_id: string;
    workflow_name: string;
    total_spend: number;
    total_runs: number;
    avg_cost_per_run: number;
    success_rate: number;
    cost_trend: 'up' | 'down' | 'flat';
  }[];
  top_cost_drivers: {
    name: string;
    type: 'workflow' | 'model';
    spend: number;
    pct_of_total: number;
  }[];
}

// ── Dashboard ──
export interface DashboardStats {
  total_workflows: number;
  active_workflows: number;
  total_runs: number;
  runs_today: number;
  pending_approvals: number;
  total_spend_this_month: number;
  budget_remaining: number;
  budget_utilization_pct: number;
  recent_runs: RunOut[];
  pending_approval_items: ApprovalOut[];
}

// ── Templates ──
export interface TemplateOut {
  id: string;
  name: string;
  description: string;
  canvas_data: CanvasData;
  template_category: string;
  created_at: string;
}

// ── Memory ──
export interface MemoryOut {
  id: string;
  type: 'user' | 'agent' | 'system';
  content: string;
  tags: string[];
  workflow_id: string | null;
  workflow_name: string;
  relevance: number;
  created_at: string;
}

export interface MemoryCreate {
  content: string;
  type?: string;
  tags?: string[];
  workflow_id?: string | null;
  workflow_name?: string;
}

export interface MemoryStats {
  total: number;
  user: number;
  agent: number;
  system: number;
  limit?: number;
  semantic_search?: boolean;
}

export interface MemoryInsights {
  total_memories: number;
  total_by_type: { user: number; agent: number; system: number };
  storage_used_bytes: number;
  most_common_tags: { tag: string; count: number }[];
  memories_by_workflow: { workflow_name: string; count: number }[];
  recent_activity: {
    created_last_7d: number;
    searched_last_7d: number;
    deleted_last_7d: number;
  };
  avg_relevance_score: number;
  memory_age_distribution: {
    last_24h: number;
    last_7d: number;
    last_30d: number;
    older: number;
  };
}

export interface MemoryImportResult {
  imported: number;
  skipped: number;
  total_after_import: number;
}

export interface MemorySimilarResult {
  source_id: string;
  similar: { id: string; content: string; score: number; type: string }[];
}

// ── Settings / Provider Keys ──
export interface ProviderKeyOut {
  id: string;
  provider: string;
  key_prefix: string;
  is_valid: boolean;
  last_tested_at: string | null;
  created_at: string;
}

// ── Integrations ──
export interface ActionField {
  key: string;
  label: string;
  type: 'string' | 'number' | 'boolean' | 'email' | 'url' | 'text' | 'select';
  required: boolean;
  default: string;
  description: string;
  options: string[];
}

export interface AppAction {
  key: string;
  label: string;
  description: string;
  type: 'action' | 'trigger';
  endpoint: string;
  method: string;
  fields: ActionField[];
}

export interface CatalogApp {
  id: string;
  name: string;
  description: string;
  category: string;
  icon_url: string;
  color: string;
  auth_type: 'oauth2' | 'api_key' | 'webhook' | 'none';
  is_available: boolean;
  is_popular: boolean;
  api_key_url?: string;
  oauth_configured?: boolean;
  actions: AppAction[];
  action_count: number;
  trigger_count: number;
}

export interface AppConnection {
  id: string;
  provider: string;
  status: string;
  scopes: string;
  metadata: Record<string, unknown>;
  connected_at: string;
  token_expires_at: string | null;
  is_expired?: boolean;
  expires_soon?: boolean;
}

export interface CategoryCount {
  name: string;
  count: number;
}

// ── Webhooks ──
export interface WebhookEndpointOut {
  id: string;
  name: string;
  slug: string;
  url: string;
  secret: string;
  is_active: boolean;
  events_count: number;
  last_triggered_at: string | null;
  created_at: string;
}

// ── Platform API Keys ──
export interface PlatformKeyOut {
  id: string;
  name: string;
  key_prefix: string;
  raw_key?: string;
  last_used_at: string | null;
  created_at: string;
}

// ── Governance ──

export interface GovernancePolicy {
  id: string;
  name: string;
  description: string;
  type: 'approval' | 'cost_limit' | 'pii_handling' | 'content_filter' | 'rate_limit' | 'timeout';
  config: Record<string, unknown>;
  status: 'active' | 'draft' | 'disabled';
  severity: 'critical' | 'high' | 'medium' | 'low';
  attached_to: { type: 'workflow' | 'agent' | 'chatbot'; id: string; name: string }[];
  violation_count: number;
  last_triggered_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface GovernanceScore {
  overall: number;
  policy_compliance: number;
  approval_responsiveness: number;
  cost_governance: number;
  guardrail_coverage: number;
  active_policies: number;
  violations_this_week: number;
  pending_approvals: number;
  total_ai_systems: number;
  high_risk_systems: number;
}

export interface RiskAssessment {
  id: string;
  system_type: 'workflow' | 'agent' | 'chatbot';
  system_id: string;
  system_name: string;
  risk_score: number;
  risk_level: 'critical' | 'high' | 'medium' | 'low';
  factors: {
    data_sensitivity: number;
    autonomy_level: number;
    cost_exposure: number;
    customer_facing: boolean;
    has_guardrails: boolean;
    has_approval_gates: boolean;
    has_budget_cap: boolean;
  };
  recommendations: string[];
  assessed_at: string;
}

export interface ComplianceFramework {
  id: string;
  name: string;
  short_name: string;
  description: string;
  total_requirements: number;
  completed_requirements: number;
  partial_requirements: number;
  status: 'compliant' | 'partial' | 'non_compliant' | 'not_started';
  last_updated: string;
}

export interface ComplianceRequirement {
  id: string;
  framework_id: string;
  section: string;
  requirement: string;
  status: 'met' | 'partial' | 'not_met' | 'not_applicable';
  evidence_notes: string;
  updated_at: string;
}

// ── Governance Agent Registry ──

export type AgentStatus = 'active' | 'paused' | 'suspended';
export type SourcePlatform = 'zapier' | 'n8n' | 'make' | 'gumloop' | 'elevenlabs' | 'webhook';
export type ReputationTier = 'new' | 'established' | 'trusted' | 'verified' | 'certified';

export interface GovernanceAgent {
  id: string;
  name: string;
  description: string;
  status: AgentStatus;
  source_platform: SourcePlatform;
  compliance_score: number;
  reputation_tier: ReputationTier;
  identity_hash: string;
  scope_name: string;
  scope_summary: string;
  budget: {
    per_run_cap: number;
    daily_cap: number;
    monthly_cap: number;
    current_daily_spend: number;
    current_monthly_spend: number;
  };
  escalation_contacts: { name: string; email: string; role: string }[];
  total_runs: number;
  total_cost: number;
  first_seen_at: string;
  created_at: string;
  updated_at: string;
  lifetime_actions: number;
  lifetime_compliance_rate: number;
  compliance_history: { date: string; score: number; reason: string }[];
  daily_activity: { date: string; count: number }[];
}

// ── Governance Ledger ──

export type LedgerResult = 'authorized' | 'denied' | 'escalated' | 'rate_limited' | 'budget_exceeded';

export interface LedgerEntry {
  id: string;
  user_id: string;
  agent_id: string;
  agent_name: string;
  run_id: string;
  sequence_number: number;
  action_type: string;
  action_category: string;
  action_detail: Record<string, unknown>;
  authorization_result: LedgerResult;
  authorization_reason: string;
  result: LedgerResult;
  reason: string;
  scope_id: string;
  scope_name: string;
  policy_id: string;
  rule_triggered: string;
  check_duration_ms: number;
  cost: number;
  cost_usd: number;
  tokens_used: number;
  model_used: string;
  duration_ms: number;
  input_hash: string;
  output_hash: string;
  source_platform: string;
  ai_inference?: {
    model: string;
    tokens_in: number;
    tokens_out: number;
    cost: number;
    duration_ms: number;
  };
  human_review?: {
    reviewer_name: string;
    decision: 'approved' | 'rejected';
    timestamp: string;
    time_to_decision_ms: number;
    note: string;
  };
  integrity_hash: string;
  created_at: string;
}

// ── Governance Escalation ──

export type EscalationStatus = 'pending' | 'approved' | 'rejected' | 'expired';

export interface GovernanceEscalation {
  id: string;
  agent_id: string;
  agent_name: string;
  action_type: string;
  action_summary: string;
  action_detail: Record<string, unknown>;
  scope_rule: string;
  cost_estimate: number;
  status: EscalationStatus;
  resolved_by: string | null;
  resolved_at: string | null;
  resolution_time_ms: number | null;
  created_at: string;
}
