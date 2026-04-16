import { useState, useEffect, useCallback } from 'react';
import {
  ArrowRight, ArrowLeft, Check, Copy, Loader2, Zap, Globe, GitBranch,
  CheckCircle2, AlertCircle, ExternalLink, Code2, RefreshCw, Workflow, Mic,
} from 'lucide-react';
import { authedFetch } from '../lib/authedFetch';
import { cn } from '../lib/utils';
import { Button } from '../components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '../components/ui/card';
import { Badge } from '../components/ui/badge';

type Platform = 'zapier' | 'make' | 'n8n' | 'gumloop' | 'elevenlabs';
type Step = 'choose' | 'connect' | 'verify' | 'done';

interface SetupInstructions {
  platform: string;
  name?: string;
  // Backend returns steps as string[] OR {title,description}[] — handle both
  steps?: (string | { title: string; description: string })[];
  code_snippet?: string;
  webhook_url: string;
  webhook_secret?: string;
  connection_id: string | null;
  connected: boolean;
  error?: string;
  // Zapier-specific nested sections
  zaps?: { steps: string[]; code_snippet: string; description: string; [key: string]: unknown };
  zapier_agents?: { steps: string[]; description: string; limitations: string[]; system_prompt_snippet: string; [key: string]: unknown };
  // n8n-specific
  escalation_callback?: { description: string; steps: string[] };
  integration_quality?: string;
  description?: string;
}

const PLATFORMS: { id: Platform; name: string; icon: React.ReactNode; color: string; desc: string }[] = [
  {
    id: 'zapier',
    name: 'Zapier',
    icon: <Zap size={28} />,
    color: '#FF4A00',
    desc: 'Govern Zaps (full enforcement via webhook step) and Zapier Agents (tool-call integration).',
  },
  {
    id: 'n8n',
    name: 'n8n',
    icon: <GitBranch size={28} />,
    color: '#EA4B71',
    desc: 'Best integration. HTTP Request node + pause-and-resume escalation callbacks.',
  },
  {
    id: 'make',
    name: 'Make',
    icon: <Globe size={28} />,
    color: '#6D00CC',
    desc: 'Add an HTTP module to your Make scenarios for governance evaluation.',
  },
  {
    id: 'gumloop',
    name: 'Gumloop',
    icon: <Workflow size={28} />,
    color: '#3B82F6',
    desc: 'Govern your Gumloop AI automation flows with an HTTP Request node.',
  },
  {
    id: 'elevenlabs',
    name: 'ElevenLabs',
    icon: <Mic size={28} />,
    color: '#000000',
    desc: 'Govern voice synthesis and conversational AI agents from ElevenLabs.',
  },
];

