import { useState, useCallback } from 'react';
import {
  ArrowRight, ArrowLeft, Check, Copy, Loader2, Zap, Globe, GitBranch,
  CheckCircle2, AlertCircle, Code2, RefreshCw, Workflow, Mic, Shield,
  ChevronDown, ChevronRight, Info,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { toast } from '../hooks/useToast';
import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';

type Platform = 'zapier' | 'make' | 'n8n' | 'gumloop' | 'elevenlabs';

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

const PLATFORMS: { id: Platform; name: string; icon: React.ReactNode; color: string; desc: string; keyLabel: string; keyPlaceholder: string; extraFields?: string[] }[] = [
  {
    id: 'zapier', name: 'Zapier', icon: <Zap size={28} />, color: '#FF4A00',
    desc: 'Govern Zaps and Zapier Agents. Just add a webhook step — no API key needed.',
    keyLabel: 'Zapier API Key', keyPlaceholder: 'sk-xxxxxxxxxxxxxxxx',
  },
  {
    id: 'n8n', name: 'n8n', icon: <GitBranch size={28} />, color: '#EA4B71',
    desc: 'Add an HTTP Request node to your workflows. No API key needed.',
    keyLabel: 'n8n API Key', keyPlaceholder: 'n8n-api-xxxxxxxx', extraFields: ['base_url'],
  },
  {
    id: 'make', name: 'Make', icon: <Globe size={28} />, color: '#6D00CC',
    desc: 'Add an HTTP module to your Make scenarios. No API key needed.',
    keyLabel: 'Make API Token', keyPlaceholder: 'your-make-api-token', extraFields: ['zone'],
  },
  {
    id: 'gumloop', name: 'Gumloop', icon: <Workflow size={28} />, color: '#3B82F6',
    desc: 'Add an HTTP Request node to your Gumloop flows. No API key needed.',
    keyLabel: 'Gumloop API Key', keyPlaceholder: 'your-gumloop-key',
  },
  {
    id: 'elevenlabs', name: 'ElevenLabs', icon: <Mic size={28} />, color: '#000000',
    desc: 'Add a webhook call before voice synthesis. No API key needed.',
    keyLabel: 'ElevenLabs API Key', keyPlaceholder: 'xi-xxxxxxxxxxxx',
  },
];

export default function ConnectionsSetupPage() {
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [apiKey, setApiKey] = useState('');
  const [n8nBaseUrl, setN8nBaseUrl] = useState('');
  const [makeZone, setMakeZone] = useState('us1');
  const [showApiKey, setShowApiKey] = useState(false);

  // Connection state
  const [connecting, setConnecting] = useState(false);
  const [connected, setConnected] = useState(false);
  const [connection, setConnection] = useState<ConnectionResult | null>(null);
  const [setupData, setSetupData] = useState<SetupData | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  // Discovery
  const [syncing, setSyncing] = useState(false);
  const [agents, setAgents] = useState<DiscoveredAgent[]>([]);
  const [syncMessage, setSyncMessage] = useState('');

  const platformInfo = platform ? PLATFORMS.find(p => p.id === platform) : null;

  const handleCopy = (text: string, label: string) => {
    navigator.clipboard.writeText(text);
    setCopied(label);
    toast({ title: 'Copied to clipboard', description: label, variant: 'success', duration: 2000 });
    setTimeout(() => setCopied(null), 2000);
  };

  // One-click connect: creates connection + fetches setup data + discovers agents
  const handleConnect = useCallback(async () => {
    if (!platform) return;
    setConnecting(true);
    setError('');
    setConnected(false);

    try {
      // Step 1: Create connection
      const config: Record<string, unknown> = {};
      if (platform === 'n8n' && n8nBaseUrl) config.base_url = n8nBaseUrl;
      if (platform === 'make') config.zone = makeZone;

      const connData = await authedFetch<{ connection?: ConnectionResult; id?: string; webhook_url?: string; webhook_secret?: string }>(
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

      // Step 2: Fetch setup instructions (now with real webhook URL)
      const setup = await authedFetch<SetupData>(`/api/governance/connections/setup/${platform}`);
      setSetupData(setup);
      setConnected(true);
      toast({ title: `${platformInfo?.name || platform} connected`, description: 'Webhook URL generated', variant: 'success' });

      // Step 3: Auto-discover agents if API key provided
      if (apiKey && (setup.connection_id || connResult.connection_id)) {
        const cid = setup.connection_id || connResult.connection_id;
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
            // Load the agents list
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
      // If already connected, just fetch setup data
      if (msg.includes('Already connected')) {
        try {
          const setup = await authedFetch<SetupData>(`/api/governance/connections/setup/${platform}`);
          setSetupData(setup);
          setConnection({ connection_id: setup.connection_id || '', webhook_url: setup.webhook_url, webhook_secret: setup.webhook_secret || '', platform });
          setConnected(true);
        } catch {
          setError(msg);
        }
      } else {
        setError(msg);
      }
    } finally {
      setConnecting(false);
    }
  }, [platform, apiKey, n8nBaseUrl, makeZone, platformInfo]);

  const handleBack = () => {
    setPlatform(null);
    setConnected(false);
    setConnection(null);
    setSetupData(null);
    setError('');
    setApiKey('');
    setShowApiKey(false);
    setAgents([]);
    setSyncMessage('');
  };

  const webhookUrl = setupData?.webhook_url || connection?.webhook_url || '';
  const webhookSecret = setupData?.webhook_secret || connection?.webhook_secret || '';

  // Resolve steps for display
  const steps: string[] = setupData?.steps
    || setupData?.zaps?.steps
    || [];
  const codeSnippet = setupData?.code_snippet || setupData?.zaps?.code_snippet || '';

  return (
    <div className="min-h-screen bg-background text-foreground p-4 sm:p-6">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-xl font-semibold text-foreground mb-1">Connect Your Platform</h1>
          <p className="text-sm text-muted-foreground">Get your webhook URL. Paste it into your automation tool. No API keys required.</p>
        </div>

        {!platform ? (
          /* ═══ Step 1: Choose Platform ═══ */
          <div className="space-y-3">
            {PLATFORMS.map(p => (
              <button
                key={p.id}
                onClick={() => setPlatform(p.id)}
                className="w-full flex items-center gap-4 p-5 rounded-xl border border-border bg-card hover:border-primary/30 hover:shadow-md transition-all text-left group"
              >
                <div className="w-14 h-14 rounded-xl flex items-center justify-center shrink-0" style={{ background: `${p.color}12`, color: p.color }}>
                  {p.icon}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-foreground mb-1">{p.name}</div>
                  <div className="text-xs text-muted-foreground leading-relaxed">{p.desc}</div>
                </div>
                <ArrowRight size={16} className="text-muted-foreground group-hover:text-foreground transition-colors shrink-0" />
              </button>
            ))}
          </div>
        ) : !connected ? (
          /* ═══ Step 2: Get Your Webhook URL ═══ */
          <div className="space-y-6">
            <button onClick={handleBack} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
              <ArrowLeft size={12} /> Back
            </button>

            <Card className="bg-card border-border">
              <CardHeader>
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 rounded-xl flex items-center justify-center" style={{ background: `${platformInfo?.color}12`, color: platformInfo?.color }}>
                    {platformInfo?.icon}
                  </div>
                  <div>
                    <CardTitle className="text-base">Connect {platformInfo?.name}</CardTitle>
                    <CardDescription className="text-xs">Get your webhook URL. Paste it into {platformInfo?.name}. That's it.</CardDescription>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-4">
                {/* How it works callout */}
                <div className="p-3 rounded-lg bg-primary/5 border border-primary/15">
                  <div className="flex items-start gap-2">
                    <Info size={14} className="text-primary shrink-0 mt-0.5" />
                    <div className="text-xs text-muted-foreground leading-relaxed">
                      <strong className="text-foreground">No API key required.</strong> {platformInfo?.name} calls Stryda.
                      Your Zap/workflow sends a POST to this webhook URL before each action.
                      Stryda checks it against your policies and returns authorized, denied, or escalated.
                      {platformInfo?.name} reads the response and continues or stops. That's the entire integration.
                    </div>
                  </div>
                </div>

                {/* Make zone — needed before generating webhook */}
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
                  <div className="p-3 rounded-lg bg-red-500/5 border border-red-500/20 text-sm text-red-400">{error}</div>
                )}

                <Button onClick={handleConnect} disabled={connecting} className="w-full h-11 text-sm" size="lg">
                  {connecting ? (
                    <><Loader2 size={16} className="animate-spin mr-2" /> Generating webhook...</>
                  ) : (
                    <><Shield size={16} className="mr-2" /> Get Webhook URL</>
                  )}
                </Button>

                {/* Optional: API key for auto-discovery */}
                <div className="border-t border-border pt-3">
                  <button
                    onClick={() => setShowApiKey(!showApiKey)}
                    className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors w-full"
                  >
                    {showApiKey ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                    <span>Optional: Add API key to auto-discover agents</span>
                  </button>
                  {showApiKey && (
                    <div className="mt-3 space-y-3">
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        An API key lets Stryda read your {platformInfo?.name} account to automatically discover your agents/workflows.
                        Without it, you add the webhook step to each {platform === 'zapier' ? 'Zap' : 'workflow'} manually. Same governance, same enforcement.
                      </p>
                      <div>
                        <label className="text-xs font-medium text-muted-foreground mb-1.5 block">{platformInfo?.keyLabel}</label>
                        <input
                          type="password"
                          value={apiKey}
                          onChange={e => setApiKey(e.target.value)}
                          placeholder={platformInfo?.keyPlaceholder}
                          className="w-full px-3 py-2.5 text-sm bg-muted border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                          onKeyDown={e => { if (e.key === 'Enter') handleConnect(); }}
                        />
                        <p className="text-[11px] text-muted-foreground mt-1.5">
                          {platform === 'zapier' ? 'Find this at zapier.com/developer/api-keys' :
                           platform === 'n8n' ? 'Found in n8n Settings > API' :
                           platform === 'make' ? 'Found in Make Profile > API' :
                           platform === 'elevenlabs' ? 'Found in ElevenLabs Profile > API Keys' :
                           'Found in your platform settings'}
                        </p>
                      </div>
                      {/* n8n base URL — only needed with API key */}
                      {platform === 'n8n' && (
                        <div>
                          <label className="text-xs font-medium text-muted-foreground mb-1.5 block">Instance URL</label>
                          <input
                            type="url" value={n8nBaseUrl} onChange={e => setN8nBaseUrl(e.target.value)}
                            placeholder="https://your-n8n.example.com"
                            className="w-full px-3 py-2.5 text-sm bg-muted border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/30"
                          />
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        ) : (
          /* ═══ Step 3: Connected — Show webhook URL, steps, agents ═══ */
          <div className="space-y-5">
            <button onClick={handleBack} className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
              <ArrowLeft size={12} /> Connect another platform
            </button>

            {/* Success banner */}
            <div className="flex items-center gap-3 p-4 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
              <CheckCircle2 size={20} className="text-emerald-500 shrink-0" />
              <div>
                <p className="text-sm font-medium text-foreground">{platformInfo?.name} connected</p>
                <p className="text-xs text-muted-foreground">Your governance webhook is ready. Add it to your {platformInfo?.name} automations.</p>
              </div>
            </div>

            {/* Webhook URL — the key thing users need */}
            {webhookUrl && (
              <Card className="bg-card border-border">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">Your Webhook URL</CardTitle>
                  <CardDescription className="text-xs">Paste this into your {platformInfo?.name} automation. Every action will be checked against your governance policies.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs bg-secondary dark:bg-[#0d0d0d] border border-border rounded-lg px-3 py-2.5 text-emerald-400 font-mono overflow-x-auto select-all">
                      {webhookUrl}
                    </code>
                    <Button size="sm" variant="outline" onClick={() => handleCopy(webhookUrl, 'url')} className="shrink-0">
                      {copied === 'url' ? <Check size={12} /> : <Copy size={12} />}
                    </Button>
                  </div>
                  {webhookSecret && (
                    <div>
                      <p className="text-[11px] text-muted-foreground mb-1">Webhook Secret (for signature verification)</p>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 text-xs bg-secondary dark:bg-[#0d0d0d] border border-border rounded-lg px-3 py-2 text-amber-400 font-mono overflow-x-auto select-all">
                          {webhookSecret}
                        </code>
                        <Button size="sm" variant="outline" onClick={() => handleCopy(webhookSecret, 'secret')} className="shrink-0">
                          {copied === 'secret' ? <Check size={12} /> : <Copy size={12} />}
                        </Button>
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* Setup steps */}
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

            {/* Code snippet */}
            {codeSnippet && (
              <Card className="bg-card border-border">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm flex items-center gap-2"><Code2 size={14} className="text-muted-foreground" /> Code Snippet</CardTitle>
                    <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => handleCopy(codeSnippet, 'code')}>
                      {copied === 'code' ? <><Check size={10} className="mr-1" /> Copied</> : <><Copy size={10} className="mr-1" /> Copy</>}
                    </Button>
                  </div>
                </CardHeader>
                <CardContent>
                  <pre className="text-xs bg-secondary dark:bg-[#0d0d0d] border border-border rounded-lg p-4 overflow-x-auto text-foreground font-mono leading-relaxed whitespace-pre-wrap">{codeSnippet}</pre>
                </CardContent>
              </Card>
            )}

            {/* Zapier Agents section */}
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
                      <Button size="sm" variant="ghost" className="h-6 text-[10px] mt-1" onClick={() => handleCopy(setupData.zapier_agents!.system_prompt_snippet, 'prompt')}>
                        {copied === 'prompt' ? 'Copied' : 'Copy prompt'}
                      </Button>
                    </div>
                  )}
                </CardContent>
              </Card>
            )}

            {/* n8n escalation callback */}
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

            {/* Discovered agents */}
            <Card className="bg-card border-border">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between">
                  <CardTitle className="text-sm">Discovered Agents {agents.length > 0 && `(${agents.length})`}</CardTitle>
                  <Button
                    size="sm" variant="ghost" className="h-7 text-xs"
                    disabled={syncing}
                    onClick={async () => {
                      const cid = setupData?.connection_id || connection?.connection_id;
                      if (!cid) return;
                      setSyncing(true);
                      try {
                        const syncData = await authedFetch<{ agents_discovered: number; agents_created: number; warning?: string }>(`/api/governance/connections/${cid}/sync`, { method: 'POST' });
                        setSyncMessage(syncData.agents_discovered > 0 ? `Found ${syncData.agents_discovered} agents` : (syncData.warning || 'No agents found'));
                        const agentsData = await authedFetch<{ agents: DiscoveredAgent[] }>(`/api/governance/connections/${cid}/agents`);
                        setAgents(agentsData.agents || []);
                      } catch { setSyncMessage('Sync failed'); }
                      finally { setSyncing(false); }
                    }}
                  >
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
                        <div className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0" style={{ background: `${platformInfo?.color}12`, color: platformInfo?.color }}>
                          {platformInfo?.icon ? <Zap size={14} /> : <Zap size={14} />}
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

            {/* Connect another */}
            <Button variant="outline" className="w-full" onClick={handleBack}>
              Connect Another Platform
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
