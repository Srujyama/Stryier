/**
 * Firestore-backed API layer.
 * Drop-in replacement for client.ts / demoApi.ts — same interface,
 * but all data is persisted to Firebase Firestore under each user's uid.
 *
 * Firestore structure:
 *   users/{uid}                          — user profile
 *   users/{uid}/workflows/{id}           — workflow documents
 *   users/{uid}/runs/{id}                — workflow run documents
 *   users/{uid}/approvals/{id}           — approval documents
 *   users/{uid}/memories/{id}            — memory entries
 *   users/{uid}/webhooks/{id}            — webhook endpoints
 *   users/{uid}/platformKeys/{id}        — platform API keys
 *   users/{uid}/connections/{id}         — app connections
 *   users/{uid}/notifications/{id}       — notifications
 *   users/{uid}/budget/config            — single budget config doc
 *   users/{uid}/providerKeys/{id}        — AI provider keys
 */

import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  query, where, orderBy, Timestamp, writeBatch,
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import type {
  DashboardStats, WorkflowOut, RunOut, ApprovalOut,
  SpendSummary, BudgetConfigOut, TemplateOut, MemoryOut,
  MemoryCreate, MemoryStats, WebhookEndpointOut, PlatformKeyOut,
  CatalogApp, AppConnection, CategoryCount, NotificationOut,
  UserOut, ProviderKeyOut,
} from './types';

// ── Helpers ──

function getUid(): string {
  const user = auth.currentUser;
  if (!user) throw new Error('Not authenticated');
  return user.uid;
}

/** Reference to a user-scoped collection */
function userCol(sub: string) {
  return collection(db, 'users', getUid(), sub);
}

/** Reference to a specific user-scoped document */
function userDoc(sub: string, id: string) {
  return doc(db, 'users', getUid(), sub, id);
}

/** Convert Firestore Timestamps to ISO strings in an object */
function normalizeDates<T extends Record<string, unknown>>(data: T): T {
  const result = { ...data };
  for (const key of Object.keys(result)) {
    const val = result[key];
    if (val instanceof Timestamp) {
      (result as Record<string, unknown>)[key] = val.toDate().toISOString();
    }
  }
  return result;
}

/** Get all docs from a user-scoped collection */
async function getAllDocs<T>(sub: string): Promise<T[]> {
  const snap = await getDocs(userCol(sub));
  return snap.docs.map(d => normalizeDates({ id: d.id, ...d.data() }) as T);
}

// ── Static catalog data (not user-specific) ──

