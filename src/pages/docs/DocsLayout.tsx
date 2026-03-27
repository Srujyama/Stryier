import { NavLink, Outlet, Link, useLocation } from 'react-router-dom';
import {
  Zap,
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
} from 'lucide-react';
import clsx from 'clsx';
import { useState } from 'react';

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
    title: 'Core Concepts',
    items: [
      { to: '/docs/workflow-builder', label: 'Workflow Builder', icon: Blocks },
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
            ? 'bg-violet-500/10 text-violet-400 font-medium'
            : 'text-zinc-500 hover:text-white hover:bg-white/[0.04]'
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
    <div className="min-h-screen bg-[#050508]">
      {/* Top bar */}
      <header className="sticky top-0 z-50 border-b border-white/[0.06] bg-[#050508]/80 backdrop-blur-xl">
        <div className="max-w-[90rem] mx-auto px-6 h-14 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link to="/" className="flex items-center gap-2 group">
              <div className="w-7 h-7 bg-gradient-to-br from-violet-600 to-indigo-600 rounded-lg flex items-center justify-center">
                <Zap size={14} className="text-white" />
              </div>
              <span className="text-base font-bold tracking-tight text-white">Stryda</span>
            </Link>
            <span className="text-zinc-700 text-sm">/</span>
            <span className="text-sm font-medium text-zinc-500">Documentation</span>
          </div>

          <div className="flex items-center gap-3">
            <div className="relative hidden md:block">
              <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600" />
              <input
                type="text"
                placeholder="Search docs..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-64 pl-9 pr-3 py-1.5 text-sm border border-white/[0.06] rounded-lg bg-white/[0.03] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-violet-500/30 focus:border-violet-500/30 transition-all"
              />
              <kbd className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium text-zinc-600 bg-white/[0.04] border border-white/[0.06] rounded px-1.5 py-0.5">
                /
              </kbd>
            </div>
            <Link
              to="/dashboard"
              className="flex items-center gap-1.5 text-sm text-zinc-500 hover:text-violet-400 transition-colors"
            >
              Go to app
              <ExternalLink size={13} />
            </Link>
          </div>
        </div>
      </header>

      <div className="max-w-[90rem] mx-auto flex">
        {/* Sidebar */}
        <aside className="hidden lg:block w-64 shrink-0 border-r border-white/[0.04]">
          <nav className="sticky top-14 h-[calc(100vh-3.5rem)] overflow-y-auto py-6 px-4 space-y-6">
            {sidebarSections.map((section) => (
              <div key={section.title}>
                <h4 className="px-3 mb-1.5 text-xs font-semibold text-zinc-600 uppercase tracking-wider">
                  {section.title}
                </h4>
                <div className="space-y-0.5">
                  {section.items.map((item) => (
                    <SidebarLink key={item.to} {...item} />
                  ))}
                </div>
              </div>
            ))}

            <div className="border-t border-white/[0.04] pt-4">
              <Link
                to="/"
                className="flex items-center gap-2 px-3 py-2 text-sm text-zinc-600 hover:text-white rounded-lg hover:bg-white/[0.04] transition-colors"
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
          <div className="border-b border-white/[0.04] px-8 py-3">
            <div className="flex items-center gap-1.5 text-sm text-zinc-600">
              <Link to="/docs" className="hover:text-violet-400 transition-colors">
                Docs
              </Link>
              {breadcrumbLabel !== 'Introduction' && breadcrumbLabel !== 'Docs' && (
                <>
                  <ChevronRight size={13} />
                  <span className="text-zinc-400">{breadcrumbLabel}</span>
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
