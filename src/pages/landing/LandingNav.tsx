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

  // Close mobile menu on route change — derive from pathname
  const pathname = location.pathname;
  const [lastPath, setLastPath] = useState(pathname);
  if (pathname !== lastPath) {
    setLastPath(pathname);
    if (mobileOpen) setMobileOpen(false);
  }

  return (
    <>
      <nav
        className="fixed top-0 left-0 right-0 z-50 transition-all duration-500"
        style={{
          background: scrolled || mobileOpen ? 'rgba(5,5,8,0.92)' : 'rgba(5,5,8,0.4)',
          backdropFilter: 'blur(20px) saturate(1.4)',
          borderBottom: `1px solid ${scrolled || mobileOpen ? 'rgba(255,255,255,0.06)' : 'transparent'}`,
        }}
      >
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between">
          {/* Logo */}
          <Link to="/" className="flex items-center gap-2.5">
            <LogoIcon size={26} />
            <span className="text-lg font-semibold tracking-tight text-white">Stryda</span>
          </Link>

          {/* Desktop nav */}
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

          {/* Desktop CTA */}
          <div className="hidden md:flex items-center gap-3">
            <Link to="/login" className="text-sm text-zinc-400 hover:text-white px-3 py-2 transition-colors duration-300">Log in</Link>
            <button
              onClick={() => guestLogin()}
              disabled={loading}
              className="text-sm bg-white text-black font-medium px-5 py-2 rounded-full hover:bg-zinc-200 transition-colors duration-300 disabled:opacity-50"
            >
              {loading ? '...' : 'Try Demo'}
            </button>
          </div>

          {/* Mobile hamburger */}
          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="md:hidden p-2 text-zinc-400 hover:text-white transition-colors"
          >
            {mobileOpen ? <X size={22} /> : <Menu size={22} />}
          </button>
        </div>

        {/* Mobile dropdown */}
        {mobileOpen && (
          <div className="md:hidden border-t border-white/[0.06] px-6 py-4 space-y-1 animate-fade-in">
            {links.map(l => (
              <Link
                key={l.to} to={l.to}
                className={clsx(
                  'block px-4 py-3 text-sm rounded-xl transition-colors',
                  location.pathname === l.to ? 'text-white bg-white/[0.06] font-medium' : 'text-zinc-400 hover:text-white hover:bg-white/[0.03]'
                )}
              >
                {l.label}
              </Link>
            ))}
            <div className="pt-3 mt-3 border-t border-white/[0.06] space-y-2">
              <Link to="/login" className="block px-4 py-3 text-sm text-zinc-400 hover:text-white rounded-xl transition-colors">
                Log in
              </Link>
              <button
                onClick={() => guestLogin()}
                disabled={loading}
                className="w-full bg-white text-black font-medium py-3 rounded-xl text-sm hover:bg-zinc-200 transition-colors disabled:opacity-50"
              >
                {loading ? 'Loading...' : 'Try Demo'}
              </button>
            </div>
          </div>
        )}
      </nav>

      {/* Spacer so content doesn't hide behind fixed nav */}
      <div className="h-16" />
    </>
  );
}
