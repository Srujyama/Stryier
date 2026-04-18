import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bot, Check, ChevronRight, Copy, Loader2, Mail, MessageSquare,
  CreditCard, Users, Shield, Terminal, Plus, Trash2, RefreshCw, ArrowLeft,
  AlertTriangle, Sparkles, Zap,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';

// Stryda onboarding v2 — the new primary setup flow.
//
// Three linear steps:
//   1. Connect your agent  (register an MCP client, get bearer + config)
//   2. Connect your tools  (OAuth native integrations: Slack, Gmail, Stripe, HubSpot; or a workflow platform fallback)
//   3. Set your rules      (preview of the namespaced tool catalog + risk / approval labels)
//
// Deliberately does NOT ask for a Zapier API key on the main path. The
// legacy "paste platform API key" UX still exists under /connections/setup
// but is now surfaced only as an advanced/legacy option.

type AgentKind = 'claude_desktop' | 'cursor' | 'custom' | 'other';

interface McpClient {
  id: string;
  name: string;
  kind: string;
  status: string;
  created_at: string | null;
  last_sync_at: string | null;
  bearer_token?: string;
}

interface McpToolPreview {
  name: string;
  description: string;
  category: string;
  risk: 'low' | 'medium' | 'high';
  action_type: string;
  requires_approval: boolean;
  tags: string[];
}

interface ClientConfig {
  client: McpClient;
  bearer_token: string;
  mcp_url: string;
  config_snippets: {
    claude_desktop: unknown;
    cursor: unknown;
    custom: unknown;
    other: unknown;
    curl: string;
  };
}

interface IntegrationRow {
  id: string;
  provider: string;
  status: string;
}

const AGENT_OPTIONS: Array<{ id: AgentKind; name: string; desc: string; icon: React.ReactNode }> = [
  { id: 'claude_desktop', name: 'Claude Desktop', desc: 'Native MCP client. Recommended for most users.',
    icon: <Bot size={24} /> },
  { id: 'cursor', name: 'Cursor', desc: 'Cursor IDE uses the same MCP config shape as Claude.',
    icon: <Terminal size={24} /> },
  { id: 'custom', name: 'Custom MCP client', desc: 'Your own agent speaking Streamable HTTP MCP.',
    icon: <Sparkles size={24} /> },
  { id: 'other', name: 'Other MCP-compatible', desc: 'Any agent that supports tool calls via MCP.',
    icon: <Zap size={24} /> },
];

const TOOL_PROVIDERS = [
  { id: 'slack',   name: 'Slack',   desc: 'Post messages to channels', icon: <MessageSquare size={22} /> },
  { id: 'gmail',   name: 'Gmail',   desc: 'Send emails from your account', icon: <Mail size={22} /> },
  { id: 'stripe',  name: 'Stripe',  desc: 'Issue refunds (approval required)', icon: <CreditCard size={22} /> },
  { id: 'hubspot', name: 'HubSpot', desc: 'Create contacts', icon: <Users size={22} /> },
];

type Step = 'agent' | 'tools' | 'rules' | 'done';

