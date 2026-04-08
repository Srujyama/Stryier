import { useAuthStore } from '../stores/authStore';

/**
 * Demo guard — controls what guest users can and cannot do.
 *
 * ALLOWED in demo: create workflows/chatbots/agents/tables/forms, configure nodes,
 * save changes, browse templates, view connections, explore the UI
 *
 * BLOCKED in demo: run workflows, run agents, test chatbots, use AI Copilot,
 * connect integrations, save API keys, upgrade plans, delete account
 */

// Actions that require sign-in (execution + AI features)
const BLOCKED_ACTIONS = new Set([
  'run workflows',
  'run agents',
  'test chatbots',
  'use AI Copilot',
  'connect integrations',
  'disconnect integrations',
  'save API keys',
  'upgrade plans',
  'delete account',
  'send team invites',
  'create platform API keys',
  'revoke platform API keys',
]);

export function guardDemo(actionLabel?: string): boolean {
  const user = useAuthStore.getState().user;
  if (!user?.isGuest) return true;

  // Check if this specific action is blocked
  if (!actionLabel || !BLOCKED_ACTIONS.has(actionLabel)) return true;

  const messages: Record<string, string> = {
    'run workflows': 'Sign up to run workflows. Create a free account to execute your automations.',
    'run agents': 'Sign up to run agents. Create a free account to let agents take actions.',
    'test chatbots': 'Sign up to test chatbots. Create a free account to chat with your bot.',
    'use AI Copilot': 'Sign up to use AI Copilot. Create a free account to generate with AI.',
    'connect integrations': 'Sign up to connect integrations. Create a free account to link your apps.',
    'save API keys': 'Sign up to save API keys. Create a free account to use your own AI models.',
    'upgrade plans': 'Sign up first to upgrade your plan.',
  };

  const msg = messages[actionLabel] || `Sign up to ${actionLabel}. The demo lets you explore but this feature requires an account.`;

  if (typeof window !== 'undefined') {
    const existing = document.getElementById('demo-guard-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'demo-guard-toast';
    toast.style.cssText = `
      position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%);
      background: var(--color-card, #18181b); color: var(--color-foreground, #fafafa);
      border: 1px solid var(--color-border, #27272a);
      padding: 14px 20px; border-radius: 12px; font-size: 13px;
      font-family: 'DM Sans', system-ui, sans-serif;
      z-index: 99999; display: flex; align-items: center; gap: 12px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.3);
      max-width: 440px; line-height: 1.5;
    `;
    toast.innerHTML = `
      <span style="color: var(--color-muted-foreground, #a1a1aa)">${msg}</span>
      <a href="/login" style="color: #8b5cf6; font-weight:500; text-decoration:none; white-space:nowrap; border: 1px solid rgba(139,92,246,0.3); padding: 6px 14px; border-radius: 8px; font-size: 12px;">Sign Up Free</a>
    `;

    if (!document.getElementById('demo-guard-styles')) {
      const style = document.createElement('style');
      style.id = 'demo-guard-styles';
      style.textContent = `
        @keyframes dg-in { from { opacity:0; transform:translateX(-50%) translateY(8px); } to { opacity:1; transform:translateX(-50%) translateY(0); } }
        @keyframes dg-out { from { opacity:1; } to { opacity:0; } }
        #demo-guard-toast { animation: dg-in 0.2s ease-out; }
      `;
      document.head.appendChild(style);
    }

    document.body.appendChild(toast);
    setTimeout(() => {
      toast.style.animation = 'dg-out 0.2s ease-in forwards';
      setTimeout(() => toast.remove(), 200);
    }, 4000);
  }

  return false;
}

export function useIsDemo(): boolean {
  const user = useAuthStore(s => s.user);
  return !!user?.isGuest;
}