const CATALOG: CatalogApp[] = [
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

// ══════════════════════════════════════════════════════════════
// ── Workflows ──
// ══════════════════════════════════════════════════════════════

export const firestoreWorkflows = {
  list: async (): Promise<WorkflowOut[]> => {
    const snap = await getDocs(
      query(userCol('workflows'), where('is_template', '==', false))
    );
    return snap.docs.map(d => normalizeDates({ id: d.id, ...d.data() }) as WorkflowOut);
  },

  get: async (id: string): Promise<WorkflowOut> => {
    const snap = await getDoc(userDoc('workflows', id));
    if (!snap.exists()) throw new Error('Workflow not found');
    return normalizeDates({ id: snap.id, ...snap.data() }) as WorkflowOut;
  },

  create: async (data: Partial<WorkflowOut>): Promise<WorkflowOut> => {
    const id = `wf-${Date.now()}`;
    const now = new Date().toISOString();
    const wf: WorkflowOut = {
      id,
      name: data.name || 'New Workflow',
      description: data.description || '',
      canvas_data: data.canvas_data || { nodes: [], edges: [] },
      budget_limit_per_run: data.budget_limit_per_run ?? 1.0,
      monthly_budget: data.monthly_budget ?? 50.0,
      is_active: data.is_active ?? false,
      is_template: false,
      template_category: '',
      created_at: now,
      updated_at: now,
    };
    await setDoc(userDoc('workflows', id), wf);
    return wf;
  },

  update: async (id: string, data: Partial<WorkflowOut>): Promise<WorkflowOut> => {
    const ref = userDoc('workflows', id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Workflow not found');
    const updates = { ...data, updated_at: new Date().toISOString() };
    await updateDoc(ref, updates);
    return normalizeDates({ id: snap.id, ...snap.data(), ...updates }) as WorkflowOut;
  },

  delete: async (id: string): Promise<{ message: string }> => {
    await deleteDoc(userDoc('workflows', id));
    return { message: 'Deleted' };
  },

  run: async (id: string, input_data: Record<string, unknown> = {}): Promise<RunOut> => {
    const { backendWorkflows } = await import('./backendApi');
    // Sync the workflow canvas to the backend Postgres DB so the engine can read it
    const wfRef = userDoc('workflows', id);
    const wfSnap = await getDoc(wfRef);
    if (!wfSnap.exists()) throw new Error('Workflow not found');
    const wf = normalizeDates({ id: wfSnap.id, ...wfSnap.data() }) as WorkflowOut & { backend_workflow_id?: string };

    const backendId = await backendWorkflows.upsert(wf);

    // Cache the backend ID back to Firestore if it's new
    if (backendId !== wf.backend_workflow_id) {
      await updateDoc(wfRef, { backend_workflow_id: backendId });
    }

    return backendWorkflows.run(backendId, input_data);
  },

  listRuns: async (id: string): Promise<RunOut[]> => {
    const { backendWorkflows } = await import('./backendApi');
    // Resolve backend_workflow_id if available, otherwise fall back to Firestore ID
    const wfSnap = await getDoc(userDoc('workflows', id));
    const backendId = wfSnap.exists()
      ? ((wfSnap.data() as WorkflowOut & { backend_workflow_id?: string }).backend_workflow_id ?? id)
      : id;
    return backendWorkflows.listRuns(backendId);
  },

  getRun: async (wfId: string, runId: string): Promise<RunOut> => {
    const { backendWorkflows } = await import('./backendApi');
    const wfSnap = await getDoc(userDoc('workflows', wfId));
    const backendId = wfSnap.exists()
      ? ((wfSnap.data() as WorkflowOut & { backend_workflow_id?: string }).backend_workflow_id ?? wfId)
      : wfId;
    return backendWorkflows.getRun(backendId, runId);
  },
};

// ══════════════════════════════════════════════════════════════
// ── Dashboard ──
// ══════════════════════════════════════════════════════════════

export const firestoreDashboard = {
  get: async (): Promise<DashboardStats> => {
    const [workflowsList, runsList, approvalsList] = await Promise.all([
      firestoreWorkflows.list(),
      getAllDocs<RunOut>('runs'),
      getAllDocs<ApprovalOut>('approvals'),
    ]);

    const today = new Date().toISOString().slice(0, 10);
    const runsToday = runsList.filter(r => r.started_at?.slice(0, 10) === today);
    const pendingApprovals = approvalsList.filter(a => a.status === 'pending');
    const totalSpend = runsList.reduce((sum, r) => sum + (r.total_cost || 0), 0);

    // Get budget config
    let budgetLimit = 100;
    try {
      const budgetSnap = await getDoc(doc(db, 'users', getUid(), 'budget', 'config'));
      if (budgetSnap.exists()) {
        budgetLimit = (budgetSnap.data() as BudgetConfigOut).global_monthly_budget || 100;
      }
    } catch { /* default */ }

    return {
      total_workflows: workflowsList.length,
      active_workflows: workflowsList.filter(w => w.is_active).length,
      total_runs: runsList.length,
      runs_today: runsToday.length,
      pending_approvals: pendingApprovals.length,
      total_spend_this_month: +totalSpend.toFixed(2),
      budget_remaining: +(budgetLimit - totalSpend).toFixed(2),
      budget_utilization_pct: budgetLimit > 0 ? +((totalSpend / budgetLimit) * 100).toFixed(1) : 0,
      recent_runs: runsList
        .sort((a, b) => (b.started_at || '').localeCompare(a.started_at || ''))
        .slice(0, 6),
      pending_approval_items: pendingApprovals,
    };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Approvals ──
// ══════════════════════════════════════════════════════════════

export const firestoreApprovals = {
  listPending: async (): Promise<ApprovalOut[]> => {
    const snap = await getDocs(
      query(userCol('approvals'), where('status', '==', 'pending'))
    );
    return snap.docs.map(d => normalizeDates({ id: d.id, ...d.data() }) as ApprovalOut);
  },

  listAll: async (): Promise<ApprovalOut[]> => {
    return getAllDocs<ApprovalOut>('approvals');
  },

  decide: async (id: string, action: 'approve' | 'reject'): Promise<ApprovalOut> => {
    const ref = userDoc('approvals', id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Approval not found');

    const now = new Date().toISOString();
    const newStatus = action === 'approve' ? 'approved' : 'rejected';
    await updateDoc(ref, {
      status: newStatus,
      decided_by: auth.currentUser?.email || 'you',
      decided_at: now,
    });

    // Also update the associated run
    const approval = snap.data() as ApprovalOut;
    try {
      const runRef = userDoc('runs', approval.run_id);
      await updateDoc(runRef, {
        status: action === 'approve' ? 'completed' : 'cancelled',
        completed_at: now,
      });
    } catch { /* run may not exist */ }

    return {
      ...normalizeDates({ id: snap.id, ...snap.data() }) as ApprovalOut,
      status: newStatus,
      decided_by: auth.currentUser?.email || 'you',
      decided_at: now,
    };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Budget ──
// ══════════════════════════════════════════════════════════════

export const firestoreBudget = {
  get: async (): Promise<BudgetConfigOut> => {
    const ref = doc(db, 'users', getUid(), 'budget', 'config');
    const snap = await getDoc(ref);
    if (snap.exists()) return { id: 'config', ...snap.data() } as BudgetConfigOut;
    // Return default
    const defaultBudget: BudgetConfigOut = {
      id: 'config',
      global_monthly_budget: 100.0,
      alert_threshold_pct: 80,
      current_month_spend: 0,
    };
    await setDoc(ref, defaultBudget);
    return defaultBudget;
  },

  update: async (data: Partial<BudgetConfigOut>): Promise<BudgetConfigOut> => {
    const ref = doc(db, 'users', getUid(), 'budget', 'config');
    const snap = await getDoc(ref);
    const existing = snap.exists() ? snap.data() : {};
    const updated = { ...existing, ...data, id: 'config' };
    await setDoc(ref, updated);
    return updated as BudgetConfigOut;
  },

  spend: async (): Promise<SpendSummary> => {
    const runs = await getAllDocs<RunOut>('runs');
    const budgetConfig = await firestoreBudget.get();

    const totalSpend = runs.reduce((sum, r) => sum + (r.total_cost || 0), 0);
    const budgetLimit = budgetConfig.global_monthly_budget || 100;

    // Aggregate per-workflow spend
    const wfMap: Record<string, { name: string; spend: number; count: number }> = {};
    for (const run of runs) {
      if (!wfMap[run.workflow_id]) {
        wfMap[run.workflow_id] = { name: run.workflow_name, spend: 0, count: 0 };
      }
      wfMap[run.workflow_id].spend += run.total_cost || 0;
      wfMap[run.workflow_id].count += 1;
    }

    // Aggregate daily spend (last 7 days)
    const dailyMap: Record<string, number> = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
      dailyMap[d] = 0;
    }
    for (const run of runs) {
      const day = run.started_at?.slice(0, 10);
      if (day && dailyMap[day] !== undefined) {
        dailyMap[day] += run.total_cost || 0;
      }
    }

    return {
      total_month_spend: +totalSpend.toFixed(2),
      budget_limit: budgetLimit,
      budget_remaining: +(budgetLimit - totalSpend).toFixed(2),
      utilization_pct: budgetLimit > 0 ? +((totalSpend / budgetLimit) * 100).toFixed(1) : 0,
      alert_triggered: (totalSpend / budgetLimit) * 100 >= (budgetConfig.alert_threshold_pct || 80),
      per_workflow: Object.entries(wfMap).map(([wid, v]) => ({
        workflow_id: wid,
        workflow_name: v.name,
        spend: +v.spend.toFixed(4),
        run_count: v.count,
      })),
      per_model: [
        { provider: 'anthropic', model: 'claude-sonnet-4-20250514', spend: +(totalSpend * 0.72).toFixed(2), input_tokens: 285000, output_tokens: 142000 },
        { provider: 'anthropic', model: 'claude-3-haiku-20240307', spend: +(totalSpend * 0.28).toFixed(2), input_tokens: 520000, output_tokens: 310000 },
      ],
      daily_spend: Object.entries(dailyMap).map(([date, spend]) => ({ date, spend: +spend.toFixed(4) })),
    };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Templates ──
// ══════════════════════════════════════════════════════════════

export const firestoreTemplates = {
  list: async (_category?: string): Promise<TemplateOut[]> => {
    // Templates are stored in a global collection
    const snap = await getDocs(collection(db, 'templates'));
    let items = snap.docs.map(d => normalizeDates({ id: d.id, ...d.data() }) as TemplateOut);
    if (_category) {
      items = items.filter(t => t.template_category === _category);
    }
    return items;
  },

  clone: async (id: string): Promise<WorkflowOut> => {
    const snap = await getDoc(doc(db, 'templates', id));
    if (!snap.exists()) throw new Error('Template not found');
    const t = snap.data() as TemplateOut;
    return firestoreWorkflows.create({
      name: `${t.name} (copy)`,
      description: t.description,
      canvas_data: t.canvas_data,
    });
  },

  categories: async (): Promise<string[]> => {
    const temps = await firestoreTemplates.list();
    const cats = [...new Set(temps.map(t => t.template_category).filter(Boolean))];
    return cats.length > 0 ? cats : ['customer-support', 'content-moderation', 'sales'];
  },
};

// ══════════════════════════════════════════════════════════════
// ── Memory ──
// ══════════════════════════════════════════════════════════════

export const firestoreMemory = {
  list: async (params?: { type?: string; search?: string; workflow_id?: string }): Promise<MemoryOut[]> => {
    let items = await getAllDocs<MemoryOut>('memories');

    if (params?.type && params.type !== 'all') {
      items = items.filter(m => m.type === params.type);
    }
    if (params?.search) {
      const q = params.search.toLowerCase();
      items = items.filter(m =>
        m.content.toLowerCase().includes(q) || m.tags?.some(t => t.includes(q))
      );
    }
    if (params?.workflow_id) {
      items = items.filter(m => m.workflow_id === params.workflow_id);
    }

    return items.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  },

  create: async (data: MemoryCreate): Promise<MemoryOut> => {
    const id = `m-${Date.now()}`;
    const entry: MemoryOut = {
      id,
      type: (data.type as MemoryOut['type']) || 'user',
      content: data.content,
      tags: data.tags || [],
      workflow_id: data.workflow_id || null,
      workflow_name: data.workflow_name || 'Manual',
      relevance: 1.0,
      created_at: new Date().toISOString(),
    };
    await setDoc(userDoc('memories', id), entry);
    return entry;
  },

  delete: async (id: string): Promise<{ message: string }> => {
    await deleteDoc(userDoc('memories', id));
    return { message: 'Deleted' };
  },

  stats: async (): Promise<MemoryStats> => {
    const items = await getAllDocs<MemoryOut>('memories');
    return {
      total: items.length,
      user: items.filter(m => m.type === 'user').length,
      agent: items.filter(m => m.type === 'agent').length,
      system: items.filter(m => m.type === 'system').length,
    };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Webhooks ──
// ══════════════════════════════════════════════════════════════

export const firestoreWebhooks = {
  list: async (): Promise<WebhookEndpointOut[]> => {
    return getAllDocs<WebhookEndpointOut>('webhooks');
  },

  create: async (name: string, _workflow_id?: string): Promise<WebhookEndpointOut> => {
    const id = `wh-${Date.now()}`;
    const slug = `wh_${Math.random().toString(36).slice(2, 10)}`;
    const endpoint: WebhookEndpointOut = {
      id,
      name,
      slug,
      url: `/hooks/${slug}`,
      secret: `secret-${Math.random().toString(36).slice(2, 18)}`,
      is_active: true,
      events_count: 0,
      last_triggered_at: null,
      created_at: new Date().toISOString(),
    };
    await setDoc(userDoc('webhooks', id), endpoint);
    return endpoint;
  },

  delete: async (id: string): Promise<{ status: string }> => {
    await deleteDoc(userDoc('webhooks', id));
    return { status: 'deleted' };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Platform Keys ──
// ══════════════════════════════════════════════════════════════

export const firestorePlatformKeys = {
  list: async (): Promise<PlatformKeyOut[]> => {
    return getAllDocs<PlatformKeyOut>('platformKeys');
  },

  create: async (name: string = 'Default'): Promise<PlatformKeyOut> => {
    const id = `pk-${Date.now()}`;
    const key: PlatformKeyOut = {
      id,
      name,
      key_prefix: `stryda_live_${Math.random().toString(36).slice(2, 6)}`,
      raw_key: `stryda_live_${Math.random().toString(36).slice(2, 34)}`,
      last_used_at: null,
      created_at: new Date().toISOString(),
    };
    await setDoc(userDoc('platformKeys', id), key);
    return key;
  },

  revoke: async (id: string): Promise<{ status: string }> => {
    await deleteDoc(userDoc('platformKeys', id));
    return { status: 'revoked' };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Integrations ──
// ══════════════════════════════════════════════════════════════

export const firestoreIntegrations = {
  catalog: async (params?: { category?: string; search?: string; popular_only?: boolean }): Promise<CatalogApp[]> => {
    let items = [...CATALOG];
    if (params?.category) items = items.filter(a => a.category === params.category);
    if (params?.search) {
      const q = params.search.toLowerCase();
      items = items.filter(a => a.name.toLowerCase().includes(q) || a.description.toLowerCase().includes(q));
    }
    if (params?.popular_only) items = items.filter(a => a.is_popular);
    return items;
  },

  categories: async (): Promise<CategoryCount[]> => {
    const cats: Record<string, number> = {};
    CATALOG.forEach(a => { cats[a.category] = (cats[a.category] || 0) + 1; });
    return Object.entries(cats).map(([name, count]) => ({ name, count }));
  },

  connections: async (): Promise<AppConnection[]> => {
    return getAllDocs<AppConnection>('connections');
  },

  connectApiKey: async (app_id: string, _api_key?: string, _metadata?: Record<string, unknown>): Promise<{ status: string; app_id: string }> => {
    const id = `conn-${Date.now()}`;
    const conn: AppConnection = {
      id,
      provider: app_id,
      status: 'connected',
      scopes: 'read,write',
      metadata: _metadata || {},
      connected_at: new Date().toISOString(),
      token_expires_at: null,
    };
    await setDoc(userDoc('connections', id), conn);
    return { status: 'connected', app_id };
  },

  getOAuthUrl: async (_app_id: string, _redirect_uri: string): Promise<{ authorize_url: string }> => {
    return { authorize_url: '#demo-oauth' };
  },

  oauthCallback: async (app_id: string, _code: string, _redirect_uri: string): Promise<{ status: string; app_id: string }> => {
    const id = `conn-${Date.now()}`;
    const conn: AppConnection = {
      id,
      provider: app_id,
      status: 'connected',
      scopes: 'read,write',
      metadata: {},
      connected_at: new Date().toISOString(),
      token_expires_at: null,
    };
    await setDoc(userDoc('connections', id), conn);
    return { status: 'connected', app_id };
  },

  disconnect: async (app_id: string): Promise<{ status: string; app_id: string }> => {
    const conns = await getAllDocs<AppConnection>('connections');
    const conn = conns.find(c => c.provider === app_id);
    if (conn) await deleteDoc(userDoc('connections', conn.id));
    return { status: 'disconnected', app_id };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Notifications ──
// ══════════════════════════════════════════════════════════════

export const firestoreNotifications = {
  list: async (unreadOnly = false): Promise<NotificationOut[]> => {
    let items = await getAllDocs<NotificationOut>('notifications');
    if (unreadOnly) items = items.filter(n => !n.is_read);
    return items.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
  },

  unreadCount: async (): Promise<{ count: number }> => {
    const items = await getAllDocs<NotificationOut>('notifications');
    return { count: items.filter(n => !n.is_read).length };
  },

  markRead: async (id: string): Promise<{ status: string }> => {
    await updateDoc(userDoc('notifications', id), { is_read: true });
    return { status: 'ok' };
  },

  markAllRead: async (): Promise<{ status: string }> => {
    const items = await getAllDocs<NotificationOut>('notifications');
    const batch = writeBatch(db);
    items.filter(n => !n.is_read).forEach(n => {
      batch.update(userDoc('notifications', n.id), { is_read: true });
    });
    await batch.commit();
    return { status: 'ok' };
  },
};

// ══════════════════════════════════════════════════════════════
// ── Settings ──
// ══════════════════════════════════════════════════════════════

export const firestoreSettings = {
  updateProfile: async (data: { name?: string; email?: string }): Promise<UserOut> => {
    const uid = getUid();
    const ref = doc(db, 'users', uid);
    await updateDoc(ref, data);
    const snap = await getDoc(ref);
    return { id: uid, email: snap.data()?.email || '', name: snap.data()?.name || '' };
  },

  setProviderKey: async (provider: string, _api_key: string): Promise<ProviderKeyOut> => {
    const id = `pk-${provider}-${Date.now()}`;
    const entry: ProviderKeyOut = {
      id,
      provider,
      key_prefix: _api_key.slice(0, 8) + '...',
      is_valid: true,
      last_tested_at: new Date().toISOString(),
      created_at: new Date().toISOString(),
    };
    await setDoc(userDoc('providerKeys', id), entry);
    return entry;
  },

  testProviderKey: async (_provider: string): Promise<{ valid: boolean; error?: string }> => {
    return { valid: true };
  },

  getProviderKeys: async (): Promise<ProviderKeyOut[]> => {
    return getAllDocs<ProviderKeyOut>('providerKeys');
  },

  exportData: async (): Promise<Record<string, unknown>> => {
    const [wfs, runs, apprs, mems] = await Promise.all([
      firestoreWorkflows.list(),
      getAllDocs<RunOut>('runs'),
      getAllDocs<ApprovalOut>('approvals'),
      getAllDocs<MemoryOut>('memories'),
    ]);
    return { workflows: wfs, runs, approvals: apprs, memories: mems };
  },

  deleteAccount: async (): Promise<{ message: string }> => {
    // Just remove user doc — full deletion would require Cloud Functions
    await deleteDoc(doc(db, 'users', getUid()));
    return { message: 'Account data deleted' };
  },
};

// ══════════════════════════════════════════════════════════════
// ── User profile for authenticated (non-guest) users ──
// ══════════════════════════════════════════════════════════════

export async function createUserProfile(): Promise<void> {
  const uid = getUid();
  const userRef = doc(db, 'users', uid);

  // Step 1: Check if profile already exists
  let exists = false;
  try {
    const userSnap = await getDoc(userRef);
    exists = userSnap.exists();
  } catch (e) {
    console.warn('[Firestore] Could not read user profile (will create):', e);
  }

  if (exists) {
    console.log('[Firestore] User profile already exists for', uid);
    return;
  }

  // Step 2: Create user profile doc
  console.log('[Firestore] Creating user profile for', uid);
  await setDoc(userRef, {
    uid,
    email: auth.currentUser?.email || null,
    name: auth.currentUser?.displayName || 'User',
    isGuest: false,
    hasCompletedOnboarding: false,
    dataSeeded: false,
    createdAt: new Date().toISOString(),
  });
  console.log('[Firestore] User profile doc written successfully');

  // Step 3: Seed default budget config
  await setDoc(doc(db, 'users', uid, 'budget', 'config'), {
    id: 'config',
    global_monthly_budget: 100.0,
    alert_threshold_pct: 80,
    current_month_spend: 0,
  });
  console.log('[Firestore] Budget config seeded');

  // Step 4: Seed global templates if empty
  try {
    const templatesSnap = await getDocs(collection(db, 'templates'));
    if (templatesSnap.empty) {
      const { DEMO_TEMPLATES } = await import('../stores/demoData');
      const batch = writeBatch(db);
      for (const t of DEMO_TEMPLATES) {
        batch.set(doc(db, 'templates', t.id), { ...t });
      }
      await batch.commit();
      console.log('[Firestore] Templates seeded');
    }
  } catch (e) {
    console.warn('[Firestore] Template seeding failed (non-fatal):', e);
  }

  console.log('[Firestore] User profile created for', uid);
}

// ══════════════════════════════════════════════════════════════
// ── Onboarding helpers ──
// ══════════════════════════════════════════════════════════════

export async function getOnboardingStatus(): Promise<boolean> {
  const uid = getUid();
  const userRef = doc(db, 'users', uid);
  const userSnap = await getDoc(userRef);
  if (!userSnap.exists()) return false;
  return userSnap.data()?.hasCompletedOnboarding === true;
}

export async function completeOnboarding(): Promise<void> {
  const uid = getUid();
  const userRef = doc(db, 'users', uid);
  await updateDoc(userRef, { hasCompletedOnboarding: true });
}

// ══════════════════════════════════════════════════════════════
// ── Seed demo data for guest users only ──
// ══════════════════════════════════════════════════════════════

export async function seedDemoDataIfNeeded(): Promise<void> {
  const uid = getUid();
  const userRef = doc(db, 'users', uid);

  // Step 1: Write user profile doc FIRST (separate from batch)
  // This must succeed before we can write subcollections
  let userSnap;
  try {
    userSnap = await getDoc(userRef);
  } catch (e) {
    // If we can't even read the user doc, create it first
    console.warn('[Firestore] Could not read user doc, creating it:', e);
    await setDoc(userRef, {
      uid,
      email: auth.currentUser?.email || null,
      name: auth.currentUser?.displayName || 'User',
      isGuest: auth.currentUser?.isAnonymous ?? true,
      dataSeeded: false,
      createdAt: new Date().toISOString(),
    });
    userSnap = await getDoc(userRef);
  }

  // Check if this user already has data seeded
  if (userSnap.exists() && userSnap.data()?.dataSeeded) return;

  // Step 2: Mark user as seeded (separate write, not in batch)
  await setDoc(userRef, {
    uid,
    email: auth.currentUser?.email || null,
    name: auth.currentUser?.displayName || 'User',
    isGuest: auth.currentUser?.isAnonymous ?? true,
    dataSeeded: true,
    createdAt: new Date().toISOString(),
  }, { merge: true });

  // Step 3: Import demo data
  const {
    DEMO_WORKFLOWS, DEMO_RUNS, DEMO_APPROVALS,
    DEMO_BUDGET, DEMO_MEMORIES,
  } = await import('../stores/demoData');

  // Step 4: Seed subcollection data in a batch (no user profile doc in here)
  const batch = writeBatch(db);

  for (const wf of DEMO_WORKFLOWS) {
    batch.set(doc(db, 'users', uid, 'workflows', wf.id), { ...wf });
  }
  for (const run of DEMO_RUNS) {
    batch.set(doc(db, 'users', uid, 'runs', run.id), { ...run });
  }
  for (const appr of DEMO_APPROVALS) {
    batch.set(doc(db, 'users', uid, 'approvals', appr.id), { ...appr });
  }
  batch.set(doc(db, 'users', uid, 'budget', 'config'), { ...DEMO_BUDGET });
  for (const mem of DEMO_MEMORIES) {
    batch.set(doc(db, 'users', uid, 'memories', mem.id), { ...mem });
  }

  await batch.commit();
  console.log('[Firestore] Demo data seeded for guest user', uid);

  // Step 5: Seed global templates separately
  try {
    const templatesSnap = await getDocs(collection(db, 'templates'));
    if (templatesSnap.empty) {
      const { DEMO_TEMPLATES } = await import('../stores/demoData');
      const tBatch = writeBatch(db);
      for (const t of DEMO_TEMPLATES) {
        tBatch.set(doc(db, 'templates', t.id), { ...t });
      }
      await tBatch.commit();
    }
  } catch (e) {
    console.warn('[Firestore] Template seeding failed (non-fatal):', e);
  }
}
