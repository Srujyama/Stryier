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
      const unsub = auth.onAuthStateChanged(() => {
        unsub();
        _authReady = null;
        resolve();
      });
      // Safety timeout — don't block forever if user is not logged in
      setTimeout(() => { _authReady = null; resolve(); }, 5000);
    });
  }
  return _authReady;
}

/** Authenticated fetch to the backend API */
export async function authedFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  await waitForAuth();
  const token = await auth.currentUser?.getIdToken();
  const res = await fetch(`${BASE_URL}${path}`, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers ?? {}),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText);
    throw new Error(text || `Error ${res.status}`);
  }
  return res.json();
}
