import { Link } from 'react-router-dom';
import { LogoIcon } from './Logo';

const footerLinks = [
  {
    title: 'Product',
    links: [
      { label: 'Features', to: '/features' },
      { label: 'Pricing', to: '/pricing' },
      { label: 'How It Works', to: '/how-it-works' },
      { label: 'Docs', to: 'https://docs.stryda.ai', external: true },
    ],
  },
  {
    title: 'Platform',
    links: [
      { label: 'Policy Engine', to: 'https://docs.stryda.ai/policy-engine', external: true },
      { label: 'Compliance', to: 'https://docs.stryda.ai/compliance', external: true },
      { label: 'AI Registry', to: 'https://docs.stryda.ai/ai-registry', external: true },
      { label: 'Risk Assessment', to: 'https://docs.stryda.ai/risk', external: true },
    ],
  },
  {
    title: 'Connect',
    links: [
      { label: 'LinkedIn', to: 'https://www.linkedin.com/company/stryda-ai/', external: true },
      { label: 'X (Twitter)', to: 'https://x.com/stryda_ai', external: true },
      { label: 'Reddit', to: 'https://www.reddit.com/r/StrydaAI/', external: true },
      { label: 'Email', to: 'mailto:info@stryda.ai', external: true },
    ],
  },
];

export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer style={{ background: 'var(--lp-bg)', borderTop: '1px solid var(--lp-border)' }} role="contentinfo" aria-label="Site footer">
      <div className="max-w-[1080px] mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-5 gap-8 sm:gap-10 mb-8 sm:mb-10">
          <div className="col-span-2 md:col-span-2">
            <Link to="/" className="flex items-center gap-2.5 mb-3" aria-label="Stryda home">
              <LogoIcon size={22} />
              <span className="text-[14px] font-semibold tracking-tight" style={{ color: 'var(--lp-heading)' }}>Stryda</span>
            </Link>
            <p className="text-xs leading-relaxed max-w-xs" style={{ color: 'var(--lp-text)' }}>
              AI governance platform with runtime enforcement, approval gates, cost controls, and compliance. Govern AI that actually governs.
            </p>
          </div>

          {footerLinks.map(section => (
            <div key={section.title}>
              <h4 className="text-[10px] font-medium uppercase tracking-wider mb-3" style={{ color: 'var(--lp-subtle)' }}>{section.title}</h4>
              <ul className="space-y-2">
                {section.links.map(link => (
                  <li key={link.label}>
                    {'external' in link && link.external ? (
                      <a href={link.to} target="_blank" rel="noopener noreferrer"
                        className="text-xs transition-colors duration-200 hover:opacity-80" style={{ color: 'var(--lp-text)' }}>
                        {link.label}
                      </a>
                    ) : link.to.startsWith('mailto:') ? (
                      <a href={link.to} className="text-xs transition-colors duration-200" style={{ color: 'var(--lp-text)' }}>{link.label}</a>
                    ) : (
                      <Link to={link.to} className="text-xs transition-colors duration-200" style={{ color: 'var(--lp-text)' }}>{link.label}</Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-3" style={{ borderTop: '1px solid var(--lp-border)' }}>
          <p className="text-[10px]" style={{ color: 'var(--lp-subtle)' }}>&copy; {year} Stryda. All rights reserved.</p>
          <p className="text-[10px]" style={{ color: 'var(--lp-subtle)' }}>info@stryda.ai</p>
        </div>
      </div>
    </footer>
  );
}
