import { NavLink, useNavigate } from 'react-router-dom';
import { LayoutDashboard, GitBranch, Shield, DollarSign, BookTemplate, LogOut, Zap, ExternalLink, Database, Plug, Settings } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import clsx from 'clsx';

const navItems = [
  { to: '/dashboard', icon: LayoutDashboard, label: 'Dashboard', badge: '' },
  { to: '/workflows', icon: GitBranch, label: 'Workflows', badge: '' },
  { to: '/approvals', icon: Shield, label: 'Approvals', badge: '' },
  { to: '/costs', icon: DollarSign, label: 'Cost Control', badge: '' },
  { to: '/memory', icon: Database, label: 'Memory', badge: 'New' },
  { to: '/templates', icon: BookTemplate, label: 'Templates', badge: '' },
  { to: '/connections', icon: Plug, label: 'Connections', badge: '' },
  { to: '/settings', icon: Settings, label: 'Settings', badge: '' },
];

export default function Sidebar() {
  const { logout, user } = useAuthStore();
  const navigate = useNavigate();
  const isGuest = user?.isGuest;

  const handleLogout = async () => {
    await logout();
    navigate('/');
  };

  return (
    <aside className="w-64 bg-[#0c0c14] text-white flex flex-col min-h-screen border-r border-white/5">
      <div className="p-5 pb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 bg-gradient-to-br from-violet-500 to-indigo-600 rounded-lg flex items-center justify-center shadow-lg shadow-violet-600/20">
            <Zap size={16} className="text-white" />
          </div>
          <div>
            <h1 className="text-base font-bold tracking-tight">Stryda</h1>
            <p className="text-[10px] text-zinc-600 tracking-wider uppercase">AI Workflow Platform</p>
          </div>
        </div>
      </div>

      {isGuest && (
        <div className="mx-3 mb-2 bg-violet-500/10 border border-violet-500/20 rounded-xl p-3">
          <p className="text-[11px] text-violet-300 font-medium mb-1">Demo Mode</p>
          <p className="text-[10px] text-violet-400/60 leading-relaxed">
            Explore with pre-loaded data. Sign up to save your work.
          </p>
        </div>
      )}

      <nav className="flex-1 px-3 py-2 space-y-0.5">
        <p className="text-[10px] text-zinc-600 uppercase tracking-widest font-semibold px-3 py-2">Navigation</p>
        {navItems.map(({ to, icon: Icon, label, badge }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              clsx(
                'flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-medium transition-all duration-200',
                isActive
                  ? 'bg-gradient-to-r from-violet-600/20 to-indigo-600/10 text-white border border-violet-500/20 shadow-sm'
                  : 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.03]'
              )
            }
          >
            <Icon size={16} />
            <span className="flex-1">{label}</span>
            {badge && (
              <span className="text-[9px] bg-violet-500/20 text-violet-300 px-1.5 py-0.5 rounded-full font-semibold">{badge}</span>
            )}
          </NavLink>
        ))}
      </nav>

      {isGuest && (
        <div className="mx-3 mb-3">
          <div className="bg-gradient-to-br from-violet-600/20 to-indigo-600/20 border border-violet-500/20 rounded-xl p-4">
            <p className="text-sm font-semibold text-white mb-1">Upgrade to Pro</p>
            <p className="text-[11px] text-zinc-400 mb-3 leading-relaxed">Unlimited workflows, 10k runs, managed AI tokens</p>
            <button
              onClick={() => navigate('/login')}
              className="w-full bg-gradient-to-r from-violet-600 to-indigo-600 text-white text-xs font-semibold py-2 rounded-lg hover:shadow-lg hover:shadow-violet-600/25 transition-all flex items-center justify-center gap-1"
            >
              Sign up free <ExternalLink size={10} />
            </button>
          </div>
        </div>
      )}

      <div className="p-3 border-t border-white/5">
        <div className="flex items-center gap-3 px-2 py-2">
          {user?.photoURL ? (
            <img src={user.photoURL} alt="" className="w-8 h-8 rounded-full shrink-0" />
          ) : (
            <div className="w-8 h-8 rounded-full bg-gradient-to-br from-violet-500 to-indigo-600 flex items-center justify-center text-xs font-bold shrink-0">
              {(user?.name || user?.email || 'G')[0].toUpperCase()}
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className="text-sm font-medium text-zinc-200 truncate">{user?.name || 'Guest'}</p>
            <p className="text-[10px] text-zinc-600 truncate">{isGuest ? 'Demo account' : user?.email}</p>
          </div>
          <button
            onClick={handleLogout}
            className="p-1.5 text-zinc-600 hover:text-white rounded-lg hover:bg-white/5 transition-all"
            title={isGuest ? 'Exit demo' : 'Sign out'}
          >
            <LogOut size={14} />
          </button>
        </div>
      </div>
    </aside>
  );
}
