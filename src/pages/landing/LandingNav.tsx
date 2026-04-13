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
        aria-label="Main navigation"
        className="fixed top-0 left-0 right-0 z-50 transition-all duration-300"
        style={{
          background: 'var(--lp-nav-bg, var(--lp-bg))',
          borderBottom: '1px solid var(--lp-nav-border, var(--lp-border))',
          backdropFilter: 'blur(12px)',
          WebkitBackdropFilter: 'blur(12px)',
        }}
      >
        <div className="max-w-[1080px] mx-auto px-6 h-14 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2" aria-label="Stryda home">
            <LogoIcon size={22} />
            <span className="text-[14px] font-medium tracking-tight" style={{ fontFamily: "'JetBrains Mono','Fira Code',monospace", color: 'var(--lp-heading)' }}>stryda</span>
          </Link>

          <div className="hidden md:flex items-center gap-6">
            {links.map(l => (
              <Link
                key={l.to} to={l.to}
                className="text-[12px] transition-colors duration-200"
                aria-current={location.pathname === l.to ? 'page' : undefined}
                style={{
                  fontFamily: "'JetBrains Mono','Fira Code',monospace",
                  color: location.pathname === l.to ? 'var(--lp-heading)' : 'var(--lp-text)',
                }}
                onMouseEnter={e => { if (location.pathname !== l.to) (e.currentTarget as HTMLElement).style.color = 'var(--lp-heading)'; }}
                onMouseLeave={e => { if (location.pathname !== l.to) (e.currentTarget as HTMLElement).style.color = 'var(--lp-text)'; }}
              >
                {l.label}
              </Link>
            ))}
          </div>

          <div className="hidden md:flex items-center gap-3">
            <Link
              to="/login"
              className="text-[12px] transition-colors duration-200"
              style={{ fontFamily: "'JetBrains Mono','Fira Code',monospace", color: 'var(--lp-text)' }}
              onMouseEnter={e => { (e.currentTarget as HTMLElement).style.color = 'var(--lp-heading)'; }}
              onMouseLeave={e => { (e.currentTarget as HTMLElement).style.color = 'var(--lp-text)'; }}
            >
              Sign In
            </Link>
            <button
              onClick={() => guestLogin()}
              disabled={loading}
              className="text-[12px] px-4 py-[6px] rounded-md transition-all duration-200 disabled:opacity-50"
              style={{
                fontFamily: "'JetBrains Mono','Fira Code',monospace",
                color: 'var(--lp-heading)',
                border: '1px solid var(--lp-btn-ghost-border)',
              }}
            >
              {loading ? '...' : 'Try Demo'}
            </button>
          </div>

          <button
            onClick={() => setMobileOpen(!mobileOpen)}
            className="md:hidden p-2 transition-colors"
            style={{ color: 'var(--lp-text)' }}
            aria-label={mobileOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={mobileOpen}
          >
            {mobileOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
        </div>

        {mobileOpen && (
          <div className="md:hidden px-6 py-4 space-y-1 animate-fade-in" style={{ background: 'var(--lp-nav-bg)', borderTop: '1px solid var(--lp-nav-border)' }}>
            {links.map(l => (
              <Link
                key={l.to} to={l.to}
                className="block px-4 py-3 text-sm rounded-md transition-colors"
                style={{
                  fontFamily: "'JetBrains Mono','Fira Code',monospace",
                  color: location.pathname === l.to ? 'var(--lp-heading)' : 'var(--lp-text)',
                  background: location.pathname === l.to ? 'var(--lp-border)' : 'transparent',
                }}
                aria-current={location.pathname === l.to ? 'page' : undefined}
              >
                {l.label}
              </Link>
            ))}
            <div className="pt-3 mt-3 space-y-2" style={{ borderTop: '1px solid var(--lp-nav-border)' }}>
              <Link to="/login" className="block px-4 py-3 text-sm rounded-md transition-colors" style={{ color: 'var(--lp-text)' }}>
                Sign In
              </Link>
              <button
                onClick={() => guestLogin()}
                disabled={loading}
                className="w-full py-3 rounded-md text-sm transition-colors disabled:opacity-50"
                style={{ color: 'var(--lp-heading)', border: '1px solid var(--lp-btn-ghost-border)' }}
              >
                {loading ? 'loading...' : 'Try Demo'}
              </button>
            </div>
          </div>
        )}
      </nav>
      <div className="h-14" />
    </>
  );
}
