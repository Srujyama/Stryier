import { Outlet, useLocation } from 'react-router-dom';
import { useState, useEffect } from 'react';
import { Menu, X } from 'lucide-react';
import Sidebar from './Sidebar';
import DemoTour from '../common/DemoTour';
import NewUserOnboarding from '../common/NewUserOnboarding';
import DemoUpgradePrompt from '../common/DemoUpgradePrompt';
import { LogoIcon } from '../common/Logo';

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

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
    <div className="flex min-h-screen bg-background">
      {/* Mobile header bar */}
      <div className="fixed top-0 left-0 right-0 z-40 flex items-center h-14 px-4 border-b border-border bg-background md:hidden">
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

      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/40 md:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar - desktop: static, mobile: slide-out drawer */}
      <div className={`
        fixed inset-y-0 left-0 z-50 transform transition-transform duration-300 ease-in-out md:relative md:translate-x-0 md:transform-none
        ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}
      `}>
        <div className="relative">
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

      <main className="flex-1 overflow-auto pt-14 md:pt-0">
        <Outlet />
      </main>
      {/* Guest users see DemoTour; new authenticated users see onboarding */}
      <DemoTour />
      <NewUserOnboarding />
      <DemoUpgradePrompt />
    </div>
  );
}
