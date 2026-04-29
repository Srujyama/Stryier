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

/** Build headers with an optional auth token.
 *
 * FormData bodies must NOT carry a hardcoded Content-Type. The browser
 * generates `multipart/form-data; boundary=…` per request and any
 * pre-set Content-Type prevents that — the server then sees the body as
 * malformed JSON and rejects with `Field required`. Only set the JSON
 * default when the body is absent or already JSON-serialised. The same
 * goes for Blob and URLSearchParams which need their own browser-set
 * content types. (Bug surfaced 2026-04-29 on the scope-import upload
 * path — file disappeared because authedFetch forced JSON on FormData.)
 */
async function buildHeaders(opts: RequestInit, forceRefresh = false): Promise<HeadersInit> {
  const token = await auth.currentUser?.getIdToken(forceRefresh);
  const body = opts.body;
  const isBrowserSerialised =
    body instanceof FormData ||
    body instanceof Blob ||
    body instanceof URLSearchParams ||
    body instanceof ArrayBuffer ||
    (typeof ReadableStream !== 'undefined' && body instanceof ReadableStream);
  const headers: Record<string, string> = {
    ...(isBrowserSerialised ? {} : { 'Content-Type': 'application/json' }),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((opts.headers ?? {}) as Record<string, string>),
  };
  return headers;
}

/** In-flight GET request deduplication */
const inflight = new Map<string, Promise<unknown>>();

/** Authenticated fetch to the backend API.
 *  - Retries once on 401 with refreshed token
 *  - Retries once on network error for GET requests
 *  - Deduplicates simultaneous GET requests to the same path
 */
export async function authedFetch<T>(path: string, opts: RequestInit = {}): Promise<T> {
  await waitForAuth();

  const method = (opts.method || 'GET').toUpperCase();
  const isGet = method === 'GET' && !opts.body;

  // Deduplicate concurrent GETs to the same path
  if (isGet && inflight.has(path)) {
    return inflight.get(path) as Promise<T>;
  }

  const doFetch = async (): Promise<T> => {
    let res: Response;
    try {
      res = await fetch(`${BASE_URL}${path}`, {
        ...opts,
        headers: await buildHeaders(opts),
      });
    } catch (err) {
      // Retry once on network error for GET requests
      if (isGet) {
        await new Promise(r => setTimeout(r, 1000));
        try {
          res = await fetch(`${BASE_URL}${path}`, {
            ...opts,
            headers: await buildHeaders(opts),
          });
        } catch (retryErr) {
          throw new Error(
            `Network error: ${retryErr instanceof Error ? retryErr.message : 'Failed to fetch'}`,
          );
        }
      } else {
        throw new Error(
          `Network error: ${err instanceof Error ? err.message : 'Failed to fetch'}`,
        );
      }
    }

    // Retry once with a force-refreshed token on 401
    if (res!.status === 401 && auth.currentUser) {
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

    if (!res!.ok) {
      const text = await res!.text().catch(() => res!.statusText);
      throw new Error(text || `Error ${res!.status}`);
    }

    // Handle empty responses (e.g. 204 No Content)
    const contentType = res!.headers.get('content-type');
    if (res!.status === 204 || !contentType?.includes('application/json')) {
      return {} as T;
    }

    return res!.json();
  };

  if (isGet) {
    const promise = doFetch().finally(() => inflight.delete(path));
    inflight.set(path, promise);
    return promise;
  }

  return doFetch();
}
