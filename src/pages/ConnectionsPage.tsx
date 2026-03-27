import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Plug, Check, Plus, Copy, ExternalLink, Webhook, Key,
  MessageSquare, Mail, Table, FileText, Building2, BarChart3,
  GitBranch, Music2, Phone, CreditCard, LayoutGrid, Bug,
  Trash2, RefreshCw, ChevronRight, AlertCircle,
} from 'lucide-react';
import clsx from 'clsx';

interface Integration {
  id: string;
  name: string;
  description: string;
  icon: typeof MessageSquare;
  color: string;
  bgColor: string;
  borderColor: string;
  connected: boolean;
  connectedAt?: string;
}

interface WebhookEntry {
  id: string;
  name: string;
  url: string;
  createdAt: string;
  lastTriggered?: string;
  events: number;
}

const INITIAL_INTEGRATIONS: Integration[] = [
  { id: 'slack', name: 'Slack', description: 'Send messages, create channels, and manage notifications', icon: MessageSquare, color: 'text-purple-400', bgColor: 'bg-purple-500/10', borderColor: 'border-purple-500/20', connected: true, connectedAt: '2025-02-15' },
  { id: 'gmail', name: 'Gmail', description: 'Read, send, and manage emails automatically', icon: Mail, color: 'text-red-400', bgColor: 'bg-red-500/10', borderColor: 'border-red-500/20', connected: true, connectedAt: '2025-03-01' },
  { id: 'sheets', name: 'Google Sheets', description: 'Read and write spreadsheet data', icon: Table, color: 'text-emerald-400', bgColor: 'bg-emerald-500/10', borderColor: 'border-emerald-500/20', connected: false },
  { id: 'notion', name: 'Notion', description: 'Create pages, update databases, and sync content', icon: FileText, color: 'text-zinc-300', bgColor: 'bg-zinc-500/10', borderColor: 'border-zinc-500/20', connected: false },
  { id: 'hubspot', name: 'HubSpot', description: 'Manage contacts, deals, and marketing campaigns', icon: Building2, color: 'text-orange-400', bgColor: 'bg-orange-500/10', borderColor: 'border-orange-500/20', connected: false },
  { id: 'salesforce', name: 'Salesforce', description: 'Sync CRM data, leads, and opportunities', icon: BarChart3, color: 'text-blue-400', bgColor: 'bg-blue-500/10', borderColor: 'border-blue-500/20', connected: false },
  { id: 'github', name: 'GitHub', description: 'Create issues, manage PRs, and trigger CI/CD', icon: GitBranch, color: 'text-zinc-300', bgColor: 'bg-zinc-500/10', borderColor: 'border-zinc-500/20', connected: false },
  { id: 'discord', name: 'Discord', description: 'Send messages and manage server automations', icon: Music2, color: 'text-indigo-400', bgColor: 'bg-indigo-500/10', borderColor: 'border-indigo-500/20', connected: false },
  { id: 'twilio', name: 'Twilio', description: 'Send SMS, make calls, and manage communications', icon: Phone, color: 'text-red-400', bgColor: 'bg-red-500/10', borderColor: 'border-red-500/20', connected: false },
  { id: 'stripe', name: 'Stripe', description: 'Process payments, manage subscriptions and invoices', icon: CreditCard, color: 'text-violet-400', bgColor: 'bg-violet-500/10', borderColor: 'border-violet-500/20', connected: false },
  { id: 'airtable', name: 'Airtable', description: 'Sync records, create automations with your bases', icon: LayoutGrid, color: 'text-cyan-400', bgColor: 'bg-cyan-500/10', borderColor: 'border-cyan-500/20', connected: false },
  { id: 'jira', name: 'Jira', description: 'Create tickets, update sprints, and track projects', icon: Bug, color: 'text-blue-400', bgColor: 'bg-blue-500/10', borderColor: 'border-blue-500/20', connected: false },
];

const INITIAL_WEBHOOKS: WebhookEntry[] = [
  { id: 'wh-1', name: 'Inbound Lead Capture', url: 'https://api.stryda.ai/hooks/wh_a1b2c3d4e5f6', createdAt: '2025-02-20', lastTriggered: '2025-03-25', events: 142 },
  { id: 'wh-2', name: 'Stripe Payment Events', url: 'https://api.stryda.ai/hooks/wh_g7h8i9j0k1l2', createdAt: '2025-03-05', lastTriggered: '2025-03-24', events: 58 },
];

