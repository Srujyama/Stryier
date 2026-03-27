/**
 * Returns either real API client or demo mock API based on auth state.
 * Guest users get the demo API (no backend calls).
 * Real users get the actual API client.
 */

import { useAuthStore } from '../stores/authStore';
import { dashboard, workflows, approvals, budget, templates, memory, settings } from './client';
import { demoDashboard, demoWorkflows, demoApprovals, demoBudget, demoTemplates, demoMemory } from './demoApi';

export function useApi() {
  const isGuest = useAuthStore((s) => s.user?.isGuest);

  if (isGuest) {
    return {
      dashboard: demoDashboard,
      workflows: demoWorkflows,
      approvals: demoApprovals,
      budget: demoBudget,
      templates: demoTemplates,
      memory: demoMemory,
      settings,
    };
  }

  return { dashboard, workflows, approvals, budget, templates, memory, settings };
}
