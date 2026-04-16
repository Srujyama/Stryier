import { useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';

/**
 * Global keyboard shortcuts for the app.
 * G+D → Dashboard, G+P → Policies, G+A → Approvals, G+C → Costs, etc.
 * Uses a "leader key" pattern: press G then the next key within 500ms.
 */
export function useKeyboardShortcuts() {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    let leaderKey: string | null = null;
    let leaderTimeout: ReturnType<typeof setTimeout> | null = null;

    function isInputFocused() {
      const tag = document.activeElement?.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' ||
        (document.activeElement as HTMLElement)?.isContentEditable;
    }

    function handleKeyDown(e: KeyboardEvent) {
      if (isInputFocused()) return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      const key = e.key.toLowerCase();

      // Leader key pattern: press 'g' then a navigation key
      if (leaderKey === 'g') {
        leaderKey = null;
        if (leaderTimeout) clearTimeout(leaderTimeout);

        const routes: Record<string, string> = {
          d: '/dashboard',
          p: '/policies',
          a: '/approvals',
          c: '/costs',
          r: '/runs',
          l: '/audit',
          m: '/memory',
          s: '/settings',
          i: '/ai-registry',
          o: '/compliance',
          k: '/risk',
          e: '/data-explorer',
          n: '/agents/new',
          f: '/connections/setup',
        };

        if (routes[key]) {
          e.preventDefault();
          if (location.pathname !== routes[key]) {
            navigate(routes[key]);
          }
          return;
        }
      }

      // Set leader key
      if (key === 'g') {
        leaderKey = 'g';
        if (leaderTimeout) clearTimeout(leaderTimeout);
        leaderTimeout = setTimeout(() => { leaderKey = null; }, 500);
        return;
      }

      // Direct shortcuts (no leader)
      if (key === '?') {
        // Show keyboard shortcuts help (could dispatch custom event)
        return;
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      if (leaderTimeout) clearTimeout(leaderTimeout);
    };
  }, [navigate, location.pathname]);
}
