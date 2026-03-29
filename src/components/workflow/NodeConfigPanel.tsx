import { useState, useEffect } from 'react';
import { X, Shield, Bot, DollarSign, Trash2, Globe, Clock, GitBranch, ArrowRight, Zap, Copy, Check, Key, Link2, Loader2 } from 'lucide-react';
import type { NodeData } from '../../api/client';
import { useApi } from '../../api/useApi';
import type { WebhookEndpointOut } from '../../api/client';
import clsx from 'clsx';

interface Props {
  nodeId: string;
  data: NodeData;
  onUpdate: (nodeId: string, data: Partial<NodeData>) => void;
  onDelete: (nodeId: string) => void;
  onClose: () => void;
}

const MODELS = [
  { value: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', cost: '~$0.015/call' },
  { value: 'claude-3-haiku-20240307', label: 'Claude 3 Haiku', cost: '~$0.002/call' },
  { value: 'gpt-4o', label: 'GPT-4o', cost: '~$0.012/call' },
  { value: 'gpt-4o-mini', label: 'GPT-4o Mini', cost: '~$0.001/call' },
];

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

const CONDITION_OPS = [
  { value: 'equals', label: 'equals' },
  { value: 'not_equals', label: 'does not equal' },
  { value: 'contains', label: 'contains' },
  { value: 'not_contains', label: 'does not contain' },
  { value: 'greater_than', label: 'greater than' },
  { value: 'less_than', label: 'less than' },
  { value: 'is_empty', label: 'is empty' },
  { value: 'is_not_empty', label: 'is not empty' },
];

/**
 * Wrapper that uses `key` to remount the form when the selected node changes,
 * avoiding the need for setState-in-effect to sync form state.
 */
export default function NodeConfigPanel(props: Props) {
  return <NodeConfigForm key={props.nodeId} {...props} />;
}

function NodeConfigForm({ nodeId, data, onUpdate, onDelete, onClose }: Props) {
  const [label, setLabel] = useState(data.label || '');
  const [description, setDescription] = useState(data.description || '');
  const [prompt, setPrompt] = useState(data.prompt || '');
  const [systemPrompt, setSystemPrompt] = useState(data.systemPrompt || '');
  const [model, setModel] = useState(data.model || 'claude-sonnet-4-20250514');
  const [maxTokens, setMaxTokens] = useState(data.maxTokens || 2048);
  const [requiresApproval, setRequiresApproval] = useState(data.requiresApproval || false);
  const [approvalMessage, setApprovalMessage] = useState(data.approvalMessage || '');

  // Condition fields
  const [conditionField, setConditionField] = useState(data.conditionField || '');
  const [conditionOp, setConditionOp] = useState(data.conditionOp || 'equals');
  const [conditionValue, setConditionValue] = useState(data.conditionValue || '');

  // Webhook fields
  const [url, setUrl] = useState(data.url || '');
  const [method, setMethod] = useState(data.method || 'POST');

  // Delay fields
  const [seconds, setSeconds] = useState(data.seconds || 30);

  // Output fields
  const [message, setMessage] = useState(data.message || 'Workflow completed');

  const nodeType = data.type;

  // Trigger fields
  const [triggerType, setTriggerType] = useState<'manual' | 'webhook' | 'api'>((data.triggerType as 'manual' | 'webhook' | 'api') || 'manual');
  const [webhookEndpoint, setWebhookEndpoint] = useState<WebhookEndpointOut | null>(null);
  const [creatingWebhook, setCreatingWebhook] = useState(false);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Approval timeout fields
  const [timeoutMinutes, setTimeoutMinutes] = useState(data.timeoutMinutes || 0);
  const [timeoutAction, setTimeoutAction] = useState<'approve' | 'reject' | 'skip'>(data.timeoutAction || 'reject');

  const [confirmDelete, setConfirmDelete] = useState(false);
  const api = useApi();

  // Load existing webhook if trigger type is webhook
  useEffect(() => {
    if (nodeType === 'trigger' && triggerType === 'webhook') {
      api.webhooks.list().then(endpoints => {
        if (endpoints.length > 0) setWebhookEndpoint(endpoints[0]);
      }).catch(() => {});
    }
  }, [triggerType, nodeType]); // eslint-disable-line react-hooks/exhaustive-deps

  const copyToClipboard = (text: string, field: string) => {
    navigator.clipboard.writeText(text);
    setCopiedField(field);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const handleCreateWebhook = async () => {
    setCreatingWebhook(true);
    try {
      const endpoint = await api.webhooks.create(label || 'Workflow Trigger');
      setWebhookEndpoint(endpoint);
    } catch (e) {
      console.error('Failed to create webhook:', e);
    } finally {
      setCreatingWebhook(false);
    }
  };
  const isAINode = ['ai_action', 'ai_decision', 'ai_transform'].includes(nodeType);

  const save = () => {
    const updates: Partial<NodeData> = { label, description, requiresApproval, approvalMessage, timeoutMinutes, timeoutAction };

    if (nodeType === 'trigger') {
      Object.assign(updates, { triggerType });
    }
    if (isAINode) {
      Object.assign(updates, { prompt, systemPrompt, model, maxTokens });
    }
    if (nodeType === 'condition') {
      Object.assign(updates, { conditionField, conditionOp, conditionValue });
    }
    if (nodeType === 'webhook') {
      Object.assign(updates, { url, method });
    }
    if (nodeType === 'delay') {
      Object.assign(updates, { seconds });
    }
    if (nodeType === 'output') {
      Object.assign(updates, { message });
    }

    onUpdate(nodeId, updates);
  };

  const handleDelete = () => {
    if (!confirmDelete) {
      setConfirmDelete(true);
      setTimeout(() => setConfirmDelete(false), 3000);
      return;
    }
    onDelete(nodeId);
  };

  const NODE_TYPE_LABELS: Record<string, string> = {
    trigger: 'Trigger',
    ai_action: 'AI Action',
    ai_decision: 'AI Decision',
    ai_transform: 'AI Transform',
    condition: 'Condition',
    output: 'Output',
    webhook: 'Webhook',
    delay: 'Delay',
  };

  return (
    <div className="w-80 bg-[#0c0c14] border-l border-white/5 overflow-y-auto flex flex-col animate-slide-in-right">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-white/5">
        <div>
          <h3 className="font-semibold text-white text-sm">Configure Node</h3>
          <p className="text-[10px] text-zinc-600 mt-0.5">{NODE_TYPE_LABELS[nodeType] || nodeType}</p>
        </div>
        <button onClick={onClose} className="p-1 hover:bg-white/5 rounded-lg text-zinc-500 hover:text-white transition-colors">
          <X size={14} />
        </button>
      </div>

      <div className="flex-1 p-4 space-y-4">
        {/* Common: Label + Description */}
        <div>
          <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Label</label>
          <input value={label} onChange={(e) => setLabel(e.target.value)}
            className="w-full px-3 py-2 bg-zinc-800/50 border border-white/10 rounded-xl text-sm text-white focus:ring-2 focus:ring-violet-500 outline-none" />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Description</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2}
            className="w-full px-3 py-2 bg-zinc-800/50 border border-white/10 rounded-xl text-sm text-white focus:ring-2 focus:ring-violet-500 outline-none resize-none"
            placeholder="What does this step do?" />
        </div>

        {/* ── Trigger Fields ── */}
        {nodeType === 'trigger' && (
          <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-400">
              <Zap size={12} /> Trigger Type
            </div>

            {/* Trigger type selector */}
            <div className="flex gap-1">
              {([
                { value: 'manual' as const, label: 'Manual', icon: Zap },
                { value: 'webhook' as const, label: 'Webhook', icon: Globe },
                { value: 'api' as const, label: 'API', icon: Key },
              ]).map(t => (
                <button key={t.value} onClick={() => setTriggerType(t.value)}
                  className={clsx('flex items-center gap-1 px-2.5 py-1.5 text-[10px] font-medium rounded-lg border transition-colors flex-1 justify-center',
                    triggerType === t.value
                      ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                      : 'bg-zinc-800/50 text-zinc-500 border-zinc-700 hover:text-zinc-300')}>
                  <t.icon size={10} /> {t.label}
                </button>
              ))}
            </div>

            {/* Manual trigger info */}
            {triggerType === 'manual' && (
              <div className="space-y-2">
                <p className="text-[10px] text-amber-500/60">
                  Triggered via the <strong>Run</strong> button in the editor or workflow list.
                </p>
                <p className="text-[9px] text-amber-500/40">
                  The trigger node passes an empty payload (or the data you provide in the Run dialog) to the next node as context.
                </p>
              </div>
            )}

            {/* Webhook trigger */}
            {triggerType === 'webhook' && (
              <div className="space-y-2.5">
                {webhookEndpoint ? (
                  <>
                    <div>
                      <label className="block text-[10px] font-medium text-amber-400/70 mb-1">Webhook URL</label>
                      <div className="flex items-center gap-1">
                        <code className="flex-1 text-[10px] bg-zinc-800/50 border border-amber-500/20 rounded-lg px-2 py-1.5 text-amber-200 font-mono truncate">
                          {window.location.origin}/hooks/{webhookEndpoint.slug}
                        </code>
                        <button
                          onClick={() => copyToClipboard(`${window.location.origin}/hooks/${webhookEndpoint.slug}`, 'url')}
                          className="p-1.5 hover:bg-amber-500/10 rounded-lg text-amber-400 transition-colors shrink-0"
                          title="Copy URL"
                        >
                          {copiedField === 'url' ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-amber-400/70 mb-1">HMAC Secret</label>
                      <div className="flex items-center gap-1">
                        <code className="flex-1 text-[10px] bg-zinc-800/50 border border-amber-500/20 rounded-lg px-2 py-1.5 text-amber-200/50 font-mono truncate">
                          {webhookEndpoint.secret.slice(0, 12)}...
                        </code>
                        <button
                          onClick={() => copyToClipboard(webhookEndpoint.secret, 'secret')}
                          className="p-1.5 hover:bg-amber-500/10 rounded-lg text-amber-400 transition-colors shrink-0"
                          title="Copy secret"
                        >
                          {copiedField === 'secret' ? <Check size={12} /> : <Copy size={12} />}
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-amber-500/50">
                      <Link2 size={9} />
                      {webhookEndpoint.events_count} events received
                      {webhookEndpoint.last_triggered_at && <> &middot; Last: {new Date(webhookEndpoint.last_triggered_at).toLocaleDateString()}</>}
                    </div>
                    <p className="text-[9px] text-amber-500/40">
                      External services POST JSON to this URL. The payload becomes the trigger context passed to subsequent nodes. Add header <code className="bg-zinc-800/50 px-1 rounded">x-stryda-signature</code> for HMAC verification.
                    </p>
                  </>
                ) : (
                  <div className="text-center py-2">
                    <p className="text-[10px] text-amber-500/60 mb-2">Generate a unique webhook URL for this workflow</p>
                    <button
                      onClick={handleCreateWebhook}
                      disabled={creatingWebhook}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-500/20 text-amber-400 border border-amber-500/30 rounded-lg text-[11px] font-medium hover:bg-amber-500/30 transition-colors disabled:opacity-50"
                    >
                      {creatingWebhook ? <><Loader2 size={10} className="animate-spin" /> Creating...</> : <><Globe size={10} /> Generate Webhook URL</>}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* API trigger */}
            {triggerType === 'api' && (
              <div className="space-y-2.5">
                <p className="text-[10px] text-amber-500/60">
                  Trigger this workflow programmatically with a Platform API Key.
                </p>
                <div>
                  <label className="block text-[10px] font-medium text-amber-400/70 mb-1">API Endpoint</label>
                  <div className="flex items-center gap-1">
                    <code className="flex-1 text-[10px] bg-zinc-800/50 border border-amber-500/20 rounded-lg px-2 py-1.5 text-amber-200 font-mono truncate">
                      POST /api/v1/workflows/{'{ID}'}/run
                    </code>
                    <button
                      onClick={() => copyToClipboard(`POST ${window.location.origin}/api/v1/workflows/${nodeId.replace('node-', '')}/run`, 'api')}
                      className="p-1.5 hover:bg-amber-500/10 rounded-lg text-amber-400 transition-colors shrink-0"
                      title="Copy"
                    >
                      {copiedField === 'api' ? <Check size={12} /> : <Copy size={12} />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-amber-400/70 mb-1">Example cURL</label>
                  <div className="bg-zinc-800/50 border border-amber-500/20 rounded-lg p-2">
                    <code className="text-[9px] text-amber-200/70 font-mono whitespace-pre-wrap break-all">
{`curl -X POST \\
  ${window.location.origin}/api/v1/workflows/YOUR_ID/run \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"input": "data"}'`}
                    </code>
                  </div>
                </div>
                <p className="text-[9px] text-amber-500/40">
                  Create a Platform API Key in <strong>Settings</strong> to authenticate. The request body becomes the trigger context.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ── AI Node Fields ── */}
        {isAINode && (
          <>
            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">
                <Bot size={11} /> AI Model
              </label>
              <select value={model} onChange={(e) => setModel(e.target.value)}
                className="w-full px-3 py-2 bg-zinc-800/50 border border-white/10 rounded-xl text-sm text-white focus:ring-2 focus:ring-violet-500 outline-none">
                {MODELS.map((m) => <option key={m.value} value={m.value}>{m.label} ({m.cost})</option>)}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">System Prompt</label>
              <textarea value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} rows={3}
                className="w-full px-3 py-2 bg-zinc-800/50 border border-white/10 rounded-xl text-sm text-white focus:ring-2 focus:ring-violet-500 outline-none resize-none"
                placeholder="You are a helpful AI assistant..." />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Prompt</label>
              <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4}
                className="w-full px-3 py-2 bg-zinc-800/50 border border-white/10 rounded-xl text-sm text-white focus:ring-2 focus:ring-violet-500 outline-none resize-none"
                placeholder="What should this AI step do? Use {{nodeId}} to reference previous outputs." />
              <p className="text-[10px] text-zinc-600 mt-1">Context from previous nodes is automatically injected.</p>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">
                <DollarSign size={11} /> Max Tokens
              </label>
              <input type="number" value={maxTokens} onChange={(e) => setMaxTokens(Number(e.target.value))} min={100} max={4096}
                className="w-full px-3 py-2 bg-zinc-800/50 border border-white/10 rounded-xl text-sm text-white focus:ring-2 focus:ring-violet-500 outline-none" />
            </div>
          </>
        )}

        {/* ── Condition Fields ── */}
        {nodeType === 'condition' && (
          <div className="bg-orange-500/5 border border-orange-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-orange-400">
              <GitBranch size={12} /> Condition Logic
            </div>
            <div>
              <label className="block text-[10px] font-medium text-orange-400/70 mb-1">Field / Variable</label>
              <input value={conditionField} onChange={(e) => setConditionField(e.target.value)}
                className="w-full px-2 py-1.5 bg-zinc-800/50 border border-orange-500/20 rounded-lg text-xs text-white focus:ring-2 focus:ring-orange-500 outline-none font-mono"
                placeholder="e.g. ai-1.text, trigger-1.amount" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-orange-400/70 mb-1">Operator</label>
              <select value={conditionOp} onChange={(e) => setConditionOp(e.target.value)}
                className="w-full px-2 py-1.5 bg-zinc-800/50 border border-orange-500/20 rounded-lg text-xs text-white focus:ring-2 focus:ring-orange-500 outline-none">
                {CONDITION_OPS.map(op => <option key={op.value} value={op.value}>{op.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-orange-400/70 mb-1">Value</label>
              <input value={conditionValue} onChange={(e) => setConditionValue(e.target.value)}
                className="w-full px-2 py-1.5 bg-zinc-800/50 border border-orange-500/20 rounded-lg text-xs text-white focus:ring-2 focus:ring-orange-500 outline-none"
                placeholder="Expected value to compare against" />
            </div>
            <p className="text-[9px] text-orange-500/50">If true, continues to the next connected node. If false, the branch is skipped.</p>
          </div>
        )}

        {/* ── Webhook Fields ── */}
        {nodeType === 'webhook' && (
          <div className="bg-blue-500/5 border border-blue-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-blue-400">
              <Globe size={12} /> HTTP Request
            </div>
            <div>
              <label className="block text-[10px] font-medium text-blue-400/70 mb-1">URL</label>
              <input value={url} onChange={(e) => setUrl(e.target.value)}
                className="w-full px-2 py-1.5 bg-zinc-800/50 border border-blue-500/20 rounded-lg text-xs text-white focus:ring-2 focus:ring-blue-500 outline-none font-mono"
                placeholder="https://api.example.com/endpoint" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-blue-400/70 mb-1">Method</label>
              <div className="flex gap-1">
                {HTTP_METHODS.map(m => (
                  <button key={m} onClick={() => setMethod(m)}
                    className={clsx('px-2 py-1 text-[10px] font-mono rounded-lg border transition-colors',
                      method === m ? 'bg-blue-500/20 text-blue-400 border-blue-500/30' : 'bg-zinc-800/50 text-zinc-500 border-zinc-700 hover:text-zinc-300')}>
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[9px] text-blue-500/50">Request body is automatically populated with context from previous nodes.</p>
          </div>
        )}

        {/* ── Delay Fields ── */}
        {nodeType === 'delay' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400">
              <Clock size={12} /> Wait Duration
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Seconds</label>
              <input type="number" value={seconds} onChange={(e) => setSeconds(Math.max(1, Number(e.target.value)))} min={1} max={300}
                className="w-full px-2 py-1.5 bg-zinc-800/50 border border-zinc-500/20 rounded-lg text-xs text-white focus:ring-2 focus:ring-zinc-500 outline-none" />
            </div>
            <div className="flex gap-1.5">
              {[5, 15, 30, 60, 120, 300].map(s => (
                <button key={s} onClick={() => setSeconds(s)}
                  className={clsx('px-2 py-1 text-[10px] rounded-lg border transition-colors',
                    seconds === s ? 'bg-zinc-500/20 text-zinc-300 border-zinc-500/30' : 'bg-zinc-800/50 text-zinc-600 border-zinc-700 hover:text-zinc-400')}>
                  {s < 60 ? `${s}s` : `${s / 60}m`}
                </button>
              ))}
            </div>
            <p className="text-[9px] text-zinc-500/50">Maximum 300 seconds (5 minutes). Longer delays should use a webhook callback pattern.</p>
          </div>
        )}

        {/* ── Output Fields ── */}
        {nodeType === 'output' && (
          <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-400">
              <ArrowRight size={12} /> Output Configuration
            </div>
            <div>
              <label className="block text-[10px] font-medium text-emerald-400/70 mb-1">Completion Message</label>
              <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2}
                className="w-full px-2 py-1.5 bg-zinc-800/50 border border-emerald-500/20 rounded-lg text-xs text-white focus:ring-2 focus:ring-emerald-500 outline-none resize-none"
                placeholder="Workflow completed successfully" />
            </div>
            <p className="text-[9px] text-emerald-500/50">All accumulated context from previous nodes will be included in the output.</p>
          </div>
        )}

        {/* ── HITL Approval Gate ── */}
        {nodeType !== 'trigger' && (
          <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={requiresApproval} onChange={(e) => setRequiresApproval(e.target.checked)}
                className="rounded border-amber-500/30 text-amber-600 focus:ring-amber-500 bg-zinc-800" />
              <Shield size={13} className="text-amber-400" />
              <span className="text-xs font-semibold text-amber-300">Require Human Approval</span>
            </label>
            <p className="text-[10px] text-amber-500/60 mt-1.5 ml-7">
              Pauses execution and waits for approval before continuing. Creates an approval request with full context.
            </p>
            {requiresApproval && (
              <div className="mt-3 space-y-3">
                <div>
                  <label className="block text-[10px] font-medium text-amber-400/70 mb-1">Review Message</label>
                  <input value={approvalMessage} onChange={(e) => setApprovalMessage(e.target.value)}
                    className="w-full px-2 py-1.5 bg-zinc-800/50 border border-amber-500/20 rounded-lg text-xs text-amber-200 focus:ring-2 focus:ring-amber-500 outline-none"
                    placeholder="Review before proceeding..." />
                </div>

                {/* Timeout configuration */}
                <div className="bg-zinc-800/30 rounded-lg p-2.5 space-y-2">
                  <label className="block text-[10px] font-medium text-amber-400/60">
                    Auto-expire after (0 = never)
                  </label>
                  <div className="flex items-center gap-2">
                    <input type="number" value={timeoutMinutes} onChange={(e) => setTimeoutMinutes(Math.max(0, Number(e.target.value)))} min={0}
                      className="w-20 px-2 py-1 bg-zinc-800/50 border border-amber-500/20 rounded-lg text-xs text-white focus:ring-2 focus:ring-amber-500 outline-none" />
                    <span className="text-[10px] text-zinc-500">minutes</span>
                  </div>
                  {timeoutMinutes > 0 && (
                    <div>
                      <label className="block text-[10px] font-medium text-amber-400/60 mb-1">On timeout</label>
                      <div className="flex gap-1">
                        {(['reject', 'approve', 'skip'] as const).map(action => (
                          <button key={action} onClick={() => setTimeoutAction(action)}
                            className={clsx('px-2 py-1 text-[10px] rounded-lg border transition-colors capitalize',
                              timeoutAction === action
                                ? 'bg-amber-500/20 text-amber-400 border-amber-500/30'
                                : 'bg-zinc-800/50 text-zinc-500 border-zinc-700 hover:text-zinc-300')}>
                            {action === 'skip' ? 'Skip step' : `Auto-${action}`}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <p className="text-[9px] text-amber-500/40">
                  The reviewer will see all context accumulated up to this point, including AI outputs and costs.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer: Save + Delete */}
      <div className="p-4 border-t border-white/5 space-y-2">
        <button onClick={save}
          className="w-full bg-gradient-to-r from-violet-600 to-indigo-600 text-white py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all">
          Save Changes
        </button>
        <button onClick={handleDelete}
          className={clsx(
            'w-full flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-medium transition-all',
            confirmDelete
              ? 'bg-red-600 text-white'
              : 'text-zinc-600 hover:text-red-400 hover:bg-red-500/10',
          )}>
          <Trash2 size={12} />
          {confirmDelete ? 'Click again to confirm delete' : 'Delete Node'}
        </button>
      </div>
    </div>
  );
}
