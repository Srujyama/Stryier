/**
 * Lightweight frontend error reporter.
 *
 * Posts uncaught errors and unhandled promise rejections to the backend
 * (`/api/client-errors`) so we have *some* visibility into production crashes
 * before Sentry-for-frontend is wired up. Failures to report are swallowed —
 * we never want the reporter itself to crash the app.
 *
 * Each install() is idempotent: calling it twice won't double-register.
 */

type Payload = {
  kind: 'error' | 'unhandledrejection';
  message: string;
  stack?: string;
  url: string;
  userAgent: string;
  at: string;
};

let installed = false;

// Rate-limit: drop anything past the cap within a rolling minute window.
// Browsers can fire the same error hundreds of times on a bad re-render loop;
// we'd rather keep one signal than DDoS our own backend.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 10;
let recent: number[] = [];

function allow(): boolean {
  const now = Date.now();
  recent = recent.filter((t) => now - t < WINDOW_MS);
  if (recent.length >= MAX_PER_WINDOW) return false;
  recent.push(now);
  return true;
}

function send(payload: Payload): void {
  if (!allow()) return;
  const body = JSON.stringify(payload);
  try {
    // sendBeacon survives page unload and doesn't block the UI.
    if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
      const blob = new Blob([body], { type: 'application/json' });
      navigator.sendBeacon('/api/client-errors', blob);
      return;
    }
    fetch('/api/client-errors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Never let the reporter throw.
  }
}

export function reportError(err: unknown, extra?: Partial<Payload>): void {
  const e = err as { message?: string; stack?: string } | null;
  send({
    kind: 'error',
    message: e?.message ?? String(err),
    stack: e?.stack,
    url: typeof window !== 'undefined' ? window.location.href : '',
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
    at: new Date().toISOString(),
    ...extra,
  });
}

export function installGlobalErrorReporter(): void {
  if (installed || typeof window === 'undefined') return;
  installed = true;

  window.addEventListener('error', (e) => {
    // Skip chunk-load errors — main.tsx already handles those by reloading.
    const msg = e.message ?? '';
    if (
      msg.includes('Failed to fetch dynamically imported module') ||
      msg.includes('Loading chunk') ||
      msg.includes('Loading CSS chunk')
    ) return;

    send({
      kind: 'error',
      message: msg,
      stack: (e.error as Error | undefined)?.stack,
      url: window.location.href,
      userAgent: navigator.userAgent,
      at: new Date().toISOString(),
    });
  });

  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason as { message?: string; stack?: string } | string | undefined;
    const message = typeof reason === 'string' ? reason : reason?.message ?? 'Unhandled rejection';
    if (
      message.includes('Failed to fetch dynamically imported module') ||
      message.includes('Loading chunk')
    ) return;

    send({
      kind: 'unhandledrejection',
      message,
      stack: typeof reason === 'object' ? reason?.stack : undefined,
      url: window.location.href,
      userAgent: navigator.userAgent,
      at: new Date().toISOString(),
    });
  });
}
