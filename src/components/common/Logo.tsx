import { Link } from 'react-router-dom';

/**
 * Single source of truth for the Stryda brand mark.
 * Use everywhere: landing, nav, sidebar, auth, docs, footer.
 */

interface LogoIconProps {
  size?: number;
  className?: string;
}

export function LogoIcon({ size = 28, className = '' }: LogoIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" className={className}>
      {/* Top node */}
      <rect x="22" y="4" width="20" height="16" rx="4" fill="#7c3aed" />
      {/* Trunk */}
      <path d="M32 20V30" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      {/* Crossbar */}
      <path d="M14 30H50" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      {/* Left branch */}
      <path d="M14 30V40" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      {/* Right branch */}
      <path d="M50 30V40" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      {/* Bottom-left node */}
      <rect x="4" y="40" width="20" height="16" rx="4" fill="#06b6d4" />
      {/* Bottom-right node */}
      <rect x="40" y="40" width="20" height="16" rx="4" fill="#7c3aed" />
    </svg>
  );
}

interface LogoProps {
  size?: number;
  showText?: boolean;
  subtitle?: string;
  className?: string;
  linkTo?: string;
}

export default function Logo({ size = 28, showText = true, subtitle, className = '', linkTo = '/' }: LogoProps) {
  const content = (
    <span className={`flex items-center gap-2.5 ${className}`}>
      <LogoIcon size={size} />
      {showText && (
        <span>
          <span className="text-lg font-semibold tracking-tight text-white block leading-tight">Stryda</span>
          {subtitle && <span className="text-[10px] text-zinc-600 tracking-wider uppercase block">{subtitle}</span>}
        </span>
      )}
    </span>
  );

  if (linkTo) {
    return <Link to={linkTo} className="flex items-center">{content}</Link>;
  }

  return content;
}
