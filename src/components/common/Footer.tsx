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
      { label: 'About', to: '/' },
      { label: 'Blog', to: '/' },
      { label: 'Careers', to: '/' },
      { label: 'Contact', to: 'mailto:hello@stryda.ai' },
    ],
  },
];

export default function Footer() {
  const year = new Date().getFullYear();

  return (
    <footer className="border-t border-white/[0.04] bg-[#050508]">
      <div className="max-w-6xl mx-auto px-6 py-16">
        {/* Top section: logo + link columns */}
        <div className="grid grid-cols-1 md:grid-cols-5 gap-12 mb-16">
          {/* Brand column */}
          <div className="md:col-span-2">
            <Link to="/" className="flex items-center gap-2.5 mb-4">
              <LogoIcon size={26} />
              <span className="text-lg font-semibold tracking-tight text-white">Stryda</span>
            </Link>
            <p className="text-sm text-zinc-500 leading-relaxed max-w-xs" style={{ fontWeight: 300 }}>
              The AI agent platform you actually control. Visual workflows, human approval gates, real-time cost tracking.
            </p>
          </div>

          {/* Link columns */}
          {footerLinks.map(section => (
            <div key={section.title}>
              <h4 className="text-xs font-semibold text-zinc-400 uppercase tracking-wider mb-4">{section.title}</h4>
              <ul className="space-y-2.5">
                {section.links.map(link => (
                  <li key={link.label}>
                    {link.to.startsWith('mailto:') ? (
                      <a href={link.to} className="text-sm text-zinc-600 hover:text-white transition-colors duration-200">{link.label}</a>
                    ) : (
                      <Link to={link.to} className="text-sm text-zinc-600 hover:text-white transition-colors duration-200">{link.label}</Link>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        {/* Bottom bar */}
        <div className="pt-8 border-t border-white/[0.04] flex flex-col sm:flex-row items-center justify-between gap-4">
          <p className="text-xs text-zinc-700">&copy; {year} Stryda Inc. All rights reserved.</p>
          <div className="flex items-center gap-6 text-xs text-zinc-700">
            <Link to="/" className="hover:text-zinc-400 transition-colors">Privacy</Link>
            <Link to="/" className="hover:text-zinc-400 transition-colors">Terms</Link>
            <Link to="/" className="hover:text-zinc-400 transition-colors">Security</Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
