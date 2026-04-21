import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bot, Check, ChevronRight, Copy, Loader2, Mail, MessageSquare,
  CreditCard, Users, Shield, Terminal, Plus, Trash2, RefreshCw, ArrowLeft,
  Sparkles, Zap, Blocks, Cpu, Wand2, Mic2, AlertTriangle, Play,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';

// Unified "Register Agent" flow. Formerly two separate pages — Onboarding
// (MCP-first) and /agents/new (webhook-URL wizard). As of 2026-04-20 the
// webhook path is dead and this is the single surface for connecting any
// agent to Stryda.
//
// Three linear steps:
//   1. Register agent  (pick host, mint MCP bearer, paste host-specific snippet, smoke-test)
//   2. Connect tools   (OAuth the integrations the agent can reach)
//   3. Set rules       (preview tool policies; edit in /policies)

// Host = *where the agent actually runs*. We mint an MCP bearer token and
// render a paste-in snippet tailored to each host's HTTP-node shape.
// 'custom' is the escape hatch for anything that speaks MCP directly.
type AgentKind = 'claude_desktop' | 'cursor' | 'zapier' | 'n8n' | 'make' | 'gumloop' | 'elevenlabs' | 'custom';

// Backend accepts only claude_desktop|cursor|custom|other. Non-native hosts
// get a 'custom' kind but we stash the platform in the display name and
// render platform-specific instructions.
function mcpKindFor(host: AgentKind): 'claude_desktop' | 'cursor' | 'custom' | 'other' {
  if (host === 'claude_desktop' || host === 'cursor') return host;
  return 'custom';
}

interface McpTokenSummary {
  id: string;
  token_prefix: string;
  label: string;
  created_at: string | null;
  last_used_at: string | null;
  expires_at: string | null;
  revoked_at: string | null;
  rotated_from: string | null;
}

interface McpClient {
  id: string;
  name: string;
  kind: string;
  status: string;
  created_at: string | null;
  last_sync_at: string | null;
  tokens?: McpTokenSummary[];
  // Plaintext is returned exactly once from POST create/rotate. Kept only
  // in component state for the copy banner; never persisted.
  bearer_token?: string;
  token_prefix?: string;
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
  token_prefix: string;
  mcp_url: string;
  config_snippets: {
    claude_desktop: unknown;
    cursor: unknown;
    custom: unknown;
    other: unknown;
    curl: string;
  };
}

interface FreshToken {
  clientId: string;
  plaintext: string;
  prefix: string;
}

interface IntegrationRow {
  id: string;
  provider: string;
  status: string;
}

type SmokeTestState =
  | { kind: 'idle' }
  | { kind: 'running' }
  | { kind: 'ok'; toolCount: number; durationMs: number }
  | { kind: 'fail'; message: string; httpStatus?: number };

// Three-mode approvals selector. Maps to Agent.require_approval +
// Agent.dangerous_action_approval on the backend. See ApprovalsCard below
// for the human labels.
type ApprovalMode = 'none' | 'sensitive' | 'all';

// Tool names flagged as "sensitive" when the user picks "sensitive only".
// Must match the canonical names in backend/mcp/registry.py — if these
// drift the backend silently ignores the entry, so keep them exact.
const SENSITIVE_TOOLS = [
  'comms.send_email',
  'comms.send_slack_message',
  'comms.calendar.create_event',
  'payments.create_refund',
  'crm.create_contact',
];

function approvalsPayload(mode: ApprovalMode): {
  require_approval: boolean;
  dangerous_action_approval: string[];
} {
  if (mode === 'all') {
    return { require_approval: true, dangerous_action_approval: [] };
  }
  if (mode === 'sensitive') {
    return { require_approval: false, dangerous_action_approval: SENSITIVE_TOOLS };
  }
  return { require_approval: false, dangerous_action_approval: [] };
}

// Map the wizard's AgentKind to the Agent.source_platform enum value. Most
// hosts map 1:1; MCP-native clients become "manual" since there's no
// originating workflow platform.
function sourcePlatformFor(kind: AgentKind): string {
  switch (kind) {
    case 'zapier': return 'zapier';
    case 'n8n': return 'n8n';
    case 'make': return 'make';
    case 'gumloop': return 'gumloop';
    case 'elevenlabs': return 'elevenlabs';
    case 'claude_desktop':
    case 'cursor':
    case 'custom':
    default:
      return 'manual';
  }
}

// ── Host catalog ─────────────────────────────────────────────────────────
// Order + layout matches the old Register Agent wizard so users pivoting
// from that flow see familiar options. Claude / Cursor are first because
// they're the native MCP clients and don't need host-specific glue.

