import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Parse an ISO timestamp as UTC when it lacks a timezone suffix.
 *
 * The backend stores tz-aware UTC datetimes but the SQLAlchemy DateTime
 * column (no timezone=True) strips the tz on read, so responses carry
 * "2026-04-22T10:34:53" with no Z. `new Date()` would interpret that as
 * browser-local time — which turned into a 7-hour drift on the Decisions
 * page. Append Z when the tz is missing so the Date constructor treats
 * it as UTC, then let toLocaleString render in the user's local zone. */
export function parseIso(iso?: string | null): Date | null {
  if (!iso) return null;
  const hasTz = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(iso);
  return new Date(hasTz ? iso : iso + 'Z');
}

/** Render a backend timestamp in the user's local time, handling the
 * naive-UTC case described in `parseIso`. Returns an em-dash if the input
 * is missing or unparseable. */
export function fmtLocal(iso?: string | null, opts?: Intl.DateTimeFormatOptions): string {
  const d = parseIso(iso);
  if (!d || Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString(undefined, opts ?? {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** Relative "Xs ago" helper, safe against naive backend timestamps. */
export function fmtAgo(iso?: string | null): string {
  const d = parseIso(iso);
  if (!d || Number.isNaN(d.getTime())) return '—';
  const s = Math.max(0, (Date.now() - d.getTime()) / 1000);
  if (s < 60) return `${Math.round(s)}s ago`;
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
