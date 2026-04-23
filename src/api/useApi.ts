/**
 * Returns the Firestore-backed API surface for the SPA. Post-pivot, only the
 * four objects below have live consumers:
 *
 *   api.dashboard     — BillingPage usage tile (planned to be torn out; see VISION_AUDIT.md)
 *   api.settings      — SettingsPage (profile, provider keys, team, exports, delete)
 *   api.platformKeys  — SettingsPage API-keys tab
 *   api.workflows     — internal dependency of firestoreDashboard.get()
 *
 * The previous re-exports for approvals/budget/templates/memory/notifications/
 * integrations/webhooks were removed 2026-04-22 (VISION_AUDIT.md Tier 1.4) —
 * zero SPA callers. ApprovalsPage, PoliciesPage, BillingPage, and the other
 * governance pages call `src/api/governance.ts` directly against the MCP-native
 * backend.
 */

import {
  firestoreDashboard,
  firestoreWorkflows,
  firestoreSettings,
  firestorePlatformKeys,
} from './firestoreApi';

// Singleton — all underlying objects are module-level, so this never needs to change.
// Returning the same reference prevents stale closures in useCallback/useEffect deps.
const API = {
  dashboard: firestoreDashboard,
  workflows: firestoreWorkflows,
  settings: firestoreSettings,
  platformKeys: firestorePlatformKeys,
};

export function useApi() {
  return API;
}
