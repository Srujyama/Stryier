import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import {
  BookOpen,
  Blocks,
  UserCheck,
  DollarSign,
  Code2,
  Plug,
  LayoutTemplate,
  ChevronRight,
  ArrowLeft,
  Search,
  ExternalLink,
  MessageSquare,
  Bot,
  Database,
  Table2,
  FileText,
  Lightbulb,
  Layers,
  Menu,
  X,
  Brain,
  Workflow,
  Shield,
  Rocket,
} from 'lucide-react';
import clsx from 'clsx';
import { useState, useEffect } from 'react';
import { LogoIcon } from '../../components/common/Logo';

interface SidebarItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  end?: boolean;
  badge?: string;
}

interface SidebarSection {
  title: string;
  items: SidebarItem[];
}

const sidebarSections: SidebarSection[] = [
  {
    title: 'Getting Started',
    items: [
      { to: '/docs', label: 'Introduction', icon: BookOpen, end: true },
    ],
  },
  {
    title: 'Governance',
    items: [
      { to: '/docs/policy-engine', label: 'Policy Engine', icon: Shield },
      { to: '/docs/workflow-builder', label: 'Workflows & Policies', icon: Blocks },
      { to: '/docs/human-in-the-loop', label: 'Approval Gates', icon: UserCheck },
      { to: '/docs/cost-control', label: 'Cost Governance', icon: DollarSign },
      { to: '/docs/memory', label: 'Agent Memory', icon: Brain },
    ],
  },
  {
    title: 'Compliance',
    items: [
      { to: '/docs/compliance', label: 'Compliance Frameworks', icon: Shield },
      { to: '/docs/ai-registry', label: 'AI System Registry', icon: Layers },
      { to: '/docs/risk', label: 'Risk Assessment', icon: FileText },
    ],
  },
  {
    title: 'Platforms',
    items: [
      { to: '/docs/platforms', label: 'Zapier, n8n, Make, ElevenLabs, Gumloop', icon: Plug },
    ],
  },
  {
    title: 'Reference',
    items: [
      { to: '/docs/api', label: 'API Reference', icon: Code2 },
      { to: '/docs/integrations', label: 'Integrations', icon: Plug },
      { to: '/docs/templates', label: 'Templates', icon: LayoutTemplate },
    ],
  },
];

function SidebarLink({
  to,
  label,
  icon: Icon,
  end,
  badge,
  onClick,
}: {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  end?: boolean;
  badge?: string;
  onClick?: () => void;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onClick}
      className={({ isActive }) =>
        clsx(
          'group flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg transition-all duration-200 relative',
          isActive
            ? 'bg-violet-500/10 text-foreground font-medium shadow-sm'
            : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
        )
      }
    >
      {({ isActive }) => (
        <>
          {isActive && (
            <div className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-violet-500 rounded-r-full" />
          )}
          <Icon size={16} className={clsx('shrink-0 transition-colors', isActive ? 'text-violet-400' : 'text-muted-foreground group-hover:text-foreground')} />
          <span className="flex-1">{label}</span>
          {badge && (
            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">
              {badge}
            </span>
          )}
        </>
      )}
    </NavLink>
  );
}

