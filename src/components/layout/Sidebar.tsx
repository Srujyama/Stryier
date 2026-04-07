import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, GitBranch, Shield, DollarSign, BookTemplate,
  LogOut, ExternalLink, Database, Plug, Settings, ChevronsLeft, ChevronsRight,
  MoreHorizontal, HelpCircle, Sun, Moon, PlayCircle, MessageSquare, Cpu, Table2, FileText, ClipboardList,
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
  { to: '/approvals', icon: Shield, label: 'Approvals' },
  { to: '/costs', icon: DollarSign, label: 'Cost Control' },
];

const secondaryNav = [
  { to: '/memory', icon: Database, label: 'Memory', badge: 'New' },
  { to: '/templates', icon: BookTemplate, label: 'Templates' },
  { to: '/connections', icon: Plug, label: 'Connections' },
  { to: '/audit', icon: ClipboardList, label: 'Audit Trail' },
];

interface SidebarProps {
  collapsed: boolean;
  onToggle: () => void;
}

function ThemeToggle({ collapsed }: { collapsed: boolean }) {
  const { theme, toggleTheme } = useThemeStore();
  const btn = (
    <Button variant="ghost" size="icon" className="h-8 flex-1" onClick={toggleTheme}>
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
  const link = (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-all duration-150',
          isActive
            ? 'bg-sidebar-accent text-sidebar-accent-foreground'
            : 'text-sidebar-foreground hover:text-foreground hover:bg-sidebar-accent/50',
          collapsed && 'justify-center px-2',
        )
      }
    >
      <Icon size={18} className="shrink-0" />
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
          'flex flex-col min-h-screen bg-sidebar border-r border-sidebar-border transition-all duration-200',
          collapsed ? 'w-16' : 'w-60',
        )}
      >
        {/* Logo */}
        <div className={cn('flex items-center h-14 px-3 shrink-0', collapsed ? 'justify-center' : 'gap-2.5')}>
          <LogoIcon size={collapsed ? 24 : 26} />
          {!collapsed && (
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground truncate">Stryda</p>
              <p className="text-[10px] text-muted-foreground truncate">AI Workflows</p>
            </div>
          )}
        </div>

        <Separator />

        {/* Guest banner */}
        {isGuest && !collapsed && (
          <div className="mx-3 mt-3 bg-primary/10 border border-primary/20 rounded-lg p-3">
            <p className="text-xs text-primary font-medium">Demo Mode</p>
            <p className="text-[10px] text-muted-foreground mt-0.5">Exploring with sample data</p>
          </div>
        )}

        {/* Main nav */}
        <nav className="flex-1 px-2 py-3 space-y-1">
          {!collapsed && <p className="px-3 pb-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Main</p>}
          {mainNav.map(item => <NavItem key={item.to} {...item} collapsed={collapsed} />)}

          <div className="py-2"><Separator /></div>

          {!collapsed && <p className="px-3 pb-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-widest">Tools</p>}
          {secondaryNav.map(item => <NavItem key={item.to} {...item} collapsed={collapsed} />)}

          <div className="py-2"><Separator /></div>

          <NavItem to="/settings" icon={Settings} label="Settings" collapsed={collapsed} />
        </nav>

        {/* Upgrade CTA */}
        {isGuest && !collapsed && (
          <div className="mx-3 mb-3">
            <div className="bg-gradient-to-br from-primary/20 to-primary/10 border border-primary/20 rounded-lg p-4">
              <p className="text-sm font-semibold text-foreground">Upgrade to Pro</p>
              <p className="text-[10px] text-muted-foreground mt-0.5 mb-3">Unlimited workflows, 10k runs</p>
              <Button size="sm" className="w-full" onClick={() => navigate('/login')}>
                Sign up free <ExternalLink size={12} />
              </Button>
            </div>
          </div>
        )}
        {!isGuest && !collapsed && (
          <div className="mx-3 mb-3">
            <div className="bg-gradient-to-br from-primary/20 to-primary/10 border border-primary/20 rounded-lg p-4">
              <p className="text-sm font-semibold text-foreground">Upgrade to Pro</p>
              <p className="text-[10px] text-muted-foreground mt-0.5 mb-3">Unlimited workflows, 10k runs</p>
              <Button size="sm" className="w-full" onClick={() => navigate('/settings?tab=billing')}>
                View plans <ExternalLink size={12} />
              </Button>
            </div>
          </div>
        )}

        <Separator />

        {/* User section */}
        <div className={cn('p-2 shrink-0', collapsed && 'flex justify-center')}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className={cn(
                'flex items-center gap-2 w-full rounded-lg p-2 hover:bg-accent transition-colors text-left',
                collapsed && 'justify-center p-1.5',
              )}>
                <Avatar className="h-8 w-8">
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
        <div className="p-2 shrink-0 border-t border-sidebar-border flex items-center gap-1">
          <ThemeToggle collapsed={collapsed} />
          <Button variant="ghost" size="icon" className="h-8 flex-1" onClick={onToggle}>
            {collapsed ? <ChevronsRight size={14} /> : <ChevronsLeft size={14} />}
          </Button>
        </div>
      </aside>
    </TooltipProvider>
  );
}
