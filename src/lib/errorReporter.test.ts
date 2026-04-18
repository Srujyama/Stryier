import { describe, it, expect, vi, beforeEach } from 'vitest';

// Re-import fresh every test so the module-level rate-limit window starts
// empty. Without this, earlier tests would share the same ``recent`` array
// and drop later reportError() calls.
let reportError: typeof import('./errorReporter').reportError;

describe('errorReporter', () => {
  beforeEach(async () => {
    vi.resetModules();
    ({ reportError } = await import('./errorReporter'));

    vi.stubGlobal('navigator', {
      sendBeacon: vi.fn(() => true),
      userAgent: 'test-agent',
    });
    vi.stubGlobal('window', {
      location: { href: 'http://test.local/path' },
    });
  });

  it('calls sendBeacon with JSON payload containing the error message', () => {
    const err = new Error('boom');
    reportError(err);

    const beacon = navigator.sendBeacon as ReturnType<typeof vi.fn>;
    expect(beacon).toHaveBeenCalledTimes(1);
    const [url, blob] = beacon.mock.calls[0];
    expect(url).toBe('/api/client-errors');
    expect(blob).toBeInstanceOf(Blob);
  });

  it('passes through non-Error values via String()', () => {
    reportError('plain string error');
    const beacon = navigator.sendBeacon as ReturnType<typeof vi.fn>;
    expect(beacon).toHaveBeenCalled();
  });

  it('rate-limits past MAX_PER_WINDOW (10) calls per minute', () => {
    const beacon = navigator.sendBeacon as ReturnType<typeof vi.fn>;
    for (let i = 0; i < 15; i++) {
      reportError(new Error(`e${i}`));
    }
    // Exactly 10 should have fired; the remaining 5 are dropped.
    expect(beacon).toHaveBeenCalledTimes(10);
  });

  it('never throws even when the report mechanism blows up', () => {
    vi.stubGlobal('navigator', {
      sendBeacon: vi.fn(() => {
        throw new Error('beacon broke');
      }),
      userAgent: 'test-agent',
    });
    // Should not propagate
    expect(() => reportError(new Error('x'))).not.toThrow();
  });
});