export default function DocsLayout() {
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileOpen, setMobileOpen] = useState(false);
  const location = useLocation();

  // Close mobile sidebar on route change
  useEffect(() => {
    setMobileOpen(false);
  }, [location.pathname]);

  const breadcrumbLabel = sidebarSections
    .flatMap((s) => s.items)
    .find((item) => {
      if (item.end) return location.pathname === item.to;
      return location.pathname.startsWith(item.to);
    })?.label ?? 'Docs';

  const sidebarContent = (
    <nav className="h-full overflow-y-auto py-6 px-4 space-y-6 scrollbar-thin">
      {sidebarSections.map((section, sectionIndex) => (
        <div key={section.title}>
          {sectionIndex > 0 && (
            <div className="mx-3 mb-3 border-t border-border" />
          )}
          <h4 className="px-3 mb-2 text-[11px] font-semibold text-muted-foreground uppercase tracking-widest">
            {section.title}
          </h4>
          <div className="space-y-0.5">
            {section.items.map((item) => (
              <SidebarLink
                key={item.to}
                {...item}
                onClick={() => setMobileOpen(false)}
              />
            ))}
          </div>
        </div>
      ))}

      {/* Bottom actions */}
      <div className="border-t border-border pt-4 space-y-1">
        <Link
          to="/dashboard"
          className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted/50 transition-colors"
        >
          <Rocket size={14} />
          Dashboard
        </Link>
        <Link
          to="/"
          className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted/50 transition-colors"
        >
          <ArrowLeft size={14} />
          Back to home
        </Link>
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen bg-background">
      {/* Top bar */}
      <header className="sticky top-0 z-50 border-b border-border bg-background/80 backdrop-blur-xl supports-[backdrop-filter]:bg-background/60">
        <div className="max-w-[90rem] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {/* Mobile menu toggle */}
            <button
              onClick={() => setMobileOpen(!mobileOpen)}
              className="lg:hidden p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
              aria-label="Toggle sidebar"
            >
              {mobileOpen ? <X size={20} /> : <Menu size={20} />}
            </button>

            <Link to="/" className="flex items-center gap-2 group">
              <LogoIcon size={24} />
              <span className="text-base font-bold tracking-tight text-foreground">Stryda</span>
            </Link>
            <span className="text-muted-foreground/40 text-sm select-none">/</span>
            <span className="text-sm font-medium text-muted-foreground">Docs</span>
            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-violet-500/10 text-violet-400 rounded-full">
              v3.0
            </span>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative hidden md:block">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/60" />
              <input
                type="text"
                placeholder="Search docs..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search documentation"
                className="w-56 lg:w-64 pl-9 pr-12 py-1.5 text-sm border border-border rounded-lg bg-muted/30 text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:ring-2 focus:ring-violet-500/40 focus:border-violet-500/40 transition-all"
              />
              <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium text-muted-foreground/60 bg-muted/50 border border-border rounded px-1.5 py-0.5 font-mono">
                /
              </kbd>
            </div>
            <Link
              to="/dashboard"
              className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              <span className="hidden sm:inline">Go to app</span>
              <ExternalLink size={13} />
            </Link>
          </div>
        </div>
      </header>

      <div className="max-w-[90rem] mx-auto flex relative">
        {/* Mobile sidebar overlay */}
        {mobileOpen && (
          <div
            className="fixed inset-0 z-40 bg-black/60 lg:hidden"
            onClick={() => setMobileOpen(false)}
          />
        )}

        {/* Sidebar - desktop */}
        <aside className="hidden lg:block w-64 shrink-0 border-r border-border">
          <div className="sticky top-14 h-[calc(100vh-3.5rem)]">
            {sidebarContent}
          </div>
        </aside>

        {/* Sidebar - mobile */}
        <aside
          className={clsx(
            'fixed top-14 left-0 z-50 w-72 h-[calc(100vh-3.5rem)] bg-background border-r border-border transition-transform duration-300 ease-in-out lg:hidden',
            mobileOpen ? 'translate-x-0' : '-translate-x-full'
          )}
        >
          {sidebarContent}
        </aside>

        {/* Main content */}
        <main className="flex-1 min-w-0">
          {/* Breadcrumb */}
          <div className="border-b border-border px-4 sm:px-8 py-3">
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Link to="/docs" className="hover:text-foreground transition-colors">
                Docs
              </Link>
              {breadcrumbLabel !== 'Introduction' && breadcrumbLabel !== 'Docs' && (
                <>
                  <ChevronRight size={13} className="text-muted-foreground/40" />
                  <span className="text-foreground font-medium">{breadcrumbLabel}</span>
                </>
              )}
            </div>
          </div>

          {/* Page content */}
          <div className="px-4 sm:px-8 py-8 sm:py-10 max-w-4xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
