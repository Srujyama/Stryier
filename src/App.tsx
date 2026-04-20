import { useEffect, useState, lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from './stores/authStore';
import { authedFetch } from './lib/authedFetch';
import { isDocsHost, DOCS_HOST } from './lib/docsHost';
import ErrorBoundary from './components/common/ErrorBoundary';

// Eagerly loaded — needed on first paint for every user
import AppLayout from './components/layout/AppLayout';

// Lazy import with auto-reload on stale chunk 404.
// After deploy, old chunk hashes no longer exist. This catches the import error
// and forces a full page reload to get the new index.html with correct hashes.
function lazyLoad(factory: () => Promise<{ default: React.ComponentType<Record<string, unknown>> }>) {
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
const AuditPage = lazyLoad(() => import('./pages/AuditPage'));
const BillingPage = lazyLoad(() => import('./pages/BillingPage'));
const PoliciesPage = lazyLoad(() => import('./pages/PoliciesPage'));
const CompliancePage = lazyLoad(() => import('./pages/CompliancePage'));
const RiskPage = lazyLoad(() => import('./pages/RiskPage'));
const AiRegistryPage = lazyLoad(() => import('./pages/AiRegistryPage'));
const OnboardingPage = lazyLoad(() => import('./pages/OnboardingPage'));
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

// Where to send an authenticated user who just hit a public route. Priority:
//   1. A one-shot intent flag (e.g. "start trial from pricing") stored in
//      sessionStorage before login — consumed once and cleared.
//   2. Cached decision from the MCP clients check (/onboarding vs /dashboard).
//   3. Fresh MCP clients probe → cached for the tab.
function PostLoginRedirect() {
  const [dest, setDest] = useState<string | null>(() => {
    // Consume one-shot intent (e.g. /billing after signup from pricing).
    const intent = sessionStorage.getItem('stryda_post_login_intent');
    if (intent) {
      sessionStorage.removeItem('stryda_post_login_intent');
      return intent;
    }
    return sessionStorage.getItem('stryda_post_login_dest');
  });

  useEffect(() => {
    if (dest) return;
    let cancelled = false;
    authedFetch<{ clients: unknown[] }>('/api/mcp/clients')
      .then((r) => {
        if (cancelled) return;
        const target = (r.clients || []).length === 0 ? '/onboarding' : '/dashboard';
        sessionStorage.setItem('stryda_post_login_dest', target);
        setDest(target);
      })
      .catch(() => {
        if (cancelled) return;
        // On error, fall back to dashboard — the old default — rather than
        // trapping the user on a spinner.
        setDest('/dashboard');
      });
    return () => { cancelled = true; };
  }, [dest]);

  if (!dest) return <Spinner />;
  return <Navigate to={dest} replace />;
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const user = useAuthStore((s) => s.user);
  const initializing = useAuthStore((s) => s.initializing);
  if (initializing) return <Spinner />;
  // Allow guest/demo users to access login page so they can create a real account
  if (user && !user.isGuest) return <PostLoginRedirect />;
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

// Hard redirect for visits to stryda.ai/docs/* — we want a single canonical
// home for documentation on docs.stryda.ai. Client-side hop is fine: the
// SPA fallback already serves the React bundle for /docs/*, and the redirect
// fires before anything below DocsLayout mounts.
function DocsDomainRedirect() {
  useEffect(() => {
    const { pathname, search, hash } = window.location;
    const suffix = pathname === '/docs' ? '' : pathname.replace(/^\/docs/, '');
    window.location.replace(`https://${DOCS_HOST}${suffix || '/'}${search}${hash}`);
  }, []);
  return <Spinner />;
}

export default function App() {
  const docsHost = isDocsHost();

  return (
    <ErrorBoundary>
    <BrowserRouter>
      <ScrollToTop />
      <AppInit>
        <Suspense fallback={<Spinner />}>
          {docsHost ? (
            // docs.stryda.ai — docs at root, everything else is 404.
            <Routes>
              <Route path="/" element={<DocsLayout />}>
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
          ) : (
          <Routes>
            {/* Public landing pages */}
            <Route path="/" element={<PublicRoute><LandingPage /></PublicRoute>} />
            <Route path="/features" element={<PublicRoute><FeaturesPage /></PublicRoute>} />
            <Route path="/how-it-works" element={<PublicRoute><HowItWorksPage /></PublicRoute>} />
            <Route path="/pricing" element={<PublicRoute><PricingPage /></PublicRoute>} />
            <Route path="/login" element={<PublicRoute><AuthPage variant="signin" /></PublicRoute>} />
            <Route path="/signup" element={<PublicRoute><AuthPage variant="signup" /></PublicRoute>} />
            <Route path="/verify" element={<VerifyPage />} />
            <Route path="/verify/:certId" element={<VerifyPage />} />

            {/* Protected app */}
            <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
              <Route path="dashboard" element={<DashboardPage />} />
              <Route path="approvals" element={<ApprovalsPage />} />
              <Route path="costs" element={<CostControlPage />} />
              <Route path="memory" element={<MemoryPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="audit" element={<AuditPage />} />
              <Route path="billing" element={<BillingPage />} />
              <Route path="policies" element={<PoliciesPage />} />
              <Route path="compliance" element={<CompliancePage />} />
              <Route path="risk" element={<RiskPage />} />
              <Route path="ai-registry" element={<AiRegistryPage />} />
              <Route path="onboarding" element={<OnboardingPage />} />
              {/* Legacy path — permanent redirect to the new onboarding. */}
              <Route path="connections/setup" element={<Navigate to="/onboarding" replace />} />
              <Route path="scopes/new" element={<ScopeBuilderPage />} />
              <Route path="scopes/:id/edit" element={<ScopeBuilderPage />} />
              <Route path="agents/new" element={<AgentRegistrationPage />} />
              <Route path="agents/:id/governance" element={<AgentDetailPage />} />
              <Route path="runs" element={<RunExplorerPage />} />
              <Route path="data-explorer" element={<DataExplorerPage />} />
            </Route>

            {/* Legacy /docs/* — send visitors to the docs subdomain. */}
            <Route path="/docs/*" element={<DocsDomainRedirect />} />
            <Route path="/docs" element={<DocsDomainRedirect />} />

            <Route path="*" element={<NotFoundPage />} />
          </Routes>
          )}
        </Suspense>
      </AppInit>
    </BrowserRouter>
    </ErrorBoundary>
  );
}