export default function ConnectionsPage() {
  const [integrations, setIntegrations] = useState<Integration[]>(INITIAL_INTEGRATIONS);
  const [webhooks, setWebhooks] = useState<WebhookEntry[]>(INITIAL_WEBHOOKS);
  const [newWebhookName, setNewWebhookName] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [apiKeyCopied, setApiKeyCopied] = useState(false);
  const [curlCopied, setCurlCopied] = useState(false);

  const connectedApps = integrations.filter((i) => i.connected);
  const availableApps = integrations.filter((i) => !i.connected);

  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3000);
  };

  const demoApiKey = 'stryda_live_k9x2m4v7p1q8r3w6t0y5';

  const [refreshingId, setRefreshingId] = useState<string | null>(null);

  const handleConnect = (id: string) => {
    setIntegrations((prev) =>
      prev.map((i) =>
        i.id === id ? { ...i, connected: true, connectedAt: new Date().toISOString().slice(0, 10) } : i,
      ),
    );
    const app = integrations.find(i => i.id === id);
    showToast('success', `${app?.name || 'Integration'} connected`);
  };

  const handleDisconnect = (id: string) => {
    const app = integrations.find(i => i.id === id);
    setIntegrations((prev) =>
      prev.map((i) => (i.id === id ? { ...i, connected: false, connectedAt: undefined } : i)),
    );
    showToast('success', `${app?.name || 'Integration'} disconnected`);
  };

  const handleRefreshConnection = async (id: string) => {
    setRefreshingId(id);
    // Simulate a connection status check
    await new Promise(r => setTimeout(r, 1000));
    setRefreshingId(null);
    const app = integrations.find(i => i.id === id);
    showToast('success', `${app?.name || 'Integration'} connection verified`);
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard.writeText(text).then(
      () => {
        setCopiedId(id);
        setTimeout(() => setCopiedId(null), 2000);
      },
      () => {
        // Fallback for insecure contexts
        const textArea = document.createElement('textarea');
        textArea.value = text;
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.select();
        try {
          document.execCommand('copy');
          setCopiedId(id);
          setTimeout(() => setCopiedId(null), 2000);
        } catch {
          showToast('error', 'Failed to copy to clipboard');
        }
        document.body.removeChild(textArea);
      },
    );
  };

  const handleCreateWebhook = () => {
    if (!newWebhookName) return;
    const randomId = Math.random().toString(36).slice(2, 14);
    const newHook: WebhookEntry = {
      id: `wh-${Date.now()}`,
      name: newWebhookName,
      url: `https://api.stryda.ai/hooks/wh_${randomId}`,
      createdAt: new Date().toISOString().slice(0, 10),
      events: 0,
    };
    setWebhooks([newHook, ...webhooks]);
    setNewWebhookName('');
    showToast('success', `Webhook "${newWebhookName}" created`);
  };

  const handleDeleteWebhook = (id: string) => {
    const wh = webhooks.find(w => w.id === id);
    setWebhooks(webhooks.filter((w) => w.id !== id));
    showToast('success', `Webhook "${wh?.name || ''}" deleted`);
  };

  const curlExample = `curl -X POST https://api.stryda.ai/v1/workflows/run \\
  -H "Authorization: Bearer ${demoApiKey}" \\
  -H "Content-Type: application/json" \\
  -d '{"workflow_id": "wf-abc123", "inputs": {"query": "Hello"}}'`;

  return (
    <div className="p-8 max-w-7xl mx-auto">
      {/* Toast */}
      {toast && (
        <div className={clsx(
          'fixed top-4 right-4 z-50 flex items-center gap-2 px-4 py-3 rounded-xl text-sm font-medium shadow-lg animate-fade-in',
          toast.type === 'success' ? 'bg-emerald-500/10 border border-emerald-500/20 text-emerald-400' : 'bg-red-500/10 border border-red-500/20 text-red-400',
        )}>
          {toast.type === 'success' ? <Check size={14} /> : <AlertCircle size={14} />}
          {toast.message}
        </div>
      )}

      {/* Header */}
      <div className="flex items-center justify-between mb-8 animate-fade-in">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 bg-gradient-to-br from-cyan-500 to-blue-600 rounded-xl flex items-center justify-center shadow-lg shadow-cyan-600/20">
            <Plug size={16} className="text-white" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white">Connections</h1>
            <p className="text-sm text-zinc-500">Manage integrations, webhooks, and API access</p>
          </div>
        </div>
        <div className="flex items-center gap-2 text-xs text-zinc-600">
          <div className="w-2 h-2 bg-emerald-500 rounded-full animate-pulse" />
          {connectedApps.length} connected
        </div>
      </div>

      {/* ── Connected Apps ── */}
      {connectedApps.length > 0 && (
        <div className="mb-8 animate-fade-in-up">
          <h2 className="text-sm font-semibold text-white uppercase tracking-wider mb-4 flex items-center gap-2">
            <Check size={14} className="text-emerald-400" /> Connected Apps
          </h2>
          <div className="grid grid-cols-2 gap-4">
            {connectedApps.map((app) => (
              <div
                key={app.id}
                className={clsx('bg-zinc-900/50 border rounded-2xl p-5 flex items-center justify-between', app.borderColor)}
              >
                <div className="flex items-center gap-4">
                  <div className={clsx('w-12 h-12 rounded-xl flex items-center justify-center border', app.bgColor, app.borderColor)}>
                    <app.icon size={22} className={app.color} />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-white">{app.name}</p>
                    <p className="text-xs text-zinc-500">{app.description}</p>
                    <div className="flex items-center gap-2 mt-1.5">
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                        <Check size={8} /> Connected
                      </span>
                      {app.connectedAt && (
                        <span className="text-[10px] text-zinc-600">since {app.connectedAt}</span>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => handleRefreshConnection(app.id)}
                    disabled={refreshingId === app.id}
                    className="p-2 text-zinc-600 hover:text-zinc-300 hover:bg-white/[0.03] rounded-lg transition-all disabled:opacity-50"
                  >
                    <RefreshCw size={14} className={refreshingId === app.id ? 'animate-spin' : ''} />
                  </button>
                  <button
                    onClick={() => handleDisconnect(app.id)}
                    className="px-3 py-1.5 text-xs font-medium text-red-400 bg-red-500/10 border border-red-500/20 rounded-lg hover:bg-red-500/20 transition-all"
                  >
                    Disconnect
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Available Integrations ── */}
      <div className="mb-8 animate-fade-in-up" style={{ animationDelay: '100ms' }}>
        <h2 className="text-sm font-semibold text-white uppercase tracking-wider mb-4 flex items-center gap-2">
          <Plus size={14} className="text-violet-400" /> Available Integrations
        </h2>
        <div className="grid grid-cols-3 gap-4">
          {availableApps.map((app, i) => (
            <div
              key={app.id}
              className="bg-zinc-900/50 border border-white/5 rounded-2xl p-5 hover:border-white/10 transition-all group animate-fade-in-up"
              style={{ animationDelay: `${(i + 2) * 50}ms` }}
            >
              <div className="flex items-start justify-between mb-3">
                <div className={clsx('w-11 h-11 rounded-xl flex items-center justify-center border', app.bgColor, app.borderColor)}>
                  <app.icon size={20} className={app.color} />
                </div>
                <ChevronRight size={14} className="text-zinc-700 group-hover:text-zinc-500 transition-colors mt-1" />
              </div>
              <h3 className="text-sm font-semibold text-white mb-1">{app.name}</h3>
              <p className="text-xs text-zinc-500 mb-4 leading-relaxed">{app.description}</p>
              <button
                onClick={() => handleConnect(app.id)}
                className="w-full flex items-center justify-center gap-2 px-4 py-2 bg-violet-500/10 text-violet-400 border border-violet-500/20 rounded-xl text-xs font-semibold hover:bg-violet-500/20 transition-all"
              >
                <Plus size={12} /> Connect
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* ── Webhooks ── */}
      <div className="mb-8 animate-fade-in-up" style={{ animationDelay: '200ms' }}>
        <h2 className="text-sm font-semibold text-white uppercase tracking-wider mb-4 flex items-center gap-2">
          <Webhook size={14} className="text-amber-400" /> Webhooks
        </h2>
        <div className="bg-zinc-900/50 border border-white/5 rounded-2xl overflow-hidden">
          {/* Create */}
          <div className="p-5 border-b border-white/5">
            <p className="text-xs text-zinc-500 mb-3">Create an inbound webhook URL to receive external events and trigger workflows.</p>
            <div className="flex gap-3">
              <input
                type="text"
                value={newWebhookName}
                onChange={(e) => setNewWebhookName(e.target.value)}
                placeholder="Webhook name (e.g. Stripe Events)"
                className="flex-1 px-4 py-2.5 bg-zinc-800/50 border border-white/10 rounded-xl text-white text-sm focus:ring-2 focus:ring-violet-500 outline-none transition-all"
              />
              <button
                onClick={handleCreateWebhook}
                disabled={!newWebhookName}
                className={clsx(
                  'flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold transition-all',
                  newWebhookName
                    ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white hover:shadow-lg hover:shadow-violet-600/25'
                    : 'bg-zinc-800 text-zinc-600 cursor-not-allowed',
                )}
              >
                <Plus size={14} /> Create Webhook
              </button>
            </div>
          </div>

          {/* List */}
          <div className="divide-y divide-white/5">
            {webhooks.length === 0 ? (
              <div className="p-10 text-center">
                <Webhook size={32} className="text-zinc-700 mx-auto mb-3" />
                <p className="text-sm text-zinc-500">No webhooks yet</p>
              </div>
            ) : (
              webhooks.map((wh) => (
                <div key={wh.id} className="p-4 hover:bg-white/[0.02] transition-colors">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <Webhook size={14} className="text-amber-400" />
                      <span className="text-sm font-medium text-white">{wh.name}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] text-zinc-600">{wh.events} events</span>
                      {wh.lastTriggered && (
                        <span className="text-[10px] text-zinc-600">Last: {wh.lastTriggered}</span>
                      )}
                      <button
                        onClick={() => handleDeleteWebhook(wh.id)}
                        className="p-1.5 text-zinc-600 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-all"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 px-3 py-2 bg-black/30 rounded-lg text-xs font-mono text-zinc-400 truncate">
                      {wh.url}
                    </code>
                    <button
                      onClick={() => handleCopy(wh.url, wh.id)}
                      className="flex items-center gap-1 px-3 py-2 bg-zinc-800/50 border border-white/10 rounded-lg text-xs text-zinc-400 hover:text-white hover:bg-zinc-700/50 transition-all"
                    >
                      {copiedId === wh.id ? <><Check size={12} className="text-emerald-400" /> Copied</> : <><Copy size={12} /> Copy</>}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* ── API Access ── */}
      <div className="animate-fade-in-up" style={{ animationDelay: '300ms' }}>
        <h2 className="text-sm font-semibold text-white uppercase tracking-wider mb-4 flex items-center gap-2">
          <Key size={14} className="text-emerald-400" /> API Access
        </h2>
        <div className="bg-zinc-900/50 border border-white/5 rounded-2xl p-6">
          <p className="text-xs text-zinc-500 mb-4">
            Use your API key to trigger workflows, fetch run results, and integrate Stryda into your own applications.
          </p>

          {/* API Key */}
          <div className="mb-6">
            <label className="block text-sm font-medium text-zinc-400 mb-2">Your API Key</label>
            <div className="flex items-center gap-2">
              <code className="flex-1 px-4 py-3 bg-black/30 border border-white/5 rounded-xl text-sm font-mono text-zinc-300 truncate">
                {demoApiKey}
              </code>
              <button
                onClick={() => {
                  handleCopy(demoApiKey, 'api-key');
                  setApiKeyCopied(true);
                  setTimeout(() => setApiKeyCopied(false), 2000);
                }}
                className="flex items-center gap-1.5 px-4 py-3 bg-zinc-800/50 border border-white/10 rounded-xl text-sm text-zinc-400 hover:text-white hover:bg-zinc-700/50 transition-all shrink-0"
              >
                {apiKeyCopied ? <><Check size={14} className="text-emerald-400" /> Copied</> : <><Copy size={14} /> Copy</>}
              </button>
            </div>
          </div>

          {/* Curl example */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="text-sm font-medium text-zinc-400">Example Request</label>
              <button
                onClick={() => {
                  handleCopy(curlExample, 'curl');
                  setCurlCopied(true);
                  setTimeout(() => setCurlCopied(false), 2000);
                }}
                className="flex items-center gap-1 text-xs text-violet-400 hover:text-violet-300 transition-colors"
              >
                {curlCopied ? <><Check size={10} /> Copied</> : <><Copy size={10} /> Copy</>}
              </button>
            </div>
            <pre className="px-5 py-4 bg-black/30 border border-white/5 rounded-xl text-xs font-mono text-zinc-400 overflow-x-auto leading-relaxed whitespace-pre-wrap">
              {curlExample}
            </pre>
          </div>

          <Link
            to="/docs/api-reference"
            className="inline-flex items-center gap-1 text-xs text-violet-400 hover:text-violet-300 transition-colors mt-4"
          >
            View full API documentation <ExternalLink size={10} />
          </Link>
        </div>
      </div>
    </div>
  );
}
