/**
 * /developers — the launch-grade landing page for SDK buyers.
 *
 * Combines:
 *   1. SDK API-key management (the same calls Settings → API Keys uses;
 *      backed by /api/platform-keys, NOT Firestore — see
 *      backend/routes_platform_keys.py).
 *   2. Quickstart code blocks per language (Python sync, Python async,
 *      TypeScript). Copy-paste-ready against api.stryda.ai.
 *   3. Links to per-framework integration docs (LangChain, CrewAI,
 *      OpenAI Agents, Vercel AI, raw HTTP, raw MCP).
 *
 * This page exists so a buyer who lands on the docs and wants their key
 * has one obvious place to go — instead of hunting through
 * Settings → API Keys.
 */

import { useEffect, useMemo, useState } from 'react';
import { Key, Loader2, Trash2, Check as CheckIcon, ExternalLink } from 'lucide-react';
import { useApi } from '../api/useApi';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';
import { PageHeader, MonoChip } from '../components/governance/Primitives';
import { usePageTitle } from '../hooks/usePageTitle';
import { toast } from '../hooks/useToast';

interface PlatformKey {
  id: string;
  name: string;
  key_prefix: string;
  raw_key?: string | null;
  last_used_at: string | null;
  created_at: string;
}

type Lang = 'python' | 'python-async' | 'typescript';

const LANG_TABS: { key: Lang; label: string }[] = [
  { key: 'python', label: 'Python' },
  { key: 'python-async', label: 'Python (async)' },
  { key: 'typescript', label: 'TypeScript' },
];

function snippetForLang(lang: Lang): string {
  switch (lang) {
    case 'python':
      return [
        '# pip install stryda-sdk',
        '# export STRYDA_API_KEY=stryda_live_...',
        '',
        'from stryda_sdk import StrydaClient, governed, DeniedError',
        '',
        'with StrydaClient() as stryda:',
        '    with governed(',
        '        stryda,',
        '        tool="payments.refund",',
        '        action_type="payments.refund",',
        '        args={"charge_id": "ch_abc", "amount_cents": 4200},',
        '        cost_estimate=42.00,',
        '    ) as decision:',
        '        # ... your real Stripe call here ...',
        '        decision.record_outcome(',
        '            status="succeeded",',
        '            cost_usd=42.00,',
        '            provider_ref="re_abc",',
        '        )',
      ].join('\n');
    case 'python-async':
      return [
        '# pip install stryda-sdk',
        '# export STRYDA_API_KEY=stryda_live_...',
        '',
        'from stryda_sdk import AsyncStrydaClient, agoverned',
        '',
        'async with AsyncStrydaClient() as stryda:',
        '    async with agoverned(',
        '        stryda,',
        '        tool="payments.refund",',
        '        action_type="payments.refund",',
        '        args={"charge_id": "ch_abc", "amount_cents": 4200},',
        '        cost_estimate=42.00,',
        '    ) as decision:',
        '        # ... your real Stripe call here ...',
        '        await decision.record_outcome(',
        '            status="succeeded",',
        '            cost_usd=42.00,',
        '            provider_ref="re_abc",',
        '        )',
      ].join('\n');
    case 'typescript':
      return [
        '// npm install stryda-sdk',
        '// export STRYDA_API_KEY=stryda_live_...',
        '',
        'import { StrydaClient, governed } from "stryda-sdk";',
        '',
        'const stryda = new StrydaClient();',
        '',
        'await governed(',
        '  stryda,',
        '  {',
        '    tool: "payments.refund",',
        '    actionType: "payments.refund",',
        '    args: { charge_id: "ch_abc", amount_cents: 4200 },',
        '    costEstimate: 42.00,',
        '  },',
        '  async () => {',
        '    // ... your real Stripe call here ...',
        '    return { id: "re_abc" };',
        '  },',
        ');',
      ].join('\n');
  }
}

