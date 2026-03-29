/**
 * Returns either real API client or demo mock API based on auth state.
 * Guest users get the demo API (no backend calls).
 * Real users get the actual API client.
 */

import { useAuthStore } from '../stores/authStore';
import { dashboard, workflows, approvals, budget, templates, memory, settings, notifications, integrations, webhooks, platformKeys } from './client';
import { demoDashboard, demoWorkflows, demoApprovals, demoBudget, demoTemplates, demoMemory, demoWebhooks, demoPlatformKeys, demoIntegrations } from './demoApi';
import type { NotificationOut } from './client';

export function useApi() {
  const isGuest = useAuthStore((s) => s.user?.isGuest);

  // Demo notifications for guest mode
  const demoNotifications = {
    list: async (): Promise<NotificationOut[]> => [],
    unreadCount: async () => ({ count: 0 }),
    markRead: async () => ({ status: 'ok' }),
    markAllRead: async () => ({ status: 'ok' }),
  };

  // Demo settings for guest mode (no-ops)
  const demoSettings = {
    updateProfile: async () => ({ id: '', email: '', name: '' }),
    setProviderKey: async () => ({ id: '', provider: '', key_prefix: '', is_valid: false, last_tested_at: null, created_at: '' }),
    testProviderKey: async () => ({ valid: true }),
    getProviderKeys: async () => [],
    exportData: async () => ({}),
    deleteAccount: async () => ({ message: 'Demo account' }),
  };

  if (isGuest) {
    return {
      dashboard: demoDashboard,
      workflows: demoWorkflows,
      approvals: demoApprovals,
      budget: demoBudget,
      templates: demoTemplates,
      memory: demoMemory,
      settings: demoSettings as typeof settings,
      notifications: demoNotifications as typeof notifications,
      integrations: demoIntegrations as typeof integrations,
      webhooks: demoWebhooks as typeof webhooks,
      platformKeys: demoPlatformKeys as typeof platformKeys,
    };
  }

  return { dashboard, workflows, approvals, budget, templates, memory, settings, notifications, integrations, webhooks, platformKeys };
}
