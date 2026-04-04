import { Link, useLocation } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import { LogoIcon } from '../../components/common/Logo';
import { Menu, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import clsx from 'clsx';

const links = [
  { to: '/features', label: 'Features' },
  { to: '/how-it-works', label: 'How It Works' },
  { to: '/pricing', label: 'Pricing' },
  { to: '/docs', label: 'Docs' },
];

export default function LandingNav() {
  const location = useLocation();
  const { guestLogin, loading } = useAuthStore();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const handler = () => setScrolled(window.scrollY > 40);
    window.addEventListener('scroll', handler, { passive: true });
    return () => window.removeEventListener('scroll', handler);
  }, []);

  const pathname = location.pathname;
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (mobileOpen) setMobileOpen(false);
  }

  return (
    <>
      <nav
        className="fixed top-0 left-0 right-0 z-50 transition-all duration-300"
        style={{
          background: scrolled || mobileOpen ? 'rgba(9,9,11,0.92)' : 'transparent',
          backdropFilter: scrolled || mobileOpen ? 'blur(12px)' : 'none',
          borderBottom: `1px solid ${scrolled || mobileOpen ? 'rgba(255,255,255,0.06)' : 'transparent'}`,
        }}
      >
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2.5">
            <LogoIcon size={24} />
            <span className="text-[15px] font-semibold tracking-tight text-white">Stryda</span>
          </Link>

          <div className="hidden md:flex items-center gap-1">
            {links.map(l => (
              <Link
                key={l.to} to={l.to}
                className={clsx(
                  'px-3 py-1.5 text-[13px] rounded-lg transition-colors duration-200',
                  location.pathname === l.to ? 'text-white font-medium' : 'text-zinc-500 hover:text-zinc-200'
                )}
              >
                {l.label}
              </Link>
            ))}
          </div>

          <div className="hidden md:flex items-center gap-3">
            <Link to="/login" className="text-[13px] text-zinc-500 hover:text-white px-3 py-2 transition-colors duration-200">Log in</Link>
            <button
              onClick={() => guestLogin()}
              disabled={loading}
              className="text-[13px] bg-white text-zinc-900 font-medium px-4 py-[7px] rounded-lg hover:bg-zinc-200 transition-colors duration-200 disabled:opacity-50"
            >
              {loading ? '...' : 'Try Demo'}
            </button>
          </div>

          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="md:hidden p-2 text-zinc-400 hover:text-white transition-colors"
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>

        {mobileOpen && (
          <div className="md:hidden border-t border-white/[0.06] px-6 py-4 space-y-1 animate-fade-in">
            {links.map(l => (
              <Link
                key={l.to} to={l.to}
                className={clsx(
                  'block px-4 py-3 text-sm rounded-lg transition-colors',
                  location.pathname === l.to ? 'text-white bg-white/[0.06] font-medium' : 'text-zinc-400 hover:text-white hover:bg-white/[0.03]'
                )}
              >
                {l.label}
              </Link>
            ))}
            <div className="pt-3 mt-3 border-t border-white/[0.06] space-y-2">
              <Link to="/login" className="block px-4 py-3 text-sm text-zinc-400 hover:text-white rounded-lg transition-colors">
                Log in
              </Link>
              <button
                onClick={() => guestLogin()}
                disabled={loading}
                className="w-full bg-white text-zinc-900 font-medium py-3 rounded-lg text-sm hover:bg-zinc-200 transition-colors disabled:opacity-50"
              >
                {loading ? 'Loading...' : 'Try Demo'}
              </button>
            </div>
          </div>
        )}
      </nav>
      <div className="h-14" />
    </>
  );
}
