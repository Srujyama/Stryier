import { Link } from 'react-router-dom';
import { LogoIcon } from './Logo';

const footerLinks = [
  {
    title: 'Product',
    links: [
      { label: 'Features', to: '/features' },
      { label: 'Pricing', to: '/pricing' },
      { label: 'Integrations', to: '/docs/integrations' },
      { label: 'Templates', to: '/docs/templates' },
    ],
  },
  {
    title: 'Resources',
    links: [
      { label: 'Docs', to: '/docs' },
      { label: 'API Reference', to: '/docs/api' },
      { label: 'Blog', to: '/blog' },
      { label: 'How It Works', to: '/how-it-works' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'Twitter', to: 'https://twitter.com', external: true },
      { label: 'GitHub', to: 'https://github.com', external: true },
      { label: 'Contact', to: 'mailto:info@stryda.ai', external: true },
    ],
  },
];

export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer style={{ background: 'var(--lp-bg)', borderTop: '1px solid var(--lp-border)' }} role="contentinfo" aria-label="Site footer">
      <div className="max-w-[1080px] mx-auto px-6 py-16">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-12 mb-16">
          <div className="md:col-span-2">
            <Link to="/" className="flex items-center gap-2.5 mb-4" aria-label="Stryda home">
              <LogoIcon size={24} />
              <span className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--lp-heading)' }}>Stryda</span>
            </Link>
            <p className="text-sm leading-relaxed max-w-xs" style={{ color: 'var(--lp-text)' }}>
              AI workflow automation with human-in-the-loop control, real-time cost tracking, and built-in memory.
            </p>
          </div>

          {footerLinks.map(section => (
            <div key={section.title}>
              <h4 className="text-[11px] font-medium uppercase tracking-wider mb-4" style={{ color: 'var(--lp-subtle)' }}>{section.title}</h4>
              <ul className="space-y-2.5">
                {section.links.map(link => (
                  <li key={link.label}>
                    {'external' in link && link.external ? (
                      <a
                        href={link.to}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm transition-colors duration-200 hover:opacity-80"
                        style={{ color: 'var(--lp-text)' }}
                      >
                        {link.label}
                      </a>
                    ) : link.to.startsWith('mailto:') ? (
                      <a href={link.to} className="text-sm transition-colors duration-200" style={{ color: 'var(--lp-text)' }}>{link.label}</a>
                    ) : (
                      <Link to={link.to} className="text-sm transition-colors duration-200" style={{ color: 'var(--lp-text)' }}>{link.label}</Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4" style={{ borderTop: '1px solid var(--lp-border)' }}>
          <p className="text-xs" style={{ color: 'var(--lp-subtle)' }}>&copy; {year} Stryda Inc. All rights reserved.</p>
          <nav className="flex items-center gap-6 text-xs" aria-label="Legal links" style={{ color: 'var(--lp-subtle)' }}>
            <Link to="/" className="transition-colors hover:opacity-80">Privacy</Link>
            <Link to="/" className="transition-colors hover:opacity-80">Terms</Link>
            <Link to="/" className="transition-colors hover:opacity-80">Security</Link>
          </nav>
        </div>
      </div>
    </footer>
  );
}
