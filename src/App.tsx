import { useEffect, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from './stores/authStore';
import ErrorBoundary from './components/common/ErrorBoundary';

// Eagerly loaded — needed on first paint for every user
import AppLayout from './components/layout/AppLayout';

// Lazy import with auto-reload on stale chunk 404.
// After deploy, old chunk hashes no longer exist. This catches the import error
// and forces a full page reload to get the new index.html with correct hashes.
function lazyLoad(factory: () => Promise<{ default: React.ComponentType<any> }>) {
  return lazy(() =>
    factory().catch((err) => {
      const reloaded = sessionStorage.getItem('chunk_reload');
      if (!reloaded) {
        sessionStorage.setItem('chunk_reload', '1');
        window.location.reload();
      }
      throw err;
    })
  );
}

// Lazy loaded — split into separate chunks
const AuthPage = lazyLoad(() => import('./components/auth/AuthPage'));
const LandingPage = lazyLoad(() => import('./pages/LandingPage'));
const FeaturesPage = lazyLoad(() => import('./pages/landing/FeaturesPage'));
const HowItWorksPage = lazyLoad(() => import('./pages/landing/HowItWorksPage'));
const PricingPage = lazyLoad(() => import('./pages/landing/PricingPage'));
const DashboardPage = lazyLoad(() => import('./pages/DashboardPage'));
const WorkflowsPage = lazyLoad(() => import('./pages/WorkflowsPage'));
const WorkflowEditorPage = lazyLoad(() => import('./pages/WorkflowEditorPage'));
const ApprovalsPage = lazyLoad(() => import('./pages/ApprovalsPage'));
const CostControlPage = lazyLoad(() => import('./pages/CostControlPage'));
const TemplatesPage = lazyLoad(() => import('./pages/TemplatesPage'));
const MemoryPage = lazyLoad(() => import('./pages/MemoryPage'));
const SettingsPage = lazyLoad(() => import('./pages/SettingsPage'));
const ConnectionsPage = lazyLoad(() => import('./pages/ConnectionsPage'));
const ChatbotsPage = lazyLoad(() => import('./pages/ChatbotsPage'));
const ChatbotEditorPage = lazyLoad(() => import('./pages/ChatbotEditorPage'));
const AgentsPage = lazyLoad(() => import('./pages/AgentsPage'));
const AgentEditorPage = lazyLoad(() => import('./pages/AgentEditorPage'));
const TablesPage = lazyLoad(() => import('./pages/TablesPage'));
const TableEditorPage = lazyLoad(() => import('./pages/TableEditorPage'));
const FormsPage = lazyLoad(() => import('./pages/FormsPage'));
const FormBuilderPage = lazyLoad(() => import('./pages/FormBuilderPage'));
const AuditPage = lazyLoad(() => import('./pages/AuditPage'));
const DeployPage = lazyLoad(() => import('./pages/DeployPage'));
const ImportPage = lazyLoad(() => import('./pages/ImportPage'));
const BillingPage = lazyLoad(() => import('./pages/BillingPage'));
const DocsLayout = lazyLoad(() => import('./pages/docs/DocsLayout'));
const GettingStarted = lazyLoad(() => import('./pages/docs/GettingStarted'));
const WorkflowBuilder = lazyLoad(() => import('./pages/docs/WorkflowBuilder'));
const HumanInTheLoop = lazyLoad(() => import('./pages/docs/HumanInTheLoop'));
const CostControlDocs = lazyLoad(() => import('./pages/docs/CostControl'));
const APIReference = lazyLoad(() => import('./pages/docs/APIReference'));
const IntegrationsDocs = lazyLoad(() => import('./pages/docs/Integrations'));
const TemplatesDocs = lazy(() => import('./pages/docs/Templates'));
const MemoryDocs = lazyLoad(() => import('./pages/docs/MemoryDocs'));
const CrmPage = lazyLoad(() => import('./pages/CrmPage'));
const KnowledgePage = lazyLoad(() => import('./pages/KnowledgePage'));
const DashboardBuilderPage = lazyLoad(() => import('./pages/DashboardBuilderPage'));
const EmailPage = lazyLoad(() => import('./pages/EmailPage'));
const SchedulingPage = lazyLoad(() => import('./pages/SchedulingPage'));
const MarketplacePage = lazyLoad(() => import('./pages/MarketplacePage'));
const ApiGatewayPage = lazyLoad(() => import('./pages/ApiGatewayPage'));
const PoliciesPage = lazyLoad(() => import('./pages/PoliciesPage'));
const CompliancePage = lazyLoad(() => import('./pages/CompliancePage'));
const RiskPage = lazyLoad(() => import('./pages/RiskPage'));
const AiRegistryPage = lazyLoad(() => import('./pages/AiRegistryPage'));
const AgencyPage = lazyLoad(() => import('./pages/AgencyPage'));
const ConnectionsSetupPage = lazyLoad(() => import('./pages/ConnectionsSetupPage'));
const ScopeBuilderPage = lazyLoad(() => import('./pages/ScopeBuilderPage'));
const AgentDetailPage = lazyLoad(() => import('./pages/AgentDetailPage'));
const RunExplorerPage = lazyLoad(() => import('./pages/RunExplorerPage'));
const VerifyPage = lazyLoad(() => import('./pages/VerifyPage'));
const AgentRegistrationPage = lazyLoad(() => import('./pages/AgentRegistrationPage'));
const DataExplorerPage = lazyLoad(() => import('./pages/DataExplorerPage'));

function Spinner() {
  return (
    <div className="flex items-center justify-center h-screen bg-background">
      <div className="w-8 h-8 border-2 border-muted-foreground/30 border-t-primary rounded-full animate-spin" />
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
            <Route path="/agencies" element={<AgencyPage />} />
            <Route path="/verify" element={<VerifyPage />} />
            <Route path="/verify/:certId" element={<VerifyPage />} />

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
              <Route path="import" element={<ImportPage />} />
              <Route path="billing" element={<BillingPage />} />
              <Route path="crm" element={<CrmPage />} />
              <Route path="knowledge" element={<KnowledgePage />} />
              <Route path="dashboard-builder" element={<DashboardBuilderPage />} />
              <Route path="email" element={<EmailPage />} />
              <Route path="scheduling" element={<SchedulingPage />} />
              <Route path="marketplace" element={<MarketplacePage />} />
              <Route path="api-gateway" element={<ApiGatewayPage />} />
              <Route path="policies" element={<PoliciesPage />} />
              <Route path="compliance" element={<CompliancePage />} />
              <Route path="risk" element={<RiskPage />} />
              <Route path="ai-registry" element={<AiRegistryPage />} />
              <Route path="connections/setup" element={<ConnectionsSetupPage />} />
              <Route path="scopes/new" element={<ScopeBuilderPage />} />
              <Route path="scopes/:id/edit" element={<ScopeBuilderPage />} />
              <Route path="agents/new" element={<AgentRegistrationPage />} />
              <Route path="agents/:id/governance" element={<AgentDetailPage />} />
              <Route path="runs" element={<RunExplorerPage />} />
              <Route path="data-explorer" element={<DataExplorerPage />} />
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
              <Route path="memory" element={<MemoryDocs />} />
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