export default function ConnectionsSetupPage() {
  const [step, setStep] = useState<Step>('choose');
  const [platform, setPlatform] = useState<Platform | null>(null);
  const [instructions, setInstructions] = useState<SetupInstructions | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyResult, setVerifyResult] = useState<'success' | 'fail' | 'waiting' | null>(null);
  const [verifyMessage, setVerifyMessage] = useState('');
  const [discoveredAgents, setDiscoveredAgents] = useState<{ id: string; name: string; status: string; description: string }[]>([]);
  // Platform credential inputs
  const [apiKey, setApiKey] = useState('');
  const [n8nBaseUrl, setN8nBaseUrl] = useState('');
  const [makeZone, setMakeZone] = useState('us1');
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');

  const fetchInstructions = useCallback(async (p: Platform) => {
    setLoading(true);
    setError('');
    try {
      const data = await authedFetch<SetupInstructions>(`/api/governance/connections/setup/${p}`);
      setInstructions(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load setup instructions');
    } finally {
      setLoading(false);
    }
  }, []);

  const handleSelectPlatform = (p: Platform) => {
    setPlatform(p);
    setStep('connect');
    fetchInstructions(p);
  };

  const handleCopy = (text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleVerify = async () => {
    if (!platform) return;
    setVerifying(true);
    setVerifyResult(null);
    try {
      // First ensure a connection exists
      let connectionId = instructions?.connection_id;
      if (!connectionId) {
        const config: Record<string, unknown> = { setup_wizard: true };
        if (platform === 'n8n' && n8nBaseUrl) config.base_url = n8nBaseUrl;
        if (platform === 'make') config.zone = makeZone;
        const connData = await authedFetch<{ connection?: { id: string }; id?: string }>(
          `/api/governance/connections/${platform}`,
          {
            method: 'POST',
            body: JSON.stringify({
              access_token: apiKey || undefined,
              config,
            }),
          }
        );
        connectionId = connData?.connection?.id || connData?.id || null;
      }

      if (!connectionId) {
        setVerifyResult('fail');
        setVerifyMessage('Failed to create connection. Please try again.');
        return;
      }

      // Actually verify — checks if real webhook events have been received
      const verifyData = await authedFetch<{
        verified: boolean;
        webhook_events_received: number;
        discovered_agents: number;
        message: string;
      }>(`/api/governance/connections/${connectionId}/verify`, { method: 'POST' });

      if (verifyData?.verified) {
        setVerifyResult('success');
        setVerifyMessage(verifyData.message);
        // Only show real discovered agents
        if (verifyData.discovered_agents > 0) {
          setDiscoveredAgents([]); // Will be populated from sync endpoint
        }
      } else {
        setVerifyResult('waiting');
        setVerifyMessage(
          verifyData?.message ||
          `No webhook events received yet. Add the webhook URL to your ${platform} workflow and trigger a test run.`
        );
      }
    } catch (e) {
      setVerifyResult('fail');
      setVerifyMessage((e as Error).message || 'Verification failed. Check your connection settings.');
    } finally {
      setVerifying(false);
    }
  };

  const handleConnect = async () => {
    if (!platform) return;
    setLoading(true);
    setError('');
    try {
      const config: Record<string, unknown> = { setup_wizard: true };
      if (platform === 'n8n' && n8nBaseUrl) config.base_url = n8nBaseUrl;
      if (platform === 'make') config.zone = makeZone;
      await authedFetch(`/api/governance/connections/${platform}`, {
        method: 'POST',
        body: JSON.stringify({
          access_token: apiKey || undefined,
          config,
        }),
      });
      // Refresh instructions to get the real webhook URL
      await fetchInstructions(platform);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to connect. Check your API key.');
    } finally {
      setLoading(false);
    }
  };

  const handleBack = () => {
    if (step === 'connect') {
      setStep('choose');
      setPlatform(null);
      setInstructions(null);
    } else if (step === 'verify') {
      setStep('connect');
      setVerifyResult(null);
    }
  };

  const stepIndex = step === 'choose' ? 0 : step === 'connect' ? 1 : step === 'verify' ? 2 : 3;
  const platformInfo = platform ? PLATFORMS.find(p => p.id === platform) : null;

  return (
    <div className="min-h-screen bg-background text-foreground p-4 sm:p-6">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <div className="mb-8">
          <h1 className="text-xl font-semibold text-foreground mb-1">Connect Your Platform</h1>
          <p className="text-sm text-muted-foreground">Set up governance for your automation platform in a few steps.</p>
        </div>

        {/* Progress */}
        <div className="flex items-center gap-2 mb-8">
          {['Choose Platform', 'Configure', 'Verify', 'Done'].map((label, i) => (
            <div key={label} className="flex items-center gap-2 flex-1">
              <div className={cn(
                'w-7 h-7 rounded-full flex items-center justify-center text-xs font-medium shrink-0 transition-all',
                i < stepIndex ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30' :
                i === stepIndex ? 'bg-primary/10 text-primary border border-primary/30' :
                'bg-muted text-muted-foreground border border-border'
              )}>
                {i < stepIndex ? <Check size={12} /> : i + 1}
              </div>
              <span className={cn(
                'text-xs hidden sm:block',
                i === stepIndex ? 'text-foreground' : 'text-muted-foreground'
              )}>{label}</span>
              {i < 3 && <div className={cn(
                'flex-1 h-px',
                i < stepIndex ? 'bg-emerald-500/30' : 'bg-border'
              )} />}
            </div>
          ))}
        </div>

        {/* Step 1: Choose Platform */}
        {step === 'choose' && (
          <div className="space-y-3">
            {PLATFORMS.map(p => (
              <button
                key={p.id}
                onClick={() => handleSelectPlatform(p.id)}
                className="w-full flex items-center gap-4 p-5 rounded-xl border border-border bg-card hover:border-primary/30 hover:shadow-md transition-all text-left group"
              >
                <div
                  className="w-14 h-14 rounded-xl flex items-center justify-center shrink-0"
                  style={{ background: `${p.color}12`, color: p.color }}
                >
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
        )}

        {/* Step 2: Connect & Configure */}
        {step === 'connect' && (
          <div className="space-y-6">
            <button
              onClick={handleBack}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft size={12} /> Back
            </button>

            {loading ? (
              <div className="flex items-center justify-center py-16">
                <Loader2 size={20} className="animate-spin text-muted-foreground" />
              </div>
            ) : error ? (
              <div className="p-4 rounded-lg bg-red-500/5 border border-red-500/20 text-sm text-red-400">
                {error}
              </div>
            ) : instructions ? (
              <>
                {/* Webhook URL — only show when connected with a real URL */}
                {instructions.connected && instructions.webhook_url && !instructions.webhook_url.includes('<') ? (
                  <Card className="bg-card border-border">
                    <CardHeader className="pb-3">
                      <CardTitle className="text-sm text-foreground">Your Webhook URL</CardTitle>
                      <CardDescription className="text-xs text-muted-foreground">
                        Use this URL in your {platformInfo?.name || platform} configuration. This is your unique governance endpoint.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <div className="flex items-center gap-2">
                        <code className="flex-1 text-xs bg-zinc-950 border border-border rounded-lg px-3 py-2.5 text-emerald-400 font-mono overflow-x-auto">
                          {instructions.webhook_url}
                        </code>
                        <Button
                          size="sm"
                          variant="outline"
                          className="shrink-0 border-zinc-700 bg-muted hover:bg-zinc-700 text-foreground"
                          onClick={() => handleCopy(instructions.webhook_url)}
                        >
                          {copied ? <Check size={12} /> : <Copy size={12} />}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ) : (
                  <Card className="bg-card border-border border-dashed">
                    <CardContent className="py-6 text-center">
                      <p className="text-sm font-medium text-foreground mb-1">Connect your platform to generate a webhook URL</p>
                      <p className="text-xs text-muted-foreground">Enter your API key below and click Connect. Your unique governance webhook URL will appear here.</p>
                    </CardContent>
                  </Card>
                )}

                {/* API Key + Platform Config */}
                <Card className="bg-card border-border">
                  <CardHeader className="pb-3">
                    <CardTitle className="text-sm text-foreground">Platform API Key</CardTitle>
                    <CardDescription className="text-xs text-muted-foreground">
                      {platform === 'elevenlabs'
                        ? 'Enter your ElevenLabs API key (found in Profile Settings) to discover your agents and voices.'
                        : platform === 'n8n'
                        ? 'Enter your n8n API key and instance URL to discover workflows and pull run history.'
                        : platform === 'make'
                        ? 'Enter your Make API token (found in Profile > API) to discover scenarios.'
                        : `Enter your ${platformInfo?.name || ''} API key to automatically discover agents and sync run data.`}
                      {' '}This is optional — webhook governance works without it.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div>
                      <label className="text-xs font-medium text-muted-foreground mb-1 block">API Key / Token</label>
                      <input
                        type="password"
                        value={apiKey}
                        onChange={e => setApiKey(e.target.value)}
                        placeholder={platform === 'elevenlabs' ? 'xi-xxxxxxxxxxxx' : platform === 'make' ? 'your-make-api-token' : 'your-api-key'}
                        className="w-full px-3 py-2 text-sm bg-muted border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                      />
                    </div>
                    {platform === 'n8n' && (
                      <div>
                        <label className="text-xs font-medium text-muted-foreground mb-1 block">n8n Instance URL</label>
                        <input
                          type="url"
                          value={n8nBaseUrl}
                          onChange={e => setN8nBaseUrl(e.target.value)}
                          placeholder="https://your-n8n-instance.com"
                          className="w-full px-3 py-2 text-sm bg-muted border border-border rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        />
                      </div>
                    )}
                    {platform === 'make' && (
                      <div>
                        <label className="text-xs font-medium text-muted-foreground mb-1 block">Make Zone</label>
                        <select
                          value={makeZone}
                          onChange={e => setMakeZone(e.target.value)}
                          className="w-full px-3 py-2 text-sm bg-muted border border-border rounded-lg text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
                        >
                          <option value="us1">US (us1.make.com)</option>
                          <option value="eu1">EU (eu1.make.com)</option>
                          <option value="eu2">EU2 (eu2.make.com)</option>
                        </select>
                      </div>
                    )}
                    {/* Connect button */}
                    <Button
                      onClick={handleConnect}
                      disabled={loading || (!apiKey && platform !== 'zapier')}
                      className="w-full mt-2"
                    >
                      {loading ? 'Connecting...' : instructions?.connected ? 'Reconnect' : 'Connect & Generate Webhook URL'}
                    </Button>
                  </CardContent>
                </Card>

                {/* Steps — handle Zapier split (zaps/zapier_agents sections) or flat steps array */}
                {(() => {
                  // Resolve steps: Zapier has nested sections, others have flat array
                  const resolvedSteps: string[] = instructions.zaps?.steps
                    || (instructions.steps || []).map(s => typeof s === 'string' ? s : s.title || '')
                    || [];
                  const resolvedSnippet: string = instructions.zaps?.code_snippet || instructions.code_snippet || '';

                  return (
                    <>
                      {/* Description if available */}
                      {(instructions.zaps?.description || instructions.description) && (
                        <Card className="bg-card border-border">
                          <CardContent className="py-4">
                            <p className="text-xs text-muted-foreground leading-relaxed">
                              {instructions.zaps?.description || instructions.description}
                            </p>
                          </CardContent>
                        </Card>
                      )}

                      {/* Steps */}
                      {resolvedSteps.length > 0 && (
                        <div className="space-y-2">
                          <h3 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">Setup Steps</h3>
                          {resolvedSteps.map((stepText, i) => (
                            <div key={i} className="flex gap-3 p-3 rounded-lg border border-border bg-muted/30">
                              <div className="w-6 h-6 rounded-full bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-xs text-blue-400 shrink-0 mt-0.5">
                                {i + 1}
                              </div>
                              <p className="text-sm text-foreground leading-relaxed">{stepText.replace(/^\d+\.\s*/, '')}</p>
                            </div>
                          ))}
                        </div>
                      )}

                      {/* Code snippet */}
                      {resolvedSnippet && instructions.connected && (
                        <Card className="bg-card border-border">
                          <CardHeader className="pb-2">
                            <div className="flex items-center justify-between">
                              <CardTitle className="text-sm text-foreground flex items-center gap-2">
                                <Code2 size={14} className="text-muted-foreground" /> Configuration
                              </CardTitle>
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-7 text-xs text-muted-foreground hover:text-foreground"
                                onClick={() => handleCopy(resolvedSnippet)}
                              >
                                <Copy size={10} className="mr-1" /> Copy
                              </Button>
                            </div>
                          </CardHeader>
                          <CardContent>
                            <pre className="text-xs bg-zinc-950 border border-border rounded-lg p-4 overflow-x-auto text-foreground font-mono leading-relaxed whitespace-pre-wrap">
                              {resolvedSnippet}
                            </pre>
                          </CardContent>
                        </Card>
                      )}

                      {/* Zapier Agents section */}
                      {instructions.zapier_agents && instructions.connected && (
                        <Card className="bg-card border-border border-amber-500/20">
                          <CardHeader className="pb-2">
                            <CardTitle className="text-sm text-foreground flex items-center gap-2">
                              <AlertCircle size={14} className="text-amber-500" /> Zapier Agents (Autonomous)
                            </CardTitle>
                            <CardDescription className="text-xs text-muted-foreground">
                              {instructions.zapier_agents.description}
                            </CardDescription>
                          </CardHeader>
                          <CardContent className="space-y-3">
                            <div className="space-y-1">
                              {instructions.zapier_agents.steps.map((s, i) => (
                                <p key={i} className="text-xs text-muted-foreground">{s}</p>
                              ))}
                            </div>
                            {instructions.zapier_agents.limitations && (
                              <div className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/10">
                                <p className="text-xs font-medium text-amber-500 mb-1">Limitations</p>
                                {instructions.zapier_agents.limitations.map((l, i) => (
                                  <p key={i} className="text-xs text-muted-foreground">• {l}</p>
                                ))}
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      )}

                      {/* n8n escalation callback */}
                      {instructions.escalation_callback && instructions.connected && (
                        <Card className="bg-card border-border border-emerald-500/20">
                          <CardHeader className="pb-2">
                            <CardTitle className="text-sm text-foreground flex items-center gap-2">
                              <Check size={14} className="text-emerald-500" /> Escalation Callbacks (Pause & Resume)
                            </CardTitle>
                            <CardDescription className="text-xs text-muted-foreground">
                              {instructions.escalation_callback.description}
                            </CardDescription>
                          </CardHeader>
                          <CardContent>
                            <div className="space-y-1">
                              {instructions.escalation_callback.steps.map((s, i) => (
                                <p key={i} className="text-xs text-muted-foreground">{s}</p>
                              ))}
                            </div>
                          </CardContent>
                        </Card>
                      )}
                    </>
                  );
                })()}

                <div className="flex justify-end">
                  <Button
                    onClick={() => setStep('verify')}
                    className="bg-blue-600 hover:bg-blue-500 text-foreground"
                  >
                    Next: Verify Connection <ArrowRight size={14} className="ml-1" />
                  </Button>
                </div>
              </>
            ) : null}
          </div>
        )}

        {/* Step 3: Verify */}
        {step === 'verify' && (
          <div className="space-y-6">
            <button
              onClick={handleBack}
              className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <ArrowLeft size={12} /> Back
            </button>

            <Card className="bg-card border-border">
              <CardContent className="pt-6">
                <div className="text-center space-y-4">
                  {platformInfo && (
                    <div
                      className="w-16 h-16 rounded-xl flex items-center justify-center mx-auto"
                      style={{ background: `${platformInfo.color}12`, color: platformInfo.color }}
                    >
                      {platformInfo.icon}
                    </div>
                  )}
                  <div>
                    <h3 className="text-sm font-medium text-foreground mb-1">Test your connection</h3>
                    <p className="text-xs text-muted-foreground">
                      Click the button below to verify that {platformInfo?.name} can reach your Stryda webhook.
                    </p>
                  </div>

                  {verifyResult === null && (
                    <Button
                      onClick={handleVerify}
                      disabled={verifying}
                      className="bg-blue-600 hover:bg-blue-500 text-foreground"
                    >
                      {verifying ? (
                        <>
                          <Loader2 size={14} className="animate-spin mr-1.5" /> Verifying...
                        </>
                      ) : (
                        <>
                          <RefreshCw size={14} className="mr-1.5" /> Test Connection
                        </>
                      )}
                    </Button>
                  )}

                  {verifyResult === 'success' && (
                    <div className="space-y-4">
                      <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500/10 border border-emerald-500/20">
                        <CheckCircle2 size={16} className="text-emerald-500" />
                        <span className="text-sm text-emerald-600 dark:text-emerald-400">Connection verified</span>
                      </div>
                      {verifyMessage && <p className="text-xs text-muted-foreground">{verifyMessage}</p>}
                      <Button
                        onClick={() => setStep('done')}
                        className="bg-emerald-600 hover:bg-emerald-500 text-white w-full"
                      >
                        Continue <ArrowRight size={14} className="ml-1" />
                      </Button>
                    </div>
                  )}

                  {verifyResult === 'waiting' && (
                    <div className="space-y-3">
                      <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-amber-500/10 border border-amber-500/20">
                        <AlertCircle size={16} className="text-amber-500" />
                        <span className="text-sm text-amber-600 dark:text-amber-400">Waiting for webhook</span>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {verifyMessage}
                      </p>
                      <div className="flex gap-2">
                        <Button onClick={handleVerify} variant="outline" className="flex-1">
                          <RefreshCw size={14} className="mr-1.5" /> Check Again
                        </Button>
                        <Button onClick={() => setStep('done')} variant="ghost" className="text-muted-foreground">
                          Skip for now
                        </Button>
                      </div>
                    </div>
                  )}

                  {verifyResult === 'fail' && (
                    <div className="space-y-3">
                      <div className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-500/10 border border-red-500/20">
                        <AlertCircle size={16} className="text-red-500" />
                        <span className="text-sm text-red-600 dark:text-red-400">Verification failed</span>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        {verifyMessage || `Make sure your webhook URL is correct and your ${platformInfo?.name} workflow is active.`}
                      </p>
                      <Button onClick={handleVerify} variant="outline">
                        <RefreshCw size={14} className="mr-1.5" /> Retry
                      </Button>
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
          </div>
        )}

        {/* Step 4: Done */}
        {step === 'done' && (
          <div className="space-y-6">
            <Card className="bg-card border-border">
              <CardContent className="pt-6">
                <div className="text-center space-y-4">
                  <div className="w-16 h-16 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto">
                    <CheckCircle2 size={28} className="text-emerald-400" />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-foreground mb-1">You're all set!</h3>
                    <p className="text-sm text-muted-foreground">
                      Your {platformInfo?.name} account is connected to Stryda governance.
                    </p>
                  </div>

                  {/* Discover Agents button */}
                  {apiKey && (
                    <div className="pt-2">
                      <Button
                        onClick={async () => {
                          if (!instructions?.connection_id) return;
                          setSyncing(true);
                          setSyncMessage('');
                          try {
                            const syncData = await authedFetch<{
                              agents_discovered: number;
                              agents_created: number;
                              total_agents: number;
                              warning?: string;
                              api_error?: string;
                            }>(`/api/governance/connections/${instructions.connection_id}/sync`, { method: 'POST' });
                            if (syncData.api_error) {
                              setSyncMessage(`API error: ${syncData.api_error}`);
                            } else if (syncData.agents_discovered === 0) {
                              setSyncMessage(syncData.warning || `No agents found on ${platformInfo?.name}. Make sure your API key has access to list workflows.`);
                            } else {
                              setSyncMessage(`Found ${syncData.agents_discovered} agents (${syncData.agents_created} new)`);
                              // Load discovered agents
                              try {
                                const agentsData = await authedFetch<{ agents: { id: string; name: string; status: string; description: string }[] }>(
                                  `/api/governance/connections/${instructions.connection_id}/agents`
                                );
                                setDiscoveredAgents(agentsData.agents || []);
                              } catch { /* non-critical */ }
                            }
                          } catch (err) {
                            setSyncMessage((err as Error).message || 'Sync failed');
                          } finally {
                            setSyncing(false);
                          }
                        }}
                        disabled={syncing}
                        variant="outline"
                      >
                        {syncing ? (
                          <><Loader2 size={14} className="animate-spin mr-1.5" /> Discovering agents...</>
                        ) : (
                          <><RefreshCw size={14} className="mr-1.5" /> Discover Agents from {platformInfo?.name}</>
                        )}
                      </Button>
                      {syncMessage && (
                        <p className="text-xs text-muted-foreground mt-2">{syncMessage}</p>
                      )}
                    </div>
                  )}
                  {!apiKey && (
                    <p className="text-xs text-muted-foreground">
                      Add an API key during setup to automatically discover your {platformInfo?.name} agents.
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>

            {/* Discovered agents */}
            {discoveredAgents.length > 0 && (
              <Card className="bg-card border-border">
                <CardHeader className="pb-3">
                  <CardTitle className="text-sm text-foreground">Discovered Agents ({discoveredAgents.length})</CardTitle>
                  <CardDescription className="text-xs text-muted-foreground">
                    These automations were detected. They have been assigned the default governance scope.
                  </CardDescription>
                </CardHeader>
                <CardContent>
                  <div className="space-y-2">
                    {discoveredAgents.map(agent => (
                      <div key={agent.id} className="flex items-center gap-3 p-3 rounded-lg border border-border bg-muted/30">
                        <div
                          className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0"
                          style={{ background: `${platformInfo?.color}12`, color: platformInfo?.color }}
                        >
                          <Zap size={14} />
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm text-foreground truncate">{agent.name}</div>
                          <div className="text-xs text-muted-foreground">{agent.description || `${platformInfo?.name} automation`}</div>
                        </div>
                        <Badge variant="outline" className={
                          agent.status === 'active'
                            ? 'border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[10px]'
                            : 'border-amber-500/30 text-amber-600 dark:text-amber-400 text-[10px]'
                        }>
                          {agent.status === 'active' ? 'Active' : 'Paused'}
                        </Badge>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            )}

            <div className="flex gap-3">
              <Button
                variant="outline"
                className="flex-1 border-zinc-700 text-foreground hover:bg-muted"
                onClick={() => {
                  setStep('choose');
                  setPlatform(null);
                  setInstructions(null);
                  setVerifyResult(null);
                  setDiscoveredAgents([]);
                }}
              >
                Connect Another Platform
              </Button>
              <Button
                className="flex-1 bg-blue-600 hover:bg-blue-500 text-foreground"
                onClick={() => window.location.href = '/connections'}
              >
                Go to Connections <ArrowRight size={14} className="ml-1" />
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
