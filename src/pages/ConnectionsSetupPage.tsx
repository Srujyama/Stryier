import { useState, useCallback, useEffect, useMemo } from 'react';
import {
  ArrowRight, ArrowLeft, Check, Copy, Loader2, Zap, Globe, GitBranch,
  CheckCircle2, AlertCircle, Code2, RefreshCw, Workflow, Mic, Shield,
  ChevronDown, ChevronRight, Info, Sparkles, ExternalLink, Bot,
  Eye, EyeOff, Unplug, Wrench, Terminal,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { usePageTitle } from '../hooks/usePageTitle';
import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../components/ui/tabs';

type Platform = 'zapier' | 'make' | 'n8n' | 'gumloop' | 'elevenlabs' | 'claude';

interface ConnectionResult {
  connection_id: string;
  webhook_url: string;
  webhook_secret: string;
  platform: string;
}

interface SetupData {
  platform: string;
  connection_id: string | null;
  connected: boolean;
  webhook_url: string;
  webhook_secret?: string;
  steps?: string[];
  code_snippet?: string;
  description?: string;
  zaps?: { steps: string[]; code_snippet: string; description: string };
  zapier_agents?: { steps: string[]; description: string; limitations: string[]; system_prompt_snippet: string };
  escalation_callback?: { description: string; steps: string[] };
  integration_quality?: string;
}

interface DiscoveredAgent {
  id: string;
  name: string;
  status: string;
  description: string;
}

interface ExistingConnection {
  id: string;
  platform: string;
  status: string;
  webhook_url: string;
  discovered_agents: number;
  last_sync_at: string | null;
  created_at: string | null;
}

interface McpTool {
  name: string;
  description: string;
}

interface PlatformInfo {
  id: Platform;
  name: string;
  icon: React.ReactNode;
  color: string;
  desc: string;
  keyLabel: string;
  keyPlaceholder: string;
  extraFields?: string[];
  supportsMcp: boolean;
  supportsWebhook: boolean;
  mcpSteps: string[];
  mcpDocsUrl: string;
  // One-line hint shown directly under the key input.
  apiKeyHelp?: string;
  // Step-by-step instructions for generating the key. Rendered in an
  // expandable panel so users don't have to hunt through provider docs.
  apiKeySteps?: string[];
  // Deep link to the exact page in the provider UI where the key is created.
  apiKeyDocsUrl?: string;
  // Plan / billing caveat (e.g. "Pro tier and above") so users aren't
  // surprised when the provider gates the feature.
  apiKeyPlan?: string;
}

// MCP server: Cloudflare CNAME mcp.stryda.ai → stryda.ai, same origin as the API.
// Override with VITE_MCP_URL if you front it with a different origin later.
const MCP_SERVER_URL =
  (import.meta.env.VITE_MCP_URL as string | undefined) || 'https://mcp.stryda.ai/api/mcp';

const PLATFORMS: PlatformInfo[] = [
  {
    id: 'zapier', name: 'Zapier', icon: <Zap size={28} />, color: '#FF4A00',
    desc: 'Govern Zaps and Zapier Agents. MCP or webhook — your choice.',
    keyLabel: 'Zapier API Key', keyPlaceholder: 'sk-xxxxxxxxxxxxxxxx',
    supportsMcp: true, supportsWebhook: true,
    mcpSteps: [
      'Go to zapier.com/apps',
      'Search "MCP Client" and click Add connection',
      'Paste your MCP Server URL and Bearer Token',
      'In any Zap, add MCP Client as an action step',
      'Select the Stryda tool you want to call',
    ],
    mcpDocsUrl: 'https://zapier.com/apps/mcp-client',
    apiKeyHelp: 'Personal API key (not an OAuth token). Starts with "sk-".',
    apiKeyDocsUrl: 'https://developer.zapier.com/',
    apiKeyPlan: 'Any paid Zapier plan. Developer account required to access the Developer Platform.',
    apiKeySteps: [
      'Sign in at zapier.com, then open developer.zapier.com and accept the Developer Platform terms.',
      'Click your avatar (top-right) → "Developer Hub".',
      'Open the "Account" menu in the top nav → "API Keys" (direct link: developer.zapier.com/partner-portal/api-keys).',
      'Click "Generate API Key". Name it "Stryda" and set scope to Read + Write.',
      'Copy the sk-... token immediately — Zapier will not show it again.',
      'Paste it below. Stryda calls api.zapier.com/v2/zaps to verify it works before saving.',
    ],
  },
  {
    id: 'n8n', name: 'n8n', icon: <GitBranch size={28} />, color: '#EA4B71',
    desc: 'MCP Client Tool node or HTTP webhook. Instance URL + API key required.',
    keyLabel: 'n8n API Key', keyPlaceholder: 'n8n_api_...', extraFields: ['base_url'],
    supportsMcp: true, supportsWebhook: true,
    mcpSteps: [
      'Open your workflow',
      'Add an MCP Client Tool node',
      'Enter the MCP Server URL and Bearer Token',
      'Select which Stryda tool to call',
    ],
    mcpDocsUrl: 'https://docs.n8n.io/integrations/builtin/app-nodes/n8n-nodes-langchain.mcpclienttool/',
    apiKeyHelp: 'n8n API keys are instance-scoped — one per n8n instance.',
    apiKeyDocsUrl: 'https://docs.n8n.io/api/authentication/',
    apiKeyPlan: 'n8n Cloud: any plan. Self-hosted: public API must be enabled (it is, by default).',
    apiKeySteps: [
      'Open your n8n instance in a browser. For n8n Cloud that is https://<your-subdomain>.app.n8n.cloud, for self-hosted it is your own URL.',
      'Click the user menu (bottom-left avatar) → "Settings".',
      'In the Settings sidebar choose "n8n API".',
      'Click "Create an API key". Give it a label like "Stryda" and expiry (90 days is fine).',
      'Copy the full key — it will not be shown again after you close the dialog.',
      'Also copy your instance URL (the https://... part before /workflows) into the Instance URL field below.',
      'Stryda calls {instance}/api/v1/workflows to verify the key before saving.',
    ],
  },
  {
    id: 'make', name: 'Make', icon: <Globe size={28} />, color: '#6D00CC',
    desc: 'MCP module or HTTP module in your scenarios. Zone + API token required.',
    keyLabel: 'Make API Token', keyPlaceholder: 'your-make-api-token', extraFields: ['zone'],
    supportsMcp: true, supportsWebhook: true,
    mcpSteps: [
      'Open your Make scenario',
      'Add an MCP Client module',
      'Paste the MCP Server URL and Bearer Token',
      'Select the Stryda tool to call from the action dropdown',
    ],
    mcpDocsUrl: 'https://www.make.com/en/help/apps/mcp',
    apiKeyHelp: 'Make uses "Authorization: Token" (not Bearer). Your zone = the subdomain in your Make dashboard URL.',
    apiKeyDocsUrl: 'https://developers.make.com/api-documentation/authentication',
    apiKeyPlan: 'Core plan or above. Free plans cannot create API tokens.',
    apiKeySteps: [
      'Sign in at make.com and note the zone in your URL bar — e.g. "us1" in us1.make.com, or "eu1" / "eu2". Select that same zone below.',
      'Click your profile avatar (top-right) → "Profile".',
      'Open the "API / MFA" tab (some plans label it just "API").',
      'Click "Add token". Give it a name ("Stryda") and select these scopes: "scenarios:read", "scenarios:write", "user:read".',
      'Click "Save". Copy the token that appears — it is only shown once.',
      'Paste the token below and pick the correct zone. Stryda probes https://<zone>.make.com/api/v2/users/me to verify.',
    ],
  },
  {
    id: 'claude', name: 'Claude', icon: <Bot size={28} />, color: '#C96442',
    desc: 'Native MCP integration — Claude calls Stryda tools directly.',
    keyLabel: '', keyPlaceholder: '',
    supportsMcp: true, supportsWebhook: false,
    mcpSteps: [
      'Click Connect below to generate a Bearer Token (Stryda does this — no Claude API key required).',
      'Open Claude Desktop → Settings → Developer → "Edit Config".',
      'Add an "mcpServers" entry with url = https://mcp.stryda.ai/api/mcp and headers.Authorization = "Bearer <your-token-from-below>".',
      'Quit and reopen Claude Desktop. The Stryda tools appear in the tool picker.',
    ],
    mcpDocsUrl: 'https://docs.claude.com/en/docs/mcp',
  },
  {
    id: 'gumloop', name: 'Gumloop', icon: <Workflow size={28} />, color: '#3B82F6',
    desc: 'Auto-discover your Gumloop flows and govern them.',
    keyLabel: 'Gumloop API Key', keyPlaceholder: 'gl_...',
    supportsMcp: false, supportsWebhook: true,
    mcpSteps: [],
    mcpDocsUrl: '',
    apiKeyHelp: 'Gumloop API keys are workspace-scoped.',
    apiKeyDocsUrl: 'https://docs.gumloop.com/api-reference/authentication',
    apiKeyPlan: 'Pro plan and above. Free and Starter plans cannot generate API keys.',
    apiKeySteps: [
      'Sign in at gumloop.com.',
      'Click your avatar (top-right) → "Settings".',
      'Open the "Workspace" section → "Credentials" tab (direct link: gumloop.com/settings/profile/credentials).',
      'Click "Generate new API key". Label it "Stryda".',
      'Copy the key — Gumloop only displays it once.',
      'Paste below. Stryda probes api.gumloop.com/api/v1/list_saved_items with a Bearer header to verify.',
    ],
  },
  {
    id: 'elevenlabs', name: 'ElevenLabs', icon: <Mic size={28} />, color: '#000000',
    desc: 'Govern voice agents and text-to-speech calls before they run.',
    keyLabel: 'ElevenLabs API Key', keyPlaceholder: 'sk_...',
    supportsMcp: false, supportsWebhook: true,
    mcpSteps: [],
    mcpDocsUrl: '',
    apiKeyHelp: 'ElevenLabs uses the xi-api-key header. Free tier keys work for validation but may rate-limit quickly.',
    apiKeyDocsUrl: 'https://elevenlabs.io/docs/api-reference/authentication',
    apiKeyPlan: 'Any plan, including Free. Conversational AI agents require Creator tier or above.',
    apiKeySteps: [
      'Sign in at elevenlabs.io.',
      'Click your avatar (bottom-left) → "Profile + API key" (or go directly to elevenlabs.io/app/settings/api-keys).',
      'Click "Create API key". Name it "Stryda" and grant at minimum: "voices:read", "user:read", "convai:read".',
      'Copy the sk_... key immediately — ElevenLabs will never show it again.',
      'Paste below. Stryda calls api.elevenlabs.io/v1/user to verify the key before saving.',
    ],
  },
];

export default function ConnectionsSetupPage() {
  usePageTitle('Connect Platforms');

  const [platform, setPlatform] = useState<Platform | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [n8nBaseUrl, setN8nBaseUrl] = useState('');
  const [makeZone, setMakeZone] = useState('us1');
  const [showApiKey, setShowApiKey] = useState(false);
  const [showBearer, setShowBearer] = useState(false);

  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [connection, setConnection] = useState<ConnectionResult | null>(null);
  const [setupData, setSetupData] = useState<SetupData | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [agents, setAgents] = useState<DiscoveredAgent[]>([]);
  const [syncMessage, setSyncMessage] = useState('');

  const [existingConnections, setExistingConnections] = useState<ExistingConnection[]>([]);
  const [loadingExisting, setLoadingExisting] = useState(true);

  const [mcpTools, setMcpTools] = useState<McpTool[]>([]);
  const [loadingTools, setLoadingTools] = useState(false);

  const platformInfo = platform ? PLATFORMS.find(p => p.id === platform) : null;
  const defaultTab = platformInfo?.supportsMcp ? 'mcp' : 'webhook';

  const existingByPlatform = useMemo(() => {
    const map = new Map<string, ExistingConnection>();
    existingConnections.forEach(c => {
      if (c.status === 'connected') map.set(c.platform, c);
    });
    return map;
  }, [existingConnections]);

  // Load existing connections on mount
  useEffect(() => {
    let cancelled = false;
    setLoadingExisting(true);
    authedFetch<{ connections: ExistingConnection[] }>('/api/governance/connections')
      .then(data => {
        if (cancelled) return;
        setExistingConnections(data.connections || []);
      })
      .catch(() => {
        if (!cancelled) setExistingConnections([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingExisting(false);
      });
    return () => { cancelled = true; };
  }, []);

  // Lazy-load MCP tools the first time we enter a connected MCP view
  useEffect(() => {
    if (!connected || !platformInfo?.supportsMcp || mcpTools.length > 0 || loadingTools) return;
    setLoadingTools(true);
    authedFetch<{ tools: McpTool[] }>('/api/v1/mcp/tools')
      .then(data => {
        setMcpTools((data.tools || []).map(t => ({ name: t.name, description: t.description })));
      })
      .catch(() => { /* tools list is optional */ })
      .finally(() => setLoadingTools(false));
  }, [connected, platformInfo, mcpTools.length, loadingTools]);

  const handleCopy = useCallback((text: string, label: string) => {
    if (!text) return;
    const afterCopy = () => {
      setCopied(label);
      toast({ title: 'Copied to clipboard', description: label, variant: 'success', duration: 2000 });
      setTimeout(() => setCopied(null), 2000);
    };
    try {
      navigator.clipboard.writeText(text).then(afterCopy, () => {
        // Fallback for insecure contexts / denied permission
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        try { document.execCommand('copy'); afterCopy(); }
        catch { toast({ title: 'Copy failed', description: 'Select the text and copy manually.', variant: 'destructive' }); }
        finally { document.body.removeChild(ta); }
      });
    } catch {
      toast({ title: 'Copy failed', description: 'Select the text and copy manually.', variant: 'destructive' });
    }
  }, []);

  // Shared: load setup data + agents for a connection
  const loadSetup = useCallback(async (targetPlatform: Platform, connectionIdFallback?: string) => {
    const setup = await authedFetch<SetupData>(`/api/governance/connections/setup/${targetPlatform}`);
    setSetupData(setup);
    const cid = setup.connection_id || connectionIdFallback || '';
    if (cid) {
      setConnection({
        connection_id: cid,
        webhook_url: setup.webhook_url || '',
        webhook_secret: setup.webhook_secret || '',
        platform: targetPlatform,
      });
      // Best-effort agent list
      try {
        const agentsData = await authedFetch<{ agents: DiscoveredAgent[] }>(`/api/governance/connections/${cid}/agents`);
        setAgents(agentsData.agents || []);
      } catch { /* non-critical */ }
    }
    setConnected(true);
  }, []);

  const handleConnect = useCallback(async () => {
    if (!platform) return;
    setConnecting(true);
    setError('');
    setConnected(false);

    try {
      const config: Record<string, unknown> = {};
      if (platform === 'n8n' && n8nBaseUrl) config.base_url = n8nBaseUrl;
      if (platform === 'make') config.zone = makeZone;

      const connData = await authedFetch<{
        connection?: ConnectionResult;
        id?: string;
        webhook_url?: string;
        webhook_secret?: string;
        validated?: boolean;
        warning?: string;
        agents_discovered?: number;
        agents_created?: number;
      }>(
        `/api/governance/connections/${platform}`,
        {
          method: 'POST',
          body: JSON.stringify({ access_token: apiKey || undefined, config }),
        }
      );

      const conn = (connData?.connection || connData || {}) as Record<string, unknown>;
      const connResult: ConnectionResult = {
        connection_id: String(conn.connection_id ?? conn.id ?? connData?.id ?? ''),
        webhook_url: String(conn.webhook_url ?? connData?.webhook_url ?? ''),
        webhook_secret: String(conn.webhook_secret ?? connData?.webhook_secret ?? ''),
        platform,
      };
      setConnection(connResult);

      await loadSetup(platform, connResult.connection_id);
      const discovered = connData?.agents_discovered ?? 0;
      const baseDesc = platformInfo?.supportsMcp ? 'MCP + webhook credentials ready' : 'Webhook URL ready';
      const agentDesc = discovered > 0 ? ` — discovered ${discovered} agent${discovered === 1 ? '' : 's'}` : '';
      toast({
        title: connData?.warning ? `${platformInfo?.name || platform} connected (degraded)` : `${platformInfo?.name || platform} connected`,
        description: connData?.warning || `${baseDesc}${agentDesc}`,
        variant: connData?.warning ? 'default' : 'success',
      });

      if (apiKey && connResult.connection_id) {
        const cid = connResult.connection_id;
        setSyncing(true);
        try {
          const syncData = await authedFetch<{ agents_discovered: number; agents_created: number; warning?: string; api_error?: string }>(
            `/api/governance/connections/${cid}/sync`,
            { method: 'POST' }
          );
          if (syncData.api_error) {
            setSyncMessage(`Could not discover agents: ${syncData.api_error}`);
          } else if (syncData.agents_discovered === 0) {
            setSyncMessage(syncData.warning || 'No agents found yet. They will appear as they run.');
          } else {
            setSyncMessage(`Discovered ${syncData.agents_discovered} agents (${syncData.agents_created} new)`);
            try {
              const agentsData = await authedFetch<{ agents: DiscoveredAgent[] }>(`/api/governance/connections/${cid}/agents`);
              setAgents(agentsData.agents || []);
            } catch { /* non-critical */ }
          }
        } catch {
          setSyncMessage('Agent discovery will run when agents send their first webhook.');
        } finally {
          setSyncing(false);
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Connection failed';
      if (msg.includes('Already connected') || msg.includes('409')) {
        try {
          await loadSetup(platform);
          toast({ title: `${platformInfo?.name || platform} already connected`, description: 'Credentials loaded', variant: 'default' });
        } catch {
          setError('Already connected, but credentials could not be loaded. Try disconnecting and reconnecting.');
        }
      } else {
        setError(msg);
      }
    } finally {
      setConnecting(false);
    }
  }, [platform, apiKey, n8nBaseUrl, makeZone, platformInfo, loadSetup]);

  // Open an existing connection without re-creating it
  const openExisting = useCallback(async (targetPlatform: Platform) => {
    setPlatform(targetPlatform);
    setError('');
    setConnected(false);
    setConnecting(true);
    try {
      await loadSetup(targetPlatform);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load connection');
    } finally {
      setConnecting(false);
    }
  }, [loadSetup]);

  const handleRegenerate = useCallback(async () => {
    const cid = setupData?.connection_id || connection?.connection_id;
    if (!cid) return;
    if (!window.confirm('Regenerate bearer token? The current token will stop working immediately — any agent using it will need the new token.')) return;
    setRegenerating(true);
    try {
      const res = await authedFetch<{ webhook_secret: string }>(
        `/api/governance/connections/${cid}/regenerate-secret`,
        { method: 'POST' }
      );
      if (res.webhook_secret) {
        setConnection(prev => prev ? { ...prev, webhook_secret: res.webhook_secret } : prev);
        setSetupData(prev => prev ? { ...prev, webhook_secret: res.webhook_secret } : prev);
        setShowBearer(true);
        toast({ title: 'Bearer token rotated', description: 'Previous token is now invalid', variant: 'success' });
      }
    } catch (err) {
      toast({
        title: 'Could not rotate token',
        description: err instanceof Error ? err.message : 'Try again',
        variant: 'destructive',
      });
    } finally {
      setRegenerating(false);
    }
  }, [setupData, connection]);

  const handleDisconnect = useCallback(async () => {
    const cid = setupData?.connection_id || connection?.connection_id;
    if (!cid || !platform) return;
    if (!window.confirm(`Disconnect ${platformInfo?.name}? Any agent using these credentials will stop working until you reconnect.`)) return;
    setDisconnecting(true);
    try {
      await authedFetch(`/api/governance/connections/${cid}`, { method: 'DELETE' });
      setExistingConnections(prev => prev.filter(c => c.id !== cid));
      toast({ title: `${platformInfo?.name} disconnected`, variant: 'default' });
      setConnected(false);
      setConnection(null);
      setSetupData(null);
      setPlatform(null);
      setAgents([]);
      setSyncMessage('');
    } catch (err) {
      toast({
        title: 'Disconnect failed',
        description: err instanceof Error ? err.message : 'Try again',
        variant: 'destructive',
      });
    } finally {
      setDisconnecting(false);
    }
  }, [setupData, connection, platform, platformInfo]);

  const handleRescan = useCallback(async () => {
    const cid = setupData?.connection_id || connection?.connection_id;
    if (!cid) return;
    setSyncing(true);
    try {
      const syncData = await authedFetch<{ agents_discovered: number; agents_created: number; warning?: string }>(
        `/api/governance/connections/${cid}/sync`,
        { method: 'POST' }
      );
      setSyncMessage(
        syncData.agents_discovered > 0
          ? `Found ${syncData.agents_discovered} agents`
          : (syncData.warning || 'No agents found')
      );
      const agentsData = await authedFetch<{ agents: DiscoveredAgent[] }>(`/api/governance/connections/${cid}/agents`);
      setAgents(agentsData.agents || []);
    } catch {
      setSyncMessage('Sync failed');
    } finally {
      setSyncing(false);
    }
  }, [setupData, connection]);

  const handleBack = useCallback(() => {
    setPlatform(null);
    setConnected(false);
    setConnection(null);
    setSetupData(null);
    setError('');
    setApiKey('');
    setShowApiKey(false);
    setShowBearer(false);
    setAgents([]);
    setSyncMessage('');
  }, []);

  const webhookUrl = setupData?.webhook_url || connection?.webhook_url || '';
  const webhookSecret = setupData?.webhook_secret || connection?.webhook_secret || '';

  const steps: string[] = setupData?.steps || setupData?.zaps?.steps || [];
  const codeSnippet = setupData?.code_snippet || setupData?.zaps?.code_snippet || '';

  return (
    <div className="min-h-screen bg-background text-foreground p-4 sm:p-6 animate-fade-in">
      <div className="max-w-3xl mx-auto">
        <div className="mb-4 p-3 rounded-md border border-amber-200 bg-amber-50 text-amber-900 text-xs flex items-start gap-2">
          <AlertCircle size={14} className="mt-0.5 flex-shrink-0" />
          <div>
            <strong className="font-medium">Legacy / advanced setup.</strong>{' '}
            The recommended way to connect is the new onboarding flow —
            <a href="/onboarding" className="underline ml-1">Connect your agent → Connect your tools → Set your rules</a>.
            This page remains for retrofitting existing Zapier / n8n / Make workflows that still need a
            pasted platform API key.
          </div>
        </div>
        <div className="mb-8">
          <h1 className="text-xl font-semibold text-foreground mb-1">Connect Your Platform</h1>
          <p className="text-sm text-muted-foreground">
            Pick a platform. Connect via MCP (one connection, all actions governed) or webhook (per-workflow step).
          </p>
        </div>

        {!platform ? (
          <PlatformPicker
            onPick={setPlatform}
            onOpenExisting={openExisting}
            existingByPlatform={existingByPlatform}
            loadingExisting={loadingExisting}
          />
        ) : !connected ? (
          <ConnectForm
            platform={platform}
            platformInfo={platformInfo}
            makeZone={makeZone}
            setMakeZone={setMakeZone}
            error={error}
            connecting={connecting}
            onConnect={handleConnect}
            onBack={handleBack}
            showApiKey={showApiKey}
            setShowApiKey={setShowApiKey}
            apiKey={apiKey}
            setApiKey={setApiKey}
            n8nBaseUrl={n8nBaseUrl}
            setN8nBaseUrl={setN8nBaseUrl}
          />
        ) : (
          <ConnectedView
            platformInfo={platformInfo!}
            webhookUrl={webhookUrl}
            webhookSecret={webhookSecret}
            steps={steps}
            codeSnippet={codeSnippet}
            setupData={setupData}
            defaultTab={defaultTab}
            copied={copied}
            onCopy={handleCopy}
            onRegenerate={handleRegenerate}
            regenerating={regenerating}
            onDisconnect={handleDisconnect}
            disconnecting={disconnecting}
            agents={agents}
            syncing={syncing}
            syncMessage={syncMessage}
            onRescan={handleRescan}
            onBack={handleBack}
            showBearer={showBearer}
            setShowBearer={setShowBearer}
            mcpTools={mcpTools}
            loadingTools={loadingTools}
          />
        )}
      </div>
    </div>
  );
}

// ───────── Platform picker ─────────

function PlatformPicker({
  onPick, onOpenExisting, existingByPlatform, loadingExisting,
}: {
  onPick: (p: Platform) => void;
  onOpenExisting: (p: Platform) => void;
  existingByPlatform: Map<string, ExistingConnection>;
  loadingExisting: boolean;
}) {
  return (
    <div className="space-y-3">
      {loadingExisting && (
        <div className="flex items-center gap-2 text-xs text-muted-foreground px-1">
          <Loader2 size={12} className="animate-spin" /> Loading your connections…
        </div>
      )}
      {PLATFORMS.map(p => {
        const existing = existingByPlatform.get(p.id);
        const action = () => existing ? onOpenExisting(p.id) : onPick(p.id);
        return (
          <button
            key={p.id}
            onClick={action}
            onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); action(); } }}
            className="w-full flex items-center gap-4 p-5 rounded-xl border border-border bg-card hover:border-primary/30 hover:shadow-md transition-all text-left group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            <div className="w-14 h-14 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${p.color}12`, color: p.color }}>
              {p.icon}
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex flex-wrap items-center gap-2 mb-1">
                <div className="text-sm font-medium text-foreground">{p.name}</div>
                {p.supportsMcp && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-500 font-medium flex items-center gap-0.5">
                    <Sparkles size={9} /> MCP ready
                  </span>
                )}
                {existing && (
                  <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary font-medium flex items-center gap-0.5">
                    <CheckCircle2 size={9} /> Connected
                  </span>
                )}
              </div>
              <div className="text-xs text-muted-foreground leading-relaxed">{p.desc}</div>
              {existing && (
                <div className="text-[11px] text-muted-foreground mt-1">
                  {existing.discovered_agents} discovered agent{existing.discovered_agents === 1 ? '' : 's'}
                  {existing.last_sync_at && ` · last synced ${new Date(existing.last_sync_at).toLocaleDateString()}`}
                </div>
              )}
            </div>
            <ArrowRight size={16} className="text-muted-foreground group-hover:text-foreground transition-colors shrink-0" />
          </button>
        );
      })}
    </div>
  );
}

// ───────── Connect form ─────────

function ConnectForm({
  platform, platformInfo, makeZone, setMakeZone, error, connecting, onConnect, onBack,
  showApiKey, setShowApiKey, apiKey, setApiKey, n8nBaseUrl, setN8nBaseUrl,
}: {
  platform: Platform;
  platformInfo: PlatformInfo | null | undefined;
  makeZone: string;
  setMakeZone: (v: string) => void;
  error: string;
  connecting: boolean;
  onConnect: () => void;
  onBack: () => void;
  showApiKey: boolean;
  setShowApiKey: (v: boolean) => void;
  apiKey: string;
  setApiKey: (v: string) => void;
  n8nBaseUrl: string;
  setN8nBaseUrl: (v: string) => void;
}) {
  // Default the API-key instructions panel open the first time a user lands
  // on a platform that has step-by-step directions, so they don't have to
  // discover it. Collapsible once they've read it.
  const [showKeySteps, setShowKeySteps] = useState<boolean>(
    Boolean(platformInfo?.apiKeySteps?.length),
  );
  if (!platformInfo) return null;
  return (
    <div className="space-y-6">
      <button onClick={onBack} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
        <ArrowLeft size={12} /> Back
      </button>

      <Card className="bg-card border-border">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ background: `${platformInfo.color}12`, color: platformInfo.color }}>
              {platformInfo.icon}
            </div>
            <div>
              <CardTitle className="text-base">Connect {platformInfo.name}</CardTitle>
              <CardDescription className="text-xs">
                {platformInfo.supportsMcp
                  ? 'Generates both MCP credentials and a webhook URL. Use whichever fits your setup.'
                  : 'Generates a governance webhook URL for your workflows.'}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <ComparisonBanner supportsMcp={platformInfo.supportsMcp} />

          {platform === 'make' && (
            <div>
              <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Region</label>
              <select value={makeZone} onChange={e => setMakeZone(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-muted border border-border rounded-lg text-foreground focus:outline-none focus:ring-2 focus:ring-primary/30">
                <option value="us1">US (us1.make.com)</option>
                <option value="eu1">EU (eu1.make.com)</option>
                <option value="eu2">EU2 (eu2.make.com)</option>
              </select>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-500/5 border border-red-500/20 text-sm text-red-400 flex items-start gap-2">
              <AlertCircle size={14} className="shrink-0 mt-0.5" />
              <div className="flex-1">{error}</div>
            </div>
          )}

          {platformInfo.keyLabel && (() => {
            const keyRequired = platform !== 'claude';
            const n8nUrlRequired = platform === 'n8n';
            return (
              <div className="space-y-3 border-t border-border pt-3">
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  {keyRequired
                    ? `Paste your ${platformInfo.name} API credential. Stryda validates it against ${platformInfo.name} before saving — no silent success.`
                    : `Optional: add an API key so Stryda can auto-discover your agents.`}
                </p>

                {platformInfo.apiKeySteps && platformInfo.apiKeySteps.length > 0 && (
                  <div className="rounded-lg border border-border bg-muted/30 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setShowKeySteps(!showKeySteps)}
                      className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-muted/50 transition-colors"
                    >
                      <span className="flex items-center gap-2 text-xs font-medium text-foreground">
                        <Info size={14} className="text-primary" />
                        How to get your {platformInfo.name} API key
                      </span>
                      {showKeySteps ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </button>
                    {showKeySteps && (
                      <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-border">
                        {platformInfo.apiKeyPlan && (
                          <div className="text-[11px] text-amber-500/90 flex items-start gap-1.5">
                            <AlertCircle size={12} className="shrink-0 mt-0.5" />
                            <span><strong>Plan requirement:</strong> {platformInfo.apiKeyPlan}</span>
                          </div>
                        )}
                        <ol className="space-y-1.5 text-[12px] text-muted-foreground leading-relaxed list-decimal list-inside">
                          {platformInfo.apiKeySteps.map((step, i) => (
                            <li key={i}>{step}</li>
                          ))}
                        </ol>
                        {platformInfo.apiKeyDocsUrl && (
                          <a
                            href={platformInfo.apiKeyDocsUrl}
                            target="_blank" rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                          >
                            Open {platformInfo.name} docs <ExternalLink size={10} />
                          </a>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div>
                  <label className="text-xs font-medium text-muted-foreground mb-1.5 block">
                    {platformInfo.keyLabel}{keyRequired ? ' *' : ''}
                  </label>
                  <div className="relative">
                    <input
                      type={showApiKey ? 'text' : 'password'}
                      value={apiKey}
                      onChange={e => setApiKey(e.target.value)}
                      placeholder={platformInfo.keyPlaceholder}
                      autoComplete="off"
                      className="w-full px-3 py-2.5 pr-10 text-sm bg-muted border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                      onKeyDown={e => { if (e.key === 'Enter') onConnect(); }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey(!showApiKey)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted-foreground hover:text-foreground"
                      aria-label={showApiKey ? 'Hide key' : 'Show key'}
                    >
                      {showApiKey ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                  {platformInfo.apiKeyHelp && (
                    <p className="text-[11px] text-muted-foreground mt-1.5">{platformInfo.apiKeyHelp}</p>
                  )}
                </div>
                {platform === 'n8n' && (
                  <div>
                    <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Instance URL *</label>
                    <input
                      type="url" value={n8nBaseUrl} onChange={e => setN8nBaseUrl(e.target.value)}
                      placeholder="https://your-n8n.example.com"
                      autoComplete="off"
                      className="w-full px-3 py-2.5 text-sm bg-muted border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                    />
                    <p className="text-[11px] text-muted-foreground mt-1.5">
                      Your n8n instance's public URL — e.g. https://acme.app.n8n.cloud for n8n Cloud,
                      or whatever hostname your self-hosted instance is reachable at.
                    </p>
                  </div>
                )}
                <Button
                  onClick={onConnect}
                  disabled={connecting || (keyRequired && !apiKey.trim()) || (n8nUrlRequired && !n8nBaseUrl.trim())}
                  className="w-full h-11 text-sm"
                  size="lg"
                >
                  {connecting ? (
                    <><Loader2 size={16} className="animate-spin mr-2" /> Validating with {platformInfo.name}...</>
                  ) : (
                    <><Shield size={16} className="mr-2" /> Connect {platformInfo.name}</>
                  )}
                </Button>
              </div>
            );
          })()}

          {!platformInfo.keyLabel && (
            <div className="space-y-3 border-t border-border pt-3">
              {platformInfo.mcpSteps.length > 0 && (
                <div className="rounded-lg border border-border bg-muted/30 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowKeySteps(!showKeySteps)}
                    className="w-full flex items-center justify-between px-3 py-2.5 text-left hover:bg-muted/50 transition-colors"
                  >
                    <span className="flex items-center gap-2 text-xs font-medium text-foreground">
                      <Info size={14} className="text-primary" />
                      How to connect {platformInfo.name} to Stryda MCP
                    </span>
                    {showKeySteps ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </button>
                  {showKeySteps && (
                    <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-border">
                      <ol className="space-y-1.5 text-[12px] text-muted-foreground leading-relaxed list-decimal list-inside">
                        {platformInfo.mcpSteps.map((step, i) => (
                          <li key={i}>{step}</li>
                        ))}
                      </ol>
                      {platformInfo.mcpDocsUrl && (
                        <a
                          href={platformInfo.mcpDocsUrl}
                          target="_blank" rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                        >
                          {platformInfo.name} MCP docs <ExternalLink size={10} />
                        </a>
                      )}
                    </div>
                  )}
                </div>
              )}
              <Button onClick={onConnect} disabled={connecting} className="w-full h-11 text-sm" size="lg">
                {connecting ? (
                  <><Loader2 size={16} className="animate-spin mr-2" /> Generating credentials...</>
                ) : (
                  <><Shield size={16} className="mr-2" /> Connect {platformInfo.name}</>
                )}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

// ───────── Connected view ─────────

function ConnectedView(props: {
  platformInfo: PlatformInfo;
  webhookUrl: string;
  webhookSecret: string;
  steps: string[];
  codeSnippet: string;
  setupData: SetupData | null;
  defaultTab: string;
  copied: string | null;
  onCopy: (text: string, key: string) => void;
  onRegenerate: () => void;
  regenerating: boolean;
  onDisconnect: () => void;
  disconnecting: boolean;
  agents: DiscoveredAgent[];
  syncing: boolean;
  syncMessage: string;
  onRescan: () => void;
  onBack: () => void;
  showBearer: boolean;
  setShowBearer: (v: boolean) => void;
  mcpTools: McpTool[];
  loadingTools: boolean;
}) {
  const {
    platformInfo, webhookUrl, webhookSecret, steps, codeSnippet, setupData,
    defaultTab, copied, onCopy, onRegenerate, regenerating, onDisconnect, disconnecting,
    agents, syncing, syncMessage, onRescan, onBack, showBearer, setShowBearer,
    mcpTools, loadingTools,
  } = props;

  const hasMcp = platformInfo.supportsMcp;
  const hasWebhook = platformInfo.supportsWebhook;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <button onClick={onBack} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft size={12} /> Connect another platform
        </button>
        <Button
          size="sm" variant="outline"
          onClick={onDisconnect}
          disabled={disconnecting}
          className="h-7 text-xs text-red-400 hover:text-red-500 hover:bg-red-500/5"
        >
          {disconnecting ? <Loader2 size={12} className="animate-spin mr-1" /> : <Unplug size={12} className="mr-1" />}
          Disconnect
        </Button>
      </div>

      <div className="flex items-center gap-3 p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
        <CheckCircle2 size={20} className="text-emerald-500 shrink-0" />
        <div>
          <p className="text-sm font-medium text-foreground">{platformInfo.name} connected</p>
          <p className="text-xs text-muted-foreground">
            {hasMcp && hasWebhook
              ? 'Your credentials are ready. Choose MCP (recommended) or webhook below.'
              : hasMcp ? 'Native MCP connection is ready.'
              : 'Your webhook URL is ready to paste into your automation.'}
          </p>
        </div>
      </div>

      <ComparisonBanner supportsMcp={hasMcp} compact />

      {hasMcp && hasWebhook ? (
        <Tabs defaultValue={defaultTab} className="w-full">
          <TabsList className="grid w-full grid-cols-2 h-10">
            <TabsTrigger value="mcp" className="text-xs flex items-center gap-1.5">
              <Sparkles size={12} /> Connect via MCP
              <span className="text-[9px] px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-500 font-medium hidden sm:inline-flex">Recommended</span>
            </TabsTrigger>
            <TabsTrigger value="webhook" className="text-xs">Connect via Webhook</TabsTrigger>
          </TabsList>
          <TabsContent value="mcp" className="mt-4 space-y-4">
            <McpPanel
              platformInfo={platformInfo}
              webhookSecret={webhookSecret}
              copied={copied}
              onCopy={onCopy}
              onRegenerate={onRegenerate}
              regenerating={regenerating}
              showBearer={showBearer}
              setShowBearer={setShowBearer}
              mcpTools={mcpTools}
              loadingTools={loadingTools}
            />
          </TabsContent>
          <TabsContent value="webhook" className="mt-4 space-y-4">
            <WebhookPanel
              platformInfo={platformInfo}
              webhookUrl={webhookUrl}
              webhookSecret={webhookSecret}
              steps={steps}
              codeSnippet={codeSnippet}
              setupData={setupData}
              copied={copied}
              onCopy={onCopy}
              showBearer={showBearer}
              setShowBearer={setShowBearer}
            />
          </TabsContent>
        </Tabs>
      ) : hasMcp ? (
        <McpPanel
          platformInfo={platformInfo}
          webhookSecret={webhookSecret}
          copied={copied}
          onCopy={onCopy}
          onRegenerate={onRegenerate}
          regenerating={regenerating}
          showBearer={showBearer}
          setShowBearer={setShowBearer}
          mcpTools={mcpTools}
          loadingTools={loadingTools}
        />
      ) : (
        <WebhookPanel
          platformInfo={platformInfo}
          webhookUrl={webhookUrl}
          webhookSecret={webhookSecret}
          steps={steps}
          codeSnippet={codeSnippet}
          setupData={setupData}
          copied={copied}
          onCopy={onCopy}
          showBearer={showBearer}
          setShowBearer={setShowBearer}
        />
      )}

      {platformInfo.id !== 'claude' && (
        <Card className="bg-card border-border">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm">Discovered Agents {agents.length > 0 && `(${agents.length})`}</CardTitle>
              <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={syncing} onClick={onRescan}>
                {syncing ? <Loader2 size={12} className="animate-spin mr-1" /> : <RefreshCw size={12} className="mr-1" />}
                {syncing ? 'Scanning...' : 'Rescan'}
              </Button>
            </div>
            {syncMessage && <p className="text-xs text-muted-foreground mt-1">{syncMessage}</p>}
          </CardHeader>
          <CardContent>
            {agents.length > 0 ? (
              <div className="space-y-2">
                {agents.map(agent => (
                  <div key={agent.id} className="flex items-center gap-3 p-3 rounded-lg border border-border bg-muted/30">
                    <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: `${platformInfo.color}12`, color: platformInfo.color }}>
                      <Zap size={14} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm text-foreground truncate">{agent.name}</p>
                      <p className="text-[11px] text-muted-foreground truncate">{agent.description}</p>
                    </div>
                    <span className={cn(
                      'text-[10px] px-2 py-0.5 rounded-full font-medium',
                      agent.status === 'active' ? 'bg-emerald-500/10 text-emerald-500' : 'bg-muted text-muted-foreground'
                    )}>
                      {agent.status}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground text-center py-4">
                {syncing ? 'Scanning...' : 'Agents will appear here once discovered. Click Rescan or wait for first webhook event.'}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <Button variant="outline" className="w-full" onClick={onBack}>
        Connect Another Platform
      </Button>
    </div>
  );
}

// ───────── Banner + primitives ─────────

function ComparisonBanner({ supportsMcp, compact = false }: { supportsMcp: boolean; compact?: boolean }) {
  if (!supportsMcp) {
    return (
      <div className="p-3 rounded-lg bg-primary/5 border border-primary/15">
        <div className="flex items-start gap-2">
          <Info size={14} className="text-primary shrink-0 mt-0.5" />
          <div className="text-xs text-muted-foreground leading-relaxed">
            <strong className="text-foreground">Webhook governance.</strong> This platform connects via a webhook step — every action is checked
            against your policies before it runs. No API key required.
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className={cn('p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/20', compact && 'p-2.5')}>
      <div className="flex items-start gap-2">
        <Sparkles size={14} className="text-emerald-500 shrink-0 mt-0.5" />
        <div className="text-xs text-muted-foreground leading-relaxed space-y-1">
          <p><strong className="text-foreground">Webhook vs MCP — which should I use?</strong></p>
          <p><strong className="text-foreground">Webhook:</strong> Add a step to each workflow manually. Good for existing Zaps and workflows already built.</p>
          <p><strong className="text-foreground">MCP:</strong> One connection, all actions governed automatically. Recommended for new setups and AI agents.</p>
        </div>
      </div>
    </div>
  );
}

function CopyField({
  label, value, copyKey, copied, onCopy, tone = 'default', extraAction, mask = false, onToggleMask,
}: {
  label: string;
  value: string;
  copyKey: string;
  copied: string | null;
  onCopy: (text: string, key: string) => void;
  tone?: 'default' | 'secret';
  extraAction?: React.ReactNode;
  mask?: boolean;
  onToggleMask?: () => void;
}) {
  const displayValue = mask && value ? value.replace(/./g, '•') : value;
  return (
    <div>
      <div className="flex items-center justify-between mb-1 gap-2">
        <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
        <div className="flex items-center gap-1">
          {extraAction}
          {onToggleMask && (
            <Button
              size="sm" variant="ghost" className="h-6 text-[10px]"
              onClick={onToggleMask}
              aria-label={mask ? 'Show token' : 'Hide token'}
            >
              {mask ? <><Eye size={10} className="mr-1" /> Show</> : <><EyeOff size={10} className="mr-1" /> Hide</>}
            </Button>
          )}
        </div>
      </div>
      <div className="flex items-center gap-2">
        <code className={cn(
          'flex-1 text-xs bg-secondary dark:bg-[#0d0d0d] border border-border rounded-lg px-3 py-2.5 font-mono overflow-x-auto',
          tone === 'secret' ? 'text-amber-400' : 'text-emerald-400',
          !mask && 'select-all',
        )}>
          {displayValue || '—'}
        </code>
        <Button
          size="sm" variant="outline"
          onClick={() => onCopy(value, copyKey)}
          disabled={!value}
          className="shrink-0"
          aria-label={`Copy ${label}`}
        >
          {copied === copyKey ? <Check size={12} /> : <Copy size={12} />}
        </Button>
      </div>
    </div>
  );
}

// ───────── MCP panel ─────────

function McpPanel({
  platformInfo, webhookSecret, copied, onCopy, onRegenerate, regenerating,
  showBearer, setShowBearer, mcpTools, loadingTools,
}: {
  platformInfo: PlatformInfo;
  webhookSecret: string;
  copied: string | null;
  onCopy: (text: string, key: string) => void;
  onRegenerate: () => void;
  regenerating: boolean;
  showBearer: boolean;
  setShowBearer: (v: boolean) => void;
  mcpTools: McpTool[];
  loadingTools: boolean;
}) {
  const claudeDesktopJson = useMemo(() => JSON.stringify({
    mcpServers: {
      stryda: {
        url: MCP_SERVER_URL,
        headers: { Authorization: `Bearer ${webhookSecret || 'YOUR_BEARER_TOKEN'}` },
      },
    },
  }, null, 2), [webhookSecret]);

  const testCurl = useMemo(() => {
    const token = webhookSecret || 'YOUR_BEARER_TOKEN';
    return `curl -X POST ${MCP_SERVER_URL}/tools/list \\\n  -H "Authorization: Bearer ${token}" \\\n  -H "Content-Type: application/json"`;
  }, [webhookSecret]);

  return (
    <>
      <Card className="bg-card border-border border-emerald-500/20">
        <CardHeader className="pb-3">
          <CardTitle className="text-sm flex items-center gap-2">
            <Sparkles size={14} className="text-emerald-500" />
            Connect via MCP (Recommended)
          </CardTitle>
          <CardDescription className="text-xs">
            One connection governs all agent actions. No webhook step needed per workflow.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <CopyField
            label="MCP Server URL"
            value={MCP_SERVER_URL}
            copyKey="mcp-url"
            copied={copied}
            onCopy={onCopy}
          />
          <CopyField
            label="Bearer Token"
            value={webhookSecret}
            copyKey="mcp-token"
            copied={copied}
            onCopy={onCopy}
            tone="secret"
            mask={!showBearer}
            onToggleMask={() => setShowBearer(!showBearer)}
            extraAction={
              <Button
                size="sm" variant="ghost" className="h-6 text-[10px]"
                onClick={onRegenerate}
                disabled={regenerating || !webhookSecret}
              >
                {regenerating
                  ? <><Loader2 size={10} className="animate-spin mr-1" /> Rotating...</>
                  : <><RefreshCw size={10} className="mr-1" /> Regenerate</>}
              </Button>
            }
          />
          {!webhookSecret && (
            <div className="p-2 rounded-lg bg-amber-500/5 border border-amber-500/20 text-[11px] text-amber-400">
              Bearer token is empty. Disconnect and reconnect to generate a new one.
            </div>
          )}
        </CardContent>
      </Card>

      {platformInfo.mcpSteps.length > 0 && (
        <Card className="bg-card border-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Setup in {platformInfo.name}</CardTitle>
            <CardDescription className="text-xs">Five-minute setup. Works for every workflow in this platform.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-2">
              {platformInfo.mcpSteps.map((text, i) => (
                <div key={i} className="flex gap-3 p-2.5 rounded-lg bg-muted/30">
                  <div className="w-5 h-5 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-[10px] text-emerald-500 font-medium shrink-0 mt-0.5">
                    {i + 1}
                  </div>
                  <p className="text-xs text-foreground leading-relaxed">{text}</p>
                </div>
              ))}
            </div>
            {platformInfo.mcpDocsUrl && (
              <a
                href={platformInfo.mcpDocsUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-primary hover:underline"
              >
                View {platformInfo.name} MCP docs <ExternalLink size={10} />
              </a>
            )}
          </CardContent>
        </Card>
      )}

      {platformInfo.id === 'claude' && (
        <Card className="bg-card border-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Code2 size={14} className="text-muted-foreground" /> claude_desktop_config.json
            </CardTitle>
            <CardDescription className="text-xs">
              Drop this into the <code className="text-[11px]">mcpServers</code> block of your Claude Desktop config file.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-start gap-2">
              <pre className="flex-1 text-xs bg-secondary dark:bg-[#0d0d0d] border border-border rounded-lg p-3 overflow-x-auto text-foreground font-mono leading-relaxed whitespace-pre">{claudeDesktopJson}</pre>
              <Button size="sm" variant="outline" className="shrink-0" onClick={() => onCopy(claudeDesktopJson, 'claude-json')}>
                {copied === 'claude-json' ? <Check size={12} /> : <Copy size={12} />}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card className="bg-card border-border">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Terminal size={14} className="text-muted-foreground" /> Test your token
          </CardTitle>
          <CardDescription className="text-xs">Run this in your terminal to verify the bearer token works before wiring it into {platformInfo.name}.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-start gap-2">
            <pre className="flex-1 text-xs bg-secondary dark:bg-[#0d0d0d] border border-border rounded-lg p-3 overflow-x-auto text-foreground font-mono leading-relaxed whitespace-pre">{testCurl}</pre>
            <Button size="sm" variant="outline" className="shrink-0" onClick={() => onCopy(testCurl, 'curl')}>
              {copied === 'curl' ? <Check size={12} /> : <Copy size={12} />}
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card className="bg-card border-border">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm flex items-center gap-2">
            <Wrench size={14} className="text-muted-foreground" />
            Stryda tools available via MCP {mcpTools.length > 0 && `(${mcpTools.length})`}
          </CardTitle>
          <CardDescription className="text-xs">These are the tools your agents can call through this MCP connection.</CardDescription>
        </CardHeader>
        <CardContent>
          {loadingTools ? (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 size={12} className="animate-spin" /> Loading tool catalog…
            </div>
          ) : mcpTools.length > 0 ? (
            <div className="space-y-2">
              {mcpTools.map(t => (
                <div key={t.name} className="p-2.5 rounded-lg bg-muted/30 border border-border">
                  <div className="text-xs font-mono text-emerald-400">{t.name}</div>
                  <div className="text-[11px] text-muted-foreground leading-relaxed mt-0.5">{t.description}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              Tool catalog unavailable right now. Your agents can still call any registered Stryda tool — they are governed automatically.
            </p>
          )}
        </CardContent>
      </Card>
    </>
  );
}

// ───────── Webhook panel ─────────

function WebhookPanel({
  platformInfo, webhookUrl, webhookSecret, steps, codeSnippet, setupData, copied, onCopy,
  showBearer, setShowBearer,
}: {
  platformInfo: PlatformInfo;
  webhookUrl: string;
  webhookSecret: string;
  steps: string[];
  codeSnippet: string;
  setupData: SetupData | null;
  copied: string | null;
  onCopy: (text: string, key: string) => void;
  showBearer: boolean;
  setShowBearer: (v: boolean) => void;
}) {
  return (
    <>
      {webhookUrl && (
        <Card className="bg-card border-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Your Webhook URL</CardTitle>
            <CardDescription className="text-xs">
              Paste this into your {platformInfo.name} automation. Every action is checked against your governance policies.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <CopyField
              label="Webhook URL"
              value={webhookUrl}
              copyKey="url"
              copied={copied}
              onCopy={onCopy}
            />
            {webhookSecret && (
              <CopyField
                label="Webhook Secret (for signature verification)"
                value={webhookSecret}
                copyKey="secret"
                copied={copied}
                onCopy={onCopy}
                tone="secret"
                mask={!showBearer}
                onToggleMask={() => setShowBearer(!showBearer)}
              />
            )}
          </CardContent>
        </Card>
      )}

      {steps.length > 0 && (
        <Card className="bg-card border-border">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Setup Steps</CardTitle>
            {setupData?.description && <CardDescription className="text-xs">{setupData.description}</CardDescription>}
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {steps.map((text, i) => (
                <div key={i} className="flex gap-3 p-2.5 rounded-lg bg-muted/30">
                  <div className="w-5 h-5 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-[10px] text-primary font-medium shrink-0 mt-0.5">
                    {i + 1}
                  </div>
                  <p className="text-xs text-foreground leading-relaxed">{text.replace(/^\d+\.\s*/, '')}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {codeSnippet && (
        <Card className="bg-card border-border">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="text-sm flex items-center gap-2"><Code2 size={14} className="text-muted-foreground" /> Code Snippet</CardTitle>
              <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => onCopy(codeSnippet, 'code')}>
                {copied === 'code' ? <><Check size={10} className="mr-1" /> Copied</> : <><Copy size={10} className="mr-1" /> Copy</>}
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            <pre className="text-xs bg-secondary dark:bg-[#0d0d0d] border border-border rounded-lg p-4 overflow-x-auto text-foreground font-mono leading-relaxed whitespace-pre-wrap">{codeSnippet}</pre>
          </CardContent>
        </Card>
      )}

      {setupData?.zapier_agents && (
        <Card className="bg-card border-border border-amber-500/20">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <AlertCircle size={14} className="text-amber-500" /> Zapier Agents (Autonomous)
            </CardTitle>
            <CardDescription className="text-xs">{setupData.zapier_agents.description}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="space-y-1.5">
              {setupData.zapier_agents.steps.map((s, i) => <p key={i} className="text-xs text-muted-foreground">{s}</p>)}
            </div>
            {setupData.zapier_agents.limitations && (
              <div className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/10">
                <p className="text-xs font-medium text-amber-500 mb-1">Limitations</p>
                {setupData.zapier_agents.limitations.map((l, i) => <p key={i} className="text-xs text-muted-foreground">- {l}</p>)}
              </div>
            )}
            {setupData.zapier_agents.system_prompt_snippet && (
              <div>
                <p className="text-xs font-medium text-muted-foreground mb-1">System prompt to add to your Zapier Agent:</p>
                <pre className="text-xs bg-secondary dark:bg-[#0d0d0d] border border-border rounded-lg p-3 overflow-x-auto text-foreground font-mono leading-relaxed whitespace-pre-wrap">{setupData.zapier_agents.system_prompt_snippet}</pre>
                <Button size="sm" variant="ghost" className="h-6 text-[10px] mt-1" onClick={() => onCopy(setupData.zapier_agents!.system_prompt_snippet, 'prompt')}>
                  {copied === 'prompt' ? 'Copied' : 'Copy prompt'}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {setupData?.escalation_callback && (
        <Card className="bg-card border-border border-emerald-500/20">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <CheckCircle2 size={14} className="text-emerald-500" /> Pause & Resume Escalations
            </CardTitle>
            <CardDescription className="text-xs">{setupData.escalation_callback.description}</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-1.5">
              {setupData.escalation_callback.steps.map((s, i) => <p key={i} className="text-xs text-muted-foreground">{s}</p>)}
            </div>
          </CardContent>
        </Card>
      )}
    </>
  );
}
