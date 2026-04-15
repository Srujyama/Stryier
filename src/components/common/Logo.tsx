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
      {/* Shield body */}
      <path d="M32 4L8 16V32C8 44 18 54 32 60C46 54 56 44 56 32V16L32 4Z" fill="none" stroke="#3b82f6" strokeWidth="3" />
      {/* Inner shield fill */}
      <path d="M32 10L14 19V32C14 41 22 49 32 54C42 49 50 41 50 32V19L32 10Z" fill="rgba(59,130,246,0.08)" />
      {/* Checkmark */}
      <path d="M22 32L29 39L42 24" stroke="#3b82f6" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
      {/* Pulse dots */}
      <circle cx="14" cy="14" r="3" fill="#06b6d4" />
      <circle cx="50" cy="14" r="3" fill="#7c3aed" />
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
