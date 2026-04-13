/**
 * AiKeyGate — shows a banner when a free-plan user tries to use AI features
 * without having their own API key configured.
 *
 * Usage: wrap any AI-powered action with this component or use the hook.
 *
 *   <AiKeyGate>
 *     <button onClick={runAiFeature}>Run AI</button>
 *   </AiKeyGate>
 *
 * Or use the hook:
 *   const { hasAiAccess, GateBanner } = useAiKeyGate();
 *   if (!hasAiAccess) return <GateBanner />;
 */

import { useState, useEffect, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Key, Sparkles, ArrowRight } from 'lucide-react';
import { authedFetch } from '../../lib/authedFetch';

interface UserInfo {
  plan: string;
  has_ai_access: boolean;
}

let _cachedAccess: boolean | null = null;
let _cachePromise: Promise<boolean> | null = null;

async function checkAiAccess(): Promise<boolean> {
  if (_cachedAccess !== null) return _cachedAccess;
  if (_cachePromise) return _cachePromise;

  _cachePromise = authedFetch<UserInfo>('/api/auth/me')
    .then(data => {
      _cachedAccess = data.has_ai_access ?? true;
      _cachePromise = null;
      return _cachedAccess;
    })
    .catch(() => {
      _cachePromise = null;
      return true; // Default to allowing on error
    });

  return _cachePromise;
}

/** Clear the cache (call after user adds an API key) */
export function clearAiAccessCache() {
  _cachedAccess = null;
  _cachePromise = null;
}

/** Hook to check AI access */
export function useAiKeyGate() {
  const [hasAccess, setHasAccess] = useState<boolean | null>(null);

  useEffect(() => {
    checkAiAccess().then(setHasAccess);
  }, []);

  return {
    hasAiAccess: hasAccess === null ? true : hasAccess, // Optimistic until loaded
    loading: hasAccess === null,
    GateBanner: hasAccess === false ? AiKeyBanner : () => null,
  };
}

function AiKeyBanner() {
  const navigate = useNavigate();

  return (
    <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 mb-4">
      <div className="flex items-start gap-3">
        <div className="w-9 h-9 rounded-lg bg-amber-500/10 flex items-center justify-center shrink-0 mt-0.5">
          <Key size={16} className="text-amber-600" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-foreground mb-1 flex items-center gap-1.5">
            <Sparkles size={14} className="text-amber-500" />
            API Key Required
          </h3>
          <p className="text-xs text-muted-foreground mb-3">
            To use AI-powered features, add your API key in Settings or upgrade to a paid plan which includes platform AI access.
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => navigate('/settings')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-500 text-white hover:bg-amber-600 transition-colors"
            >
              <Key size={12} />
              Add API Key
            </button>
            <button
              onClick={() => navigate('/billing')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-border text-muted-foreground hover:text-foreground hover:border-foreground/20 transition-colors"
            >
              Upgrade Plan
              <ArrowRight size={12} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Wrapper component — renders children normally if user has AI access, shows banner if not */
export default function AiKeyGate({ children }: { children: ReactNode }) {
  const { hasAiAccess } = useAiKeyGate();

  return (
    <>
      {!hasAiAccess && <AiKeyBanner />}
      {children}
    </>
  );
}
