/**
 * Firestore-backed API layer.
 *
 * Post-pivot surface. The MCP-native launch kept only the Firestore-backed
 * objects that still have live SPA callers:
 *
 *   users/{uid}                          — user profile
 *   users/{uid}/workflows/{id}           — kept (firestoreWorkflows + firestoreDashboard)
 *   users/{uid}/runs/{id}                — read by firestoreDashboard for spend-MTD
 *   users/{uid}/approvals/{id}           — read by firestoreDashboard for pending count
 *   users/{uid}/platformKeys/{id}        — Stryda API keys tab in SettingsPage
 *   users/{uid}/budget/config            — legacy limit read by firestoreDashboard
 *   users/{uid}/providerKeys/{id}        — BYO-key tab in SettingsPage
 *
 * The approvals / budget / templates / memory / webhooks / integrations /
 * notifications sub-APIs were removed 2026-04-22 (VISION_AUDIT.md T1.4).
 * Governance pages call src/api/governance.ts directly against the
 * MCP-native backend instead of going through this module.
 */

import {
  collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  query, where, orderBy, Timestamp, writeBatch,
} from 'firebase/firestore';
import { db, auth } from '../lib/firebase';
import { waitForAuth } from '../lib/authedFetch';
import type {
  DashboardStats, WorkflowOut, RunOut, ApprovalOut,
  BudgetConfigOut, MemoryOut,
  PlatformKeyOut, UserOut, ProviderKeyOut,
} from './types';

// ── Helpers ──

function getUid(): string {
  const user = auth.currentUser;
  if (!user) throw new Error('Not authenticated');
  return user.uid;
}

