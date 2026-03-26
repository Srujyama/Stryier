const BASE = '/api';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = localStorage.getItem('agentflow_token');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE}${path}`, { ...options, headers });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(body.detail || `Request failed: ${res.status}`);
  }

  return res.json();
}

// ── Auth ──
export interface UserOut {
  id: string;
  email: string;
  name: string;
}

export interface AuthResponse {
  token: string;
  user: UserOut;
}

export const auth = {
  register: (email: string, password: string, name: string) =>
    request<AuthResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ email, password, name }),
    }),
  login: (email: string, password: string) =>
    request<AuthResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  guest: () =>
    request<AuthResponse>('/auth/guest', { method: 'POST' }),
  me: () => request<UserOut>('/auth/me'),
};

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
  prompt?: string;
  model?: string;
  systemPrompt?: string;
  maxTokens?: number;
  requiresApproval?: boolean;
  approvalMessage?: string;
  conditionField?: string;
  conditionOp?: string;
  conditionValue?: string;
  message?: string;
  url?: string;
  seconds?: number;
  [key: string]: unknown;
}

export interface CanvasEdge {
  id: string;
  source: string;
  target: string;
}

export const workflows = {
  list: () => request<WorkflowOut[]>('/workflows'),
  get: (id: string) => request<WorkflowOut>(`/workflows/${id}`),
  create: (data: Partial<WorkflowOut>) =>
    request<WorkflowOut>('/workflows', { method: 'POST', body: JSON.stringify(data) }),
  update: (id: string, data: Partial<WorkflowOut>) =>
    request<WorkflowOut>(`/workflows/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ message: string }>(`/workflows/${id}`, { method: 'DELETE' }),
  run: (id: string, input_data: Record<string, unknown> = {}) =>
    request<RunOut>(`/workflows/${id}/run`, { method: 'POST', body: JSON.stringify({ input_data }) }),
  listRuns: (id: string) => request<RunOut[]>(`/workflows/${id}/runs`),
  getRun: (wfId: string, runId: string) => request<RunOut>(`/workflows/${wfId}/runs/${runId}`),
};

// ── Runs ──
export interface RunOut {
  id: string;
  workflow_id: string;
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

// ── Approvals ──
export interface ApprovalOut {
  id: string;
  run_id: string;
  node_id: string;
  reason: string;
  context_data: Record<string, unknown>;
  status: string;
  decided_by: string | null;
  decided_at: string | null;
  created_at: string;
}

export const approvals = {
  listPending: () => request<ApprovalOut[]>('/approvals'),
  listAll: () => request<ApprovalOut[]>('/approvals/all'),
  decide: (id: string, action: 'approve' | 'reject') =>
    request<ApprovalOut>(`/approvals/${id}`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),
};

// ── Budget ──
export interface BudgetConfigOut {
  id: string;
  global_monthly_budget: number;
  alert_threshold_pct: number;
  current_month_spend: number;
}

export interface SpendSummary {
  total_month_spend: number;
  budget_limit: number;
  budget_remaining: number;
  utilization_pct: number;
  alert_triggered: boolean;
  per_workflow: { workflow_id: string; workflow_name: string; spend: number; run_count: number }[];
  per_model: { provider: string; model: string; spend: number; input_tokens: number; output_tokens: number }[];
  daily_spend: { date: string; spend: number }[];
}

export const budget = {
  get: () => request<BudgetConfigOut>('/budget'),
  update: (data: Partial<BudgetConfigOut>) =>
    request<BudgetConfigOut>('/budget', { method: 'PUT', body: JSON.stringify(data) }),
  spend: () => request<SpendSummary>('/budget/spend'),
};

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

export const dashboard = {
  get: () => request<DashboardStats>('/dashboard'),
};

// ── Templates ──
export interface TemplateOut {
  id: string;
  name: string;
  description: string;
  canvas_data: CanvasData;
  template_category: string;
  created_at: string;
}

export const templates = {
  list: (category?: string) =>
    request<TemplateOut[]>(`/templates${category ? `?category=${category}` : ''}`),
  clone: (id: string) =>
    request<WorkflowOut>(`/templates/${id}/clone`, { method: 'POST' }),
  categories: () => request<string[]>('/templates/categories'),
};
