import { useState, useEffect, useCallback, useRef } from 'react';
import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard, Shield, Boxes, ChevronsLeft, ChevronsRight,
  LogOut, Settings, MoreHorizontal, HelpCircle, Sun, Moon,
  ClipboardList, CreditCard, BookOpen, Users, Zap,
  ShieldCheck, AlertTriangle, ScrollText, Search, Sparkles,
  ChevronDown, Code,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { governance, qk } from '../../api/governance';
import { LogoIcon } from '../common/Logo';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { cn } from '../../lib/utils';
import { useThemeStore } from '../../stores/themeStore';
import StatusIndicator from '../common/StatusIndicator';

// --- Section definitions ---

// Keys into the dashboard-summary response — sidebar badge counts.
// A zero shows a small "0" badge to make empty areas legible at a glance;
// a non-zero count hides the badge entirely (the section is active, the
// user can tell from the page itself).
type CountKey =
  | 'active_scopes'
  | 'active_policies'
  | 'pending_escalations'
  | 'ledger_count'
  | 'risk_assessed';

interface NavItemDef {
  to: string;
  icon: typeof LayoutDashboard;
  label: string;
  badge?: string;
  countKey?: CountKey;
}

interface SectionDef {
  key: string;
  label: string;
  items: NavItemDef[];
}

const sections: SectionDef[] = [
  {
    key: 'overview',
    label: 'Overview',
    items: [
      { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
    ],
  },
  {
    key: 'govern',
    label: 'Govern',
    items: [
      { to: '/ai-registry', icon: Boxes, label: 'Agents' },
      { to: '/scopes', icon: Shield, label: 'Scopes', countKey: 'active_scopes' },
      { to: '/policies', icon: ScrollText, label: 'Policies', countKey: 'active_policies' },
      { to: '/approvals', icon: ClipboardList, label: 'Escalations', countKey: 'pending_escalations' },
    ],
  },
  {
    key: 'observe',
    label: 'Observe',
    items: [
      { to: '/audit', icon: BookOpen, label: 'Decisions', countKey: 'ledger_count' },
      { to: '/compliance', icon: ShieldCheck, label: 'Compliance' },
      { to: '/risk', icon: AlertTriangle, label: 'Risk', countKey: 'risk_assessed' },
    ],
  },
  {
    key: 'settings',
    label: 'Settings',
    items: [
      { to: '/register-agent', icon: Sparkles, label: 'MCP clients' },
      { to: '/developers', icon: Code, label: 'Developers' },
      { to: '/billing', icon: CreditCard, label: 'Billing' },
      { to: '/settings', icon: Settings, label: 'Account' },
    ],
  },
];

// --- localStorage helpers ---

const STORAGE_KEY = 'stryda-sidebar-sections';

function loadCollapsedSections(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // ignore
  }
  return {};
}

function saveCollapsedSections(state: Record<string, boolean>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
}

// --- Sub-components ---

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

function ThemeToggle({ collapsed }: { collapsed: boolean }) {
  const { theme, toggleTheme } = useThemeStore();
  const btn = (
    <Button variant="ghost" size="icon" className="h-7 flex-1 transition-colors duration-200" onClick={toggleTheme} aria-label={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}>
      {theme === 'light' ? <Moon size={14} aria-hidden="true" /> : <Sun size={14} aria-hidden="true" />}
    </Button>
  );
  if (collapsed) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>{btn}</TooltipTrigger>
        <TooltipContent side="right">{theme === 'light' ? 'Dark mode' : 'Light mode'}</TooltipContent>
      </Tooltip>
    );
  }
  return btn;
}

function NavItem({ to, icon: Icon, label, badge: badgeText, zeroBadge, collapsed }: NavItemDef & { zeroBadge?: boolean; collapsed: boolean }) {
  const location = useLocation();
  const hasQuery = to.includes('?');
  const manualActive = hasQuery && location.pathname + location.search === to;

  const link = (
    <NavLink
      to={to}
      aria-current={hasQuery ? (manualActive ? 'page' : undefined) : undefined}
      className={({ isActive }) => {
        const active = hasQuery ? manualActive : isActive;
        return cn(
          'group relative flex items-center gap-3 px-3 py-[6px] rounded-lg text-[13px] font-medium transition-all duration-200',
          active
            ? 'bg-sidebar-accent/60 text-sidebar-accent-foreground before:absolute before:left-0 before:top-1/2 before:-translate-y-1/2 before:h-4 before:w-[2px] before:rounded-full before:bg-primary'
            : 'text-sidebar-foreground hover:text-foreground hover:bg-sidebar-accent/40',
          collapsed && 'justify-center px-2',
        );
      }}
    >
      <Icon size={16} className="shrink-0" aria-hidden="true" />
      {!collapsed ? (
        <>
          <span className="flex-1 truncate">{label}</span>
          {badgeText && <Badge variant="info" className="text-[10px] px-1.5 py-0">{badgeText}</Badge>}
          {!badgeText && zeroBadge && (
            <span
              className="text-[10px] font-mono text-muted-foreground/60 tabular-nums"
              title="Empty — nothing here yet"
            >
              0
            </span>
          )}
        </>
      ) : (
        <span className="sr-only">{label}</span>
      )}
    </NavLink>
  );

  if (collapsed) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>{link}</TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    );
  }
  return link;
}

