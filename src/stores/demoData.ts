/**
 * Demo data exports — all empty.
 * No fake data is seeded. Users see real empty states until they create their own content.
 */

import type { WorkflowOut, RunOut, ApprovalOut, DashboardStats, SpendSummary, BudgetConfigOut, TemplateOut, MemoryOut } from '../api/types';

export const DEMO_WORKFLOWS: WorkflowOut[] = [];
export const DEMO_RUNS: RunOut[] = [];
export const DEMO_APPROVALS: ApprovalOut[] = [];

export const DEMO_DASHBOARD: DashboardStats = {
  total_workflows: 0, active_workflows: 0, total_runs: 0, runs_today: 0, pending_approvals: 0,
  total_spend_this_month: 0, budget_remaining: 0, budget_utilization_pct: 0,
  recent_runs: [],
  pending_approval_items: [],
};

export const DEMO_SPEND: SpendSummary = {
  total_month_spend: 0, budget_limit: 0, budget_remaining: 0, utilization_pct: 0, alert_triggered: false,
  account_budget: {
    id: 'account',
    amount: 0,
    alert_threshold_pct: 80,
    enforcement_action: 'alert_only',
    reset_cadence: 'monthly',
  },
  per_workflow: [], per_run: [], per_model: [], daily_spend: [],
};

export const DEMO_BUDGET: BudgetConfigOut = {
  id: 'bc-1', global_monthly_budget: 0, alert_threshold_pct: 80, current_month_spend: 0,
};

export const DEMO_TEMPLATES: TemplateOut[] = [];
export const DEMO_MEMORIES: MemoryOut[] = [];
export const DEMO_CHATBOTS: Record<string, unknown>[] = [];
export const DEMO_AGENTS: Record<string, unknown>[] = [];
export const DEMO_TABLES: Record<string, unknown>[] = [];
export const DEMO_FORMS: Record<string, unknown>[] = [];
export const DEMO_CONTACTS: Record<string, unknown>[] = [];
export const DEMO_COMPANIES: Record<string, unknown>[] = [];