export default function OnboardingPage() {
  usePageTitle('Onboarding');
  const navigate = useNavigate();

  const [step, setStep] = useState<Step>('agent');

  // Step 1 state
  const [agentKind, setAgentKind] = useState<AgentKind>('claude_desktop');
  const [agentName, setAgentName] = useState('My Claude Desktop');
  const [creating, setCreating] = useState(false);
  const [clients, setClients] = useState<McpClient[]>([]);
  const [activeConfig, setActiveConfig] = useState<ClientConfig | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  // Step 2 state
  const [integrations, setIntegrations] = useState<IntegrationRow[]>([]);
  const [connectingProvider, setConnectingProvider] = useState<string | null>(null);

  // Step 3 state
  const [tools, setTools] = useState<McpToolPreview[]>([]);

  const connectedByProvider = useMemo(() => {
    const s = new Set<string>();
    integrations.forEach((i) => { if (i.status === 'connected') s.add(i.provider); });
    return s;
  }, [integrations]);

  // ── Load existing state on mount ───────────────────────────────────────
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      authedFetch<{ clients: McpClient[] }>('/api/mcp/clients').catch(() => ({ clients: [] as McpClient[] })),
      authedFetch<{ integrations?: IntegrationRow[]; connected?: IntegrationRow[] }>('/api/integrations').catch(
        () => ({ integrations: [] as IntegrationRow[] }),
      ),
      authedFetch<{ tools: McpToolPreview[] }>('/api/mcp/tools').catch(() => ({ tools: [] as McpToolPreview[] })),
    ]).then(([cs, ig, ts]) => {
      if (cancelled) return;
      setClients(cs.clients || []);
      // The integrations listing endpoint shape varies by release — accept
      // either {integrations:[...]} or {connected:[...]}.
      const igAny = ig as { integrations?: IntegrationRow[]; connected?: IntegrationRow[] };
      const rows = igAny.integrations || igAny.connected || [];
      setIntegrations(rows);
      setTools(ts.tools || []);
    });
    return () => { cancelled = true; };
  }, []);

  // ── Step 1 handlers ────────────────────────────────────────────────────
  const handleRegister = useCallback(async () => {
    if (!agentName.trim()) return;
    setCreating(true);
    try {
      const created = await authedFetch<McpClient>('/api/mcp/clients', {
        method: 'POST',
        body: JSON.stringify({ name: agentName.trim(), kind: agentKind }),
      });
      const cfg = await authedFetch<ClientConfig>(`/api/mcp/clients/${created.id}/config`);
      setActiveConfig(cfg);
      setClients((prev) => [created, ...prev]);
      toast({ title: 'MCP client created', description: `Copy the config into ${AGENT_OPTIONS.find(a => a.id === agentKind)?.name}.`, variant: 'success' });
    } catch (err) {
      toast({ title: 'Could not register client', description: err instanceof Error ? err.message : 'Try again', variant: 'destructive' });
    } finally {
      setCreating(false);
    }
  }, [agentName, agentKind]);

  const handleCopy = useCallback((text: string, label: string) => {
    navigator.clipboard.writeText(text).then(
      () => {
        setCopied(label);
        toast({ title: 'Copied', description: label, variant: 'success', duration: 1500 });
        setTimeout(() => setCopied(null), 1500);
      },
      () => toast({ title: 'Copy failed', variant: 'destructive' })
    );
  }, []);

  const handleRevoke = useCallback(async (clientId: string) => {
    if (!window.confirm('Revoke this MCP client? Its bearer token will stop working immediately.')) return;
    try {
      await authedFetch(`/api/mcp/clients/${clientId}`, { method: 'DELETE' });
      setClients((prev) => prev.filter(c => c.id !== clientId));
      if (activeConfig?.client.id === clientId) setActiveConfig(null);
      toast({ title: 'Client revoked', variant: 'default' });
    } catch (err) {
      toast({ title: 'Revoke failed', description: err instanceof Error ? err.message : '', variant: 'destructive' });
    }
  }, [activeConfig]);

  const handleRotate = useCallback(async (clientId: string) => {
    if (!window.confirm('Rotate bearer? Current token stops working immediately.')) return;
    try {
      const updated = await authedFetch<McpClient>(`/api/mcp/clients/${clientId}/rotate`, { method: 'POST' });
      const cfg = await authedFetch<ClientConfig>(`/api/mcp/clients/${clientId}/config`);
      setActiveConfig(cfg);
      setClients((prev) => prev.map(c => c.id === updated.id ? updated : c));
      toast({ title: 'Bearer rotated', variant: 'success' });
    } catch (err) {
      toast({ title: 'Rotate failed', description: err instanceof Error ? err.message : '', variant: 'destructive' });
    }
  }, []);

  // ── Step 2 handlers ────────────────────────────────────────────────────
  const handleConnectTool = useCallback(async (provider: string) => {
    setConnectingProvider(provider);
    try {
      // Kick the OAuth flow for the provider. The existing integrations API
      // returns {authorize_url} for OAuth providers; API-key providers
      // return a hint asking the user to use the marketplace page.
      const resp = await authedFetch<{ authorize_url?: string; redirect?: string }>(
        `/api/integrations/${provider}/connect`,
        { method: 'POST' },
      );
      if (resp.authorize_url || resp.redirect) {
        window.location.href = (resp.authorize_url || resp.redirect) as string;
        return;
      }
      toast({ title: 'Opening integration', description: 'Complete the connection from the Integrations page.' });
      navigate(`/settings?tab=integrations&provider=${provider}`);
    } catch (err) {
      toast({
        title: 'Connect failed',
        description: err instanceof Error ? err.message : `Open the Integrations tab to connect ${provider}.`,
        variant: 'destructive',
      });
      navigate(`/settings?tab=integrations&provider=${provider}`);
    } finally {
      setConnectingProvider(null);
    }
  }, [navigate]);

  // ── Render helpers ─────────────────────────────────────────────────────
  const StepPill = ({ label, active, done }: { label: string; active: boolean; done: boolean }) => (
    <div className={cn(
      'flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium',
      active ? 'bg-primary text-primary-foreground' : done ? 'bg-muted text-foreground' : 'bg-muted/40 text-muted-foreground'
    )}>
      {done ? <Check size={12} /> : null}
      {label}
    </div>
  );

  return (
    <div className="min-h-screen bg-background text-foreground p-4 sm:p-6 animate-fade-in">
      <div className="max-w-4xl mx-auto">
        <header className="mb-6">
          <h1 className="text-2xl font-semibold mb-1">Welcome to Stryda</h1>
          <p className="text-sm text-muted-foreground">
            Give any AI agent governed access to your tools — in three steps.
          </p>
        </header>

        <div className="flex items-center gap-2 mb-8">
          <StepPill label="1. Connect your agent" active={step === 'agent'} done={step === 'tools' || step === 'rules' || step === 'done'} />
          <ChevronRight size={14} className="text-muted-foreground" />
          <StepPill label="2. Connect your tools" active={step === 'tools'} done={step === 'rules' || step === 'done'} />
          <ChevronRight size={14} className="text-muted-foreground" />
          <StepPill label="3. Set your rules" active={step === 'rules'} done={step === 'done'} />
        </div>

        {step === 'agent' && (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Pick your agent</CardTitle>
                <CardDescription>
                  Stryda runs a single hosted MCP server. Your agent connects once and can call every
                  tool you authorize below.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {AGENT_OPTIONS.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setAgentKind(a.id)}
                      className={cn(
                        'text-left border rounded-lg p-4 transition',
                        agentKind === a.id ? 'border-primary bg-primary/5' : 'border-border hover:border-muted-foreground/40'
                      )}
                    >
                      <div className="flex items-center gap-3 mb-1">{a.icon}<div className="font-medium">{a.name}</div></div>
                      <p className="text-xs text-muted-foreground">{a.desc}</p>
                    </button>
                  ))}
                </div>

                <div className="mt-5 space-y-2">
                  <label className="text-xs font-medium text-muted-foreground">Display name</label>
                  <input
                    value={agentName}
                    onChange={(e) => setAgentName(e.target.value)}
                    className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm"
                    placeholder="e.g. Laptop Claude"
                  />
                </div>

                <div className="flex items-center justify-between mt-5">
                  <Button variant="outline" onClick={() => navigate('/connections/setup')}>
                    <ArrowLeft size={14} className="mr-2" />Use legacy platform setup
                  </Button>
                  <Button onClick={handleRegister} disabled={creating || !agentName.trim()}>
                    {creating ? <Loader2 size={14} className="animate-spin mr-2" /> : <Plus size={14} className="mr-2" />}
                    Generate bearer token
                  </Button>
                </div>
              </CardContent>
            </Card>

            {activeConfig && (
              <Card>
                <CardHeader>
                  <CardTitle>Your MCP config</CardTitle>
                  <CardDescription>Paste this into your agent. The token is shown once — copy it now.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-muted-foreground">MCP Server URL</span>
                      <Button size="sm" variant="ghost" onClick={() => handleCopy(activeConfig.mcp_url, 'URL')}>
                        {copied === 'URL' ? <Check size={12} /> : <Copy size={12} />}
                      </Button>
                    </div>
                    <code className="block text-xs bg-muted/40 px-3 py-2 rounded border border-border font-mono">
                      {activeConfig.mcp_url}
                    </code>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-muted-foreground">Bearer Token</span>
                      <Button size="sm" variant="ghost" onClick={() => handleCopy(activeConfig.bearer_token, 'Token')}>
                        {copied === 'Token' ? <Check size={12} /> : <Copy size={12} />}
                      </Button>
                    </div>
                    <code className="block text-xs bg-muted/40 px-3 py-2 rounded border border-border font-mono break-all">
                      {activeConfig.bearer_token}
                    </code>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-muted-foreground">
                        {agentKind === 'cursor' ? 'Cursor config JSON' : 'Claude Desktop config JSON'}
                      </span>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleCopy(
                          JSON.stringify(
                            agentKind === 'cursor'
                              ? activeConfig.config_snippets.cursor
                              : activeConfig.config_snippets.claude_desktop,
                            null, 2,
                          ),
                          'Config',
                        )}
                      >
                        {copied === 'Config' ? <Check size={12} /> : <Copy size={12} />}
                      </Button>
                    </div>
                    <pre className="text-xs bg-muted/40 px-3 py-2 rounded border border-border overflow-auto font-mono">
{JSON.stringify(
  agentKind === 'cursor' ? activeConfig.config_snippets.cursor : activeConfig.config_snippets.claude_desktop,
  null, 2,
)}
                    </pre>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-muted-foreground">Smoke test (curl)</span>
                      <Button size="sm" variant="ghost" onClick={() => handleCopy(activeConfig.config_snippets.curl, 'Curl')}>
                        {copied === 'Curl' ? <Check size={12} /> : <Copy size={12} />}
                      </Button>
                    </div>
                    <pre className="text-xs bg-muted/40 px-3 py-2 rounded border border-border overflow-auto font-mono">{activeConfig.config_snippets.curl}</pre>
                  </div>
                  <div className="flex items-center justify-end pt-2">
                    <Button onClick={() => setStep('tools')}>
                      Next: connect tools<ChevronRight size={14} className="ml-2" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            )}

            {clients.length > 0 && (
              <Card>
                <CardHeader><CardTitle>Registered clients</CardTitle></CardHeader>
                <CardContent>
                  <div className="divide-y divide-border">
                    {clients.map((c) => (
                      <div key={c.id} className="flex items-center justify-between py-3">
                        <div>
                          <div className="text-sm font-medium">{c.name}</div>
                          <div className="text-xs text-muted-foreground">
                            {c.kind} · {c.status}
                            {c.created_at ? ` · created ${new Date(c.created_at).toLocaleDateString()}` : ''}
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <Button size="sm" variant="ghost" onClick={() => handleRotate(c.id)}>
                            <RefreshCw size={12} className="mr-1" />Rotate
                          </Button>
                          <Button size="sm" variant="ghost" onClick={() => handleRevoke(c.id)}>
                            <Trash2 size={12} className="mr-1" />Revoke
                          </Button>
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {step === 'tools' && (
          <Card>
            <CardHeader>
              <CardTitle>Connect your tools</CardTitle>
              <CardDescription>
                Grant Stryda OAuth access to the tools your agent should be able to use. Every call still
                runs through your policies — these are just the adapters.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {TOOL_PROVIDERS.map((p) => {
                  const connected = connectedByProvider.has(p.id);
                  return (
                    <div key={p.id} className="flex items-center justify-between border border-border rounded-lg p-4">
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-md bg-muted/40">{p.icon}</div>
                        <div>
                          <div className="text-sm font-medium">{p.name}</div>
                          <div className="text-xs text-muted-foreground">{p.desc}</div>
                        </div>
                      </div>
                      {connected ? (
                        <span className="text-xs text-green-600 font-medium flex items-center gap-1">
                          <Check size={12} />Connected
                        </span>
                      ) : (
                        <Button
                          size="sm"
                          disabled={connectingProvider === p.id}
                          onClick={() => handleConnectTool(p.id)}
                        >
                          {connectingProvider === p.id ? <Loader2 size={12} className="animate-spin mr-2" /> : null}
                          Connect
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="mt-6 p-4 rounded-md bg-muted/30 border border-dashed border-border">
                <div className="flex items-start gap-3">
                  <AlertTriangle size={16} className="text-amber-600 mt-0.5" />
                  <div>
                    <div className="text-sm font-medium">Have a Zapier / n8n / Make workflow?</div>
                    <p className="text-xs text-muted-foreground mb-2">
                      MCP is the recommended setup for AI agents. If you're retrofitting an existing
                      workflow and can't switch to native yet, you can still wire it in from the legacy
                      platform setup — but no API key paste is required on the main path anymore.
                    </p>
                    <Button size="sm" variant="outline" onClick={() => navigate('/connections/setup')}>
                      Open legacy workflow setup
                    </Button>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between mt-6">
                <Button variant="ghost" onClick={() => setStep('agent')}>
                  <ArrowLeft size={14} className="mr-2" />Back
                </Button>
                <Button onClick={() => setStep('rules')}>
                  Next: set rules<ChevronRight size={14} className="ml-2" />
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {step === 'rules' && (
          <Card>
            <CardHeader>
              <CardTitle>Set your rules</CardTitle>
              <CardDescription>
                Every tool call is evaluated against your authorization scope before it runs. This is
                what Stryda will enforce — edit the defaults any time from Policies.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="divide-y divide-border">
                {tools.map((t) => (
                  <div key={t.name} className="py-3">
                    <div className="flex items-center justify-between">
                      <div>
                        <div className="text-sm font-mono">{t.name}</div>
                        <div className="text-xs text-muted-foreground">{t.description}</div>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={cn(
                          'text-[10px] font-medium px-2 py-0.5 rounded-full',
                          t.risk === 'low' && 'bg-green-50 text-green-700',
                          t.risk === 'medium' && 'bg-amber-50 text-amber-700',
                          t.risk === 'high' && 'bg-red-50 text-red-700',
                        )}>{t.risk} risk</span>
                        {t.requires_approval && (
                          <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 flex items-center gap-1">
                            <Shield size={10} />approval required
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between mt-6">
                <Button variant="ghost" onClick={() => setStep('tools')}>
                  <ArrowLeft size={14} className="mr-2" />Back
                </Button>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => navigate('/policies')}>
                    Customize rules
                  </Button>
                  <Button onClick={() => setStep('done')}>
                    Finish<Check size={14} className="ml-2" />
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {step === 'done' && (
          <Card>
            <CardHeader>
              <CardTitle>You're set up</CardTitle>
              <CardDescription>Your agent now has governed access through the Stryda MCP server.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Open your dashboard to watch tool calls in real time. Every call — authorized, escalated,
                or denied — shows up in the audit log.
              </p>
              <div className="flex gap-2">
                <Button onClick={() => navigate('/dashboard')}>Go to dashboard</Button>
                <Button variant="outline" onClick={() => navigate('/audit')}>View audit log</Button>
              </div>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
