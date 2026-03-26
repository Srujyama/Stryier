import { Link, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import clsx from 'clsx';

const links = [
  { to: '/', label: 'Home' },
  { to: '/features', label: 'Features' },
  { to: '/how-it-works', label: 'How It Works' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/docs', label: 'Docs' },
];

function Logo() {
  return (
    <svg width="26" height="26" viewBox="0 0 64 64" fill="none">
      <rect x="22" y="4" width="20" height="16" rx="4" fill="#2D8CFF"/>
      <path d="M32 20L32 30" stroke="#1a1a2e" strokeWidth="3.5" strokeLinecap="round"/>
      <path d="M14 30L50 30" stroke="#1a1a2e" strokeWidth="3.5" strokeLinecap="round"/>
      <path d="M14 30L14 40" stroke="#1a1a2e" strokeWidth="3.5" strokeLinecap="round"/>
      <path d="M50 30L50 40" stroke="#1a1a2e" strokeWidth="3.5" strokeLinecap="round"/>
      <rect x="4" y="40" width="20" height="16" rx="4" fill="#34C759"/>
      <rect x="40" y="40" width="20" height="16" rx="4" fill="#7B61FF"/>
    </svg>
  );
}

export default function LandingNav() {
  const location = useLocation();
  const { guestLogin, loading } = useAuthStore();

  return (
    <nav className="sticky top-0 z-50 bg-white/80 backdrop-blur-lg border-b border-slate-100">
      <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2.5">
          <Logo />
          <span className="text-lg font-bold tracking-tight text-slate-900">Stryda</span>
        </Link>
        <div className="hidden md:flex items-center gap-1">
          {links.map(l => (
            <Link
              key={l.to} to={l.to}
              className={clsx(
                'px-3 py-1.5 text-sm rounded-lg transition-colors',
                location.pathname === l.to ? 'text-slate-900 bg-slate-100 font-medium' : 'text-slate-500 hover:text-slate-900'
              )}
            >
              {l.label}
            </Link>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <Link to="/login" className="text-sm text-slate-600 hover:text-slate-900 px-3 py-2">Log in</Link>
          <button
            onClick={() => guestLogin()}
            disabled={loading}
            className="text-sm bg-slate-900 text-white font-medium px-4 py-2 rounded-lg hover:bg-slate-800 transition-colors disabled:opacity-50"
          >
            {loading ? '...' : 'Try Demo'}
          </button>
        </div>
      </div>
    </nav>
  );
}
