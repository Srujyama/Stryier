/**
 * Account onboarding for new authenticated users.
 * Step 1: Welcome
 * Step 2: Set up an API key (required)
 * Step 3: Choose what to build first
 * Persists completion to Firestore.
 */

import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../stores/authStore';
import {
  ArrowRight, Key, Sparkles, GitBranch, MessageSquare, Cpu,
  Table2, FileText, Loader2, Check, ExternalLink,
} from 'lucide-react';
import { Button } from '../ui/button';
import { Input } from '../ui/input';
import { getOnboardingStatus, completeOnboarding } from '../../api/firestoreApi';
import { useApi } from '../../api/useApi';

type Step = 'welcome' | 'apikey' | 'choose';

export default function NewUserOnboarding() {
  const { user } = useAuthStore();
  const navigate = useNavigate();
  const api = useApi();
  const [step, setStep] = useState<Step>('welcome');
  const [visible, setVisible] = useState(false);
  const [loading, setLoading] = useState(true);

  // API key state
  const [provider, setProvider] = useState<'anthropic' | 'openai' | 'google'>('anthropic');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!user || user.isGuest) { setLoading(false); return; }
    getOnboardingStatus()
      .then(completed => { if (!completed) setVisible(true); })
      .catch(e => { if (import.meta.env.DEV) console.error('[Onboarding] status check failed:', e); })
      .finally(() => setLoading(false));
  }, [user]);

  const handleSaveKey = useCallback(async () => {
    if (!apiKey.trim()) return;
    setSaving(true);
    setError('');
    try {
      await api.settings.setProviderKey(provider, apiKey.trim());
      const result = await api.settings.testProviderKey(provider);
      if (result.valid) {
        setSaved(true);
        setTimeout(() => setStep('choose'), 800);
      } else {
        setError(result.error || 'Key is invalid. Please check and try again.');
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }, [api, provider, apiKey]);

  const handleFinish = useCallback(async (route: string) => {
    setVisible(false);
    try { await completeOnboarding(); } catch { /* non-fatal */ }
    navigate(route);
  }, [navigate]);

  const handleSkipKey = useCallback(() => {
    setStep('choose');
  }, []);

  if (loading || !visible || !user || user.isGuest) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/60" role="dialog" aria-modal="true" aria-label="Account onboarding">
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-lg mx-4 overflow-hidden">

        {/* ── Step 1: Welcome ── */}
        {step === 'welcome' && (
          <div className="p-8 text-center">
            <div className="w-12 h-12 rounded-xl bg-violet-500/15 flex items-center justify-center mx-auto mb-4">
              <Sparkles size={24} className="text-violet-400" />
            </div>
            <h2 className="text-xl font-semibold text-foreground mb-2">welcome to stryda</h2>
            <p className="text-sm text-muted-foreground mb-2 max-w-sm mx-auto">
              Build AI workflows, chatbots, and autonomous agents — with your own API keys, built-in cost control, and human approval gates.
            </p>
            <p className="text-sm text-muted-foreground mb-6 max-w-sm mx-auto">
              let's get you set up in under a minute. first, we'll connect an AI provider so your automations can run.
            </p>
            <Button onClick={() => setStep('apikey')} className="w-full max-w-xs mx-auto">
              set up AI key <ArrowRight size={14} />
            </Button>
          </div>
        )}

        {/* ── Step 2: API Key Setup ── */}
        {step === 'apikey' && (
          <div className="p-8">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-xl bg-violet-500/15 flex items-center justify-center">
                <Key size={18} className="text-violet-400" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-foreground">connect an AI provider</h2>
                <p className="text-xs text-muted-foreground">add at least one key to power your automations</p>
              </div>
            </div>

            <p className="text-xs text-muted-foreground mb-2 leading-relaxed">
              Stryda uses AI models from Anthropic, OpenAI, or Google to power your workflows, agents, and chatbots. You bring your own key — we never see your data.
            </p>
            <p className="text-[11px] text-muted-foreground/70 mb-4">
              On a paid plan? You can skip this — the platform key covers you.
            </p>

            {/* Provider selector */}
            <div className="flex gap-2 mb-4" role="group" aria-label="AI provider selection">
              {([
                { id: 'anthropic' as const, label: 'Anthropic', placeholder: 'sk-ant-...' },
                { id: 'openai' as const, label: 'OpenAI', placeholder: 'sk-proj-...' },
                { id: 'google' as const, label: 'Google', placeholder: 'AIza...' },
              ]).map(p => (
                <button
                  key={p.id}
                  onClick={() => { setProvider(p.id); setApiKey(''); setError(''); setSaved(false); }}
                  aria-pressed={provider === p.id}
                  className={`flex-1 py-2 text-xs rounded-lg border transition-colors ${
                    provider === p.id
                      ? 'border-violet-500/40 bg-violet-500/10 text-foreground'
                      : 'border-border text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            {/* Key input */}
            <Input
              type="password"
              value={apiKey}
              onChange={e => { setApiKey(e.target.value); setError(''); setSaved(false); }}
              placeholder={provider === 'anthropic' ? 'sk-ant-api03-...' : provider === 'openai' ? 'sk-proj-...' : 'AIza...'}
              className="font-mono mb-2"
              disabled={saving || saved}
              aria-label={`${provider} API key`}
            />

            {error && <p role="alert" className="text-xs text-red-400 mb-2">{error}</p>}
            {saved && <p role="status" className="text-xs text-emerald-400 mb-2 flex items-center gap-1"><Check size={12} /> key verified and saved</p>}

            <div className="flex gap-2 mt-4">
              <Button onClick={handleSaveKey} disabled={!apiKey.trim() || saving || saved} className="flex-1">
                {saving ? <><Loader2 size={14} className="animate-spin" /> testing...</> : saved ? <><Check size={14} /> saved</> : 'save & verify'}
              </Button>
              <Button variant="outline" onClick={handleSkipKey} disabled={saving}>
                skip for now
              </Button>
            </div>

            <div className="mt-4 flex flex-col gap-1">
              <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noreferrer" className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1">
                get Anthropic key <ExternalLink size={10} />
              </a>
              <a href="https://platform.openai.com/api-keys" target="_blank" rel="noreferrer" className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1">
                get OpenAI key <ExternalLink size={10} />
              </a>
              <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-1">
                get Google key <ExternalLink size={10} />
              </a>
            </div>
          </div>
        )}

        {/* ── Step 3: Choose what to build ── */}
        {step === 'choose' && (
          <div className="p-8">
            <h2 className="text-lg font-semibold text-foreground mb-1">what do you want to build first?</h2>
            <p className="text-xs text-muted-foreground mb-6">pick one to get started. you can always explore the others later.</p>

            <div className="grid grid-cols-2 gap-2">
              {[
                { icon: GitBranch, label: 'workflow', desc: 'Chain AI steps, API calls, and logic into an automated pipeline that runs on a trigger or schedule.', route: '/workflows', color: 'text-violet-400' },
                { icon: MessageSquare, label: 'chatbot', desc: 'Create a conversational AI widget you can embed on your site to answer questions or help users.', route: '/chatbots', color: 'text-cyan-400' },
                { icon: Cpu, label: 'govern agents', desc: 'Register your Zapier, Make, or n8n agents and enforce policies, budgets, and approval gates.', route: '/connections/setup', color: 'text-amber-400' },
                { icon: Table2, label: 'table', desc: 'Store and manage structured data that your workflows and agents can read and write to.', route: '/tables', color: 'text-emerald-400' },
                { icon: FileText, label: 'form', desc: 'Build a form to collect input from users, then feed it into a workflow or table automatically.', route: '/forms', color: 'text-blue-400' },
                { icon: Sparkles, label: 'AI copilot', desc: 'Describe what you want in plain English and let AI build the workflow for you.', route: '/workflows', color: 'text-pink-400' },
              ].map(opt => (
                <button
                  key={opt.label}
                  onClick={() => handleFinish(opt.route)}
                  className="flex items-start gap-3 p-3 rounded-lg border border-border hover:border-violet-500/30 hover:bg-accent/50 transition-all text-left group"
                >
                  <opt.icon size={18} className={`${opt.color} mt-0.5 shrink-0`} />
                  <div>
                    <span className="text-sm font-medium text-foreground block">{opt.label}</span>
                    <span className="text-[11px] text-muted-foreground">{opt.desc}</span>
                  </div>
                </button>
              ))}
            </div>

            <button
              onClick={() => handleFinish('/dashboard')}
              className="w-full mt-3 text-xs text-muted-foreground hover:text-foreground text-center py-2 transition-colors"
            >
              skip — just take me to the dashboard
            </button>
          </div>
        )}

        {/* Progress dots */}
        <div className="px-8 pb-4 flex justify-center gap-1.5" role="group" aria-label={`Step ${step === 'welcome' ? 1 : step === 'apikey' ? 2 : 3} of 3`}>
          {(['welcome', 'apikey', 'choose'] as Step[]).map(s => (
            <div key={s} className={`w-1.5 h-1.5 rounded-full transition-colors ${s === step ? 'bg-violet-500' : 'bg-muted'}`} aria-hidden="true" />
          ))}
        </div>
      </div>
    </div>
  );
}