interface HostSpec {
  id: AgentKind;
  name: string;
  desc: string;
  icon: React.ReactNode;
}

const HOST_OPTIONS: HostSpec[] = [
  { id: 'claude_desktop', name: 'Claude Desktop', desc: 'Native MCP. Recommended.', icon: <Bot size={22} /> },
  { id: 'cursor', name: 'Cursor', desc: 'Same MCP config shape as Claude.', icon: <Terminal size={22} /> },
  { id: 'gumloop', name: 'Gumloop', desc: 'HTTP Request node in your flow.', icon: <Bot size={22} /> },
  { id: 'zapier', name: 'Zapier', desc: 'Webhooks → Custom Request action.', icon: <Blocks size={22} /> },
  { id: 'n8n', name: 'n8n', desc: 'HTTP Request node with Header Auth.', icon: <Cpu size={22} /> },
  { id: 'make', name: 'Make', desc: 'HTTP — Make a Request module.', icon: <Wand2 size={22} /> },
  { id: 'elevenlabs', name: 'ElevenLabs', desc: 'Conversational AI custom tool.', icon: <Mic2 size={22} /> },
  { id: 'custom', name: 'Custom MCP client', desc: 'Any agent speaking Streamable HTTP MCP.', icon: <Sparkles size={22} /> },
];

const TOOL_PROVIDERS = [
  { id: 'slack',   name: 'Slack',   desc: 'Post messages to channels',          icon: <MessageSquare size={22} /> },
  { id: 'gmail',   name: 'Gmail',   desc: 'Send emails from your account',       icon: <Mail size={22} /> },
  { id: 'stripe',  name: 'Stripe',  desc: 'Issue refunds (approval required)',  icon: <CreditCard size={22} /> },
  { id: 'hubspot', name: 'HubSpot', desc: 'Create contacts',                     icon: <Users size={22} /> },
];

type Step = 'agent' | 'tools' | 'rules' | 'done';

// ── Token swap helpers ──
// Config snippets come from the backend with a <YOUR_MCP_TOKEN> placeholder.
// We replace it with the freshly-minted plaintext client-side.
const swapPlaceholder = (s: string, token: string): string =>
  s.replaceAll('<YOUR_MCP_TOKEN>', token);

const swapPlaceholderInJson = <T,>(block: T, token: string): T => {
  const raw = JSON.stringify(block);
  return JSON.parse(swapPlaceholder(raw, token)) as T;
};

