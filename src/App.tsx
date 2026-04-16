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
// ── Active pages ──
const DashboardPage = lazyLoad(() => import('./pages/DashboardPage'));
const ApprovalsPage = lazyLoad(() => import('./pages/ApprovalsPage'));
const CostControlPage = lazyLoad(() => import('./pages/CostControlPage'));
const MemoryPage = lazyLoad(() => import('./pages/MemoryPage'));
const SettingsPage = lazyLoad(() => import('./pages/SettingsPage'));
// ARCHIVED — old workflow builder integrations (220+ apps), not governance
// const ConnectionsPage = lazyLoad(() => import('./pages/ConnectionsPage'));
const AuditPage = lazyLoad(() => import('./pages/AuditPage'));
const BillingPage = lazyLoad(() => import('./pages/BillingPage'));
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
const NotFoundPage = lazyLoad(() => import('./pages/NotFoundPage'));

// ── Docs ──
const DocsLayout = lazyLoad(() => import('./pages/docs/DocsLayout'));
const GettingStarted = lazyLoad(() => import('./pages/docs/GettingStarted'));
const APIReference = lazyLoad(() => import('./pages/docs/APIReference'));
const PolicyEngineDocs = lazyLoad(() => import('./pages/docs/PolicyEngine'));
const ComplianceDocs = lazyLoad(() => import('./pages/docs/ComplianceDocs'));
const AiRegistryDocs = lazyLoad(() => import('./pages/docs/AiRegistryDocs'));
const RiskDocs = lazyLoad(() => import('./pages/docs/RiskDocs'));
const PlatformGuides = lazyLoad(() => import('./pages/docs/PlatformGuides'));

// ── ARCHIVED — do not use until unarchived ──
// const WorkflowsPage = lazyLoad(() => import('./pages/WorkflowsPage'));
// const WorkflowEditorPage = lazyLoad(() => import('./pages/WorkflowEditorPage'));
// const ChatbotsPage = lazyLoad(() => import('./pages/ChatbotsPage'));
// const ChatbotEditorPage = lazyLoad(() => import('./pages/ChatbotEditorPage'));
// const TablesPage = lazyLoad(() => import('./pages/TablesPage'));
// const TableEditorPage = lazyLoad(() => import('./pages/TableEditorPage'));
// const FormsPage = lazyLoad(() => import('./pages/FormsPage'));
// const FormBuilderPage = lazyLoad(() => import('./pages/FormBuilderPage'));
// const TemplatesPage = lazyLoad(() => import('./pages/TemplatesPage'));
// const DeployPage = lazyLoad(() => import('./pages/DeployPage'));
// const ImportPage = lazyLoad(() => import('./pages/ImportPage'));
// const CrmPage = lazyLoad(() => import('./pages/CrmPage'));
// const KnowledgePage = lazyLoad(() => import('./pages/KnowledgePage'));
// const DashboardBuilderPage = lazyLoad(() => import('./pages/DashboardBuilderPage'));
// const EmailPage = lazyLoad(() => import('./pages/EmailPage'));
// const SchedulingPage = lazyLoad(() => import('./pages/SchedulingPage'));
// const MarketplacePage = lazyLoad(() => import('./pages/MarketplacePage'));
// const ApiGatewayPage = lazyLoad(() => import('./pages/ApiGatewayPage'));
// const WorkflowBuilder = lazyLoad(() => import('./pages/docs/WorkflowBuilder'));
// const HumanInTheLoop = lazyLoad(() => import('./pages/docs/HumanInTheLoop'));
// const CostControlDocs = lazyLoad(() => import('./pages/docs/CostControl'));
// const IntegrationsDocs = lazyLoad(() => import('./pages/docs/Integrations'));
// const TemplatesDocs = lazy(() => import('./pages/docs/Templates'));
// const MemoryDocs = lazyLoad(() => import('./pages/docs/MemoryDocs'));
// ── END ARCHIVED ──

function Spinner() {
  return (
    <div className="flex flex-col items-center justify-center h-screen bg-background gap-4">
      <div className="relative">
        <div className="w-10 h-10 border-2 border-muted/40 rounded-full" />
        <div className="absolute inset-0 w-10 h-10 border-2 border-transparent border-t-primary rounded-full animate-spin" />
      </div>
      <p className="text-xs text-muted-foreground/60 font-medium tracking-wide">Loading</p>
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
              <Route path="approvals" element={<ApprovalsPage />} />
              <Route path="costs" element={<CostControlPage />} />
              <Route path="memory" element={<MemoryPage />} />
              <Route path="settings" element={<SettingsPage />} />
              {/* ARCHIVED — old workflow builder integrations page */}
              <Route path="audit" element={<AuditPage />} />
              <Route path="billing" element={<BillingPage />} />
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

            {/* ARCHIVED routes — do not use until unarchived
            <Route path="workflows" element={<WorkflowsPage />} />
            <Route path="/workflows/:id" element={<ProtectedRoute><WorkflowEditorPage /></ProtectedRoute>} />
            <Route path="chatbots" element={<ChatbotsPage />} />
            <Route path="/chatbots/:id" element={<ProtectedRoute><ChatbotEditorPage /></ProtectedRoute>} />
            <Route path="tables" element={<TablesPage />} />
            <Route path="/tables/:id" element={<ProtectedRoute><TableEditorPage /></ProtectedRoute>} />
            <Route path="forms" element={<FormsPage />} />
            <Route path="/forms/:id" element={<ProtectedRoute><FormBuilderPage /></ProtectedRoute>} />
            <Route path="templates" element={<TemplatesPage />} />
            <Route path="deploy" element={<DeployPage />} />
            <Route path="import" element={<ImportPage />} />
            <Route path="crm" element={<CrmPage />} />
            <Route path="knowledge" element={<KnowledgePage />} />
            <Route path="dashboard-builder" element={<DashboardBuilderPage />} />
            <Route path="email" element={<EmailPage />} />
            <Route path="scheduling" element={<SchedulingPage />} />
            <Route path="marketplace" element={<MarketplacePage />} />
            <Route path="api-gateway" element={<ApiGatewayPage />} />
            END ARCHIVED */}

            {/* Documentation pages */}
            <Route path="/docs" element={<DocsLayout />}>
              <Route index element={<GettingStarted />} />
              <Route path="policy-engine" element={<PolicyEngineDocs />} />
              <Route path="compliance" element={<ComplianceDocs />} />
              <Route path="ai-registry" element={<AiRegistryDocs />} />
              <Route path="risk" element={<RiskDocs />} />
              <Route path="platforms" element={<PlatformGuides />} />
              <Route path="api" element={<APIReference />} />
            </Route>

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </Suspense>
      </AppInit>
    </BrowserRouter>
    </ErrorBoundary>
  );
}
