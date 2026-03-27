import { Link, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import { useEffect, useState } from 'react';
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
      <rect x="22" y="4" width="20" height="16" rx="4" fill="#7c3aed" />
      <path d="M32 20L32 30" stroke="white" strokeWidth="3" strokeLinecap="round" />
      <path d="M14 30L50 30" stroke="white" strokeWidth="3" strokeLinecap="round" />
      <path d="M14 30L14 40" stroke="white" strokeWidth="3" strokeLinecap="round" />
      <path d="M50 30L50 40" stroke="white" strokeWidth="3" strokeLinecap="round" />
      <rect x="4" y="40" width="20" height="16" rx="4" fill="#06b6d4" />
      <rect x="40" y="40" width="20" height="16" rx="4" fill="#7c3aed" />
    </svg>
  );
}

export default function LandingNav() {
  const location = useLocation();
  const { guestLogin, loading } = useAuthStore();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handler = () => setScrolled(window.scrollY > 40);
    window.addEventListener('scroll', handler, { passive: true });
    return () => window.removeEventListener('scroll', handler);
  }, []);

  return (
    <nav
      className="sticky top-0 z-50 transition-all duration-500"
      style={{
        background: scrolled ? 'rgba(5,5,8,0.85)' : 'rgba(5,5,8,0.6)',
        backdropFilter: 'blur(20px) saturate(1.4)',
        borderBottom: `1px solid ${scrolled ? 'rgba(255,255,255,0.06)' : 'transparent'}`,
      }}
    >
      <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
        <Link to="/" className="flex items-center gap-2.5">
          <Logo />
          <span className="text-lg font-bold tracking-tight text-white">Stryda</span>
        </Link>
        <div className="hidden md:flex items-center gap-1">
          {links.map(l => (
            <Link
              key={l.to} to={l.to}
              className={clsx(
                'px-3 py-1.5 text-sm rounded-lg transition-colors duration-300',
                location.pathname === l.to ? 'text-white bg-white/[0.08] font-medium' : 'text-zinc-500 hover:text-white'
              )}
            >
              {l.label}
            </Link>
          ))}
        </div>
        <div className="flex items-center gap-3">
          <Link to="/login" className="text-sm text-zinc-400 hover:text-white px-3 py-2 transition-colors duration-300">Log in</Link>
          <button
            onClick={() => guestLogin()}
            disabled={loading}
            className="text-sm bg-white text-black font-medium px-5 py-2 rounded-full hover:bg-zinc-200 transition-colors duration-300 disabled:opacity-50"
          >
            {loading ? '...' : 'Try Demo'}
          </button>
        </div>
      </div>
    </nav>
  );
}