const FRAMEWORKS: { name: string; install: string; href: string }[] = [
  { name: 'LangChain', install: 'pip install stryda-langchain', href: '/docs/integrations/langchain' },
  { name: 'LangGraph', install: 'pip install stryda-langgraph', href: '/docs/integrations/langgraph' },
  { name: 'CrewAI', install: 'pip install stryda-crewai', href: '/docs/integrations/crewai' },
  { name: 'OpenAI Agents', install: 'pip install stryda-openai-agents', href: '/docs/integrations/openai-agents' },
  { name: 'Vercel AI SDK', install: 'npm install stryda-sdk', href: '/docs/integrations/vercel-ai' },
  { name: 'Raw MCP', install: '— protocol level', href: '/docs/integrations/raw-mcp' },
  { name: 'Raw HTTP', install: '— curl-friendly', href: '/docs/integrations/raw-http' },
];

export default function DevelopersPage() {
  usePageTitle('Developers');
  const api = useApi();

  const [keys, setKeys] = useState<PlatformKey[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newRawKey, setNewRawKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmRevokeId, setConfirmRevokeId] = useState<string | null>(null);
  const [lang, setLang] = useState<Lang>('python');

  useEffect(() => {
    api.platformKeys
      .list()
      .then((rows: PlatformKey[]) => setKeys(Array.isArray(rows) ? rows : []))
      .catch((e) => {
        if (import.meta.env.DEV) console.error('[Developers] list keys:', e);
        toast.error('Failed to load API keys');
      })
      .finally(() => setLoading(false));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCreate = async () => {
    setCreating(true);
    try {
      const key = await api.platformKeys.create(newKeyName || 'Default');
      setNewRawKey(key.raw_key || null);
      setKeys((prev) => [key, ...prev]);
      setNewKeyName('');
      toast.success('API key created');
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      await api.platformKeys.revoke(id);
      setKeys((prev) => prev.filter((k) => k.id !== id));
      setConfirmRevokeId(null);
      toast.success('API key revoked');
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const copy = (text: string) => {
    navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const code = useMemo(() => snippetForLang(lang), [lang]);

  return (
    <div className="min-h-screen py-10 px-6 md:px-10">
      <div className="max-w-[1280px] mx-auto space-y-5">
        <PageHeader
          eyebrow="Developers"
          title={<>Govern from your <span className="text-muted-foreground/60">SDK</span>.</>}
          subtitle={
            <>
              API keys for the Stryda SDK. Use <MonoChip>stryda_live_*</MonoChip> keys to
              authenticate <MonoChip>/api/v1/check-action</MonoChip> and
              {' '}<MonoChip>/api/v1/record-outcome</MonoChip>. Set
              {' '}<MonoChip>STRYDA_API_KEY</MonoChip> in your environment so the SDK
              picks it up automatically.
            </>
          }
        />

      {/* ── API Keys ────────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>API Keys</CardTitle>
          <CardDescription>
            Each key authenticates calls to{' '}
            <code className="text-xs">/api/v1/check-action</code> and{' '}
            <code className="text-xs">/api/v1/record-outcome</code>. Set{' '}
            <code className="text-xs">STRYDA_API_KEY</code> in your environment so the SDK reads it
            automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {newRawKey && (
            <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-lg p-4 space-y-2">
              <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                New API key created — copy it now, it won't be shown again!
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 text-xs font-mono bg-muted border border-border rounded px-2 py-1.5 break-all text-foreground">
                  {newRawKey}
                </code>
                <Button size="sm" variant="outline" onClick={() => copy(newRawKey)} className="transition-colors">
                  {copied ? (
                    <>
                      <CheckIcon size={12} aria-hidden="true" /> Copied
                    </>
                  ) : (
                    'Copy'
                  )}
                </Button>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setNewRawKey(null)} className="text-xs">
                Dismiss
              </Button>
            </div>
          )}

          <div className="flex items-center gap-3">
            <Input
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="Key name (e.g. Production)"
              className="flex-1"
            />
            <Button onClick={handleCreate} disabled={creating} className="transition-colors">
              {creating ? (
                <>
                  <Loader2 size={14} className="animate-spin" aria-hidden="true" /> Creating...
                </>
              ) : (
                <>
                  <Key size={14} aria-hidden="true" /> Create Key
                </>
              )}
            </Button>
          </div>

          {loading ? (
            <div className="text-center py-2">
              <Loader2 size={16} className="animate-spin text-muted-foreground mx-auto" aria-hidden="true" />
            </div>
          ) : keys.length === 0 && !newRawKey ? (
            // CLAUDE.md seed-honesty rule 2: empty must render honestly.
            // The input row above is the call-to-action; we don't need a
            // separate "No keys yet" full-width band that doubles the
            // card's vertical reach (caused a reported bloated-card UI
            // bug 2026-04-27). Render nothing — the empty Card with just
            // the input IS the honest empty state.
            null
          ) : (
            <div className="space-y-2">
              {keys.map((k) => (
                <div
                  key={k.id}
                  className="flex items-center justify-between py-2.5 px-3 border border-border rounded-lg bg-muted/30 hover:bg-muted/50 transition-colors"
                >
                  <div>
                    <p className="text-sm font-medium">{k.name}</p>
                    <p className="text-xs text-muted-foreground font-mono">{k.key_prefix}…</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {k.last_used_at && (
                      <span className="text-[10px] text-muted-foreground">
                        Used {new Date(k.last_used_at).toLocaleDateString()}
                      </span>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setConfirmRevokeId(k.id)}
                      aria-label={`Revoke API key ${k.name}`}
                      className="text-muted-foreground hover:text-destructive transition-colors"
                    >
                      <Trash2 size={12} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Revoke confirmation modal */}
          {confirmRevokeId && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center bg-black/40"
              role="alertdialog"
              aria-modal="true"
              aria-label="Confirm revoke API key"
              onClick={() => setConfirmRevokeId(null)}
            >
              <div
                className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-sm mx-4"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="p-6">
                  <div className="flex items-center gap-3 mb-4">
                    <div className="w-10 h-10 rounded-full bg-destructive/10 flex items-center justify-center">
                      <Key size={18} className="text-destructive" aria-hidden="true" />
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold">Revoke API key</h2>
                      <p className="text-xs text-muted-foreground">
                        {keys.find((k) => k.id === confirmRevokeId)?.name || 'This key'}
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground mb-5">
                    Are you sure? Any applications using this key will immediately lose access. This cannot be undone.
                  </p>
                  <div className="flex gap-2">
                    <Button
                      variant="destructive"
                      onClick={() => handleRevoke(confirmRevokeId)}
                      className="flex-1"
                    >
                      Revoke
                    </Button>
                    <Button variant="outline" onClick={() => setConfirmRevokeId(null)} className="flex-1">
                      Cancel
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ── Quickstart ─────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>Quickstart</CardTitle>
          <CardDescription>
            One governed tool call against your account. Set{' '}
            <code className="text-xs">STRYDA_API_KEY</code> first, then run.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2 mb-3 border-b border-border">
            {LANG_TABS.map((t) => (
              <button
                key={t.key}
                onClick={() => setLang(t.key)}
                className={
                  'text-xs px-3 py-2 transition-colors ' +
                  (lang === t.key
                    ? 'border-b-2 border-primary text-foreground'
                    : 'text-muted-foreground hover:text-foreground')
                }
                type="button"
              >
                {t.label}
              </button>
            ))}
          </div>
          <pre className="text-xs bg-muted border border-border rounded-md p-4 overflow-x-auto whitespace-pre">
            <code>{code}</code>
          </pre>
        </CardContent>
      </Card>

      {/* ── Frameworks ─────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle>Framework integrations</CardTitle>
          <CardDescription>
            Drop-in adapters that wrap the SDK in the agent framework you already use.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {FRAMEWORKS.map((f) => (
              <a
                key={f.name}
                href={f.href}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between p-3 border border-border rounded-lg hover:bg-muted/50 transition-colors"
              >
                <div>
                  <p className="text-sm font-medium">{f.name}</p>
                  <p className="text-xs text-muted-foreground font-mono">{f.install}</p>
                </div>
                <ExternalLink size={14} className="text-muted-foreground" aria-hidden="true" />
              </a>
            ))}
          </div>
        </CardContent>
      </Card>
      </div>
    </div>
  );
}
