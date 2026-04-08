import { useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from './stores/authStore';
import ErrorBoundary from './components/common/ErrorBoundary';

// Eagerly loaded — needed on first paint for every user
import AppLayout from './components/layout/AppLayout';

// Lazy loaded — split into separate chunks
const AuthPage = lazy(() => import('./components/auth/AuthPage'));
const LandingPage = lazy(() => import('./pages/LandingPage'));
const FeaturesPage = lazy(() => import('./pages/landing/FeaturesPage'));
const HowItWorksPage = lazy(() => import('./pages/landing/HowItWorksPage'));
const PricingPage = lazy(() => import('./pages/landing/PricingPage'));
const DashboardPage = lazy(() => import('./pages/DashboardPage'));
const WorkflowsPage = lazy(() => import('./pages/WorkflowsPage'));
const WorkflowEditorPage = lazy(() => import('./pages/WorkflowEditorPage'));
const ApprovalsPage = lazy(() => import('./pages/ApprovalsPage'));
const CostControlPage = lazy(() => import('./pages/CostControlPage'));
const TemplatesPage = lazy(() => import('./pages/TemplatesPage'));
const MemoryPage = lazy(() => import('./pages/MemoryPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const ConnectionsPage = lazy(() => import('./pages/ConnectionsPage'));
const ChatbotsPage = lazy(() => import('./pages/ChatbotsPage'));
const ChatbotEditorPage = lazy(() => import('./pages/ChatbotEditorPage'));
const AgentsPage = lazy(() => import('./pages/AgentsPage'));
const AgentEditorPage = lazy(() => import('./pages/AgentEditorPage'));
const TablesPage = lazy(() => import('./pages/TablesPage'));
const TableEditorPage = lazy(() => import('./pages/TableEditorPage'));
const FormsPage = lazy(() => import('./pages/FormsPage'));
const FormBuilderPage = lazy(() => import('./pages/FormBuilderPage'));
const AuditPage = lazy(() => import('./pages/AuditPage'));
const DeployPage = lazy(() => import('./pages/DeployPage'));
const DocsLayout = lazy(() => import('./pages/docs/DocsLayout'));
const GettingStarted = lazy(() => import('./pages/docs/GettingStarted'));
const WorkflowBuilder = lazy(() => import('./pages/docs/WorkflowBuilder'));
const HumanInTheLoop = lazy(() => import('./pages/docs/HumanInTheLoop'));
const CostControlDocs = lazy(() => import('./pages/docs/CostControl'));
const APIReference = lazy(() => import('./pages/docs/APIReference'));
const IntegrationsDocs = lazy(() => import('./pages/docs/Integrations'));
const TemplatesDocs = lazy(() => import('./pages/docs/Templates'));

function Spinner() {
  return (
    <div className="flex items-center justify-center h-screen bg-[#050508]">
      <div className="w-8 h-8 border-2 border-zinc-500 border-t-transparent rounded-full animate-spin" />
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
  // Allow guest/demo users to access login page so they can create a real account
  if (user && !user.isGuest) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function AppInit({ children }: { children: React.ReactNode }) {
  const init = useAuthStore((s) => s.init);

  useEffect(() => {
    const cleanup = init();
    return cleanup;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return <>{children}</>;
}

export default function App() {
  return (
    <ErrorBoundary>
    <BrowserRouter>
      <ScrollToTop />
      <AppInit>
        <Suspense fallback={<Spinner />}>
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
              <Route path="chatbots" element={<ChatbotsPage />} />
              <Route path="agents" element={<AgentsPage />} />
              <Route path="tables" element={<TablesPage />} />
              <Route path="forms" element={<FormsPage />} />
              <Route path="audit" element={<AuditPage />} />
              <Route path="deploy" element={<DeployPage />} />
            </Route>

            <Route path="/workflows/:id" element={<ProtectedRoute><WorkflowEditorPage /></ProtectedRoute>} />
            <Route path="/chatbots/:id" element={<ProtectedRoute><ChatbotEditorPage /></ProtectedRoute>} />
            <Route path="/agents/:id" element={<ProtectedRoute><AgentEditorPage /></ProtectedRoute>} />
            <Route path="/tables/:id" element={<ProtectedRoute><TableEditorPage /></ProtectedRoute>} />
            <Route path="/forms/:id" element={<ProtectedRoute><FormBuilderPage /></ProtectedRoute>} />

            {/* Documentation pages */}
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
        </Suspense>
      </AppInit>
    </BrowserRouter>
    </ErrorBoundary>
  );
}
