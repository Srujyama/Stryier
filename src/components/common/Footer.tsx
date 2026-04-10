import { Link } from 'react-router-dom';
import { LogoIcon } from './Logo';

const footerLinks = [
  {
    title: 'Product',
    links: [
      { label: 'Features', to: '/features' },
      { label: 'Pricing', to: '/pricing' },
      { label: 'Templates', to: '/docs/templates' },
      { label: 'Integrations', to: '/docs/integrations' },
    ],
  },
  {
    title: 'Resources',
    links: [
      { label: 'Documentation', to: '/docs' },
      { label: 'API Reference', to: '/docs/api' },
      { label: 'How It Works', to: '/how-it-works' },
      { label: 'Workflow Builder', to: '/docs/workflow-builder' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'Contact', to: 'mailto:info@stryda.ai' },
    ],
  },
];

export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer style={{ background: 'var(--lp-bg)', borderTop: '1px solid var(--lp-border)' }}>
      <div className="max-w-6xl mx-auto px-6 py-16">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-12 mb-16">
          <div className="md:col-span-2">
            <Link to="/" className="flex items-center gap-2.5 mb-4">
              <LogoIcon size={24} />
              <span className="text-[15px] font-semibold tracking-tight" style={{ color: 'var(--lp-heading)' }}>Stryda</span>
            </Link>
            <p className="text-sm leading-relaxed max-w-xs" style={{ color: 'var(--lp-text)' }}>
              The AI agent platform you actually control. Visual workflows, human approval gates, real-time cost tracking.
            </p>
          </div>

          {footerLinks.map(section => (
            <div key={section.title}>
              <h4 className="text-[11px] font-medium uppercase tracking-wider mb-4" style={{ color: 'var(--lp-subtle)' }}>{section.title}</h4>
              <ul className="space-y-2.5">
                {section.links.map(link => (
                  <li key={link.label}>
                    {link.to.startsWith('mailto:') ? (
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
          <div className="flex items-center gap-6 text-xs" style={{ color: 'var(--lp-subtle)' }}>
            <Link to="/" className="transition-colors">Privacy</Link>
            <Link to="/" className="transition-colors">Terms</Link>
            <Link to="/" className="transition-colors">Security</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
