import { Link } from 'react-router-dom';

/**
 * Single source of truth for the Stryda brand mark.
 * AI Governance Platform.
 */

interface LogoIconProps {
  size?: number;
  className?: string;
}

export function LogoIcon({ size = 28, className = '' }: LogoIconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" className={className}>
      {/* Top node (blue) */}
      <rect x="22" y="4" width="20" height="16" rx="4" fill="#2D8CFF" />
      {/* Vertical line from top node */}
      <path d="M32 20 L32 30" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
      {/* Horizontal bar */}
      <path d="M14 30 L50 30" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
      {/* Left vertical line */}
      <path d="M14 30 L14 40" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
      {/* Right vertical line */}
      <path d="M50 30 L50 40" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
      {/* Bottom-left node (green) */}
      <rect x="4" y="40" width="20" height="16" rx="4" fill="#34C759" />
      {/* Bottom-right node (purple) */}
      <rect x="40" y="40" width="20" height="16" rx="4" fill="#7B61FF" />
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
