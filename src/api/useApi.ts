/**
 * Returns the Firestore-backed API for all users (authenticated and guest).
 * All data is persisted to Firebase Firestore under each user's UID.
 *
 * Previously, guest users got an in-memory demo API and real users
 * got a backend REST API. Now everyone goes through Firestore.
 */

import {
  firestoreDashboard,
  firestoreWorkflows,
  firestoreApprovals,
  firestoreBudget,
  firestoreTemplates,
  firestoreMemory,
  firestoreSettings,
  firestoreNotifications,
  firestoreIntegrations,
  firestoreWebhooks,
  firestorePlatformKeys,
} from './firestoreApi';

export function useApi() {
  return {
    dashboard: firestoreDashboard,
    workflows: firestoreWorkflows,
    approvals: firestoreApprovals,
    budget: firestoreBudget,
    templates: firestoreTemplates,
    memory: firestoreMemory,
    settings: firestoreSettings,
    notifications: firestoreNotifications,
    integrations: firestoreIntegrations,
    webhooks: firestoreWebhooks,
    platformKeys: firestorePlatformKeys,
  };
}
