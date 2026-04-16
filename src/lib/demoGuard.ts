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

// Actions that require sign-in (execution, AI, destructive, or settings changes)
const BLOCKED_ACTIONS = new Set([
  // Execution
  'run workflows',
  'run agents',
  'test chatbots',
  'use AI Copilot',
  // Saving / persistence
  'save workflows',
  'save forms',
  'save chatbots',
  'save agent configuration',
  'save agent tools',
  'save guardrails',
  'save permissions',
  'save moderation settings',
  'save escalation settings',
  'publish workflows',
  // Integrations & keys
  'connect integrations',
  'disconnect integrations',
  'save API keys',
  'create platform API keys',
  'revoke platform API keys',
  // Account & billing
  'upgrade plans',
  'purchase add-ons',
  'cancel add-ons',
  'delete account',
  'send team invites',
  'update settings',
  'update session timeout',
  'toggle 2FA',
  'revoke sessions',
  // Data modification
  'delete workflows',
  'delete agents',
  'delete chatbots',
  'delete tables',
  'delete forms',
  'delete contacts',
  'delete endpoints',
  'delete deployments',
  'delete memories',
  'delete records',
  'delete fields',
  'delete scheduling pages',
  // Agent safety
  'activate kill switch',
  'toggle sandbox mode',
  'toggle chatbot status',
  'update execution policy',
  'update approval chain',
  'rollback versions',
  // Budget
  'configure alerts',
  'update budget settings',
  'export cost data',
  'pause workflows',
  'upgrade plan',
  // Governance
  'approve requests',
  'create policies',
  'create memories',
  'create scopes',
  'register agents',
  'connect platforms',
]);

export function guardDemo(actionLabel?: string): boolean {
  const user = useAuthStore.getState().user;
  if (!user?.isGuest) return true;

  // Check if this specific action is blocked
  if (!actionLabel || !BLOCKED_ACTIONS.has(actionLabel)) return true;

  const messages: Record<string, string> = {
    // Execution
    'run workflows': 'Create a free account to run workflows — your automations are ready to go once you sign up.',
    'run agents': 'Create a free account to run agents — they need real API keys to take actions.',
    'test chatbots': 'Create a free account to test chatbots — you can chat live with your bot after signing up.',
    'use AI Copilot': 'Create a free account to use AI Copilot — it generates workflows from your description.',
    // Saving
    'save workflows': 'Create a free account to save your workflows and keep them across sessions.',
    'save forms': 'Create a free account to save your forms and start collecting submissions.',
    'save chatbots': 'Create a free account to save and deploy your chatbot.',
    'save agent configuration': 'Create a free account to save your agent setup.',
    'save agent tools': 'Create a free account to configure agent tools.',
    'save guardrails': 'Create a free account to set up agent safety guardrails.',
    'save permissions': 'Create a free account to configure agent permissions.',
    'save moderation settings': 'Create a free account to save chatbot moderation rules.',
    'save escalation settings': 'Create a free account to configure chatbot escalation.',
    'publish workflows': 'Create a free account to publish and activate your workflows.',
    // Integrations & keys
    'connect integrations': 'Create a free account to connect Slack, Gmail, Notion, and 200+ apps.',
    'disconnect integrations': 'Create a free account to manage your integrations.',
    'save API keys': 'Create a free account to save API keys — bring your own Anthropic, OpenAI, or Google key.',
    'create platform API keys': 'Create a free account to generate API keys for programmatic access.',
    'revoke platform API keys': 'Create a free account to manage your API keys.',
    // Account & billing
    'upgrade plans': 'Create a free account first, then choose a plan that fits your usage.',
    'upgrade plan': 'Create a free account first, then choose a plan that fits your usage.',
    'purchase add-ons': 'Create a free account to purchase add-ons for your plan.',
    'cancel add-ons': 'Create a free account to manage your add-ons.',
    'delete account': 'Create a free account to manage account settings.',
    'send team invites': 'Create a free account to invite team members and collaborate.',
    'update settings': 'Create a free account to save your settings.',
    'update session timeout': 'Create a free account to configure security settings.',
    'toggle 2FA': 'Create a free account to enable two-factor authentication.',
    'revoke sessions': 'Create a free account to manage your sessions.',
    // Deletions
    'delete workflows': 'Create a free account to manage and delete workflows.',
    'delete agents': 'Create a free account to manage and delete agents.',
    'delete chatbots': 'Create a free account to manage and delete chatbots.',
    'delete tables': 'Create a free account to manage and delete tables.',
    'delete forms': 'Create a free account to manage and delete forms.',
    'delete contacts': 'Create a free account to manage CRM contacts.',
    'delete endpoints': 'Create a free account to manage API gateway endpoints.',
    'delete deployments': 'Create a free account to manage deployments.',
    'delete memories': 'Create a free account to manage agent memory.',
    'delete records': 'Create a free account to manage table records.',
    'delete fields': 'Create a free account to modify table structure.',
    'delete scheduling pages': 'Create a free account to manage scheduling pages.',
    // Agent safety
    'activate kill switch': 'Create a free account to use agent safety controls.',
    'toggle sandbox mode': 'Create a free account to configure agent sandbox mode.',
    'toggle chatbot status': 'Create a free account to deploy and manage chatbots.',
    'update execution policy': 'Create a free account to configure execution policies.',
    'update approval chain': 'Create a free account to set up approval workflows.',
    'rollback versions': 'Create a free account to manage workflow versions.',
    // Budget
    'configure alerts': 'Create a free account to set up budget alerts.',
    'update budget settings': 'Create a free account to configure budget limits.',
    'export cost data': 'Create a free account to export cost reports.',
    'pause workflows': 'Create a free account to pause and resume workflows.',
    // Governance
    'approve requests': 'Create a free account to approve or reject escalated agent actions.',
    'create policies': 'Create a free account to define governance policies for your AI agents.',
    'create memories': 'Create a free account to store agent knowledge and memory.',
    'create scopes': 'Create a free account to define authorization scopes for AI agents.',
    'register agents': 'Create a free account to register and govern your AI agents.',
    'connect platforms': 'Create a free account to connect Zapier, n8n, Make, and other platforms.',
  };

  const safeLabel = (actionLabel || '').replace(/[<>"'&]/g, '');
  const msg = messages[actionLabel] || `Sign up to ${safeLabel}. The demo lets you explore but this feature requires an account.`;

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
      z-index: 100001; display: flex; align-items: center; gap: 12px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.3);
      max-width: 440px; line-height: 1.5;
    `;
    const msgSpan = document.createElement('span');
    msgSpan.style.color = 'var(--color-muted-foreground, #a1a1aa)';
    msgSpan.textContent = msg;
    const signUpLink = document.createElement('a');
    signUpLink.href = '/login';
    signUpLink.textContent = 'Sign Up Free';
    signUpLink.style.cssText = 'color: #8b5cf6; font-weight:500; text-decoration:none; white-space:nowrap; border: 1px solid rgba(139,92,246,0.3); padding: 6px 14px; border-radius: 8px; font-size: 12px;';
    toast.appendChild(msgSpan);
    toast.appendChild(signUpLink);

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
