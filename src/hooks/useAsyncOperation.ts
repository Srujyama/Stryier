import { useCallback, useRef, useState } from 'react';
import { useErrorStore } from '../stores/errorStore';
import { useLoadingStore } from '../stores/loadingStore';

export interface AsyncOperationOptions {
  errorMessage?: string;
  pushErrorToStore?: boolean;
  trackGlobalLoading?: boolean;
}

export interface AsyncOperationResult<T> {
  data: T | null;
  error: Error | null;
  loading: boolean;
  run: (...args: unknown[]) => Promise<T | null>;
  reset: () => void;
}

/**
 * Wrap an async function with loading + error state.
 *
 * - Tracks a per-hook ``loading`` boolean and ``error`` value.
 * - Optionally increments the global loading counter (for a page-level spinner).
 * - Optionally pushes the error into the global toast queue.
 * - Cancels stale results so a slow response from a previous call cannot
 *   overwrite a newer call's data.
 */
export function useAsyncOperation<TArgs extends unknown[], T>(
  fn: (...args: TArgs) => Promise<T>,
  opts: AsyncOperationOptions = {},
): AsyncOperationResult<T> {
  const {
    errorMessage,
    pushErrorToStore = true,
    trackGlobalLoading = true,
  } = opts;

  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [loading, setLoading] = useState(false);
  const callIdRef = useRef(0);

  const pushError = useErrorStore((s) => s.pushError);
  const beginGlobal = useLoadingStore((s) => s.begin);
  const endGlobal = useLoadingStore((s) => s.end);

  const reset = useCallback(() => {
    callIdRef.current += 1;
    setData(null);
    setError(null);
    setLoading(false);
  }, []);

  const run = useCallback(
    async (...args: unknown[]): Promise<T | null> => {
      const callId = ++callIdRef.current;
      setLoading(true);
      setError(null);
      if (trackGlobalLoading) beginGlobal();

      try {
        const result = await fn(...(args as TArgs));
        if (callId !== callIdRef.current) return null;
        setData(result);
        return result;
      } catch (e) {
        if (callId !== callIdRef.current) return null;
        const err = e instanceof Error ? e : new Error(String(e));
        setError(err);
        if (pushErrorToStore) {
          pushError(errorMessage ?? err.message, { detail: err.stack });
        }
        return null;
      } finally {
        if (callId === callIdRef.current) setLoading(false);
        if (trackGlobalLoading) endGlobal();
      }
    },
    [fn, errorMessage, pushErrorToStore, trackGlobalLoading, pushError, beginGlobal, endGlobal],
  );

  return { data, error, loading, run, reset };
}
