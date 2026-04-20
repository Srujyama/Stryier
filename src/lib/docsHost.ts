// Host-aware helpers for the docs subdomain.
//
// docs.stryda.ai serves the same React bundle as stryda.ai but mounts the
// documentation routes at the root of its own domain (so docs.stryda.ai/api
// instead of stryda.ai/docs/api). These helpers let the shared docs code
// keep writing paths in the canonical `/docs/...` form while automatically
// rendering the right target on either host.

export const DOCS_HOST = 'docs.stryda.ai';

export function isDocsHost(): boolean {
  if (typeof window === 'undefined') return false;
  return window.location.hostname === DOCS_HOST;
}

// Takes a canonical docs path (e.g. "/docs", "/docs/api") and returns the
// path the <Link> should navigate to on the current host.
//   On docs.stryda.ai   : /docs/api   -> /api          /docs -> /
//   On stryda.ai (main) : /docs/api   -> /docs/api     (unchanged)
export function docsPath(path: string): string {
  if (!isDocsHost()) return path;
  if (path === '/docs') return '/';
  if (path.startsWith('/docs/')) return path.slice(5);
  return path;
}
