import { useState } from 'react';
import { Sparkles, X, Loader2, ArrowRight } from 'lucide-react';
import { Button } from '../ui/button';

interface AICopilotProps {
  onGenerate: (canvas: { nodes: unknown[]; edges: unknown[] }, name: string, description: string) => void;
  onClose: () => void;
}

const EXAMPLES = [
  'When a new email arrives, summarize it with AI and post to Slack',
  'Every Monday, pull sales data from a sheet and email a report',
  'When a form is submitted, classify the request and route to the right team',
  'Monitor a webhook for new orders, calculate tax, and update a spreadsheet',
];

export default function AICopilot({ onGenerate, onClose }: AICopilotProps) {
  const [prompt, setPrompt] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError('');

    try {
      const backendUrl = import.meta.env.VITE_BACKEND_URL || 'https://stryda.ai';
      const { waitForAuth } = await import('../../lib/authedFetch');
      await waitForAuth();
      const { auth } = await import('../../lib/firebase');
      const token = await auth.currentUser?.getIdToken();

      const res = await fetch(`${backendUrl}/api/workflows/generate`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ description: prompt }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || `Failed to generate workflow (${res.status})`);
      }

      const data = await res.json();
      onGenerate(data.canvas_data, data.name, data.description);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50" role="dialog" aria-modal="true" aria-labelledby="ai-copilot-title">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg mx-4">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-border">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-violet-500/15 flex items-center justify-center">
              <Sparkles size={16} className="text-violet-400" />
            </div>
            <div>
              <h2 id="ai-copilot-title" className="text-sm font-semibold text-foreground">AI Copilot</h2>
              <p className="text-[11px] text-muted-foreground">Describe a workflow and AI will build it</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 hover:bg-accent rounded-lg text-muted-foreground hover:text-foreground transition-colors" aria-label="Close AI Copilot">
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">
              What should this workflow do?
            </label>
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe your workflow in plain English..."
              rows={4}
              className="w-full px-3 py-2.5 bg-muted/50 border border-border rounded-xl text-sm text-foreground placeholder:text-muted-foreground focus:ring-2 focus:ring-violet-500/30 focus:border-violet-500/30 outline-none resize-none"
              aria-label="Workflow description"
              disabled={loading}
              onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) handleGenerate(); }}
            />
          </div>

          {/* Examples */}
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-wider mb-2">Examples</p>
            <div className="space-y-1.5">
              {EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  onClick={() => setPrompt(ex)}
                  disabled={loading}
                  className="w-full text-left text-xs text-muted-foreground hover:text-foreground hover:bg-accent/50 px-3 py-2 rounded-lg transition-colors border border-transparent hover:border-border"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p role="alert" className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg px-3 py-2">{error}</p>
          )}
        </div>

        {/* Footer */}
        <div className="p-5 pt-0 flex gap-2">
          <Button
            onClick={handleGenerate}
            disabled={loading || !prompt.trim()}
            className="flex-1 bg-violet-600 hover:bg-violet-700 text-white"
            aria-label={loading ? 'Generating workflow' : 'Generate workflow'}
          >
            {loading ? (
              <><Loader2 size={14} className="animate-spin" /> Generating...</>
            ) : (
              <><Sparkles size={14} /> Generate workflow</>
            )}
          </Button>
          <Button variant="outline" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
        </div>

        {loading && (
          <div className="px-5 pb-4">
            <div className="h-1 bg-muted rounded-full overflow-hidden">
              <div className="h-full bg-violet-500 rounded-full animate-pulse" style={{ width: '60%' }} />
            </div>
            <p className="text-[10px] text-muted-foreground mt-1.5">Claude is designing your workflow...</p>
          </div>
        )}
      </div>
    </div>
  );
}
