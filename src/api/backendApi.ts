/**
 * Thin client for the Stryda FastAPI backend at stryda.fly.dev.
 * Authenticates using the current Firebase user's ID token as a Bearer token.
 *
 * Only used for operations that require real execution (workflow runs).
 * All other data (workflows, approvals, budget, etc.) remains in Firestore.
 */

import { auth } from '../lib/firebase';
import { waitForAuth } from '../lib/authedFetch';
import type { RunOut, WorkflowOut } from './types';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

async function getIdToken(): Promise<string> {
  await waitForAuth();
  const user = auth.currentUser;
  if (!user) throw new Error('Not authenticated');
  return user.getIdToken();
}

async function apiFetch<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await getIdToken();
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(`Backend error ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
}

// ── Workflow sync + execution ──

export const backendWorkflows = {
  /**
   * Sync a Firestore workflow to the backend Postgres DB.
   * Returns the backend-assigned workflow ID.
   *
   * Strategy:
   * - If the workflow already has a `backend_workflow_id` stored in Firestore,
   *   PUT to update the existing backend record.
   * - Otherwise POST to create a new backend record and return its ID to be
   *   stored back in Firestore by the caller.
   */
  upsert: async (wf: WorkflowOut & { backend_workflow_id?: string }): Promise<string> => {
    const token = await getIdToken();
    const payload = {
      name: wf.name,
      description: wf.description || '',
      canvas_data: wf.canvas_data,
      budget_limit_per_run: wf.budget_limit_per_run,
      monthly_budget: wf.monthly_budget,
      trigger_type: wf.trigger_type || 'manual',
      cron_expression: wf.cron_expression || '',
    };

    if (wf.backend_workflow_id) {
      // Always PUT to ensure backend has the latest canvas_data
      try {
        const putRes = await fetch(`${BASE_URL}/api/workflows/${wf.backend_workflow_id}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${token}` },
          body: JSON.stringify(payload),
        });
        if (putRes.ok) return wf.backend_workflow_id;
        // If 404, the backend workflow was deleted — fall through to create new one
        if (putRes.status !== 404) {
          const text = await putRes.text().catch(() => putRes.statusText);
          throw new Error(`Backend sync failed (${putRes.status}): ${text}`);
        }
      } catch (e) {
        // Network error — fail loudly so user knows
        if (e instanceof TypeError && e.message.includes('fetch')) {
          throw new Error('Cannot reach backend server. Check your connection and try again.');
        }
        throw e;
      }
    }

    // Create a new workflow on the backend
    const created = await apiFetch<{ id: string }>(`/api/workflows`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return created.id;
  },

  /** Trigger a real workflow run on the backend engine. */
  run: (workflowId: string, inputData: Record<string, unknown> = {}): Promise<RunOut> =>
    apiFetch<RunOut>(`/api/workflows/${workflowId}/run`, {
      method: 'POST',
      body: JSON.stringify({ input_data: inputData }),
    }),

  /** Poll a specific run for its latest status. */
  getRun: (workflowId: string, runId: string): Promise<RunOut> =>
    apiFetch<RunOut>(`/api/workflows/${workflowId}/runs/${runId}`),

  /** List all runs for a workflow from the backend. */
  listRuns: (workflowId: string): Promise<RunOut[]> =>
    apiFetch<RunOut[] | { items: RunOut[] }>(`/api/workflows/${workflowId}/runs`).then(data => Array.isArray(data) ? data : data.items ?? []),
};
