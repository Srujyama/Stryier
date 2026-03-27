import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from './stores/authStore';
import AppLayout from './components/layout/AppLayout';
import AuthPage from './components/auth/AuthPage';
import LandingPage from './pages/LandingPage';
import FeaturesPage from './pages/landing/FeaturesPage';
import HowItWorksPage from './pages/landing/HowItWorksPage';
import PricingPage from './pages/landing/PricingPage';
import DashboardPage from './pages/DashboardPage';
import WorkflowsPage from './pages/WorkflowsPage';
import WorkflowEditorPage from './pages/WorkflowEditorPage';
import ApprovalsPage from './pages/ApprovalsPage';
import CostControlPage from './pages/CostControlPage';
import TemplatesPage from './pages/TemplatesPage';
import MemoryPage from './pages/MemoryPage';
import SettingsPage from './pages/SettingsPage';
import ConnectionsPage from './pages/ConnectionsPage';
import DocsLayout from './pages/docs/DocsLayout';
import GettingStarted from './pages/docs/GettingStarted';
import WorkflowBuilder from './pages/docs/WorkflowBuilder';
import HumanInTheLoop from './pages/docs/HumanInTheLoop';
import CostControlDocs from './pages/docs/CostControl';
import APIReference from './pages/docs/APIReference';
import IntegrationsDocs from './pages/docs/Integrations';
import TemplatesDocs from './pages/docs/Templates';

function Spinner() {
  return (
    <div className="flex items-center justify-center h-screen bg-[#050508]">
      <div className="w-8 h-8 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const initializing = useAuthStore((s) => s.initializing);
  if (initializing) return <Spinner />;
  if (!user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const initializing = useAuthStore((s) => s.initializing);
  if (initializing) return <Spinner />;
  if (user) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function AppInit({ children }: { children: React.ReactNode }) {
  const init = useAuthStore((s) => s.init);

  useEffect(() => {
    const cleanup = init();
    return cleanup;
  }, []); // Empty deps — init is module-level guarded, only runs once

  return <>{children}</>;
}

export default function App() {
  return (
    <BrowserRouter>
      <AppInit>
        <Routes>
          {/* Public landing pages */}
          <Route path="/" element={<PublicRoute><LandingPage /></PublicRoute>} />
          <Route path="/features" element={<PublicRoute><FeaturesPage /></PublicRoute>} />
          <Route path="/how-it-works" element={<PublicRoute><HowItWorksPage /></PublicRoute>} />
          <Route path="/pricing" element={<PublicRoute><PricingPage /></PublicRoute>} />
          <Route path="/login" element={<PublicRoute><AuthPage /></PublicRoute>} />

          {/* Protected app */}
          <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="workflows" element={<WorkflowsPage />} />
            <Route path="approvals" element={<ApprovalsPage />} />
            <Route path="costs" element={<CostControlPage />} />
            <Route path="templates" element={<TemplatesPage />} />
            <Route path="memory" element={<MemoryPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="connections" element={<ConnectionsPage />} />
          </Route>

          <Route path="/workflows/:id" element={<ProtectedRoute><WorkflowEditorPage /></ProtectedRoute>} />
          {/* Documentation pages (public, no auth required) */}
          <Route path="/docs" element={<DocsLayout />}>
            <Route index element={<GettingStarted />} />
            <Route path="workflow-builder" element={<WorkflowBuilder />} />
            <Route path="human-in-the-loop" element={<HumanInTheLoop />} />
            <Route path="cost-control" element={<CostControlDocs />} />
            <Route path="api" element={<APIReference />} />
            <Route path="integrations" element={<IntegrationsDocs />} />
            <Route path="templates" element={<TemplatesDocs />} />
          </Route>

          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppInit>
    </BrowserRouter>
  );
}
