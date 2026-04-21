import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bot, Check, ChevronRight, Copy, Loader2, Shield, Terminal, Plus, Trash2, RefreshCw, ArrowLeft,
  Sparkles, Blocks, Cpu, Wand2, Mic2, AlertTriangle, Play, Power, FileText, ShieldCheck,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../components/ui/card';

// Unified "Register Agent" flow. As of 2026-04-20 the webhook path is dead
// and this is the single surface for connecting any agent to Stryda.
//
// Four linear steps:
//   1. Register agent  (pick host, mint MCP bearer, paste host-specific snippet, smoke-test)
//   2. Define scopes   (pick or create the authorization scope for this agent)
//   3. Set policies    (activate/deactivate the seeded governance policies)
//   4. Done            (governance-coverage summary)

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

interface ScopeRule {
  action_type: string;
  permission: 'auto_approve' | 'require_approval' | 'deny';
  cost_limit?: number;
}

interface Scope {
  id: string;
  name: string;
  description: string;
  is_default: boolean;
  rules: ScopeRule[];
}

interface Policy {
  id: string;
  name: string;
  description: string;
  policy_type: string;
  severity: string;
  status: string;
  enforcement_action: string;
  scope: string;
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

// Action types flagged as "sensitive" when the user picks "sensitive only".
// These are governance action_type strings — not MCP tool names — because
// the backend policy engine keys off action_type, and the same action type
// can be triggered by multiple tools or webhooks.
const SENSITIVE_ACTION_TYPES = [
  'email_send',
  'slack_post',
  'calendar_write',
  'payment_refund',
  'crm_write',
];

function approvalsPayload(mode: ApprovalMode): {
  require_approval: boolean;
  dangerous_action_approval: string[];
} {
  if (mode === 'all') {
    return { require_approval: true, dangerous_action_approval: [] };
  }
  if (mode === 'sensitive') {
    return { require_approval: false, dangerous_action_approval: SENSITIVE_ACTION_TYPES };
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

type Step = 'agent' | 'scopes' | 'policies' | 'done';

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

  // Step 2 state (Scopes)
  const [scopes, setScopes] = useState<Scope[]>([]);
  const [selectedScopeId, setSelectedScopeId] = useState<string | null>(null);
  const [scopesLoading, setScopesLoading] = useState(true);
  const [newScopeName, setNewScopeName] = useState('');
  const [creatingScope, setCreatingScope] = useState(false);

  // Step 3 state (Policies)
  const [policies, setPolicies] = useState<Policy[]>([]);
  const [policiesLoading, setPoliciesLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  // ── Load existing state on mount ──
  useEffect(() => {
    let cancelled = false;
    Promise.all([
      authedFetch<{ clients: McpClient[] }>('/api/mcp/clients').catch(() => ({ clients: [] as McpClient[] })),
      authedFetch<{ scopes: Scope[] }>('/api/governance/scopes').catch(() => ({ scopes: [] as Scope[] })),
      authedFetch<Policy[] | { policies: Policy[] }>('/api/governance/policies').catch(() => ([] as Policy[])),
    ]).then(([cs, sc, pol]) => {
      if (cancelled) return;
      setClients(cs.clients || []);
      const scopeList = sc.scopes || [];
      setScopes(scopeList);
      const defaultScope = scopeList.find((s) => s.is_default) || scopeList[0];
      if (defaultScope) setSelectedScopeId(defaultScope.id);
      setScopesLoading(false);
      const polList = Array.isArray(pol) ? pol : (pol as { policies: Policy[] })?.policies ?? [];
      setPolicies(polList);
      setPoliciesLoading(false);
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
          ...approvalFields,
          max_cost_per_run: perRunCap,
        }),
      });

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

  // ── Step 2 handlers (Scopes) ──
  const handleCreateScope = useCallback(async () => {
    const name = newScopeName.trim();
    if (!name) return;
    setCreatingScope(true);
    try {
      const resp = await authedFetch<{ scope: Scope }>('/api/governance/scopes', {
        method: 'POST',
        body: JSON.stringify({
          name,
          description: `Created during onboarding for ${agentName.trim() || 'new agent'}.`,
          is_default: scopes.length === 0,
          rules: [
            { action_type: '*_read', permission: 'auto_approve' },
            { action_type: '*_write', permission: 'require_approval' },
            { action_type: '*_send', permission: 'require_approval' },
            { action_type: 'delete_*', permission: 'deny' },
          ],
        }),
      });
      const created = resp.scope;
      setScopes((prev) => [created, ...prev]);
      setSelectedScopeId(created.id);
      setNewScopeName('');
      toast({ title: 'Scope created', description: created.name, variant: 'success' });
    } catch (err) {
      toast({
        title: 'Could not create scope',
        description: err instanceof Error ? err.message : 'Try again',
        variant: 'destructive',
      });
    } finally {
      setCreatingScope(false);
    }
  }, [newScopeName, agentName, scopes.length]);

  // ── Step 3 handlers (Policies) ──
  const handleTogglePolicy = useCallback(async (policy: Policy) => {
    const newStatus = policy.status === 'active' ? 'disabled' : 'active';
    setTogglingId(policy.id);
    try {
      await authedFetch(`/api/governance/policies/${policy.id}`, {
        method: 'PUT',
        body: JSON.stringify({ status: newStatus }),
      });
      setPolicies((prev) => prev.map((p) => (p.id === policy.id ? { ...p, status: newStatus } : p)));
      toast({
        title: newStatus === 'active' ? 'Policy activated' : 'Policy deactivated',
        description: policy.name,
        variant: newStatus === 'active' ? 'success' : 'default',
      });
    } catch (err) {
      toast({
        title: 'Could not update policy',
        description: err instanceof Error ? err.message : 'Try again',
        variant: 'destructive',
      });
    } finally {
      setTogglingId(null);
    }
  }, []);

  const selectedScope = useMemo(
    () => scopes.find((s) => s.id === selectedScopeId) ?? null,
    [scopes, selectedScopeId],
  );

  const activeScopes = useMemo(
    () => (selectedScope ? [selectedScope] : scopes.filter((s) => s.is_default)),
    [selectedScope, scopes],
  );

  const activePolicies = useMemo(
    () => policies.filter((p) => p.status === 'active'),
    [policies],
  );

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
            Give any AI agent a governed identity — scope, policies, and audit in three steps.
          </p>
        </header>

        <div className="flex items-center gap-2 mb-8 flex-wrap">
          <StepPill label="1. Register agent" active={step === 'agent'} done={step === 'scopes' || step === 'policies' || step === 'done'} />
          <ChevronRight size={14} className="text-muted-foreground" />
          <StepPill label="2. Define scopes" active={step === 'scopes'} done={step === 'policies' || step === 'done'} />
          <ChevronRight size={14} className="text-muted-foreground" />
          <StepPill label="3. Set policies" active={step === 'policies'} done={step === 'done'} />
        </div>

        {step === 'agent' && (
          <div className="space-y-6">
            <Card>
              <CardHeader>
                <CardTitle>Where does your agent run?</CardTitle>
                <CardDescription>
                  Stryda runs a single hosted MCP server. Your agent connects once with a bearer token
                  and every call it makes is checked against a scope and policies you define.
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

                  {/* Governance-plane warning — the whole point of routing
                      through Stryda's check_action is lost if the flow skips
                      it on some branches. Only shown for HTTP-node hosts
                      because Claude/Cursor call MCP natively. */}
                  {agentKind !== 'claude_desktop' && agentKind !== 'cursor' && (
                    <GovernancePlaneWarning host={agentKind} />
                  )}

                  <div className="flex items-center justify-end pt-2">
                    <Button onClick={() => setStep('scopes')}>
                      Next: define scopes<ChevronRight size={14} className="ml-2" />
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
                  reach the governance plane — prefer the MCP flow above whenever possible.
                </p>
              </div>
            </details>
          </div>
        )}

        {step === 'scopes' && (
          <Card>
            <CardHeader>
              <CardTitle>Define the scope for this agent</CardTitle>
              <CardDescription>
                A scope is the set of action types this agent is allowed to take — read/write/send
                rules, cost caps, and deny-lists. Every governance check is evaluated against the
                selected scope.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {scopesLoading ? (
                <div className="flex items-center justify-center py-8 text-muted-foreground text-sm">
                  <Loader2 size={14} className="animate-spin mr-2" />Loading scopes…
                </div>
              ) : (
                <>
                  {scopes.length > 0 && (
                    <div className="space-y-2 mb-4">
                      <label className="text-xs font-medium text-muted-foreground">Pick an existing scope</label>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        {scopes.map((s) => {
                          const isSelected = selectedScopeId === s.id;
                          return (
                            <button
                              key={s.id}
                              type="button"
                              onClick={() => setSelectedScopeId(s.id)}
                              className={cn(
                                'text-left border rounded-lg p-3 transition',
                                isSelected ? 'border-primary bg-primary/5' : 'border-border hover:border-muted-foreground/40',
                              )}
                            >
                              <div className="flex items-center justify-between gap-2 mb-1">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Shield size={14} className={isSelected ? 'text-primary shrink-0' : 'text-muted-foreground shrink-0'} />
                                  <span className="text-sm font-medium truncate">{s.name}</span>
                                </div>
                                {s.is_default && (
                                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                                    default
                                  </span>
                                )}
                              </div>
                              {s.description && (
                                <p className="text-[11px] text-muted-foreground leading-snug">{s.description}</p>
                              )}
                              <p className="text-[10px] text-muted-foreground mt-1">
                                {s.rules.length} rule{s.rules.length === 1 ? '' : 's'}
                              </p>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="rounded-lg border border-dashed border-border bg-muted/10 p-3 space-y-2">
                    <p className="text-xs font-medium text-muted-foreground">Or create a new scope</p>
                    <div className="flex gap-2">
                      <input
                        value={newScopeName}
                        onChange={(e) => setNewScopeName(e.target.value)}
                        placeholder="e.g. Support agent scope"
                        className="flex-1 px-3 py-2 bg-background border border-border rounded-md text-sm"
                      />
                      <Button onClick={handleCreateScope} disabled={creatingScope || !newScopeName.trim()}>
                        {creatingScope ? <Loader2 size={14} className="animate-spin mr-2" /> : <Plus size={14} className="mr-2" />}
                        Create scope
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      Seeded with reads auto-approved, writes + sends requiring approval, and deletes denied.
                      Customize it any time from Scopes.
                    </p>
                  </div>

                  {selectedScope && selectedScope.rules.length > 0 && (
                    <div className="mt-4 rounded-lg border border-border bg-background p-3">
                      <p className="text-xs font-medium text-muted-foreground mb-2">Rules in "{selectedScope.name}"</p>
                      <div className="space-y-1.5">
                        {selectedScope.rules.map((r, i) => (
                          <div key={`${r.action_type}-${i}`} className="flex items-center justify-between text-xs">
                            <code className="font-mono text-foreground">{r.action_type}</code>
                            <span className={cn(
                              'text-[10px] font-medium px-2 py-0.5 rounded-full',
                              r.permission === 'auto_approve' && 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
                              r.permission === 'require_approval' && 'bg-amber-500/10 text-amber-700 dark:text-amber-400',
                              r.permission === 'deny' && 'bg-red-500/10 text-red-700 dark:text-red-400',
                            )}>
                              {r.permission.replace('_', ' ')}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="flex items-center justify-between mt-6">
                <Button variant="ghost" onClick={() => setStep('agent')}>
                  <ArrowLeft size={14} className="mr-2" />Back
                </Button>
                <Button onClick={() => setStep('policies')} disabled={!selectedScopeId && scopes.length > 0}>
                  Next: set policies<ChevronRight size={14} className="ml-2" />
                </Button>
              </div>
            </CardContent>
          </Card>
        )}

        {step === 'policies' && (
          <Card>
            <CardHeader>
              <CardTitle>Activate your policies</CardTitle>
              <CardDescription>
                Policies run on top of scopes — global rules that apply to every governed action.
                Stryda seeds a starter set in draft. Activate the ones you want enforced; leave the
                rest disabled.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {policiesLoading ? (
                <div className="flex items-center justify-center py-8 text-muted-foreground text-sm">
                  <Loader2 size={14} className="animate-spin mr-2" />Loading policies…
                </div>
              ) : policies.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-8 text-center">
                  <FileText size={20} className="text-muted-foreground/60 mb-2" />
                  <p className="text-sm text-muted-foreground">No policies seeded yet.</p>
                  <Button variant="outline" size="sm" className="mt-3" onClick={() => navigate('/policies')}>
                    Open Policies
                  </Button>
                </div>
              ) : (
                <div className="divide-y divide-border">
                  {policies.map((p) => {
                    const isActive = p.status === 'active';
                    const isToggling = togglingId === p.id;
                    return (
                      <div key={p.id} className="py-3 flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-medium">{p.name}</span>
                            <span className={cn(
                              'text-[10px] font-medium px-1.5 py-0.5 rounded-full border',
                              isActive
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/20'
                                : 'bg-muted text-muted-foreground border-border',
                            )}>
                              {isActive ? 'active' : p.status}
                            </span>
                            <span className="text-[10px] font-medium px-1.5 py-0.5 rounded-full bg-muted/60 text-muted-foreground uppercase tracking-wider">
                              {p.policy_type.replace('_', ' ')}
                            </span>
                          </div>
                          {p.description && (
                            <p className="text-xs text-muted-foreground mt-1">{p.description}</p>
                          )}
                          <p className="text-[11px] text-muted-foreground mt-1">
                            Enforcement: <span className="font-medium text-foreground">{p.enforcement_action}</span>
                          </p>
                        </div>
                        <Button
                          size="sm"
                          variant={isActive ? 'outline' : 'default'}
                          disabled={isToggling}
                          onClick={() => handleTogglePolicy(p)}
                        >
                          {isToggling ? <Loader2 size={12} className="animate-spin mr-1" /> : <Power size={12} className="mr-1" />}
                          {isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="flex items-center justify-between mt-6">
                <Button variant="ghost" onClick={() => setStep('scopes')}>
                  <ArrowLeft size={14} className="mr-2" />Back
                </Button>
                <div className="flex gap-2">
                  <Button variant="outline" onClick={() => navigate('/policies')}>
                    Customize policies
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
                <CardDescription>Your agent now has a governed identity on Stryda.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <p className="text-sm text-muted-foreground">
                  Open your dashboard to watch governance checks in real time. Every action —
                  authorized, escalated, or denied — is recorded in the accountability ledger.
                </p>
                <div className="flex gap-2">
                  <Button onClick={() => navigate('/dashboard')}>Go to dashboard</Button>
                  <Button variant="outline" onClick={() => navigate('/audit')}>View audit log</Button>
                </div>
              </CardContent>
            </Card>

            <div className="mt-4">
              <CoverageCard
                host={agentKind}
                activeScopes={activeScopes}
                activePolicies={activePolicies}
              />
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
   Each HTTP-node host gets the check_action pattern tailored to its UI.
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

  // HTTP-node-style hosts all speak the same governance-plane wire format:
  // POST /api/governance/webhook/ingest with { agent_id, action_type,
  // action_detail, cost_estimate }. Response is authorized|escalated|denied.
  // This snippet shows the check_action pattern with a real call example.
  //
  // The host-specific steps differ only in *where* you paste these fields
  // in that platform's UI — the wire contract is identical.
  const checkActionUrl = serverUrl.replace(/\/mcp\/?$/, '') + '/api/governance/check';
  // Fall back to webhook ingest endpoint if we can't derive a clean check URL.
  const endpoint = checkActionUrl.includes('/api/governance/check')
    ? serverUrl.replace(/\/mcp.*$/, '') + '/api/governance/webhook/ingest'
    : serverUrl;

  const genericSteps = GENERIC_HTTP_STEPS[host as Exclude<AgentKind, 'claude_desktop' | 'cursor'>];
  const fieldsSnippet =
    `# 1. Before the action runs, call Stryda to check it\n` +
    `Method: POST\n` +
    `URL: ${endpoint}\n` +
    `Header: Authorization: Bearer ${token}\n` +
    `Header: Content-Type: application/json\n` +
    `Body:\n` +
    `{\n` +
    `  "agent_id": "<your agent id>",\n` +
    `  "action_type": "email_send",\n` +
    `  "action_detail": {\n` +
    `    "to": "lead@example.com",\n` +
    `    "subject": "Follow-up",\n` +
    `    "body": "Hi there…"\n` +
    `  },\n` +
    `  "cost_estimate": 0.02\n` +
    `}\n\n` +
    `# 2. Stryda responds with one of:\n` +
    `#   { "result": "authorized", ... }  → proceed with the action\n` +
    `#   { "result": "escalated", ... }   → wait for human approval\n` +
    `#   { "result": "denied", ... }      → do not run the action`;
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium text-muted-foreground">
        Paste into {HOST_OPTIONS.find(o => o.id === host)?.name}
      </p>
      <ol className="list-decimal list-inside space-y-1 text-xs text-muted-foreground pl-1">
        {genericSteps.map((s, i) => <li key={i}>{s}</li>)}
      </ol>
      <SnippetBlock
        title="check_action call"
        subtitle="Call this before every governed action. Only run the action if the response is authorized."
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
    'Add a "Webhooks by Zapier" → "Custom Request" action before the step that performs the action.',
    'Fill the fields below. In the Headers section, create one row per header.',
    'Leave Payload Type = JSON, Unflatten = no.',
    'Add a Filter step right after: only continue if result equals "authorized".',
    'If Zapier rejects the Authorization header, swap to header name "X-Stryda-Token" with just the token value (no "Bearer " prefix). Zapier strips Authorization on some accounts.',
  ],
  n8n: [
    'Add an "HTTP Request" node before the node that performs the action.',
    'Set Method, URL, and Body. Under "Authentication" pick "Header Auth".',
    'Create a Header Auth credential with Name = Authorization, Value = the Bearer line below.',
    'Add an IF node after: branch on {{ $json.result === "authorized" }} before running the action.',
  ],
  make: [
    'Add the "HTTP — Make a Request" module before the action module.',
    'Fill the fields below. Add each Header row one at a time.',
    'Parse Response = Yes so downstream modules can read result.',
    'Add a Router with a filter: only continue on the path where result = "authorized".',
  ],
  gumloop: [
    'Add an "HTTP Request" node right before the governed action.',
    'Paste the URL and method. Under Headers, create a row per header line.',
    'Body type = JSON, paste the body below.',
    'Add a Condition node: proceed only when response.result equals "authorized".',
  ],
  elevenlabs: [
    'In the Conversational AI agent settings, open the "Tools" panel.',
    'Add a "Custom Tool" named check_action pointing at the URL below.',
    'In the Headers section set Authorization: Bearer <token>.',
    'Wrap every sensitive tool call so it only runs when check_action returns authorized.',
  ],
  custom: [
    'Point your MCP client at the server URL using Streamable HTTP transport.',
    'Before any governed action, POST to the check_action endpoint with the body below.',
    'Branch on the response: run the action only when result is "authorized".',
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
      desc: 'Agent acts autonomously. All action types are decided by scopes + policies only.',
    },
    {
      id: 'sensitive',
      title: 'Sensitive only',
      desc: 'Email, Slack, calendar writes, refunds, and CRM writes require a human approval.',
    },
    {
      id: 'all',
      title: 'All actions',
      desc: 'Every governed action waits for a human to approve before running.',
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
   Governance-coverage card. Tells the user which action types are governed
   for this agent (derived from the scope + active policies), so they see
   exactly what's being enforced — not a list of proxied tools.
   ════════════════════════════════════════════════════════════════════════ */

// Human labels for action_type strings we seed across scopes and policies.
// When an unknown action_type shows up we fall back to the raw identifier.
const ACTION_TYPE_LABELS: Record<string, string> = {
  '*_read': 'All read actions',
  '*_write': 'All write actions',
  '*_send': 'All outbound sends',
  'crm_read': 'CRM reads',
  'crm_write': 'CRM writes',
  'email_read': 'Email reads',
  'email_send': 'Email sends',
  'slack_post': 'Slack posts',
  'calendar_write': 'Calendar writes',
  'payment_refund': 'Payment refunds',
  'api_call': 'Outbound API calls',
  'delete_*': 'Delete actions',
  '*': 'All actions',
};

function actionTypeLabel(at: string): string {
  return ACTION_TYPE_LABELS[at] ?? at;
}

function permissionLabel(perm: ScopeRule['permission']): { label: string; tone: string } {
  switch (perm) {
    case 'auto_approve': return { label: 'auto-approved', tone: 'text-emerald-600 dark:text-emerald-400' };
    case 'require_approval': return { label: 'needs approval', tone: 'text-amber-600 dark:text-amber-400' };
    case 'deny': return { label: 'denied', tone: 'text-red-600 dark:text-red-400' };
  }
}

function CoverageCard({
  host,
  activeScopes,
  activePolicies,
}: {
  host: AgentKind;
  activeScopes: Scope[];
  activePolicies: Policy[];
}) {
  const navigate = useNavigate();
  const isHttpHost = host !== 'claude_desktop' && host !== 'cursor';

  // Flatten every rule across the selected scope(s) so the user sees the
  // full set of action types this agent is governed against.
  const governedActions = useMemo(() => {
    const seen = new Set<string>();
    const rows: Array<{ action_type: string; permission: ScopeRule['permission'] }> = [];
    for (const s of activeScopes) {
      for (const r of s.rules) {
        if (seen.has(r.action_type)) continue;
        seen.add(r.action_type);
        rows.push({ action_type: r.action_type, permission: r.permission });
      }
    }
    return rows;
  }, [activeScopes]);

  return (
    <Card className="border-emerald-500/30 bg-emerald-500/5">
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <ShieldCheck size={16} className="text-emerald-600 dark:text-emerald-400" />
          Governance coverage
        </CardTitle>
        <CardDescription>
          What's actually enforced for this agent — action types from your scope, plus the
          policies you activated. Every call the agent makes is checked against these.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Governed action types */}
        <div>
          <p className="text-xs font-semibold text-foreground mb-2 uppercase tracking-wider">
            Governed action types
          </p>
          {governedActions.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No scope rules yet. The agent falls back to deny-by-default.
            </p>
          ) : (
            <div className="divide-y divide-border/60">
              {governedActions.map((a) => {
                const pm = permissionLabel(a.permission);
                return (
                  <div key={a.action_type} className="flex items-center justify-between py-1.5 gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium">{actionTypeLabel(a.action_type)}</div>
                      <div className="text-[11px] text-muted-foreground">
                        <code className="font-mono">{a.action_type}</code>
                      </div>
                    </div>
                    <span className={cn('text-[11px] font-medium shrink-0', pm.tone)}>
                      {pm.label}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Active scopes */}
        <div className="pt-2 border-t border-border/60">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold text-foreground uppercase tracking-wider">
              Active scopes
            </p>
            <button
              type="button"
              onClick={() => navigate('/scopes')}
              className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-0.5"
            >
              Manage <ChevronRight size={10} />
            </button>
          </div>
          {activeScopes.length === 0 ? (
            <p className="text-xs text-muted-foreground">No scope assigned.</p>
          ) : (
            <div className="space-y-1">
              {activeScopes.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => navigate(`/scopes/${s.id}/edit`)}
                  className="w-full flex items-center gap-2 text-xs text-left rounded-md px-2 py-1 -mx-2 hover:bg-accent/40 transition-colors"
                >
                  <Shield size={12} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="font-medium">{s.name}</span>
                  {s.is_default && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border border-emerald-500/20">
                      default
                    </span>
                  )}
                  <span className="text-muted-foreground">· {s.rules.length} rule{s.rules.length === 1 ? '' : 's'}</span>
                  <ChevronRight size={10} className="ml-auto text-muted-foreground/50" />
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Active policies */}
        <div className="pt-2 border-t border-border/60">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold text-foreground uppercase tracking-wider">
              Active policies
            </p>
            <button
              type="button"
              onClick={() => navigate('/policies')}
              className="text-[11px] text-muted-foreground hover:text-foreground flex items-center gap-0.5"
            >
              Manage <ChevronRight size={10} />
            </button>
          </div>
          {activePolicies.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No policies activated.{' '}
              <button
                type="button"
                onClick={() => navigate('/policies')}
                className="underline underline-offset-2 hover:text-foreground"
              >
                Open the Policies page
              </button>{' '}
              to turn on the seeded set.
            </p>
          ) : (
            <div className="space-y-1">
              {activePolicies.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => navigate('/policies')}
                  className="w-full flex items-center gap-2 text-xs text-left rounded-md px-2 py-1 -mx-2 hover:bg-accent/40 transition-colors"
                >
                  <ShieldCheck size={12} className="text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span className="font-medium">{p.name}</span>
                  <span className="text-muted-foreground">
                    · {p.policy_type.replace('_', ' ')} · {p.enforcement_action}
                  </span>
                  <ChevronRight size={10} className="ml-auto text-muted-foreground/50" />
                </button>
              ))}
            </div>
          )}
        </div>

        {isHttpHost && (
          <p className="text-[11px] text-muted-foreground pt-2 border-t border-border/60">
            Stryda only governs actions that hit check_action before running. Any flow branch that
            skips the check is outside the governance plane — keep every sensitive action gated.
          </p>
        )}
      </CardContent>
    </Card>
  );
}

/* ════════════════════════════════════════════════════════════════════════
   Inline governance-plane warning shown on the registration card. Hits the
   user with the core guardrail before they leave the page: every sensitive
   action has to call check_action first, or it's invisible to Stryda.
   ════════════════════════════════════════════════════════════════════════ */

function GovernancePlaneWarning({ host }: { host: AgentKind }) {
  const hostName = HOST_OPTIONS.find(h => h.id === host)?.name ?? host;
  return (
    <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs">
      <div className="flex items-start gap-2">
        <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="font-medium text-amber-800 dark:text-amber-300">
            Gate every sensitive action through check_action
          </p>
          <p className="text-muted-foreground">
            Stryda only governs actions that call check_action before running. A bare "Send Gmail"
            or "Create Calendar Event" node inside {hostName} hits Google directly — Stryda never
            sees it, and your scope + policies don't apply.
          </p>
          <p className="text-muted-foreground">
            For every governed action, add a check_action call first (with the right{' '}
            <code className="font-mono">action_type</code>) and only proceed when the result is{' '}
            <code className="font-mono">authorized</code>.
          </p>
        </div>
      </div>
    </div>
  );
}
