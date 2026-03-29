/**
 * Drop-in replacement for api/client calls when in demo mode.
 * Returns mock data instantly — no backend needed.
 */

import {
  DEMO_DASHBOARD, DEMO_WORKFLOWS, DEMO_RUNS, DEMO_APPROVALS,
  DEMO_SPEND, DEMO_BUDGET, DEMO_TEMPLATES, DEMO_MEMORIES,
} from '../stores/demoData';
import type {
  DashboardStats, WorkflowOut, RunOut, ApprovalOut,
  SpendSummary, BudgetConfigOut, TemplateOut, MemoryOut,
  MemoryCreate, MemoryStats, WebhookEndpointOut, PlatformKeyOut,
  CatalogApp, AppConnection, CategoryCount,
} from './client';

const delay = (ms = 300) => new Promise(r => setTimeout(r, ms));

export const demoDashboard = {
  get: async (): Promise<DashboardStats> => { await delay(200); return { ...DEMO_DASHBOARD }; },
};

export const demoWorkflows = {
  list: async (): Promise<WorkflowOut[]> => { await delay(200); return [...DEMO_WORKFLOWS]; },
  get: async (id: string): Promise<WorkflowOut> => {
    await delay(100);
    const w = DEMO_WORKFLOWS.find(w => w.id === id);
    if (!w) throw new Error('Not found');
    return { ...w };
  },
  create: async (data: Partial<WorkflowOut>): Promise<WorkflowOut> => {
    await delay(200);
    const wf: WorkflowOut = {
      id: `wf-${Date.now()}`, name: data.name || 'New Workflow', description: data.description || '',
      canvas_data: data.canvas_data || { nodes: [], edges: [] },
      budget_limit_per_run: 1.0, monthly_budget: 50.0,
      is_active: false, is_template: false, template_category: '',
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    DEMO_WORKFLOWS.push(wf);
    return wf;
  },
  update: async (id: string, data: Partial<WorkflowOut>): Promise<WorkflowOut> => {
    await delay(200);
    const idx = DEMO_WORKFLOWS.findIndex(w => w.id === id);
    if (idx === -1) throw new Error('Not found');
    Object.assign(DEMO_WORKFLOWS[idx], data, { updated_at: new Date().toISOString() });
    return { ...DEMO_WORKFLOWS[idx] };
  },
  delete: async (id: string) => {
    await delay(100);
    const idx = DEMO_WORKFLOWS.findIndex(w => w.id === id);
    if (idx !== -1) DEMO_WORKFLOWS.splice(idx, 1);
    return { message: 'Deleted' };
  },
  run: async (id: string): Promise<RunOut> => {
    await delay(300);
    const run: RunOut = {
      id: `run-${Date.now()}`, workflow_id: id, workflow_name: DEMO_WORKFLOWS.find(w => w.id === id)?.name || 'Workflow', status: 'completed',
      current_node_id: '', input_data: { demo: true }, output_data: { result: 'Demo run completed' },
      node_results: {}, total_cost: 0.032, total_input_tokens: 800, total_output_tokens: 320,
      started_at: new Date().toISOString(), completed_at: new Date().toISOString(),
    };
    DEMO_RUNS.unshift(run);
    return run;
  },
  listRuns: async (id: string): Promise<RunOut[]> => {
    await delay(150);
    return DEMO_RUNS.filter(r => r.workflow_id === id);
  },
  getRun: async (wfId: string, runId: string): Promise<RunOut> => {
    await delay(100);
    const run = DEMO_RUNS.find(r => r.id === runId && r.workflow_id === wfId);
    if (!run) throw new Error('Run not found');
    return { ...run };
  },
};

export const demoApprovals = {
  listPending: async (): Promise<ApprovalOut[]> => {
    await delay(150);
    return DEMO_APPROVALS.filter(a => a.status === 'pending');
  },
  listAll: async (): Promise<ApprovalOut[]> => {
    await delay(150);
    return [...DEMO_APPROVALS];
  },
  decide: async (id: string, action: 'approve' | 'reject'): Promise<ApprovalOut> => {
    await delay(300);
    const a = DEMO_APPROVALS.find(a => a.id === id);
    if (!a) throw new Error('Not found');
    a.status = action === 'approve' ? 'approved' : 'rejected';
    a.decided_by = 'you';
    a.decided_at = new Date().toISOString();
    // Also update the run
    const run = DEMO_RUNS.find(r => r.id === a.run_id);
    if (run) {
      run.status = action === 'approve' ? 'completed' : 'cancelled';
      run.completed_at = new Date().toISOString();
    }
    return { ...a };
  },
};

export const demoBudget = {
  get: async (): Promise<BudgetConfigOut> => { await delay(100); return { ...DEMO_BUDGET }; },
  update: async (data: Partial<BudgetConfigOut>): Promise<BudgetConfigOut> => {
    await delay(200);
    Object.assign(DEMO_BUDGET, data);
    return { ...DEMO_BUDGET };
  },
  spend: async (): Promise<SpendSummary> => { await delay(200); return { ...DEMO_SPEND }; },
};

export const demoTemplates = {
  list: async (): Promise<TemplateOut[]> => { await delay(200); return [...DEMO_TEMPLATES]; },
  clone: async (id: string): Promise<WorkflowOut> => {
    await delay(300);
    const t = DEMO_TEMPLATES.find(t => t.id === id);
    if (!t) throw new Error('Not found');
    const wf: WorkflowOut = {
      id: `wf-${Date.now()}`, name: `${t.name} (copy)`, description: t.description,
      canvas_data: t.canvas_data, budget_limit_per_run: 1.0, monthly_budget: 50.0,
      is_active: false, is_template: false, template_category: '',
      created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
    };
    DEMO_WORKFLOWS.push(wf);
    return wf;
  },
  categories: async (): Promise<string[]> => { await delay(50); return ['customer-support', 'content-moderation', 'sales']; },
};

export const demoMemory = {
  list: async (params?: { type?: string; search?: string }): Promise<MemoryOut[]> => {
    await delay(200);
    let items = [...DEMO_MEMORIES];
    if (params?.type && params.type !== 'all') {
      items = items.filter(m => m.type === params.type);
    }
    if (params?.search) {
      const q = params.search.toLowerCase();
      items = items.filter(m =>
        m.content.toLowerCase().includes(q) || m.tags.some(t => t.includes(q)),
      );
    }
    return items;
  },
  create: async (data: MemoryCreate): Promise<MemoryOut> => {
    await delay(200);
    const entry: MemoryOut = {
      id: `m-${Date.now()}`, type: (data.type as MemoryOut['type']) || 'user',
      content: data.content, tags: data.tags || [],
      workflow_id: data.workflow_id || null, workflow_name: data.workflow_name || 'Manual',
      relevance: 1.0, created_at: new Date().toISOString(),
    };
    DEMO_MEMORIES.unshift(entry);
    return entry;
  },
  delete: async (id: string): Promise<{ message: string }> => {
    await delay(100);
    const idx = DEMO_MEMORIES.findIndex(m => m.id === id);
    if (idx !== -1) DEMO_MEMORIES.splice(idx, 1);
    return { message: 'Deleted' };
  },
  stats: async (): Promise<MemoryStats> => {
    await delay(100);
    return {
      total: DEMO_MEMORIES.length,
      user: DEMO_MEMORIES.filter(m => m.type === 'user').length,
      agent: DEMO_MEMORIES.filter(m => m.type === 'agent').length,
      system: DEMO_MEMORIES.filter(m => m.type === 'system').length,
    };
  },
};

// ── Demo Webhooks ──
const DEMO_WEBHOOKS: WebhookEndpointOut[] = [
  {
    id: 'wh-1', name: 'Customer Support Webhook', slug: 'wh_demo_support_abc123',
    url: '/hooks/wh_demo_support_abc123', secret: 'demo-secret-key',
    is_active: true, events_count: 24, last_triggered_at: new Date(Date.now() - 3600000).toISOString(),
    created_at: new Date(Date.now() - 86400000 * 7).toISOString(),
  },
];

export const demoWebhooks = {
  list: async (): Promise<WebhookEndpointOut[]> => { await delay(150); return [...DEMO_WEBHOOKS]; },
  create: async (name: string, workflow_id?: string): Promise<WebhookEndpointOut> => {
    await delay(300);
    const slug = `wh_demo_${Math.random().toString(36).slice(2, 10)}`;
    const endpoint: WebhookEndpointOut = {
      id: `wh-${Date.now()}`, name, slug, url: `/hooks/${slug}`,
      secret: `demo-secret-${Math.random().toString(36).slice(2, 18)}`,
      is_active: true, events_count: 0, last_triggered_at: null,
      created_at: new Date().toISOString(),
    };
    DEMO_WEBHOOKS.push(endpoint);
    // Link to workflow if provided
    if (workflow_id) {
      const wf = DEMO_WORKFLOWS.find(w => w.id === workflow_id);
      if (wf) (wf as unknown as Record<string, unknown>).trigger_type = 'webhook';
    }
    return endpoint;
  },
  delete: async (id: string) => {
    await delay(100);
    const idx = DEMO_WEBHOOKS.findIndex(w => w.id === id);
    if (idx !== -1) DEMO_WEBHOOKS.splice(idx, 1);
    return { status: 'deleted' };
  },
};

// ── Demo Platform Keys ──
const DEMO_PLATFORM_KEYS: PlatformKeyOut[] = [];

export const demoPlatformKeys = {
  list: async (): Promise<PlatformKeyOut[]> => { await delay(150); return [...DEMO_PLATFORM_KEYS]; },
  create: async (name: string = 'Default'): Promise<PlatformKeyOut> => {
    await delay(300);
    const key: PlatformKeyOut = {
      id: `pk-${Date.now()}`, name,
      key_prefix: `stryda_live_demo_${Math.random().toString(36).slice(2, 6)}`,
      raw_key: `stryda_live_demo_${Math.random().toString(36).slice(2, 34)}`,
      last_used_at: null, created_at: new Date().toISOString(),
    };
    DEMO_PLATFORM_KEYS.push(key);
    return key;
  },
  revoke: async (id: string) => {
    await delay(100);
    const idx = DEMO_PLATFORM_KEYS.findIndex(k => k.id === id);
    if (idx !== -1) DEMO_PLATFORM_KEYS.splice(idx, 1);
    return { status: 'revoked' };
  },
};

// ── Demo Integrations ──
const DEMO_CATALOG: CatalogApp[] = [
  { id: 'slack', name: 'Slack', description: 'Send messages and notifications to Slack channels', category: 'Communication', icon_url: 'https://cdn.simpleicons.org/slack', color: '#4A154B', auth_type: 'oauth2', is_available: true, is_popular: true, actions: [{ key: 'send_message', label: 'Send Message', description: 'Send a message to a channel', type: 'action' }], action_count: 3, trigger_count: 2 },
  { id: 'gmail', name: 'Gmail', description: 'Send and manage emails via Gmail', category: 'Communication', icon_url: 'https://cdn.simpleicons.org/gmail', color: '#EA4335', auth_type: 'oauth2', is_available: true, is_popular: true, actions: [{ key: 'send_email', label: 'Send Email', description: 'Send an email', type: 'action' }], action_count: 4, trigger_count: 3 },
  { id: 'sheets', name: 'Google Sheets', description: 'Read and write Google Sheets data', category: 'Productivity', icon_url: 'https://cdn.simpleicons.org/googlesheets', color: '#34A853', auth_type: 'oauth2', is_available: true, is_popular: true, actions: [{ key: 'add_row', label: 'Add Row', description: 'Add a row to a sheet', type: 'action' }], action_count: 5, trigger_count: 2 },
  { id: 'openai', name: 'OpenAI', description: 'Use GPT models for text generation', category: 'AI', icon_url: 'https://cdn.simpleicons.org/openai', color: '#412991', auth_type: 'api_key', is_available: true, is_popular: true, api_key_url: 'https://platform.openai.com/api-keys', actions: [{ key: 'chat_completion', label: 'Chat Completion', description: 'Generate text', type: 'action' }], action_count: 3, trigger_count: 0 },
  { id: 'stripe', name: 'Stripe', description: 'Process payments and manage subscriptions', category: 'Payments', icon_url: 'https://cdn.simpleicons.org/stripe', color: '#635BFF', auth_type: 'api_key', is_available: true, is_popular: true, api_key_url: 'https://dashboard.stripe.com/apikeys', actions: [{ key: 'create_charge', label: 'Create Charge', description: 'Create a payment charge', type: 'action' }], action_count: 6, trigger_count: 4 },
  { id: 'notion', name: 'Notion', description: 'Create and manage Notion pages and databases', category: 'Productivity', icon_url: 'https://cdn.simpleicons.org/notion', color: '#000000', auth_type: 'api_key', is_available: true, is_popular: false, api_key_url: 'https://www.notion.so/my-integrations', actions: [{ key: 'create_page', label: 'Create Page', description: 'Create a new page', type: 'action' }], action_count: 4, trigger_count: 1 },
  { id: 'github', name: 'GitHub', description: 'Manage repos, issues, and pull requests', category: 'Developer Tools', icon_url: 'https://cdn.simpleicons.org/github', color: '#181717', auth_type: 'oauth2', is_available: true, is_popular: true, actions: [{ key: 'create_issue', label: 'Create Issue', description: 'Create a GitHub issue', type: 'action' }], action_count: 5, trigger_count: 3 },
  { id: 'airtable', name: 'Airtable', description: 'Manage Airtable bases and records', category: 'Productivity', icon_url: 'https://cdn.simpleicons.org/airtable', color: '#18BFFF', auth_type: 'api_key', is_available: true, is_popular: false, api_key_url: 'https://airtable.com/create/tokens', actions: [{ key: 'create_record', label: 'Create Record', description: 'Create a new record', type: 'action' }], action_count: 4, trigger_count: 1 },
  { id: 'hubspot', name: 'HubSpot', description: 'CRM, marketing, and sales automation', category: 'CRM', icon_url: 'https://cdn.simpleicons.org/hubspot', color: '#FF7A59', auth_type: 'oauth2', is_available: false, is_popular: true, actions: [{ key: 'create_contact', label: 'Create Contact', description: 'Create a CRM contact', type: 'action' }], action_count: 5, trigger_count: 3 },
  { id: 'twilio', name: 'Twilio', description: 'Send SMS and voice messages', category: 'Communication', icon_url: 'https://cdn.simpleicons.org/twilio', color: '#F22F46', auth_type: 'api_key', is_available: true, is_popular: false, api_key_url: 'https://www.twilio.com/console', actions: [{ key: 'send_sms', label: 'Send SMS', description: 'Send an SMS message', type: 'action' }], action_count: 3, trigger_count: 2 },
  { id: 'jira', name: 'Jira', description: 'Project management and issue tracking', category: 'Developer Tools', icon_url: 'https://cdn.simpleicons.org/jira', color: '#0052CC', auth_type: 'oauth2', is_available: false, is_popular: false, actions: [{ key: 'create_issue', label: 'Create Issue', description: 'Create a Jira issue', type: 'action' }], action_count: 4, trigger_count: 2 },
  { id: 'discord', name: 'Discord', description: 'Send messages to Discord channels', category: 'Communication', icon_url: 'https://cdn.simpleicons.org/discord', color: '#5865F2', auth_type: 'webhook', is_available: true, is_popular: false, actions: [{ key: 'send_message', label: 'Send Message', description: 'Post a message', type: 'action' }], action_count: 2, trigger_count: 1 },
];

const DEMO_CONNECTIONS: AppConnection[] = [];

export const demoIntegrations = {
  catalog: async (params?: { category?: string; search?: string; popular_only?: boolean }): Promise<CatalogApp[]> => {
    await delay(200);
    let items = [...DEMO_CATALOG];
    if (params?.category) items = items.filter(a => a.category === params.category);
    if (params?.search) {
      const q = params.search.toLowerCase();
      items = items.filter(a => a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q));
    }
    if (params?.popular_only) items = items.filter(a => a.is_popular);
    return items;
  },
  categories: async (): Promise<CategoryCount[]> => {
    await delay(100);
    const cats: Record<string, number> = {};
    DEMO_CATALOG.forEach(a => { cats[a.category] = (cats[a.category] || 0) + 1; });
    return Object.entries(cats).map(([name, count]) => ({ name, count }));
  },
  connections: async (): Promise<AppConnection[]> => { await delay(100); return [...DEMO_CONNECTIONS]; },
  connectApiKey: async (app_id: string, _api_key?: string, _metadata?: Record<string, unknown>): Promise<{ status: string; app_id: string }> => {
    await delay(300);
    const conn: AppConnection = {
      id: `conn-${Date.now()}`, provider: app_id, status: 'connected',
      scopes: 'read,write', metadata: {}, connected_at: new Date().toISOString(),
      token_expires_at: null,
    };
    DEMO_CONNECTIONS.push(conn);
    return { status: 'connected', app_id };
  },
  getOAuthUrl: async (_app_id: string, _redirect_uri: string): Promise<{ authorize_url: string }> => {
    await delay(200);
    return { authorize_url: '#demo-oauth' };
  },
  oauthCallback: async (app_id: string, _code: string, _redirect_uri: string): Promise<{ status: string; app_id: string }> => {
    await delay(300);
    const conn: AppConnection = {
      id: `conn-${Date.now()}`, provider: app_id, status: 'connected',
      scopes: 'read,write', metadata: {}, connected_at: new Date().toISOString(),
      token_expires_at: null,
    };
    DEMO_CONNECTIONS.push(conn);
    return { status: 'connected', app_id };
  },
  disconnect: async (app_id: string): Promise<{ status: string; app_id: string }> => {
    await delay(200);
    const idx = DEMO_CONNECTIONS.findIndex(c => c.provider === app_id);
    if (idx !== -1) DEMO_CONNECTIONS.splice(idx, 1);
    return { status: 'disconnected', app_id };
  },
};