function CollapsibleSection({
  section,
  sidebarCollapsed,
  isOpen,
  onToggle,
  counts,
}: {
  section: SectionDef;
  sidebarCollapsed: boolean;
  isOpen: boolean;
  onToggle: () => void;
  counts: Partial<Record<CountKey, number>>;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const [maxHeight, setMaxHeight] = useState<string>(isOpen ? 'none' : '0px');

  useEffect(() => {
    if (!contentRef.current) return;
    if (isOpen) {
      // Expand: measure scroll height and set it, then switch to 'none' after transition
      const h = contentRef.current.scrollHeight;
      setMaxHeight(`${h}px`);
      const timer = setTimeout(() => setMaxHeight('none'), 220);
      return () => clearTimeout(timer);
    } else {
      // Collapse: set explicit height first so transition works, then set to 0
      const h = contentRef.current.scrollHeight;
      setMaxHeight(`${h}px`);
      // Force reflow before collapsing
      let rafOuter = 0;
      let rafInner = 0;
      rafOuter = requestAnimationFrame(() => {
        rafInner = requestAnimationFrame(() => {
          setMaxHeight('0px');
        });
      });
      return () => {
        cancelAnimationFrame(rafOuter);
        cancelAnimationFrame(rafInner);
      };
    }
  }, [isOpen]);

  // When sidebar is collapsed, show only icons in a flat list (no headers, no collapsing)
  if (sidebarCollapsed) {
    return (
      <div className="space-y-px">
        {section.items.map(item => (
          <NavItem
            key={item.to}
            {...item}
            zeroBadge={item.countKey ? counts[item.countKey] === 0 : false}
            collapsed
          />
        ))}
      </div>
    );
  }

  return (
    <div>
      {/* Section header */}
      <button
        onClick={onToggle}
        className="flex items-center w-full px-3 py-1.5 group cursor-pointer"
        aria-expanded={isOpen}
        aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${section.label} section`}
      >
        <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground/70 select-none">
          {section.label}
        </span>
        <ChevronDown
          size={12}
          className={cn(
            'ml-auto text-muted-foreground/50 transition-transform duration-200 opacity-0 group-hover:opacity-100',
            !isOpen && '-rotate-90',
          )}
        />
      </button>

      {/* Collapsible items */}
      <div
        ref={contentRef}
        className="overflow-hidden transition-[max-height] duration-200 ease-in-out"
        style={{ maxHeight }}
      >
        <div className="space-y-px">
          {section.items.map(item => (
            <NavItem
              key={item.to}
              {...item}
              zeroBadge={item.countKey ? counts[item.countKey] === 0 : false}
              collapsed={false}
            />
          ))}
        </div>
      </div>
    </div>
  );
}

// --- Main Sidebar ---

export default function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const { logout, user } = useAuthStore();
  const navigate = useNavigate();

  // Gate the Upgrade-plan CTA on empty accounts — MISSION.md + the
  // no-fake-data memory: a brand-new user who hasn't registered any MCP
  // clients or made any decisions shouldn't see a paywall push before
  // they've done anything. Shows once total_ai_systems ≥ 1 (which also
  // covers legacy accounts that had agents registered pre-pivot since
  // routes_registry backfills MCP clients into AISystemRegistry).
  const { data: dashboardSummary } = useQuery({
    queryKey: qk.dashboardSummary,
    queryFn: governance.dashboardSummary,
    // Don't spam the dashboard endpoint — sidebar just needs a rough
    // "does the user have anything" signal. Refetch on window focus
    // handles the "they just registered their first client" case.
    staleTime: 60_000,
  });
  const hasActivity = (dashboardSummary?.total_ai_systems ?? 0) > 0;

  // Sidebar badge counts. Only honest zero-counts become visible; a
  // positive count hides the badge entirely (page itself reveals activity).
  // Fields are `undefined` until the summary fetch resolves, which is the
  // correct "awaiting data" state — no badge rendered.
  const counts: Partial<Record<CountKey, number>> = {
    active_scopes: dashboardSummary?.active_scopes,
    active_policies: dashboardSummary?.active_policies,
    pending_escalations: dashboardSummary?.pending_escalations,
    ledger_count: dashboardSummary?.ledger_count,
    risk_assessed: dashboardSummary?.risk_assessed,
  };

  // Section collapse state: true = expanded, false = collapsed
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => {
    const saved = loadCollapsedSections();
    const initial: Record<string, boolean> = {};
    for (const s of sections) {
      // Default to expanded; saved state stores collapsed (false) sections
      initial[s.key] = saved[s.key] !== undefined ? saved[s.key] : true;
    }
    return initial;
  });

  const toggleSection = useCallback((key: string) => {
    setOpenSections(prev => {
      const next = { ...prev, [key]: !prev[key] };
      saveCollapsedSections(next);
      return next;
    });
  }, []);

  const handleLogout = async () => {
    await logout();
    // Full page nav so FastAPI serves the Astro marketing homepage at "/"
    // instead of staying inside the React SPA router.
    window.location.assign('/');
  };

  return (
    <TooltipProvider delayDuration={0}>
      <aside
        className={cn(
          'flex flex-col h-screen border-r border-sidebar-border transition-all duration-200 overflow-y-auto',
          collapsed ? 'w-16' : 'w-60',
        )}
        role="navigation"
        aria-label="Main navigation"
        style={{
          background: 'linear-gradient(180deg, hsl(var(--sidebar-background)) 0%, hsl(var(--sidebar-background) / 0.97) 100%)',
        }}
      >
        {/* Logo area - more spacious */}
        <div className={cn(
          'flex items-center h-14 px-3.5 shrink-0 border-b border-sidebar-border/50',
          collapsed ? 'justify-center' : 'gap-2.5',
        )}>
          <LogoIcon size={collapsed ? 22 : 24} />
          {!collapsed && (
            <p className="text-[15px] font-medium text-foreground truncate tracking-tight" style={{ fontFamily: 'var(--font-serif)' }}>Stryda</p>
          )}
        </div>

        {/* Nav sections */}
        <nav className="flex-1 px-2 py-2 space-y-2 overflow-y-auto overflow-x-hidden scrollbar-thin" aria-label="Sidebar menu">
          {sections.map((section) => (
            <CollapsibleSection
              key={section.key}
              section={section}
              sidebarCollapsed={collapsed}
              isOpen={openSections[section.key] ?? true}
              onToggle={() => toggleSection(section.key)}
              counts={counts}
            />
          ))}
        </nav>

        {/* Search shortcut hint */}
        {!collapsed ? (
          <div className="px-3 pb-1">
            <button
              onClick={() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))}
              className="flex items-center gap-2 w-full px-3 py-1.5 rounded-lg border border-border/60 text-xs text-muted-foreground hover:text-foreground hover:border-border transition-colors"
              aria-label="Open command palette"
            >
              <Search size={12} aria-hidden="true" />
              <span className="flex-1 text-left">Search...</span>
              <kbd className="text-[10px] font-mono bg-muted px-1 py-0.5 rounded">
                {navigator.platform?.includes('Mac') ? '\u2318' : 'Ctrl'}K
              </kbd>
            </button>
          </div>
        ) : (
          <div className="px-2 pb-1 flex justify-center">
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  onClick={() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true }))}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-sidebar-accent/40 transition-colors"
                  aria-label="Open command palette"
                >
                  <Search size={14} aria-hidden="true" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">Search ({navigator.platform?.includes('Mac') ? '\u2318' : 'Ctrl'}K)</TooltipContent>
            </Tooltip>
          </div>
        )}

        {/* Upgrade CTA — only surface once the user has at least one
            registered MCP client. No paywall push on empty accounts. */}
        {!collapsed && hasActivity && (
          <div className="px-3 pb-1.5">
            <Button size="sm" className="w-full h-7 text-xs bg-primary hover:bg-primary/90 text-primary-foreground transition-colors duration-200" onClick={() => navigate('/billing')}>
              Upgrade plan
            </Button>
          </div>
        )}

        {/* User section - subtle top border, more padding */}
        <div className={cn(
          'px-2 py-2 shrink-0 border-t border-sidebar-border/60',
          collapsed && 'flex justify-center',
        )}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className={cn(
                'flex items-center gap-2 w-full rounded-lg p-1.5 hover:bg-accent/50 transition-colors duration-200 text-left',
                collapsed && 'justify-center p-1.5',
              )} aria-label="User menu">
                <Avatar className="h-7 w-7">
                  {user?.photoURL && <AvatarImage src={user.photoURL} />}
                  <AvatarFallback>{(user?.name || user?.email || 'G')[0].toUpperCase()}</AvatarFallback>
                </Avatar>
                {!collapsed && (
                  <>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">{user?.name || 'Guest'}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{user?.email}</p>
                    </div>
                    <MoreHorizontal size={14} className="text-muted-foreground shrink-0" />
                  </>
                )}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent side={collapsed ? 'right' : 'top'} align="start" className="w-56">
              <DropdownMenuLabel>
                <div>
                  <p className="font-medium text-foreground">{user?.name || 'Guest'}</p>
                  <p className="text-xs text-muted-foreground font-normal">{user?.email}</p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate('/settings')}>
                <Settings size={14} /> Settings
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => { window.location.href = 'https://docs.stryda.ai'; }}>
                <HelpCircle size={14} /> Documentation
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
                <LogOut size={14} /> Sign out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Status + Theme toggle + Collapse */}
        <StatusIndicator collapsed={collapsed} />
        <div className="px-2 py-1.5 shrink-0 border-t border-sidebar-border/40 flex items-center gap-1">
          <ThemeToggle collapsed={collapsed} />
          <Button variant="ghost" size="icon" className="h-7 flex-1 transition-colors duration-200 hidden md:inline-flex" onClick={onToggle} aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
            {collapsed ? <ChevronsRight size={14} /> : <ChevronsLeft size={14} />}
          </Button>
        </div>
      </aside>
    </TooltipProvider>
  );
}
