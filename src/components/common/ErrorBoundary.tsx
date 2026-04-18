import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RefreshCcw, Home, ArrowLeft } from 'lucide-react';
import { reportError } from '../../lib/errorReporter';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export default class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    this.setState({ errorInfo: info });
    if (import.meta.env.DEV) {
      console.error('[ErrorBoundary]', error, info.componentStack);
    }
    reportError(error, { stack: info.componentStack ?? error.stack });
    // Best-effort Sentry capture. Dynamic import + try/catch so the boundary
    // stays functional when @sentry/react isn't installed in this build.
    // @ts-expect-error — optional dep; module may not be installed in every build
    import('@sentry/react')
      .then((Sentry: { captureException: (e: Error, ctx?: unknown) => void }) => {
        Sentry.captureException(error, {
          contexts: { react: { componentStack: info.componentStack ?? '' } },
        });
      })
      .catch(() => {
        /* Sentry not installed in this bundle — ignore */
      });
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) return this.props.fallback;

      return (
        <div className="flex items-center justify-center min-h-[400px] p-8" role="alert" aria-live="assertive">
          <div className="text-center max-w-md">
            <div className="w-14 h-14 rounded-2xl bg-destructive/10 flex items-center justify-center mx-auto mb-5" aria-hidden="true">
              <AlertTriangle size={24} className="text-destructive" />
            </div>
            <h3 className="text-xl font-semibold mb-2 text-foreground">Something went wrong</h3>
            <p className="text-sm text-muted-foreground mb-6">
              {this.state.error?.message || 'An unexpected error occurred. Your data is safe.'}
            </p>
            <div className="flex items-center justify-center gap-3">
              <button
                onClick={this.handleReset}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
                aria-label="Try again without reloading"
              >
                <RefreshCcw size={14} aria-hidden="true" /> Try Again
              </button>
              <button
                onClick={() => { window.location.href = '/dashboard'; }}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-secondary text-secondary-foreground text-sm font-medium hover:bg-secondary/80 transition-colors"
                aria-label="Go to dashboard"
              >
                <Home size={14} aria-hidden="true" /> Dashboard
              </button>
            </div>
            {import.meta.env.DEV && this.state.error && (
              <details className="mt-6 text-left">
                <summary className="text-xs text-muted-foreground cursor-pointer hover:text-foreground">
                  Developer details
                </summary>
                <pre className="mt-2 text-xs text-red-500 bg-red-500/5 border border-red-500/10 rounded-lg p-3 overflow-x-auto max-h-40 font-mono whitespace-pre-wrap">
                  {this.state.error.stack}
                </pre>
              </details>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
