import { Link, useLocation } from 'react-router-dom';
import { Zap } from 'lucide-react';
import { useAuthStore } from '../../stores/authStore';
import clsx from 'clsx';

const links = [
  { to: '/', label: 'Home' },
  { to: '/features', label: 'Features' },
  { to: '/how-it-works', label: 'How It Works' },
  { to: '/pricing', label: 'Pricing' },
];

export default function LandingNav() {
  const location = useLocation();
  const { guestLogin, loading } = useAuthStore();

  const handleDemo = async () => { await guestLogin(); /* redirect via PublicRoute */ };

  return (
    <nav className="sticky top-0 z-50 border-b border-white/5 bg-[#0a0a0f]/80 backdrop-blur-xl">
      <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2">
          <div className="w-8 h-8 bg-gradient-to-br from-violet-500 to-indigo-600 rounded-lg flex items-center justify-center">
            <Zap size={16} className="text-white" />
          </div>
          <span className="text-lg font-bold tracking-tight text-white">Stryda</span>
        </Link>
        <div className="hidden md:flex items-center gap-1">
          {links.map(l => (
            <Link
              key={l.to}
              to={l.to}
              className={clsx(
                'px-3 py-1.5 text-sm rounded-lg transition-colors',
                location.pathname === l.to ? 'text-white bg-white/5' : 'text-zinc-400 hover:text-white'
              )}
            >
              {l.label}
            </Link>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <Link to="/login" className="text-sm text-zinc-400 hover:text-white transition-colors px-3 py-1.5">Sign in</Link>
          <button
            onClick={handleDemo}
            disabled={loading}
            className="text-sm bg-white text-black font-medium px-4 py-2 rounded-lg hover:bg-zinc-200 transition-colors disabled:opacity-50"
          >
            {loading ? '...' : 'Try Demo'}
          </button>
        </div>
      </div>
    </nav>
  );
}
