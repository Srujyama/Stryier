import { Outlet, useLocation, Link } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { Menu, X, ChevronRight, Command, Search } from 'lucide-react';
import Sidebar from './Sidebar';
import NewUserOnboarding from '../common/NewUserOnboarding';
import { Toaster } from '../common/Toaster';
import CommandPalette from '../common/CommandPalette';
import ScrollToTopButton from '../common/ScrollToTopButton';
import WhatsNew from '../common/WhatsNew';
import KeyboardShortcutsHelp from '../common/KeyboardShortcutsHelp';
import NavigationProgress from '../common/NavigationProgress';
import { LogoIcon } from '../common/Logo';
import ErrorBoundary from '../common/ErrorBoundary';
import { useKeyboardShortcuts } from '../../hooks/useKeyboardShortcuts';
import { useOnlineStatus } from '../../hooks/useOnlineStatus';

const BREADCRUMB_MAP: Record<string, { label: string; parent?: string }> = {
  '/dashboard': { label: 'Dashboard' },
  '/approvals': { label: 'Escalations', parent: '/dashboard' },
  '/costs': { label: 'Costs', parent: '/dashboard' },
  '/memory': { label: 'Memory', parent: '/dashboard' },
  '/settings': { label: 'Settings' },
  '/audit': { label: 'Audit Ledger', parent: '/dashboard' },
  '/billing': { label: 'Billing', parent: '/settings' },
  '/policies': { label: 'Policies', parent: '/dashboard' },
  '/compliance': { label: 'Compliance', parent: '/dashboard' },
  '/risk': { label: 'Risk', parent: '/dashboard' },
  '/ai-registry': { label: 'AI Registry', parent: '/dashboard' },
  '/connections/setup': { label: 'Platforms', parent: '/dashboard' },
  '/scopes/new': { label: 'New Scope', parent: '/dashboard' },
  '/agents/new': { label: 'Register Agent', parent: '/ai-registry' },
  '/runs': { label: 'Run Explorer', parent: '/dashboard' },
  '/data-explorer': { label: 'Data Explorer', parent: '/dashboard' },
};

function Breadcrumbs() {
  const { pathname } = useLocation();
  const entry = BREADCRUMB_MAP[pathname];
  if (!entry) return null;

  const crumbs: Array<{ label: string; path?: string }> = [];
  let current: string | undefined = pathname;
  while (current && BREADCRUMB_MAP[current]) {
    crumbs.unshift({ label: BREADCRUMB_MAP[current].label, path: current });
    current = BREADCRUMB_MAP[current].parent;
  }

  return (
    <nav aria-label="Breadcrumb" className="hidden md:flex items-center gap-1.5 px-4 sm:px-6 lg:px-12 pt-4 pb-0">
      {crumbs.map((crumb, i) => (
        <span key={crumb.path} className="flex items-center gap-1.5">
          {i > 0 && <ChevronRight size={12} className="text-muted-foreground/40" aria-hidden="true" />}
          {i < crumbs.length - 1 ? (
            <Link
              to={crumb.path!}
              className="text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              {crumb.label}
            </Link>
          ) : (
            <span className="text-xs font-medium text-foreground">{crumb.label}</span>
          )}
        </span>
      ))}
    </nav>
  );
}

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();
  const online = useOnlineStatus();
  useKeyboardShortcuts();

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  // Prevent body scroll when mobile sidebar is open
  useEffect(() => {
    if (mobileOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [mobileOpen]);

  return (
    <div className="min-h-screen bg-background">
      <NavigationProgress />
      {/* Mobile header bar */}
      <div className="fixed top-0 left-0 right-0 z-40 flex items-center justify-between h-14 px-4 border-b border-border bg-background md:hidden">
        <div className="flex items-center">
          <button
            onClick={() => setMobileOpen(true)}
            className="p-2 -ml-2 rounded-lg hover:bg-accent transition-colors"
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>
          <div className="flex items-center gap-2 ml-3">
            <LogoIcon size={20} />
            <span className="text-sm font-semibold tracking-tight">Stryda</span>
          </div>
        </div>
        <button
          onClick={() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))}
          className="p-2 rounded-lg hover:bg-accent transition-colors text-muted-foreground"
          aria-label="Search"
        >
          <Search size={18} />
        </button>
      </div>

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar — fixed on desktop, slide-out drawer on mobile */}
      <div className={`
        fixed inset-y-0 left-0 z-50 transform transition-transform duration-300 ease-in-out
        md:translate-x-0
        ${mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'}
      `}>
        <div className="relative h-full">
          {/* Mobile close button */}
          {mobileOpen && (
            <button
              onClick={() => setMobileOpen(false)}
              className="absolute top-3 right-3 z-10 p-1.5 rounded-lg hover:bg-accent transition-colors md:hidden"
              aria-label="Close menu"
            >
              <X size={16} />
            </button>
          )}
          <Sidebar collapsed={mobileOpen ? false : collapsed} onToggle={() => setCollapsed(!collapsed)} />
        </div>
      </div>

      {/* Main content — offset by sidebar width, scrolls independently */}
      <main className={`min-h-screen pt-14 md:pt-0 transition-[margin] duration-200 ${collapsed ? 'md:ml-16' : 'md:ml-60'}`}>
        {!online && (
          <div className="bg-amber-500/10 border-b border-amber-500/20 px-4 py-2 text-center text-sm text-amber-800 dark:text-amber-200 animate-fade-in">
            You appear to be offline. Some features may not work until your connection is restored.
          </div>
        )}
        <Breadcrumbs />
        <ErrorBoundary>
          <Outlet />
        </ErrorBoundary>
      </main>
      <NewUserOnboarding />
      <Toaster />
      <CommandPalette />
      <ScrollToTopButton />
      <WhatsNew />
      <KeyboardShortcutsHelp />
    </div>
  );
}
