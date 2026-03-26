import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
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

const log = (tag: string, ...args: unknown[]) => {
  const ts = new Date().toISOString().slice(11, 23);
  console.log(`%c[ROUTE ${ts}] ${tag}`, 'color: #60a5fa; font-weight: bold;', ...args);
};

function Spinner() {
  return (
    <div className="flex items-center justify-center h-screen bg-[#0a0a0f]">
      <div className="flex flex-col items-center gap-4">
        <div className="w-10 h-10 border-2 border-violet-500 border-t-transparent rounded-full animate-spin" />
        <p className="text-sm text-zinc-500">Loading...</p>
      </div>
    </div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const initializing = useAuthStore((s) => s.initializing);
  const location = useLocation();
  log('ProtectedRoute', location.pathname, { initializing, hasUser: !!user, uid: user?.uid });

  if (initializing) return <Spinner />;
  if (!user) {
    log('ProtectedRoute', 'No user, redirecting to /');
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const initializing = useAuthStore((s) => s.initializing);
  const location = useLocation();
  log('PublicRoute', location.pathname, { initializing, hasUser: !!user, uid: user?.uid });

  if (initializing) return <Spinner />;
  if (user) {
    log('PublicRoute', 'User exists, redirecting to /dashboard');
    return <Navigate to="/dashboard" replace />;
  }
  return <>{children}</>;
}

function AppInit({ children }: { children: React.ReactNode }) {
  const init = useAuthStore((s) => s.init);

  useEffect(() => {
    log('AppInit', 'Calling init()');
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
          </Route>

          <Route path="/workflows/:id" element={<ProtectedRoute><WorkflowEditorPage /></ProtectedRoute>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AppInit>
    </BrowserRouter>
  );
}
