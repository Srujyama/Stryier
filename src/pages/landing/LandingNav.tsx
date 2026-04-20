import { Link, useLocation } from 'react-router-dom';
import { LogoIcon } from '../../components/common/Logo';
import { Menu, X } from 'lucide-react';
import { useEffect, useState } from 'react';

type NavLinkDef = { to: string; label: string; external?: boolean };
const links: NavLinkDef[] = [
  { to: '/product', label: 'Product' },
  { to: '/security', label: 'Security' },
  { to: '/governance', label: 'Governance' },
  { to: '/pricing', label: 'Pricing' },
  { to: 'https://docs.stryda.ai', label: 'Docs', external: true },
];

export default function LandingNav() {
  const location = useLocation();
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
          background: 'var(--lp-bg, #FAFAF8)',
          borderBottom: '1px solid var(--lp-border, #e5e5e0)',
        }}
      >
        <div className="max-w-[1080px] mx-auto px-6 h-14 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2" aria-label="Stryda home">
            <LogoIcon size={22} />
            <span className="text-[14px] font-medium tracking-tight" style={{ fontFamily: "'JetBrains Mono','Fira Code',monospace", color: 'var(--lp-heading)' }}>stryda</span>
          </Link>

          <div className="hidden md:flex items-center gap-6">
            {links.map(l => {
              const isActive = !l.external && location.pathname === l.to;
              const linkStyle = {
                fontFamily: "'JetBrains Mono','Fira Code',monospace",
                color: isActive ? 'var(--lp-heading)' : 'var(--lp-text)',
              } as const;
              const onEnter = (e: React.MouseEvent<HTMLElement>) => {
                if (!isActive) (e.currentTarget as HTMLElement).style.color = 'var(--lp-heading)';
              };
              const onLeave = (e: React.MouseEvent<HTMLElement>) => {
                if (!isActive) (e.currentTarget as HTMLElement).style.color = 'var(--lp-text)';
              };
              return l.external ? (
                <a
                  key={l.to} href={l.to}
                  className="text-[12px] transition-colors duration-200"
                  style={linkStyle} onMouseEnter={onEnter} onMouseLeave={onLeave}
                >
                  {l.label}
                </a>
              ) : (
                <Link
                  key={l.to} to={l.to}
                  className="text-[12px] transition-colors duration-200"
                  aria-current={isActive ? 'page' : undefined}
                  style={linkStyle} onMouseEnter={onEnter} onMouseLeave={onLeave}
                >
                  {l.label}
                </Link>
              );
            })}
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
            <Link
              to="/signup"
              className="text-[12px] px-4 py-[6px] rounded-md transition-all duration-200"
              style={{
                fontFamily: "'JetBrains Mono','Fira Code',monospace",
                color: '#fff',
                background: 'var(--lp-heading)',
              }}
            >
              Sign Up Free
            </Link>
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
            {links.map(l => {
              const isActive = !l.external && location.pathname === l.to;
              const style = {
                fontFamily: "'JetBrains Mono','Fira Code',monospace",
                color: isActive ? 'var(--lp-heading)' : 'var(--lp-text)',
                background: isActive ? 'var(--lp-border)' : 'transparent',
              } as const;
              return l.external ? (
                <a
                  key={l.to} href={l.to}
                  className="block px-4 py-3 text-sm rounded-md transition-colors"
                  style={style}
                >
                  {l.label}
                </a>
              ) : (
                <Link
                  key={l.to} to={l.to}
                  className="block px-4 py-3 text-sm rounded-md transition-colors"
                  style={style}
                  aria-current={isActive ? 'page' : undefined}
                >
                  {l.label}
                </Link>
              );
            })}
            <div className="pt-3 mt-3 space-y-2" style={{ borderTop: '1px solid var(--lp-nav-border)' }}>
              <Link to="/login" className="block px-4 py-3 text-sm rounded-md transition-colors" style={{ color: 'var(--lp-text)' }}>
                Sign In
              </Link>
              <Link to="/signup" className="block w-full py-3 rounded-md text-sm text-center transition-colors" style={{ color: '#fff', background: 'var(--lp-heading)' }}>
                Sign Up Free
              </Link>
            </div>
          </div>
        )}
      </nav>
      <div className="h-14" />
    </>
  );
}