/** Get an auth token, waiting for Firebase to initialize first */
async function getToken(): Promise<string | undefined> {
  await waitForAuth();
  return auth.currentUser?.getIdToken();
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
export async function getAllDocs<T>(sub: string): Promise<T[]> {
  const snap = await getDocs(userCol(sub));
  return snap.docs.map(d => normalizeDates({ id: d.id, ...d.data() }) as T);
}

// Static integration CATALOG removed 2026-04-22 — only firestoreIntegrations
// referenced it; that facade was removed in the same pass (VISION_AUDIT.md T1.4).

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

  // Workflow execution facade: retired in the MCP-native pivot. The
  // backend no longer exposes /api/workflows*. If anything still calls
  // these, fail loudly rather than 404 against a phantom endpoint.
  run: async (): Promise<RunOut> => {
    throw new Error('workflow execution removed: use the MCP server (POST /api/mcp) instead');
  },
  listRuns: async (): Promise<RunOut[]> => [],
  getRun: async (): Promise<RunOut> => {
    throw new Error('workflow execution removed: use the MCP server (POST /api/mcp) instead');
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

// Approvals facade removed 2026-04-22 — ApprovalsPage calls
// governance.decideEscalation (src/api/governance.ts) directly against the
// MCP-native /api/governance/escalations/{id}/{approve|reject}. No SPA
// caller of the legacy firestoreApprovals wrapper remained.


// firestoreBudget removed 2026-04-22 — zero SPA callers (see VISION_AUDIT.md)

// firestoreTemplates removed 2026-04-22 — zero SPA callers (see VISION_AUDIT.md)

// firestoreMemory removed 2026-04-22 — zero SPA callers (see VISION_AUDIT.md)

// firestoreWebhooks removed 2026-04-22 — zero SPA callers (see VISION_AUDIT.md)

// ══════════════════════════════════════════════════════════════
// ── Platform Keys ──
// ══════════════════════════════════════════════════════════════
//
// As of 2026-04-27, SDK API keys are minted by the backend (NOT
// client-side and written to Firestore). The previous client-side
// implementation produced strings that looked like keys but never
// reached the SQL ``platform_api_keys`` table — every SDK call returned
// 401. The backend route lives in ``backend/routes_platform_keys.py``.

import { authedFetch } from '../lib/authedFetch';

export const firestorePlatformKeys = {
  list: async (): Promise<PlatformKeyOut[]> => {
    return authedFetch<PlatformKeyOut[]>('/api/platform-keys');
  },

  create: async (name: string = 'Default'): Promise<PlatformKeyOut> => {
    return authedFetch<PlatformKeyOut>('/api/platform-keys', {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
  },

  revoke: async (id: string): Promise<{ status: string }> => {
    await authedFetch<void>(`/api/platform-keys/${id}`, { method: 'DELETE' });
    return { status: 'revoked' };
  },
};

// firestoreIntegrations removed 2026-04-22 — zero SPA callers (see VISION_AUDIT.md)

// firestoreNotifications removed 2026-04-22 — zero SPA callers (see VISION_AUDIT.md)

// ══════════════════════════════════════════════════════════════
// ── Settings ──
// ══════════════════════════════════════════════════════════════

export const firestoreSettings = {
  updateProfile: async (data: { name?: string; email?: string }): Promise<UserOut> => {
    const uid = getUid();
    const ref = doc(db, 'users', uid);
    await setDoc(ref, data, { merge: true });
    const snap = await getDoc(ref);
    const userData = snap.data() || {};
    return { id: uid, email: userData.email || '', name: userData.name || '' };
  },

  setProviderKey: async (provider: string, _api_key: string): Promise<ProviderKeyOut> => {
    // Save to backend (Postgres) so the execution engine and test endpoint can use it
    try {
      const token = await getToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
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
      const token = await getToken();
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const res = await fetch(`${backendUrl}/api/auth/provider-keys/${provider}/test`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        return await res.json();
      }
      const data = await res.json().catch(() => ({ detail: `Validation failed (HTTP ${res.status})` }));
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

  deleteAccount: async (): Promise<{ message: string; firebase_deleted: boolean; firebase_error: string | null }> => {
    const uid = getUid();

    // 1. Wipe Firestore-cached user docs (non-authoritative storage that
    //    mirrors user state for the SPA). Best-effort — if Firestore
    //    rules reject some writes for a partially-torn-down auth state
    //    we still want the backend/Firebase delete to run below.
    const subcollections = ['workflows', 'runs', 'approvals', 'memories', 'webhooks', 'platformKeys', 'connections', 'notifications', 'providerKeys'];
    for (const sub of subcollections) {
      try {
        const snap = await getDocs(collection(db, 'users', uid, sub));
        if (!snap.empty) {
          const batch = writeBatch(db);
          snap.docs.forEach(d => batch.delete(d.ref));
          await batch.commit();
        }
      } catch {
        // Firestore path not critical — backend owns authoritative data.
      }
    }
    try { await deleteDoc(doc(db, 'users', uid, 'budget', 'config')); } catch { /* may not exist */ }
    try { await deleteDoc(doc(db, 'users', uid)); } catch { /* may not exist */ }

    // 2. Authoritative delete — backend owns both the User row AND the
    //    Firebase record (via the Admin SDK). Previously the SPA called
    //    firebaseDeleteUser() directly, which required a fresh sign-in
    //    and left the backend row orphaned on failure. Backend path is
    //    the single source of truth.
    const token = await getToken();
    const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
    const res = await fetch(`${backendUrl}/api/auth/me`, {
      method: 'DELETE',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Backend delete failed (${res.status}): ${body || 'no detail'}`);
    }
    const body = await res.json() as { message?: string; firebase_deleted?: boolean; firebase_error?: string | null };
    return {
      message: body.message || 'Account and all associated data deleted',
      firebase_deleted: Boolean(body.firebase_deleted),
      firebase_error: body.firebase_error ?? null,
    };
  },

  changeEmail: async (new_email: string): Promise<{ new_email: string; firebase_updated: boolean; firebase_error: string | null; requires_reverification: boolean }> => {
    // Backend owns both sides (Firebase Admin SDK + User row) so the
    // SPA doesn't have to juggle recent-sign-in errors itself. Caller
    // is expected to have re-authenticated via the Firebase SDK first
    // (see SettingsPage's change-email handler) so the backend's
    // verify_firebase_token accepts the fresh token.
    const token = await getToken();
    const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
    const res = await fetch(`${backendUrl}/api/auth/me/change-email`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ new_email }),
    });
    if (!res.ok) {
      // Extract FastAPI error detail so the UI can show it plainly.
      let detail: string | undefined;
      try {
        const body = await res.json();
        detail = body?.detail;
      } catch {
        /* text fallback below */
      }
      if (!detail) {
        try { detail = await res.text(); } catch { /* ignore */ }
      }
      throw new Error(detail || `Email change failed (${res.status})`);
    }
    const body = await res.json() as {
      new_email?: string;
      firebase_updated?: boolean;
      firebase_error?: string | null;
      requires_reverification?: boolean;
    };
    return {
      new_email: body.new_email || new_email,
      firebase_updated: Boolean(body.firebase_updated),
      firebase_error: body.firebase_error ?? null,
      requires_reverification: Boolean(body.requires_reverification),
    };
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

