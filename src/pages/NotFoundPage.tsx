import { Link } from 'react-router-dom';
import { useEffect } from 'react';
import { Home, ArrowLeft, Search } from 'lucide-react';

export default function NotFoundPage() {
  useEffect(() => {
    document.title = 'Page Not Found - Stryda';
    return () => { document.title = 'Stryda'; };
  }, []);

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="max-w-md w-full text-center">
        <div className="text-8xl font-bold text-muted-foreground/20 mb-4 font-mono">404</div>
        <h1 className="text-2xl font-semibold text-foreground mb-2">Page not found</h1>
        <p className="text-sm text-muted-foreground mb-8">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="flex items-center justify-center gap-3">
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 transition-colors"
          >
            <Home size={14} /> Dashboard
          </Link>
          <button
            onClick={() => window.history.back()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-secondary text-secondary-foreground text-sm font-medium hover:bg-secondary/80 transition-colors"
          >
            <ArrowLeft size={14} /> Go Back
          </button>
        </div>
        <p className="text-xs text-muted-foreground/50 mt-8">
          Try pressing <kbd className="px-1.5 py-0.5 bg-muted rounded text-[10px] font-mono">{navigator.platform?.includes('Mac') ? '\u2318' : 'Ctrl'}K</kbd> to search for what you need
        </p>
      </div>
    </div>
  );
}
