import { NavLink, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard, GitBranch, Shield, DollarSign, BookTemplate,
  LogOut, ExternalLink, Database, Plug, Settings, ChevronsLeft, ChevronsRight,
  MoreHorizontal, HelpCircle, Sun, Moon, PlayCircle, MessageSquare, Cpu, Table2, FileText, ClipboardList, CreditCard, ArrowLeftRight,
  Users, BookOpen, BarChart3, Mail, Calendar, Store, Globe,
} from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import { LogoIcon } from '../common/Logo';
import { Button } from '../ui/button';
import { Badge } from '../ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '../ui/avatar';
import { Separator } from '../ui/separator';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../ui/tooltip';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem,
  DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from '../ui/dropdown-menu';
import { cn } from '../../lib/utils';
import { useThemeStore } from '../../stores/themeStore';

const mainNav = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard' },
  { to: '/workflows', icon: GitBranch, label: 'Workflows' },
  { to: '/chatbots', icon: MessageSquare, label: 'Chatbots' },
  { to: '/agents', icon: Cpu, label: 'Agents' },
  { to: '/tables', icon: Table2, label: 'Tables' },
  { to: '/forms', icon: FileText, label: 'Forms' },
  { to: '/import', icon: ArrowLeftRight, label: 'Import' },
  { to: '/crm', icon: Users, label: 'CRM' },
  { to: '/knowledge', icon: BookOpen, label: 'Knowledge' },
  { to: '/dashboard-builder', icon: BarChart3, label: 'Dashboards' },
  { to: '/email', icon: Mail, label: 'Email' },
  { to: '/scheduling', icon: Calendar, label: 'Scheduling' },
  { to: '/marketplace', icon: Store, label: 'Marketplace' },
  { to: '/api-gateway', icon: Globe, label: 'API Gateway' },
  { to: '/approvals', icon: Shield, label: 'Approvals' },
  { to: '/costs', icon: DollarSign, label: 'Cost Control' },
];

const secondaryNav = [
  { to: '/memory', icon: Database, label: 'Memory' },
  { to: '/templates', icon: BookTemplate, label: 'Templates' },
  { to: '/connections', icon: Plug, label: 'Connections' },
  { to: '/audit', icon: ClipboardList, label: 'Audit Trail' },
  { to: '/billing', icon: CreditCard, label: 'Billing' },
];

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

function ThemeToggle({ collapsed }: { collapsed: boolean }) {
  const { theme, toggleTheme } = useThemeStore();
  const btn = (
    <Button variant="ghost" size="icon" className="h-7 flex-1" onClick={toggleTheme}>
      {theme === 'light' ? <Moon size={14} /> : <Sun size={14} />}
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

function NavItem({ to, icon: Icon, label, badge: badgeText, collapsed }: { to: string; icon: typeof LayoutDashboard; label: string; badge?: string; collapsed: boolean }) {
  const location = useLocation();
  // For links with query params (e.g. /settings?tab=billing), check manually
  const hasQuery = to.includes('?');
  const manualActive = hasQuery && location.pathname + location.search === to;

  const link = (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 px-3 py-[5px] rounded-lg text-[13px] font-medium transition-all duration-150',
          (hasQuery ? manualActive : isActive)
            ? 'bg-sidebar-accent text-sidebar-accent-foreground'
            : 'text-sidebar-foreground hover:text-foreground hover:bg-sidebar-accent/50',
          collapsed && 'justify-center px-2',
        )
      }
    >
      <Icon size={16} className="shrink-0" />
      {!collapsed && (
        <>
          <span className="flex-1 truncate">{label}</span>
          {badgeText && <Badge variant="info" className="text-[10px] px-1.5 py-0">{badgeText}</Badge>}
        </>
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

export default function Sidebar({ collapsed, onToggle }: SidebarProps) {
  const { logout, user } = useAuthStore();
  const navigate = useNavigate();
  const isGuest = user?.isGuest;

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <TooltipProvider delayDuration={0}>
      <aside
        className={cn(
          'flex flex-col h-screen sticky top-0 bg-sidebar border-r border-sidebar-border transition-all duration-200',
          collapsed ? 'w-16' : 'w-60',
        )}
      >
        {/* Logo */}
        <div className={cn('flex items-center h-11 px-3 shrink-0', collapsed ? 'justify-center' : 'gap-2.5')}>
          <LogoIcon size={collapsed ? 22 : 24} />
          {!collapsed && (
            <p className="text-sm font-semibold text-foreground truncate">Stryda</p>
          )}
        </div>

        <Separator />

        {/* All nav items — compact, no scroll */}
        <nav className="flex-1 px-2 py-1.5 space-y-px overflow-hidden">
          {mainNav.map(item => <NavItem key={item.to} {...item} collapsed={collapsed} />)}

          <div className="py-0.5"><Separator /></div>

          {secondaryNav.map(item => <NavItem key={item.to} {...item} collapsed={collapsed} />)}

          <div className="py-0.5"><Separator /></div>

          <NavItem to="/settings" icon={Settings} label="Settings" collapsed={collapsed} />
        </nav>

        {/* Compact upgrade — only for free plan users */}
        {isGuest && !collapsed && (
          <div className="px-3 pb-1">
            <Button size="sm" className="w-full h-7 text-xs" variant="outline" onClick={() => navigate('/login')}>
              Sign up free <ExternalLink size={11} />
            </Button>
          </div>
        )}
        {!isGuest && !collapsed && (
          <div className="px-3 pb-1">
            <Button size="sm" className="w-full h-7 text-xs bg-primary hover:bg-primary/90 text-primary-foreground transition-colors" onClick={() => navigate('/billing')}>
              Upgrade plan
            </Button>
          </div>
        )}

        {/* User section */}
        <div className={cn('px-2 py-1 shrink-0', collapsed && 'flex justify-center')}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className={cn(
                'flex items-center gap-2 w-full rounded-lg p-1.5 hover:bg-accent transition-colors text-left',
                collapsed && 'justify-center p-1.5',
              )}>
                <Avatar className="h-7 w-7">
                  {user?.photoURL && <AvatarImage src={user.photoURL} />}
                  <AvatarFallback>{(user?.name || user?.email || 'G')[0].toUpperCase()}</AvatarFallback>
                </Avatar>
                {!collapsed && (
                  <>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-foreground truncate">{user?.name || 'Guest'}</p>
                      <p className="text-[10px] text-muted-foreground truncate">{isGuest ? 'Demo account' : user?.email}</p>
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
                  <p className="text-xs text-muted-foreground font-normal">{isGuest ? 'Demo account' : user?.email}</p>
                </div>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => navigate('/settings')}>
                <Settings size={14} /> Settings
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => navigate('/docs')}>
                <HelpCircle size={14} /> Documentation
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => { import('../common/DemoTour').then(m => m.resetAllTours()); window.location.reload(); }}>
                <PlayCircle size={14} /> Replay tour
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={handleLogout} className="text-destructive focus:text-destructive">
                <LogOut size={14} /> {isGuest ? 'Exit demo' : 'Sign out'}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {/* Theme toggle + Collapse */}
        <div className="px-2 py-1 shrink-0 border-t border-sidebar-border flex items-center gap-1">
          <ThemeToggle collapsed={collapsed} />
          <Button variant="ghost" size="icon" className="h-7 flex-1" onClick={onToggle}>
            {collapsed ? <ChevronsRight size={14} /> : <ChevronsLeft size={14} />}
          </Button>
        </div>
      </aside>
    </TooltipProvider>
  );
}
