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
  { id: 'hubspot', name: 'HubSpot', description: 'CRM, marketing, and sales automation', category: 'CRM', icon_url: 'https://cdn.simpleicons.org/hubspot', color: '#FF7A59', auth_type: 'oauth2', is_available: true, is_popular: true, actions: [{ key: 'create_contact', label: 'Create Contact', description: 'Create a CRM contact', type: 'action' }], action_count: 5, trigger_count: 3 },
  { id: 'twilio', name: 'Twilio', description: 'Send SMS and voice messages', category: 'Communication', icon_url: 'https://cdn.simpleicons.org/twilio', color: '#F22F46', auth_type: 'api_key', is_available: true, is_popular: false, api_key_url: 'https://www.twilio.com/console', actions: [{ key: 'send_sms', label: 'Send SMS', description: 'Send an SMS message', type: 'action' }], action_count: 3, trigger_count: 2 },
  { id: 'jira', name: 'Jira', description: 'Project management and issue tracking', category: 'Developer Tools', icon_url: 'https://cdn.simpleicons.org/jira', color: '#0052CC', auth_type: 'oauth2', is_available: true, is_popular: false, actions: [{ key: 'create_issue', label: 'Create Issue', description: 'Create a Jira issue', type: 'action' }], action_count: 4, trigger_count: 2 },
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
      trigger_type: data.trigger_type || 'manual',
      cron_expression: data.cron_expression || '',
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
    // Deep-strip undefined values — Firestore rejects them even in nested objects
    const stripUndefined = (obj: unknown): unknown => {
      if (obj === undefined) return null;
      if (obj === null || typeof obj !== 'object') return obj;
      if (Array.isArray(obj)) return obj.map(stripUndefined);
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
        if (v !== undefined) out[k] = stripUndefined(v);
      }
      return out;
    };
    const clean = stripUndefined({ ...data, updated_at: new Date().toISOString() }) as Record<string, unknown>;
    await updateDoc(ref, clean);
    return normalizeDates({ id: snap.id, ...snap.data(), ...clean }) as WorkflowOut;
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

    // Always upsert to ensure backend has latest canvas_data
    const backendId = await backendWorkflows.upsert(wf);

    // Cache the backend ID back to Firestore (with error handling)
    if (backendId !== wf.backend_workflow_id) {
      try {
        await updateDoc(wfRef, { backend_workflow_id: backendId });
      } catch (e) {
        // Non-fatal: ID will be re-synced on next run, but log it
        if (import.meta.env.DEV) console.warn('[Run] Failed to cache backend ID:', e);
      }
    }

    return backendWorkflows.run(backendId, input_data);
  },

  listRuns: async (id: string): Promise<RunOut[]> => {
    const { backendWorkflows } = await import('./backendApi');
    // Resolve backend_workflow_id — if missing, sync the workflow first
    const wfRef = userDoc('workflows', id);
    const wfSnap = await getDoc(wfRef);
    if (!wfSnap.exists()) return [];

    const wfData = wfSnap.data() as WorkflowOut & { backend_workflow_id?: string };
    let backendId = wfData.backend_workflow_id;

    if (!backendId) {
      // No cached backend ID — try to sync the workflow to get one
      try {
        const wf = normalizeDates({ ...wfData, id: wfSnap.id }) as WorkflowOut & { backend_workflow_id?: string };
        backendId = await backendWorkflows.upsert(wf);
        await updateDoc(wfRef, { backend_workflow_id: backendId });
      } catch {
        // Backend might be unavailable — return empty runs
        return [];
      }
    }

    try {
      return await backendWorkflows.listRuns(backendId);
    } catch {
      // Backend workflow might not exist yet (never run) — return empty
      return [];
    }
  },

  getRun: async (wfId: string, runId: string): Promise<RunOut> => {
    const { backendWorkflows } = await import('./backendApi');
    const wfSnap = await getDoc(userDoc('workflows', wfId));
    if (!wfSnap.exists()) throw new Error('Workflow not found');
    const backendId = (wfSnap.data() as WorkflowOut & { backend_workflow_id?: string }).backend_workflow_id;
    if (!backendId) throw new Error('Workflow has not been run yet');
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
    } catch (e) {
      if (import.meta.env.DEV) console.warn('[Dashboard] Budget config load fallback to $100:', e);
    }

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
    // Call the backend API which handles the approval AND resumes the workflow
    try {
      const { backendWorkflows } = await import('./backendApi');
      const token = await auth.currentUser?.getIdToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';
      const res = await fetch(`${backendUrl}/api/approvals/${id}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ action }),
      });
      if (res.ok) {
        const data = await res.json();
        // Also update Firestore for UI consistency
        try {
          const ref = userDoc('approvals', id);
          await updateDoc(ref, { status: data.status, decided_by: data.decided_by, decided_at: data.decided_at });
        } catch { /* non-fatal */ }
        return data as ApprovalOut;
      }
    } catch (e) {
      if (import.meta.env.DEV) console.warn('[Approvals] Backend call failed, falling back to Firestore:', e);
    }

    // Fallback: update Firestore directly (won't resume workflow but at least updates UI)
    const ref = userDoc('approvals', id);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Approval not found');
    const now = new Date().toISOString();
    const newStatus = action === 'approve' ? 'approved' : 'rejected';
    await updateDoc(ref, { status: newStatus, decided_by: auth.currentUser?.email || 'you', decided_at: now });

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
      per_model: (() => {
        // Aggregate model usage from actual run node_results
        const modelMap: Record<string, { provider: string; model: string; spend: number; input_tokens: number; output_tokens: number }> = {};
        for (const run of runs) {
          if (run.node_results && typeof run.node_results === 'object') {
            for (const nodeResult of Object.values(run.node_results)) {
              const nr = nodeResult as { result?: { model?: string; cost?: number; input_tokens?: number; output_tokens?: number } };
              if (nr.result?.model) {
                const model = nr.result.model;
                const provider = model.startsWith('gpt') ? 'openai' : 'anthropic';
                if (!modelMap[model]) {
                  modelMap[model] = { provider, model, spend: 0, input_tokens: 0, output_tokens: 0 };
                }
                modelMap[model].spend += nr.result.cost || 0;
                modelMap[model].input_tokens += nr.result.input_tokens || 0;
                modelMap[model].output_tokens += nr.result.output_tokens || 0;
              }
            }
          }
        }
        const models = Object.values(modelMap).map(m => ({
          ...m,
          spend: +m.spend.toFixed(4),
        }));
        // If no model data available, show total as unknown
        if (models.length === 0 && totalSpend > 0) {
          return [{ provider: 'unknown', model: 'Unknown', spend: +totalSpend.toFixed(2), input_tokens: 0, output_tokens: 0 }];
        }
        return models;
      })(),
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
    const slugBytes = new Uint8Array(12);
    crypto.getRandomValues(slugBytes);
    const slug = `wh_${Array.from(slugBytes, b => b.toString(36).padStart(2, '0')).join('').slice(0, 16)}`;
    const secretBytes = new Uint8Array(32);
    crypto.getRandomValues(secretBytes);
    const endpoint: WebhookEndpointOut = {
      id,
      name,
      slug,
      url: `/hooks/${slug}`,
      secret: Array.from(secretBytes, b => b.toString(16).padStart(2, '0')).join(''),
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
    const keyBytes = new Uint8Array(32);
    crypto.getRandomValues(keyBytes);
    const rawKeySuffix = Array.from(keyBytes, b => b.toString(36).padStart(2, '0')).join('').slice(0, 40);
    const key: PlatformKeyOut = {
      id,
      name,
      key_prefix: `stryda_live_${rawKeySuffix.slice(0, 4)}`,
      raw_key: `stryda_live_${rawKeySuffix}`,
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
    // Try backend first (has 200+ integrations)
    try {
      const token = await auth.currentUser?.getIdToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';
      const qp = new URLSearchParams();
      if (params?.category) qp.set('category', params.category);
      if (params?.search) qp.set('search', params.search);
      const res = await fetch(`${backendUrl}/api/integrations/catalog?${qp}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) {
        let items: CatalogApp[] = await res.json();
        if (params?.popular_only) items = items.filter(a => a.is_popular);
        return items;
      }
    } catch {
      // Backend unavailable — fall through to static catalog
    }
    // Fallback to static catalog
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
    // Try backend first
    try {
      const token = await auth.currentUser?.getIdToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';
      const res = await fetch(`${backendUrl}/api/integrations/categories`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.ok) return res.json();
    } catch {
      // Fall through
    }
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

  getOAuthUrl: async (app_id: string, redirect_uri: string): Promise<{ authorize_url: string }> => {
    // Attempt to get a real OAuth URL from the backend
    try {
      const token = await auth.currentUser?.getIdToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';
      const res = await fetch(`${backendUrl}/api/integrations/${app_id}/oauth-url?redirect_uri=${encodeURIComponent(redirect_uri)}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        return await res.json();
      }
    } catch {
      // Backend unavailable — fall through
    }
    // If backend is unavailable or OAuth is not configured, inform the user
    throw new Error(`OAuth for ${app_id} is not yet configured. Please connect using an API key instead, or contact support.`);
  },

  oauthCallback: async (app_id: string, code: string, redirect_uri: string): Promise<{ status: string; app_id: string }> => {
    // Forward callback to backend for token exchange
    try {
      const token = await auth.currentUser?.getIdToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';
      const res = await fetch(`${backendUrl}/api/integrations/${app_id}/oauth-callback`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, redirect_uri }),
      });
      if (res.ok) {
        const result = await res.json();
        // Store connection locally too
        const id = `conn-${Date.now()}`;
        const conn: AppConnection = {
          id,
          provider: app_id,
          status: 'connected',
          scopes: result.scopes || 'read,write',
          metadata: {},
          connected_at: new Date().toISOString(),
          token_expires_at: result.token_expires_at || null,
        };
        await setDoc(userDoc('connections', id), conn);
        return { status: 'connected', app_id };
      }
      throw new Error('OAuth callback failed');
    } catch (e) {
      throw new Error(`OAuth connection for ${app_id} failed: ${(e as Error).message}`);
    }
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
    await setDoc(ref, data, { merge: true });
    const snap = await getDoc(ref);
    return { id: uid, email: snap.data()?.email || '', name: snap.data()?.name || '' };
  },

  setProviderKey: async (provider: string, _api_key: string): Promise<ProviderKeyOut> => {
    // Save to backend (Postgres) so the execution engine and test endpoint can use it
    try {
      const token = await auth.currentUser?.getIdToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';
      const res = await fetch(`${backendUrl}/api/auth/provider-keys`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, api_key: _api_key }),
      });
      if (res.ok) {
        const backendResult = await res.json();
        // Also cache in Firestore for display
        const entry: ProviderKeyOut = {
          id: backendResult.id || `pk-${provider}-${Date.now()}`,
          provider,
          key_prefix: _api_key.slice(0, 8) + '...',
          is_valid: true,
          last_tested_at: new Date().toISOString(),
          created_at: backendResult.created_at || new Date().toISOString(),
        };
        await setDoc(userDoc('providerKeys', entry.id), entry);
        return entry;
      }
    } catch {
      // Backend unavailable — save to Firestore only (key won't be testable)
    }

    // Fallback: save to Firestore only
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

  testProviderKey: async (provider: string): Promise<{ valid: boolean; error?: string }> => {
    // Try to validate via the backend first
    try {
      const token = await auth.currentUser?.getIdToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.fly.dev';
      const res = await fetch(`${backendUrl}/api/auth/provider-keys/${provider}/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        return await res.json();
      }
      const data = await res.json().catch(() => ({}));
      return { valid: false, error: data.detail || 'Validation failed' };
    } catch {
      // Backend unavailable — validate key format locally
      const keys = await getAllDocs<ProviderKeyOut>('providerKeys');
      const key = keys.find(k => k.provider === provider);
      if (!key) return { valid: false, error: 'No key found for this provider' };

      // Basic format validation
      if (provider === 'anthropic' && !key.key_prefix.startsWith('sk-ant')) {
        return { valid: false, error: 'Invalid Anthropic key format (should start with sk-ant)' };
      }
      if (provider === 'openai' && !key.key_prefix.startsWith('sk-')) {
        return { valid: false, error: 'Invalid OpenAI key format (should start with sk-)' };
      }
      return { valid: true };
    }
  },

  getProviderKeys: async (): Promise<ProviderKeyOut[]> => {
    return getAllDocs<ProviderKeyOut>('providerKeys');
  },

  sendTeamInvite: async (email: string): Promise<void> => {
    const uid = getUid();
    const id = `invite-${Date.now()}`;
    await setDoc(doc(db, 'users', uid, 'teamInvites', id), {
      id,
      email,
      status: 'pending',
      invited_at: new Date().toISOString(),
      invited_by: auth.currentUser?.email || 'unknown',
    });
  },

  getTeamInvites: async (): Promise<string[]> => {
    const snap = await getDocs(collection(db, 'users', getUid(), 'teamInvites'));
    return snap.docs
      .map(d => d.data() as { email: string; status: string })
      .filter(inv => inv.status === 'pending')
      .map(inv => inv.email);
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
    const uid = getUid();
    // Delete all user subcollections before removing the user doc
    const subcollections = ['workflows', 'runs', 'approvals', 'memories', 'webhooks', 'platformKeys', 'connections', 'notifications', 'providerKeys'];
    for (const sub of subcollections) {
      const snap = await getDocs(collection(db, 'users', uid, sub));
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach(d => batch.delete(d.ref));
        await batch.commit();
      }
    }
    // Delete budget config
    try { await deleteDoc(doc(db, 'users', uid, 'budget', 'config')); } catch { /* may not exist */ }
    // Delete user doc
    await deleteDoc(doc(db, 'users', uid));
    return { message: 'Account and all associated data deleted' };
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
    if (import.meta.env.DEV) console.warn('[Firestore] Could not read user profile (will create):', e);
  }

  if (exists) {
    if (import.meta.env.DEV) console.log('[Firestore] User profile already exists for', uid);
    return;
  }

  // Step 2: Create user profile doc
  if (import.meta.env.DEV) console.log('[Firestore] Creating user profile for', uid);
  await setDoc(userRef, {
    uid,
    email: auth.currentUser?.email || null,
    name: auth.currentUser?.displayName || 'User',
    isGuest: false,
    hasCompletedOnboarding: false,
    dataSeeded: false,
    createdAt: new Date().toISOString(),
  });
  if (import.meta.env.DEV) console.log('[Firestore] User profile doc written successfully');

  // Step 3: Seed default budget config
  await setDoc(doc(db, 'users', uid, 'budget', 'config'), {
    id: 'config',
    global_monthly_budget: 100.0,
    alert_threshold_pct: 80,
    current_month_spend: 0,
  });
  if (import.meta.env.DEV) console.log('[Firestore] Budget config seeded');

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
      if (import.meta.env.DEV) console.log('[Firestore] Templates seeded');
    }
  } catch (e) {
    if (import.meta.env.DEV) console.warn('[Firestore] Template seeding failed (non-fatal):', e);
  }

  if (import.meta.env.DEV) console.log('[Firestore] User profile created for', uid);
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
    if (import.meta.env.DEV) console.warn('[Firestore] Could not read user doc, creating it:', e);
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
  if (import.meta.env.DEV) console.log('[Firestore] Demo data seeded for guest user', uid);

  // Step 5: Seed templates into user's own collection (not global — avoids permission issues)
  try {
    const { DEMO_TEMPLATES } = await import('../stores/demoData');
    const tBatch = writeBatch(db);
    for (const t of DEMO_TEMPLATES) {
      tBatch.set(doc(db, 'users', uid, 'templates', t.id), { ...t });
    }
    await tBatch.commit();
  } catch (e) {
    if (import.meta.env.DEV) console.warn('[Firestore] Template seeding failed (non-fatal):', e);
  }
}
