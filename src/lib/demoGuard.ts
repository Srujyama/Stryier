import { useAuthStore } from '../stores/authStore';

/**
 * Demo guard — prevents guest users from performing mutations.
 * Returns true if the action is allowed, false if blocked.
 * Shows a toast-style alert when blocked.
 */
export function guardDemo(actionLabel?: string): boolean {
  const user = useAuthStore.getState().user;
  if (!user?.isGuest) return true;

  const runMessages: Record<string, string> = {
    'run workflows': 'Sign up to run workflows. Create a free account to execute AI workflows.',
  };

  const msg = actionLabel && runMessages[actionLabel]
    ? runMessages[actionLabel]
    : actionLabel
      ? `Sign up to ${actionLabel}. The demo is view-only.`
      : 'Sign up to unlock this feature. The demo is view-only.';

  // Use a simple alert-style notification (no external toast library needed)
  if (typeof window !== 'undefined') {
    // Create a toast element
    const existing = document.getElementById('demo-guard-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'demo-guard-toast';
    toast.style.cssText = `
      position: fixed; bottom: 24px; left: 50%; transform: translateX(-50%);
      background: #18181b; color: #fafafa; border: 1px solid #27272a;
      padding: 12px 20px; border-radius: 10px; font-size: 13px;
      font-family: 'DM Sans', system-ui, sans-serif;
      z-index: 99999; display: flex; align-items: center; gap: 10px;
      box-shadow: 0 8px 24px rgba(0,0,0,0.4);
      animation: dg-in 0.2s ease-out;
    `;
    toast.innerHTML = `
      <span style="color:#a1a1aa">${msg}</span>
      <a href="/login" style="color:#fafafa;font-weight:500;text-decoration:underline;white-space:nowrap">Sign up</a>
    `;

    // Add animation keyframes if not present
    if (!document.getElementById('demo-guard-styles')) {
      const style = document.createElement('style');
      style.id = 'demo-guard-styles';
      style.textContent = `
        @keyframes dg-in { from { opacity:0; transform:translateX(-50%) translateY(8px); } to { opacity:1; transform:translateX(-50%) translateY(0); } }
        @keyframes dg-out { from { opacity:1; } to { opacity:0; } }
      `;
      document.head.appendChild(style);
    }

    document.body.appendChild(toast);
    setTimeout(() => {
      toast.style.animation = 'dg-out 0.2s ease-in forwards';
      setTimeout(() => toast.remove(), 200);
    }, 3000);
  }

  return false;
}

/**
 * Hook version for components that need reactive demo state.
 */
export function useIsDemo(): boolean {
  const user = useAuthStore(s => s.user);
  return !!user?.isGuest;
}
