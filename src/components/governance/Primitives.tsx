/**
 * Governance UI primitives — shared across every control-plane page.
 *
 * Thin components on purpose. Class-based so they compose with Tailwind
 * utilities in-situ without ceremony. Each one maps to a design-token
 * utility in src/index.css (`.pill`, `.panel`, `.stat-value`, …).
 */

import type { ReactNode } from 'react';
import { cn } from '../../lib/utils';

// ── PageHeader ──────────────────────────────────────────────────────────────

export function PageHeader({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow?: string;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="mb-10 flex flex-col sm:flex-row sm:items-end sm:justify-between gap-6">
      <div>
        {eyebrow && <div className="page-eyebrow mb-2">{eyebrow}</div>}
        <h1 className="page-title">{title}</h1>
        {subtitle && <p className="page-subtitle mt-3">{subtitle}</p>}
      </div>
      {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
    </header>
  );
}

// ── DecisionPill ────────────────────────────────────────────────────────────

export type Decision = 'allow' | 'deny' | 'escalate' | 'neutral' | string;

const DECISION_ALIASES: Record<string, Decision> = {
  authorized: 'allow',
  approved: 'allow',
  succeeded: 'allow',
  allowed: 'allow',
  denied: 'deny',
  rejected: 'deny',
  failed: 'deny',
  blocked: 'deny',
  escalated: 'escalate',
  pending: 'escalate',
  partially_approved: 'escalate',
  expired: 'neutral',
  skipped: 'neutral',
};

export function DecisionPill({ decision, className }: { decision: Decision; className?: string }) {
  const normalized = DECISION_ALIASES[decision] ?? decision;
  const cls =
    normalized === 'allow' ? 'pill-allow' :
    normalized === 'deny' ? 'pill-deny' :
    normalized === 'escalate' ? 'pill-escalate' :
    'pill-neutral';
  return (
    <span className={cn('pill', cls, className)}>
      <span aria-hidden="true" className="w-1 h-1 rounded-full bg-current" />
      {normalized}
    </span>
  );
}

// ── MonoChip — hashes, JTIs, tool names ─────────────────────────────────────

export function MonoChip({
  children,
  title,
  className,
}: {
  children: ReactNode;
  title?: string;
  className?: string;
}) {
  return (
    <span className={cn('chip-mono', className)} title={title}>
      {children}
    </span>
  );
}

// ── Panel ───────────────────────────────────────────────────────────────────

export function Panel({
  title,
  subtitle,
  actions,
  children,
  padded = true,
  muted = false,
  className,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
  padded?: boolean;
  muted?: boolean;
  className?: string;
}) {
  const hasHeader = title || actions;
  return (
    <section className={cn('panel', muted && 'panel-muted', className)}>
      {hasHeader && (
        <div className="panel-header">
          <div>
            {title && (
              <div className="text-sm font-medium text-foreground">{title}</div>
            )}
            {subtitle && (
              <div className="text-xs text-muted-foreground mt-0.5">{subtitle}</div>
            )}
          </div>
          {actions && <div className="flex items-center gap-2 shrink-0">{actions}</div>}
        </div>
      )}
      <div className={padded ? 'panel-body' : undefined}>{children}</div>
    </section>
  );
}

// ── Stat ────────────────────────────────────────────────────────────────────

export function Stat({
  value,
  label,
  delta,
  deltaDir,
}: {
  value: ReactNode;
  label: ReactNode;
  delta?: ReactNode;
  deltaDir?: 'up' | 'down' | 'neutral';
}) {
  return (
    <div>
      <div className="stat-value">{value}</div>
      <div className="stat-label">{label}</div>
      {delta && (
        <div
          className={cn(
            'stat-delta',
            deltaDir === 'up' && 'up',
            deltaDir === 'down' && 'down',
          )}
        >
          {delta}
        </div>
      )}
    </div>
  );
}

// ── EmptyState ──────────────────────────────────────────────────────────────

export function EmptyState({
  icon,
  title,
  body,
  action,
}: {
  icon?: ReactNode;
  title: ReactNode;
  body?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center text-center py-16 px-6">
      {icon && <div className="text-muted-foreground/60 mb-5">{icon}</div>}
      <div className="text-base font-medium text-foreground">{title}</div>
      {body && <p className="text-sm text-muted-foreground mt-2 max-w-md">{body}</p>}
      {action && <div className="mt-6">{action}</div>}
    </div>
  );
}

// ── LoadingState ────────────────────────────────────────────────────────────

export function LoadingRow({ cols = 5 }: { cols?: number }) {
  return (
    <tr>
      {Array.from({ length: cols }).map((_, i) => (
        <td key={i}>
          <div className="skeleton h-4 w-full max-w-[120px]" />
        </td>
      ))}
    </tr>
  );
}

// ── KbdHint — keyboard shortcut row ─────────────────────────────────────────

export function KbdHint({ keys, label }: { keys: string[]; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
      {keys.map((k, i) => (
        <span key={i} className="kbd">{k}</span>
      ))}
      <span>{label}</span>
    </span>
  );
}

// ── CodeBlock w/ copy ───────────────────────────────────────────────────────

import { useState } from 'react';
import { Copy, Check } from 'lucide-react';

export function CodeBlock({
  code,
  lang: _lang = 'bash',
  label,
}: {
  code: string;
  lang?: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* ignore */
    }
  };
  return (
    <div className="relative">
      {label && (
        <div className="flex items-center justify-between mb-2">
          <span className="page-eyebrow">{label}</span>
        </div>
      )}
      <div className="relative">
        <pre className="code-block">{code}</pre>
        <button
          onClick={onCopy}
          aria-label="Copy"
          className="copy-overlay flex items-center gap-1 px-2 py-1 text-[11px] font-mono rounded border border-border bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
        >
          {copied ? <Check size={12} /> : <Copy size={12} />}
          {copied ? 'copied' : 'copy'}
        </button>
      </div>
    </div>
  );
}