export default function OnboardingPage() {
  usePageTitle('Register Agent');
  const navigate = useNavigate();

  const [step, setStep] = useState<Step>('agent');

  // Step 1 state
  const [agentKind, setAgentKind] = useState<AgentKind>('claude_desktop');
  const [agentName, setAgentName] = useState('My Agent');
  const [creating, setCreating] = useState(false);
  const [clients, setClients] = useState<McpClient[]>([]);
  const [activeConfig, setActiveConfig] = useState<ClientConfig | null>(null);
  const [freshToken, setFreshToken] = useState<FreshToken | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [smokeTest, setSmokeTest] = useState<SmokeTestState>({ kind: 'idle' });
  const [showLegacyWebhook, setShowLegacyWebhook] = useState(false);

  // Governance state — defaults are conservative so a user who doesn't
  // expand the advanced panel still gets a sane config.
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>('sensitive');
  const [perRunCap, setPerRunCap] = useState<number>(1.0);
  const [dailyCap, setDailyCap] = useState<number>(10.0);
  const [monthlyCap, setMonthlyCap] = useState<number>(100.0);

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

  // ── Load existing state on mount ──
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
      const igAny = ig as { integrations?: IntegrationRow[]; connected?: IntegrationRow[] };
      const rows = igAny.integrations || igAny.connected || [];
      setIntegrations(rows);
      setTools(ts.tools || []);
    });
    return () => { cancelled = true; };
  }, []);

  // ── Step 1 handlers ──
  //
  // Registration is two steps on the backend — create the Agent row for
  // governance (budget, scope, approvals) and mint an MCP client so the
  // host platform has a bearer to attach. We do them in that order so
  // that if the Agent create fails we never issue a bearer for a
  // registry-less identity.
  const handleRegister = useCallback(async () => {
    if (!agentName.trim()) return;
    setCreating(true);
    setSmokeTest({ kind: 'idle' });
    try {
      const hostLabel = HOST_OPTIONS.find(a => a.id === agentKind)?.name ?? agentKind;
      const approvalFields = approvalsPayload(approvalMode);

      // 1. Create the governed Agent row. Backend CreateAgentRequest
      // packs the wizard config into Agent.guardrails_config + maps
      // per-run cap to max_cost_per_run for the pipeline.
      await authedFetch('/api/agents', {
        method: 'POST',
        body: JSON.stringify({
          name: agentName.trim(),
          source_platform: sourcePlatformFor(agentKind),
          budget: {
            per_run: perRunCap,
            daily: dailyCap,
            monthly: monthlyCap,
            alert_at_80: true,
          },
          // Escalation email defaults to empty; user can add later from
          // Settings. Skipping here keeps the first-run fast.
          ...approvalFields,
          max_cost_per_run: perRunCap,
        }),
      });

      // 2. Mint an MCP client token for the host platform. Named so the
      // Registered agents list reads "Lead Qualifier (Gumloop)" not a
      // blind UUID.
      const created = await authedFetch<McpClient>('/api/mcp/clients', {
        method: 'POST',
        body: JSON.stringify({
          name: `${agentName.trim()} (${hostLabel})`,
          kind: mcpKindFor(agentKind),
        }),
      });
      if (created.bearer_token) {
        setFreshToken({
          clientId: created.id,
          plaintext: created.bearer_token,
          prefix: created.token_prefix || created.bearer_token.slice(0, 12),
        });
      }
      const cfg = await authedFetch<ClientConfig>(`/api/mcp/clients/${created.id}/config`);
      setActiveConfig(cfg);
      setClients((prev) => [created, ...prev]);
      toast({
        title: 'Agent registered',
        description: `Paste the bearer into ${hostLabel} — shown once.`,
        variant: 'success',
      });
    } catch (err) {
      toast({
        title: 'Could not register agent',
        description: err instanceof Error ? err.message : 'Try again',
        variant: 'destructive',
      });
    } finally {
      setCreating(false);
    }
  }, [agentName, agentKind, approvalMode, perRunCap, dailyCap, monthlyCap]);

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
    if (!window.confirm('Revoke this agent? All of its MCP tokens stop working immediately.')) return;
    try {
      await authedFetch(`/api/mcp/clients/${clientId}`, { method: 'DELETE' });
      setClients((prev) => prev.filter(c => c.id !== clientId));
      if (activeConfig?.client.id === clientId) setActiveConfig(null);
      if (freshToken?.clientId === clientId) setFreshToken(null);
      toast({ title: 'Agent revoked', variant: 'default' });
    } catch (err) {
      toast({ title: 'Revoke failed', description: err instanceof Error ? err.message : '', variant: 'destructive' });
    }
  }, [activeConfig, freshToken]);

  const handleRotate = useCallback(async (clientId: string) => {
    if (!window.confirm('Rotate bearer? The previous token keeps working for 5 minutes then revokes.')) return;
    try {
      const updated = await authedFetch<McpClient>(`/api/mcp/clients/${clientId}/rotate`, { method: 'POST' });
      if (updated.bearer_token) {
        setFreshToken({
          clientId: updated.id,
          plaintext: updated.bearer_token,
          prefix: updated.token_prefix || updated.bearer_token.slice(0, 12),
        });
      }
      const cfg = await authedFetch<ClientConfig>(`/api/mcp/clients/${clientId}/config`);
      setActiveConfig(cfg);
      setClients((prev) => prev.map(c => c.id === updated.id ? updated : c));
      toast({ title: 'Bearer rotated', variant: 'success', description: 'Previous token keeps working for 5 minutes.' });
    } catch (err) {
      toast({ title: 'Rotate failed', description: err instanceof Error ? err.message : '', variant: 'destructive' });
    }
  }, []);

  // ── Smoke test ──
  // Fires a real MCP tools/list against Stryda using the freshly-minted
  // bearer. Exists because the #1 onboarding bug we've hit is "user pastes
  // token but the header isn't attached on their side" — this button
  // confirms the token + URL combo actually works before they leave.
  const handleSmokeTest = useCallback(async () => {
    if (!activeConfig || !freshToken) return;
    setSmokeTest({ kind: 'running' });
    const startedAt = performance.now();
    try {
      const resp = await fetch(activeConfig.mcp_url, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${freshToken.plaintext}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
      });
      const durationMs = Math.round(performance.now() - startedAt);
      if (!resp.ok) {
        const body = await resp.text().catch(() => '');
        setSmokeTest({
          kind: 'fail',
          httpStatus: resp.status,
          message: `HTTP ${resp.status}${body ? ` — ${body.slice(0, 140)}` : ''}`,
        });
        return;
      }
      const json = await resp.json() as { result?: { tools?: unknown[] }; error?: { message?: string } };
      if (json.error) {
        setSmokeTest({ kind: 'fail', message: json.error.message || 'JSON-RPC error' });
        return;
      }
      const toolCount = Array.isArray(json.result?.tools) ? json.result!.tools!.length : 0;
      setSmokeTest({ kind: 'ok', toolCount, durationMs });
    } catch (err) {
      setSmokeTest({
        kind: 'fail',
        message: err instanceof Error ? err.message : 'Network error',
      });
    }
  }, [activeConfig, freshToken]);

  // ── Step 2 handlers ──
  const handleConnectTool = useCallback(async (provider: string) => {
    setConnectingProvider(provider);
    try {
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

  // ── Render helpers ──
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
          <h1 className="text-2xl font-semibold mb-1">Register Agent</h1>
          <p className="text-sm text-muted-foreground">
            Give any AI agent governed access to your tools — in three steps.
          </p>
        </header>

        <div className="flex items-center gap-2 mb-8">
          <StepPill label="1. Register agent" active={step === 'agent'} done={step === 'tools' || step === 'rules' || step === 'done'} />
          <ChevronRight size={14} className="text-muted-foreground" />
          <StepPill label="2. Connect tools" active={step === 'tools'} done={step === 'rules' || step === 'done'} />
          <ChevronRight size={14} className="text-muted-foreground" />
          <StepPill label="3. Set rules" active={step === 'rules'} done={step === 'done'} />
        </div>

        {step === 'agent' && (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Where does your agent run?</CardTitle>
                <CardDescription>
                  Stryda runs a single hosted MCP server. Your agent connects once with a bearer token
                  and can call every tool you authorize below. Every call is governed.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {HOST_OPTIONS.map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() => setAgentKind(a.id)}
                      className={cn(
                        'text-left border rounded-lg p-3 transition',
                        agentKind === a.id ? 'border-primary bg-primary/5' : 'border-border hover:border-muted-foreground/40'
                      )}
                    >
                      <div className="flex items-center gap-2 mb-1">{a.icon}<div className="text-sm font-medium">{a.name}</div></div>
                      <p className="text-[11px] text-muted-foreground leading-snug">{a.desc}</p>
                    </button>
                  ))}
                </div>

                <div className="mt-5 space-y-2">
                  <label className="text-xs font-medium text-muted-foreground">Display name</label>
                  <input
                    value={agentName}
                    onChange={(e) => setAgentName(e.target.value)}
                    className="w-full px-3 py-2 bg-background border border-border rounded-md text-sm"
                    placeholder="e.g. Lead Qualifier Bot"
                  />
                </div>

                <ApprovalsCard mode={approvalMode} onChange={setApprovalMode} />

                <BudgetCard
                  perRun={perRunCap} daily={dailyCap} monthly={monthlyCap}
                  onPerRun={setPerRunCap} onDaily={setDailyCap} onMonthly={setMonthlyCap}
                />

                <div className="flex items-center justify-end mt-5">
                  <Button onClick={handleRegister} disabled={creating || !agentName.trim()}>
                    {creating ? <Loader2 size={14} className="animate-spin mr-2" /> : <Plus size={14} className="mr-2" />}
                    Register agent
                  </Button>
                </div>
              </CardContent>
            </Card>

            {activeConfig && (
              <Card>
                <CardHeader>
                  <CardTitle>Your MCP connection</CardTitle>
                  <CardDescription>
                    The bearer token is shown once. Copy it now — if you lose it you'll need to rotate.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  {/* Raw credentials — always visible so power users can
                      skip the host-specific snippet below. */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-muted-foreground">MCP Server URL</span>
                      <Button size="sm" variant="ghost" onClick={() => handleCopy(activeConfig.mcp_url, 'URL')}>
                        {copied === 'URL' ? <Check size={12} /> : <Copy size={12} />}
                      </Button>
                    </div>
                    <code className="block text-xs bg-muted/40 px-3 py-2 rounded border border-border font-mono break-all">
                      {activeConfig.mcp_url}
                    </code>
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-xs font-medium text-muted-foreground">Bearer Token</span>
                      {freshToken && freshToken.clientId === activeConfig.client.id ? (
                        <Button size="sm" variant="ghost" onClick={() => handleCopy(freshToken.plaintext, 'Token')}>
                          {copied === 'Token' ? <Check size={12} /> : <Copy size={12} />}
                        </Button>
                      ) : null}
                    </div>
                    {freshToken && freshToken.clientId === activeConfig.client.id ? (
                      <>
                        <code className="block text-xs bg-muted/40 px-3 py-2 rounded border border-border font-mono break-all">
                          {freshToken.plaintext}
                        </code>
                        <p className="mt-1 text-[11px] text-amber-600 dark:text-amber-400">
                          Shown once. Stryda never returns it again — rotate if lost.
                        </p>
                      </>
                    ) : (
                      <div className="text-xs bg-muted/40 px-3 py-2 rounded border border-border font-mono text-muted-foreground">
                        {activeConfig.token_prefix ? `${activeConfig.token_prefix}…` : 'token hidden'} · rotate to see a new bearer
                      </div>
                    )}
                  </div>

                  {/* Smoke test — fires a real tools/list so the user knows
                      the token + URL combo works before they leave this tab. */}
                  <SmokeTestBanner
                    state={smokeTest}
                    onRun={handleSmokeTest}
                    disabled={!freshToken || freshToken.clientId !== activeConfig.client.id}
                    disabledReason={
                      !freshToken || freshToken.clientId !== activeConfig.client.id
                        ? 'Rotate to get a fresh token before running the smoke test.'
                        : undefined
                    }
                  />

                  {/* Host-specific paste-in snippet. */}
                  <HostSnippet
                    host={agentKind}
                    serverUrl={activeConfig.mcp_url}
                    token={
                      freshToken && freshToken.clientId === activeConfig.client.id
                        ? freshToken.plaintext
                        : '<YOUR_MCP_TOKEN>'
                    }
                    configSnippets={activeConfig.config_snippets}
                    onCopy={handleCopy}
                    copied={copied}
                  />

                  {/* Native-node warning — the whole point of routing through
                      Stryda is lost if the user's flow still calls Google /
                      Slack / etc directly. Only shown for HTTP-node hosts
                      because Claude/Cursor don't have native integrations
                      that bypass this. */}
                  {agentKind !== 'claude_desktop' && agentKind !== 'cursor' && (
                    <NativeNodeWarning host={agentKind} />
                  )}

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
                <CardHeader>
                  <CardTitle>Registered agents</CardTitle>
                  <CardDescription>
                    Each row is a Stryda MCP client — one bearer per agent. Rotate if compromised; revoke to kill all its tokens.
                  </CardDescription>
                </CardHeader>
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
                          <Button size="sm" variant="outline" onClick={() => handleRotate(c.id)}>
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

            {/* Advanced / legacy webhook mode — collapsed by default. Kept
                for retrofits where the host really does only speak webhooks. */}
            <details
              className="rounded-lg border border-border bg-muted/20 p-3"
              open={showLegacyWebhook}
              onToggle={(e) => setShowLegacyWebhook((e.target as HTMLDetailsElement).open)}
            >
              <summary className="text-xs font-medium text-muted-foreground cursor-pointer select-none">
                Advanced: legacy webhook ingest (not recommended)
              </summary>
              <div className="mt-2 space-y-2 text-xs text-muted-foreground">
                <p>
                  If your agent host can't call the MCP server directly, it can POST governance events to
                  <code className="mx-1 px-1 py-0.5 rounded bg-muted/40 font-mono">/api/governance/webhook/ingest</code>
                  with an API key. Connect the platform from the Platform Connections page to provision
                  the webhook URL + secret.
                </p>
                <p className="text-amber-600 dark:text-amber-400">
                  This path is for retrofits only. Stryda can't enforce policies on actions that never
                  reach the MCP server — prefer the MCP flow above whenever possible.
                </p>
              </div>
            </details>
          </div>
        )}

        {step === 'tools' && (
          <Card>
            <CardHeader>
              <CardTitle>Connect your tools</CardTitle>
              <CardDescription>
                Grant Stryda OAuth access to the tools your agent should be able to use. Every call
                still runs through your policies — these are just the adapters.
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
          <>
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

            <div className="mt-4">
              <CoverageCard host={agentKind} />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   Smoke-test banner. Shows the result of a live MCP tools/list call with
   the fresh bearer, so the user sees ✓ / ✗ before they leave the page.
   ════════════════════════════════════════════════════════════════════════ */

function SmokeTestBanner({
  state,
  onRun,
  disabled,
  disabledReason,
}: {
  state: SmokeTestState;
  onRun: () => void;
  disabled: boolean;
  disabledReason?: string;
}) {
  if (state.kind === 'idle') {
    return (
      <div className="flex items-center justify-between rounded-lg border border-dashed border-border bg-background p-3">
        <div>
          <p className="text-sm font-medium">Smoke test</p>
          <p className="text-xs text-muted-foreground">
            Run a live <code className="font-mono">tools/list</code> with this bearer to confirm it works.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {disabled && disabledReason && (
            <span className="text-[11px] text-muted-foreground">{disabledReason}</span>
          )}
          <Button size="sm" variant="outline" onClick={onRun} disabled={disabled}>
            <Play size={12} className="mr-1" />Run test
          </Button>
        </div>
      </div>
    );
  }
  if (state.kind === 'running') {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border bg-muted/20 p-3">
        <Loader2 size={14} className="animate-spin" />
        <p className="text-sm">Calling MCP server…</p>
      </div>
    );
  }
  if (state.kind === 'ok') {
    return (
      <div className="flex items-center justify-between rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3">
        <div className="flex items-center gap-2">
          <Check size={14} className="text-emerald-600 dark:text-emerald-400" />
          <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300">
            Connected — {state.toolCount} tool{state.toolCount === 1 ? '' : 's'} available · {state.durationMs} ms
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={onRun}>Run again</Button>
      </div>
    );
  }
  // Fail
  return (
    <div className="rounded-lg border border-red-500/30 bg-red-500/5 p-3">
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <AlertTriangle size={14} className="text-red-600 dark:text-red-400" />
          <p className="text-sm font-medium text-red-800 dark:text-red-300">
            Smoke test failed{state.httpStatus ? ` (HTTP ${state.httpStatus})` : ''}
          </p>
        </div>
        <Button size="sm" variant="ghost" onClick={onRun}>Retry</Button>
      </div>
      <p className="text-xs text-red-700 dark:text-red-400 break-words">{state.message}</p>
      <p className="text-[11px] text-muted-foreground mt-1">
        Double-check the bearer token was pasted with no trailing whitespace and the server URL is correct.
      </p>
    </div>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   Host-aware paste-in snippet. Rendering a curl for Claude Desktop makes
   no sense; rendering a Claude Desktop JSON block for Gumloop is useless.
   Each host gets a tailored block.
   ════════════════════════════════════════════════════════════════════════ */

interface HostSnippetProps {
  host: AgentKind;
  serverUrl: string;
  token: string;
  configSnippets: ClientConfig['config_snippets'];
  onCopy: (text: string, label: string) => void;
  copied: string | null;
}

function HostSnippet({ host, serverUrl, token, configSnippets, onCopy, copied }: HostSnippetProps) {
  if (host === 'claude_desktop' || host === 'cursor') {
    const block = host === 'cursor' ? configSnippets.cursor : configSnippets.claude_desktop;
    const swapped = token !== '<YOUR_MCP_TOKEN>' ? swapPlaceholderInJson(block, token) : block;
    const pretty = JSON.stringify(swapped, null, 2);
    const filename = host === 'cursor'
      ? '~/.cursor/mcp.json'
      : 'Claude Desktop → Settings → Developer → Edit Config';
    return (
      <SnippetBlock
        title={host === 'cursor' ? 'Cursor config JSON' : 'Claude Desktop config JSON'}
        subtitle={`Paste into ${filename}, then restart the app.`}
        body={pretty}
        copyLabel="Config"
        onCopy={onCopy}
        copied={copied}
      />
    );
  }

  // HTTP-node-style hosts all share the same wire shape: POST + bearer.
  // Only the UI wrapper differs; we render the node fields the user will
  // actually type into.
  const genericSteps = GENERIC_HTTP_STEPS[host as Exclude<AgentKind, 'claude_desktop' | 'cursor'>];
  const fieldsSnippet =
    `Method: POST\n` +
    `URL: ${serverUrl}\n` +
    `Header: Authorization: Bearer ${token}\n` +
    `Header: Content-Type: application/json\n` +
    `Body: {"jsonrpc":"2.0","id":1,"method":"tools/list"}`;
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">
        Paste into {HOST_OPTIONS.find(o => o.id === host)?.name}
      </p>
      <ol className="list-decimal list-inside space-y-1 text-xs text-muted-foreground pl-1">
        {genericSteps.map((s, i) => <li key={i}>{s}</li>)}
      </ol>
      <SnippetBlock
        title="Node fields"
        body={fieldsSnippet}
        copyLabel="Snippet"
        onCopy={onCopy}
        copied={copied}
      />
    </div>
  );
}

function SnippetBlock({
  title,
  subtitle,
  body,
  copyLabel,
  onCopy,
  copied,
}: {
  title: string;
  subtitle?: string;
  body: string;
  copyLabel: string;
  onCopy: (text: string, label: string) => void;
  copied: string | null;
}) {
  return (
    <div>
      <div className="flex items-center justify-between mb-1">
        <div>
          <span className="text-xs font-medium text-muted-foreground">{title}</span>
          {subtitle && (
            <p className="text-[11px] text-muted-foreground mt-0.5">{subtitle}</p>
          )}
        </div>
        <Button size="sm" variant="ghost" onClick={() => onCopy(body, copyLabel)}>
          {copied === copyLabel ? <Check size={12} /> : <Copy size={12} />}
        </Button>
      </div>
      <pre className="text-xs bg-muted/40 px-3 py-2 rounded border border-border overflow-auto font-mono whitespace-pre-wrap break-all">{body}</pre>
    </div>
  );
}

const GENERIC_HTTP_STEPS: Record<
  Exclude<AgentKind, 'claude_desktop' | 'cursor'>,
  string[]
> = {
  zapier: [
    'Add a "Webhooks by Zapier" → "Custom Request" action.',
    'Fill the fields below. In the Headers section, create one row per header.',
    'Leave Payload Type = JSON, Unflatten = no.',
  ],
  n8n: [
    'Add an "HTTP Request" node.',
    'Set Method, URL, and Body. Under "Authentication" pick "Header Auth".',
    'Create a Header Auth credential with Name = Authorization, Value = the Bearer line below.',
  ],
  make: [
    'Add the "HTTP — Make a Request" module.',
    'Fill the fields below. Add each Header row one at a time.',
    'Parse Response = Yes so downstream modules can read the JSON.',
  ],
  gumloop: [
    'Add an "HTTP Request" node to your flow.',
    'Paste the URL and method. Under Headers, create a row per header line.',
    'Body type = JSON, paste the body below.',
  ],
  elevenlabs: [
    'In the Conversational AI agent settings, open the "Tools" panel.',
    'Add a "Custom Tool" pointing at the URL below.',
    'In the Headers section set Authorization: Bearer <token>.',
  ],
  custom: [
    'Point your MCP client at the server URL using Streamable HTTP transport.',
    'Send the bearer on every request: Authorization: Bearer <token>.',
    'Start with a tools/list call to confirm the server is reachable.',
  ],
};

/* ════════════════════════════════════════════════════════════════════════
   Approvals + Budget cards. Both render inside the Register Agent card so
   the user picks their governance settings before minting the bearer —
   otherwise the Agent row gets created with defaults that may not match
   what they'd want.
   ════════════════════════════════════════════════════════════════════════ */

function ApprovalsCard({
  mode,
  onChange,
}: {
  mode: ApprovalMode;
  onChange: (m: ApprovalMode) => void;
}) {
  const options: Array<{ id: ApprovalMode; title: string; desc: string }> = [
    {
      id: 'none',
      title: 'None',
      desc: 'Agent acts autonomously. All tool calls run without a human in the loop.',
    },
    {
      id: 'sensitive',
      title: 'Sensitive only',
      desc: 'Email, Slack, calendar writes, payments, and contacts require a human approval.',
    },
    {
      id: 'all',
      title: 'All actions',
      desc: 'Every single tool call waits for a human to approve before running.',
    },
  ];
  return (
    <div className="mt-5 space-y-2">
      <label className="text-xs font-medium text-muted-foreground">Approvals</label>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={cn(
              'text-left border rounded-lg p-3 transition',
              mode === o.id ? 'border-primary bg-primary/5' : 'border-border hover:border-muted-foreground/40',
            )}
          >
            <div className="flex items-center gap-2 mb-1">
              <Shield size={14} className={mode === o.id ? 'text-primary' : 'text-muted-foreground'} />
              <span className="text-sm font-medium">{o.title}</span>
            </div>
            <p className="text-[11px] text-muted-foreground leading-snug">{o.desc}</p>
          </button>
        ))}
      </div>
    </div>
  );
}

function BudgetCard({
  perRun, daily, monthly, onPerRun, onDaily, onMonthly,
}: {
  perRun: number; daily: number; monthly: number;
  onPerRun: (n: number) => void; onDaily: (n: number) => void; onMonthly: (n: number) => void;
}) {
  return (
    <details className="mt-4 rounded-lg border border-border bg-muted/10">
      <summary className="px-3 py-2 text-xs font-medium text-muted-foreground cursor-pointer select-none flex items-center justify-between">
        <span>Budget caps</span>
        <span className="text-[11px] font-normal">
          ${perRun.toFixed(2)}/run · ${daily.toFixed(2)}/day · ${monthly.toFixed(2)}/month
        </span>
      </summary>
      <div className="px-3 py-3 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <BudgetInput label="Per run" value={perRun} onChange={onPerRun} />
        <BudgetInput label="Per day" value={daily} onChange={onDaily} />
        <BudgetInput label="Per month" value={monthly} onChange={onMonthly} />
      </div>
    </details>
  );
}

function BudgetInput({
  label, value, onChange,
}: {
  label: string; value: number; onChange: (n: number) => void;
}) {
  return (
    <label className="block">
      <span className="block text-[11px] font-medium text-muted-foreground mb-1">{label}</span>
      <div className="relative">
        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs text-muted-foreground">$</span>
        <input
          type="number"
          min={0}
          step={0.01}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
          className="w-full pl-5 pr-2 py-1.5 text-sm bg-background border border-border rounded-md"
        />
      </div>
    </label>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   Governance-coverage card. Tells the user which destinations are governed
   through Stryda (i.e. the MCP tools that exist today) and which actions
   they should NOT do through a native Zapier/Gumloop/Make node if they
   want to stay under governance.
   ════════════════════════════════════════════════════════════════════════ */

// Keep this in lockstep with backend/mcp/tools/*. Each row is a real
// registered MCP tool and a human action label for the "do this, not that"
// card. When you add a new tool on the backend, add a row here too.
const GOVERNED_TOOLS: Array<{ tool: string; action: string; native_node: string }> = [
  { tool: 'comms.send_email',           action: 'Send email (Gmail)',      native_node: 'Gmail / Send Email node' },
  { tool: 'comms.send_slack_message',   action: 'Post Slack message',      native_node: 'Slack / Post Message node' },
  { tool: 'comms.calendar.create_event',action: 'Create Google Calendar event', native_node: 'Google Calendar / Create Event node' },
  { tool: 'payments.create_refund',     action: 'Issue Stripe refund',     native_node: 'Stripe / Create Refund node' },
  { tool: 'crm.create_contact',         action: 'Create HubSpot contact',  native_node: 'HubSpot / Create Contact node' },
];

function CoverageCard({ host }: { host: AgentKind }) {
  const isHttpHost = host !== 'claude_desktop' && host !== 'cursor';
  return (
    <Card className="border-emerald-500/30 bg-emerald-500/5">
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Shield size={16} className="text-emerald-600 dark:text-emerald-400" />
          Governance coverage
        </CardTitle>
        <CardDescription>
          Stryda only governs actions that go through the MCP server. Use these tool names instead of
          native nodes so every call is audited and policy-checked.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <div className="divide-y divide-border/60">
          {GOVERNED_TOOLS.map((t) => (
            <div key={t.tool} className="flex items-center justify-between py-2 gap-3">
              <div>
                <div className="text-sm font-medium">{t.action}</div>
                <div className="text-[11px] text-muted-foreground">
                  Call <code className="font-mono text-foreground">{t.tool}</code>{' '}
                  {isHttpHost && (
                    <>— not the <span className="text-amber-600 dark:text-amber-400">{t.native_node}</span></>
                  )}
                </div>
              </div>
              <Check size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
            </div>
          ))}
        </div>
        {isHttpHost && (
          <p className="text-[11px] text-muted-foreground pt-2 border-t border-border/60">
            If a flow needs an action Stryda doesn't cover yet, it will fall back to the native node —
            which Stryda can't see. We're adding adapters; check the docs or ping support.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   Inline native-node warning shown on the registration card. The point is
   to hit the user with this message before they leave the page, because
   the moment they drag a native Google Calendar node into their Gumloop
   flow the governance story collapses.
   ════════════════════════════════════════════════════════════════════════ */

function NativeNodeWarning({ host }: { host: AgentKind }) {
  const hostName = HOST_OPTIONS.find(h => h.id === host)?.name ?? host;
  return (
    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
      <div className="flex items-start gap-2">
        <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-medium text-amber-800 dark:text-amber-300">
            Don't mix Stryda tools with {hostName}'s native nodes
          </p>
          <p className="text-muted-foreground">
            Stryda only governs calls that route through the MCP server above. A native "Send Gmail"
            or "Create Calendar Event" node inside {hostName} calls Google directly — Stryda never
            sees it, and your policies don't apply.
          </p>
          <p className="text-muted-foreground">
            For every destination you care about, replace the native node with an HTTP Request to the
            MCP server using the matching <code className="font-mono">comms.*</code> / <code className="font-mono">payments.*</code> / <code className="font-mono">crm.*</code> tool.
          </p>
        </div>
      </div>
    </div>
  );
}
