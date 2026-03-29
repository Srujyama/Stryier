import { auth as firebaseAuth } from '../lib/firebase';

const BASE = '/api';

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> || {}),
  };

  // Get Firebase token
  const fbUser = firebaseAuth.currentUser;
  if (fbUser) {
    const token = await fbUser.getIdToken();
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${BASE}${path}`, { ...options, headers });

  if (!res.ok) {
    const body = await res.json().catch(() => ({ detail: res.statusText }));
    throw new Error(body.detail || `Request failed: ${res.status}`);
  }

  return res.json();
}

// ── Auth (Firebase handles auth, these are just types) ──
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

export const notifications = {
  list: (unreadOnly = false) =>
    request<NotificationOut[]>(`/notifications${unreadOnly ? '?unread_only=true' : ''}`),
  unreadCount: () => request<{ count: number }>('/notifications/unread-count'),
  markRead: (id: string) => request<{ status: string }>(`/notifications/${id}/read`, { method: 'POST' }),
  markAllRead: () => request<{ status: string }>('/notifications/read-all', { method: 'POST' }),
};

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
}

export const memory = {
  list: (params?: { type?: string; search?: string; workflow_id?: string }) => {
    const qs = new URLSearchParams();
    if (params?.type && params.type !== 'all') qs.set('type', params.type);
    if (params?.search) qs.set('search', params.search);
    if (params?.workflow_id) qs.set('workflow_id', params.workflow_id);
    const query = qs.toString();
    return request<MemoryOut[]>(`/memory${query ? `?${query}` : ''}`);
  },
  create: (data: MemoryCreate) =>
    request<MemoryOut>('/memory', { method: 'POST', body: JSON.stringify(data) }),
  delete: (id: string) =>
    request<{ message: string }>(`/memory/${id}`, { method: 'DELETE' }),
  stats: () => request<MemoryStats>('/memory/stats'),
};

// ── Settings / Provider Keys ──
export interface ProviderKeyOut {
  id: string;
  provider: string;
  key_prefix: string;
  is_valid: boolean;
  last_tested_at: string | null;
  created_at: string;
}

export const settings = {
  updateProfile: (data: { name?: string; email?: string }) =>
    request<UserOut>('/auth/me', { method: 'PUT', body: JSON.stringify(data) }),
  setProviderKey: (provider: string, api_key: string) =>
    request<ProviderKeyOut>('/auth/provider-keys', {
      method: 'POST',
      body: JSON.stringify({ provider, api_key }),
    }),
  testProviderKey: (provider: string) =>
    request<{ valid: boolean; error?: string }>(`/auth/provider-keys/${provider}/test`, { method: 'POST' }),
  getProviderKeys: () => request<ProviderKeyOut[]>('/auth/provider-keys'),
  exportData: () => request<Record<string, unknown>>('/auth/export'),
  deleteAccount: () =>
    request<{ message: string }>('/auth/me', { method: 'DELETE' }),
};

// ── Integrations Catalog ──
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
  actions: { key: string; label: string; description: string; type: 'action' | 'trigger' }[];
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

export const webhooks = {
  list: () => request<WebhookEndpointOut[]>('/webhooks'),
  create: (name: string, workflow_id?: string) =>
    request<WebhookEndpointOut>('/webhooks', {
      method: 'POST',
      body: JSON.stringify({ name, workflow_id }),
    }),
  delete: (id: string) =>
    request<{ status: string }>(`/webhooks/${id}`, { method: 'DELETE' }),
};

// ── Platform API Keys ──
export interface PlatformKeyOut {
  id: string;
  name: string;
  key_prefix: string;
  raw_key?: string;
  last_used_at: string | null;
  created_at: string;
}

export const platformKeys = {
  list: () => request<PlatformKeyOut[]>('/platform-keys'),
  create: (name: string = 'Default') =>
    request<PlatformKeyOut>('/platform-keys', {
      method: 'POST',
      body: JSON.stringify({ name }),
    }),
  revoke: (id: string) =>
    request<{ status: string }>(`/platform-keys/${id}`, { method: 'DELETE' }),
};

// ── Integrations Catalog ──
export const integrations = {
  catalog: (params?: { category?: string; search?: string; popular_only?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.category) qs.set('category', params.category);
    if (params?.search) qs.set('search', params.search);
    if (params?.popular_only) qs.set('popular_only', 'true');
    const q = qs.toString();
    return request<CatalogApp[]>(`/integrations/catalog${q ? `?${q}` : ''}`);
  },
  categories: () => request<CategoryCount[]>('/integrations/categories'),
  connections: () => request<AppConnection[]>('/integrations/connections'),
  connectApiKey: (app_id: string, api_key: string, metadata?: Record<string, unknown>) =>
    request<{ status: string; app_id: string }>('/integrations/connect/api-key', {
      method: 'POST',
      body: JSON.stringify({ app_id, api_key, metadata: metadata || {} }),
    }),
  getOAuthUrl: (app_id: string, redirect_uri: string) =>
    request<{ authorize_url: string }>(`/integrations/oauth/authorize-url/${app_id}?redirect_uri=${encodeURIComponent(redirect_uri)}`),
  oauthCallback: (app_id: string, code: string, redirect_uri: string) =>
    request<{ status: string; app_id: string }>('/integrations/connect/oauth/callback', {
      method: 'POST',
      body: JSON.stringify({ app_id, code, redirect_uri }),
    }),
  disconnect: (app_id: string) =>
    request<{ status: string; app_id: string }>(`/integrations/connections/${app_id}`, { method: 'DELETE' }),
};
