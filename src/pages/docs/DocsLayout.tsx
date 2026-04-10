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
} from 'lucide-react';
import clsx from 'clsx';
import { useState } from 'react';
import { LogoIcon } from '../../components/common/Logo';

interface SidebarItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  end?: boolean;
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
    title: 'Products',
    items: [
      { to: '/docs/workflow-builder', label: 'Workflows', icon: Blocks },
      { to: '/docs/human-in-the-loop', label: 'Human-in-the-Loop', icon: UserCheck },
      { to: '/docs/cost-control', label: 'Cost Control', icon: DollarSign },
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
}: {
  to: string;
  label: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  end?: boolean;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        clsx(
          'flex items-center gap-2.5 px-3 py-2 text-sm rounded-lg transition-all duration-200',
          isActive
            ? 'bg-muted text-foreground font-medium'
            : 'text-muted-foreground hover:text-foreground hover:bg-muted/30'
        )
      }
    >
      <Icon size={16} className="shrink-0" />
      {label}
    </NavLink>
  );
}

export default function DocsLayout() {
  const [searchQuery, setSearchQuery] = useState('');
  const location = useLocation();

  const breadcrumbLabel = sidebarSections
    .flatMap((s) => s.items)
    .find((item) => {
      if (item.end) return location.pathname === item.to;
      return location.pathname.startsWith(item.to);
    })?.label ?? 'Docs';

  return (
    <div className="min-h-screen bg-background">
      {/* Top bar */}
      <header className="sticky top-0 z-50 border-b border-border bg-background/90">
        <div className="max-w-[90rem] mx-auto px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link to="/" className="flex items-center gap-2 group">
              <LogoIcon size={24} />
              <span className="text-base font-bold tracking-tight text-foreground">Stryda</span>
            </Link>
            <span className="text-muted-foreground text-sm">/</span>
            <span className="text-sm font-medium text-muted-foreground">Documentation</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative hidden md:block">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input
                type="text"
                placeholder="Search docs..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-64 pl-9 pr-3 py-1.5 text-sm border border-border rounded-lg bg-muted/30 text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring focus:border-ring transition-all"
              />
              <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium text-muted-foreground bg-muted/30 border border-border rounded px-1.5 py-0.5">
                /
              </kbd>
            </div>
            <Link
              to="/dashboard"
              className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
            >
              Go to app
              <ExternalLink size={13} />
            </Link>
          </div>
        </div>
      </header>

      <div className="max-w-[90rem] mx-auto flex">
        {/* Sidebar */}
        <aside className="hidden lg:block w-64 shrink-0 border-r border-border">
          <nav className="sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto py-6 px-4 space-y-6">
            {sidebarSections.map((section) => (
              <div key={section.title}>
                <h4 className="px-3 mb-1.5 text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                  {section.title}
                </h4>
                <div className="space-y-0.5">
                  {section.items.map((item) => (
                    <SidebarLink key={item.to} {...item} />
                  ))}
                </div>
              </div>
            ))}

            <div className="border-t border-border pt-4">
              <Link
                to="/"
                className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground hover:text-foreground rounded-lg hover:bg-muted/30 transition-colors"
              >
                <ArrowLeft size={14} />
                Back to home
              </Link>
            </div>
          </nav>
        </aside>

        {/* Main content */}
        <main className="flex-1 min-w-0">
          {/* Breadcrumb */}
          <div className="border-b border-border px-8 py-3">
            <div className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <Link to="/docs" className="hover:text-foreground transition-colors">
                Docs
              </Link>
              {breadcrumbLabel !== 'Introduction' && breadcrumbLabel !== 'Docs' && (
                <>
                  <ChevronRight size={13} />
                  <span className="text-foreground">{breadcrumbLabel}</span>
                </>
              )}
            </div>
          </div>

          {/* Page content */}
          <div className="px-8 py-10 max-w-4xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
