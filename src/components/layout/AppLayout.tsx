import { Outlet } from 'react-router-dom';
import { useState } from 'react';
import Sidebar from './Sidebar';
import DemoTour from '../common/DemoTour';
import NewUserOnboarding from '../common/NewUserOnboarding';
import DemoUpgradePrompt from '../common/DemoUpgradePrompt';

export default function AppLayout() {
  const [collapsed, setCollapsed] = useState(false);

  return (
    <div className="flex min-h-screen bg-background">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)} />
      <main className="flex-1 overflow-auto">
        <Outlet />
      </main>
      {/* Guest users see DemoTour; new authenticated users see onboarding */}
      <DemoTour />
      <NewUserOnboarding />
      <DemoUpgradePrompt />
    </div>
  );
}
