/**
 * Shared authenticated fetch utility.
 * Waits for Firebase auth to initialize before making API calls.
 * Prevents "Failed to fetch" errors caused by auth race conditions.
 */
import { auth } from './firebase';

const BASE_URL = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';

let _authReady: Promise<void> | null = null;

/** Wait for Firebase auth to resolve (cached — only waits once) */
export function waitForAuth(): Promise<void> {
  if (auth.currentUser) return Promise.resolve();
  if (!_authReady) {
    _authReady = new Promise<void>((resolve) => {
      let settled = false;
      const unsub = auth.onAuthStateChanged(() => {
        if (settled) return;
        settled = true;
        unsub();
        _authReady = null;
        resolve();
      });
      // Safety timeout — don't block forever if user is not logged in
      setTimeout(() => {
        if (settled) return;
        settled = true;
        unsub();
        _authReady = null;
        resolve();
      }, 5000);
    });
  }
  return _authReady;
}

/** Build headers with an optional auth token */
async function buildHeaders(opts: RequestInit, forceRefresh = false): Promise<HeadersInit> {
  const token = await auth.currentUser?.getIdToken(forceRefresh);
  return {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(opts.headers ?? {}),
  };
}

/** Authenticated fetch to the backend API */
export async function authedFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  await waitForAuth();

  let res: Response;
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...opts,
      headers: await buildHeaders(opts),
    });
  } catch (err) {
    throw new Error(
      `Network error: ${err instanceof Error ? err.message : 'Failed to fetch'}`,
    );
  }

  // Retry once with a force-refreshed token on 401
  if (res.status === 401 && auth.currentUser) {
    try {
      res = await fetch(`${BASE_URL}${path}`, {
        ...opts,
        headers: await buildHeaders(opts, true),
      });
    } catch (err) {
      throw new Error(
        `Network error: ${err instanceof Error ? err.message : 'Failed to fetch'}`,
      );
    }
  }

  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(text || `Error ${res.status}`);
  }

  // Handle empty responses (e.g. 204 No Content)
  const contentType = res.headers.get('content-type');
  if (res.status === 204 || !contentType?.includes('application/json')) {
    return undefined as unknown as T;
  }

  return res.json();
}
