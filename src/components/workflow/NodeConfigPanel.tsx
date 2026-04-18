import { useState, useEffect } from 'react';
import ScheduleBuilder from './ScheduleBuilder';
import {
  X, Shield, Bot, DollarSign, Trash2, Globe, Clock, GitBranch, ArrowRight, Zap,
  Copy, Check, Key, Link2, Loader2,
  CalendarClock, Mail, FileText, Split, Repeat, Filter, Merge, ShieldAlert,
  Send, Hash, Database, Table2, Reply,
  Variable, Code2, Braces, Type, Calculator,
  Smartphone, Bell, MessageCircle,
  Upload, FileDown, FileSpreadsheet,
  ScrollText, Archive,
} from 'lucide-react';
import type { NodeData, CatalogApp } from '../../api/types';
import { useApi } from '../../api/useApi';
import type { WebhookEndpointOut } from '../../api/types';
import IntegrationActionConfig from './IntegrationActionConfig';
import clsx from 'clsx';

interface Props {
  nodeId: string;
  data: NodeData;
  onUpdate: (nodeId: string, data: Partial<NodeData>) => void;
  onDelete: (nodeId: string) => void;
  onClose: () => void;
}

const MODELS = [
  // Anthropic Claude
  { value: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', cost: '~$0.015/call' },
  { value: 'claude-sonnet-4.5-20260301', label: 'Claude Sonnet 4.5', cost: '~$0.015/call' },
  { value: 'claude-haiku-4.5-20260301', label: 'Claude Haiku 4.5 (fast)', cost: '~$0.005/call' },
  { value: 'claude-opus-4-20250514', label: 'Claude Opus 4 (most capable)', cost: '~$0.075/call' },
  { value: 'claude-3-5-sonnet-20241022', label: 'Claude 3.5 Sonnet', cost: '~$0.015/call' },
  { value: 'claude-3-5-haiku-20241022', label: 'Claude 3.5 Haiku', cost: '~$0.004/call' },
  { value: 'claude-3-haiku-20240307', label: 'Claude 3 Haiku (cheapest)', cost: '~$0.002/call' },
  // OpenAI GPT
  { value: 'gpt-4.1', label: 'GPT-4.1', cost: '~$0.008/call' },
  { value: 'gpt-4.1-mini', label: 'GPT-4.1 Mini', cost: '~$0.002/call' },
  { value: 'gpt-4.1-nano', label: 'GPT-4.1 Nano (cheapest)', cost: '~$0.001/call' },
  { value: 'gpt-4o', label: 'GPT-4o', cost: '~$0.012/call' },
  { value: 'gpt-4o-mini', label: 'GPT-4o Mini', cost: '~$0.001/call' },
  { value: 'o3', label: 'o3 (reasoning)', cost: '~$0.008/call' },
  { value: 'o3-mini', label: 'o3 Mini', cost: '~$0.004/call' },
  { value: 'o4-mini', label: 'o4 Mini', cost: '~$0.004/call' },
  // Google Gemini
  { value: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', cost: '~$0.010/call' },
  { value: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', cost: '~$0.002/call' },
  { value: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash Lite', cost: '~$0.001/call' },
  { value: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash', cost: '~$0.001/call' },
  { value: 'gemini-1.5-pro', label: 'Gemini 1.5 Pro', cost: '~$0.005/call' },
  { value: 'gemini-1.5-flash', label: 'Gemini 1.5 Flash (cheapest)', cost: '~$0.001/call' },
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
  const [temperature, setTemperature] = useState<number | undefined>(data.temperature as number | undefined);
  const [topP, setTopP] = useState<number | undefined>(data.topP as number | undefined);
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
  const [configError, setConfigError] = useState<string | null>(null);
  const api = useApi();

  // ── Integration catalog lookup ──
  // If node type matches a catalog app, show dynamic integration config
  const [catalogApp, setCatalogApp] = useState<CatalogApp | null>(null);
  const [integrationAction, setIntegrationAction] = useState(String(data.integrationAction || ''));
  const [actionData, setActionData] = useState<Record<string, string>>(
    (data.actionData as Record<string, string>) || {}
  );
  const knownNodeTypes = new Set([
    'trigger', 'schedule', 'email_trigger', 'form_trigger',
    'ai_action', 'ai_decision', 'ai_transform', 'ai_summarize', 'ai_classify', 'ai_extract', 'ai_generate_image', 'ai_sentiment',
    'condition', 'switch', 'loop', 'filter', 'merge', 'error_handler',
    'webhook', 'email_send', 'slack', 'database', 'google_sheets', 'api_response',
    'delay', 'output', 'set_variable', 'code', 'json_parse', 'text_template', 'math',
    'sms', 'push_notification', 'discord', 'file_upload', 'pdf_generate', 'csv_parse',
    'logger', 'cache', 'sub_workflow', 'lookup_table', 'formatter',
  ]);
  const isKnownNodeType = knownNodeTypes.has(nodeType);

  useEffect(() => {
    if (!isKnownNodeType) {
      // Node type might be an integration app — look it up in catalog
      api.integrations.catalog({ search: nodeType }).then((raw: unknown) => {
        const r = raw as { items?: CatalogApp[]; apps?: CatalogApp[] } | CatalogApp[];
        const apps = (Array.isArray(r) ? r : r?.items ?? r?.apps ?? []);
        const match = apps.find((a) => a.id === nodeType);
        if (match) setCatalogApp(match);
      }).catch((e) => { if (import.meta.env.DEV) console.warn('[NodeConfig] catalog lookup failed:', e); setConfigError('Failed to load integration catalog'); });
    }
  }, [nodeType, isKnownNodeType]); // eslint-disable-line react-hooks/exhaustive-deps

  // Load existing webhook if trigger type is webhook
  useEffect(() => {
    if (nodeType === 'trigger' && triggerType === 'webhook') {
      api.webhooks.list().then((raw: unknown) => {
        const r = raw as { items?: WebhookEndpointOut[]; endpoints?: WebhookEndpointOut[] } | WebhookEndpointOut[];
        const endpoints = (Array.isArray(r) ? r : r?.items ?? r?.endpoints ?? []);
        if (endpoints.length > 0) setWebhookEndpoint(endpoints[0]);
      }).catch((e) => { if (import.meta.env.DEV) console.warn('[NodeConfig] webhook list failed:', e); setConfigError('Failed to load webhook endpoints'); });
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
      if (import.meta.env.DEV) console.error('Failed to create webhook:', e);
      setConfigError('Failed to create webhook endpoint');
    } finally {
      setCreatingWebhook(false);
    }
  };
  const isAINode = ['ai_action', 'ai_decision', 'ai_transform', 'ai_summarize', 'ai_classify', 'ai_extract', 'ai_generate_image', 'ai_sentiment'].includes(nodeType);
  const isTrigger = ['trigger', 'schedule', 'email_trigger', 'form_trigger'].includes(nodeType);

  // Extra state for new node types (uses data[key] fallback via index signature)
  const [cronExpression, setCronExpression] = useState(String(data.cronExpression || '0 9 * * *'));
  const [emailTo, setEmailTo] = useState(String(data.emailTo || ''));
  const [emailSubject, setEmailSubject] = useState(String(data.emailSubject || ''));
  const [emailBody, setEmailBody] = useState(String(data.emailBody || ''));
  const [slackChannel, setSlackChannel] = useState(String(data.slackChannel || ''));
  const [slackMessage, setSlackMessage] = useState(String(data.slackMessage || ''));
  const [dbOperation, setDbOperation] = useState(String(data.dbOperation || 'select'));
  const [dbTable, setDbTable] = useState(String(data.dbTable || ''));
  const [dbQuery, setDbQuery] = useState(String(data.dbQuery || ''));
  const [sheetId, setSheetId] = useState(String(data.sheetId || ''));
  const [sheetAction, setSheetAction] = useState(String(data.sheetAction || 'read_rows'));
  const [sheetRange, setSheetRange] = useState(String(data.sheetRange || ''));
  const [sheetValues, setSheetValues] = useState(String(data.sheetValues || ''));
  const [variableName, setVariableName] = useState(String(data.variableName || ''));
  const [variableValue, setVariableValue] = useState(String(data.variableValue || ''));
  const [codeBody, setCodeBody] = useState(String(data.codeBody || '// Your code here\nreturn input;'));
  const [codeLanguage, setCodeLanguage] = useState(String(data.codeLanguage || 'javascript'));
  const [jsonExpression, setJsonExpression] = useState(String(data.jsonExpression || ''));
  const [templateBody, setTemplateBody] = useState(String(data.templateBody || ''));
  const [mathExpression, setMathExpression] = useState(String(data.mathExpression || ''));
  const [switchField, setSwitchField] = useState(String(data.switchField || ''));
  const [switchCases, setSwitchCases] = useState(String(data.switchCases || ''));
  const [loopSource, setLoopSource] = useState(String(data.loopSource || ''));
  const [filterField, setFilterField] = useState(String(data.filterField || ''));
  const [filterOp, setFilterOp] = useState(String(data.filterOp || 'equals'));
  const [filterValue, setFilterValue] = useState(String(data.filterValue || ''));
  const [errorAction, setErrorAction] = useState(String(data.errorAction || 'retry'));
  const [retryCount, setRetryCount] = useState(Number(data.retryCount || 3));
  const [smsTo, setSmsTo] = useState(String(data.smsTo || ''));
  const [smsBody, setSmsBody] = useState(String(data.smsBody || ''));
  const [discordWebhookUrl, setDiscordWebhookUrl] = useState(String(data.discordWebhookUrl || ''));
  const [discordMessage, setDiscordMessage] = useState(String(data.discordMessage || ''));
  const [pushTitle, setPushTitle] = useState(String(data.pushTitle || ''));
  const [pushBody, setPushBody] = useState(String(data.pushBody || ''));
  const [logLevel, setLogLevel] = useState(String(data.logLevel || 'info'));
  const [logMessage, setLogMessage] = useState(String(data.logMessage || ''));
  const [cacheAction, setCacheAction] = useState(String(data.cacheAction || 'get'));
  const [cacheKey, setCacheKey] = useState(String(data.cacheKey || ''));
  const [statusCode, setStatusCode] = useState(Number(data.statusCode || 200));
  const [responseBody, setResponseBody] = useState(String(data.responseBody || ''));
  const [pdfTemplate, setPdfTemplate] = useState(String(data.pdfTemplate || ''));
  const [csvDelimiter, setCsvDelimiter] = useState(String(data.csvDelimiter || ','));
  const [uploadPath, setUploadPath] = useState(String(data.uploadPath || ''));

  const save = () => {
    const updates: Partial<NodeData> = { label, description, requiresApproval, approvalMessage, timeoutMinutes, timeoutAction };

    if (nodeType === 'trigger') Object.assign(updates, { triggerType });
    if (nodeType === 'schedule') Object.assign(updates, { cronExpression });
    if (isAINode) Object.assign(updates, { prompt, systemPrompt, model, maxTokens, temperature, topP });
    if (nodeType === 'condition') Object.assign(updates, { conditionField, conditionOp, conditionValue });
    if (nodeType === 'switch') Object.assign(updates, { switchField, switchCases });
    if (nodeType === 'loop') Object.assign(updates, { loopSource });
    if (nodeType === 'filter') Object.assign(updates, { filterField, filterOp, filterValue });
    if (nodeType === 'error_handler') Object.assign(updates, { errorAction, retryCount });
    if (nodeType === 'webhook') Object.assign(updates, { url, method });
    if (nodeType === 'email_send') Object.assign(updates, { emailTo, emailSubject, emailBody });
    if (nodeType === 'slack') Object.assign(updates, { slackChannel, slackMessage });
    if (nodeType === 'database') Object.assign(updates, { dbOperation, dbTable, dbQuery });
    if (nodeType === 'google_sheets') Object.assign(updates, { sheetId, sheetAction, sheetRange, sheetValues });
    if (nodeType === 'api_response') Object.assign(updates, { statusCode, responseBody });
    if (nodeType === 'delay') Object.assign(updates, { seconds });
    if (nodeType === 'output') Object.assign(updates, { message });
    if (nodeType === 'set_variable') Object.assign(updates, { variableName, variableValue });
    if (nodeType === 'code') Object.assign(updates, { codeBody, codeLanguage });
    if (nodeType === 'json_parse') Object.assign(updates, { jsonExpression });
    if (nodeType === 'text_template') Object.assign(updates, { templateBody });
    if (nodeType === 'math') Object.assign(updates, { mathExpression });
    if (nodeType === 'sms') Object.assign(updates, { smsTo, smsBody });
    if (nodeType === 'push_notification') Object.assign(updates, { pushTitle, pushBody });
    if (nodeType === 'discord') Object.assign(updates, { discordWebhookUrl, discordMessage });
    if (nodeType === 'file_upload') Object.assign(updates, { uploadPath });
    if (nodeType === 'pdf_generate') Object.assign(updates, { pdfTemplate });
    if (nodeType === 'csv_parse') Object.assign(updates, { csvDelimiter });
    if (nodeType === 'logger') Object.assign(updates, { logLevel, logMessage });
    if (nodeType === 'cache') Object.assign(updates, { cacheAction, cacheKey });

    // Dynamic integration action config
    if (catalogApp) {
      Object.assign(updates, {
        integrationAction,
        actionData,
        action: integrationAction,
        action_data: actionData,
      });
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
    trigger: 'Trigger', schedule: 'Schedule', email_trigger: 'Email Trigger', form_trigger: 'Form Trigger',
    ai_action: 'AI Action', ai_decision: 'AI Decision', ai_transform: 'AI Transform',
    ai_summarize: 'Summarize', ai_classify: 'Classify', ai_extract: 'Extract',
    ai_generate_image: 'Image Gen', ai_sentiment: 'Sentiment',
    condition: 'Condition', switch: 'Switch', loop: 'Loop', filter: 'Filter',
    merge: 'Merge', delay: 'Delay', error_handler: 'Error Handler',
    webhook: 'HTTP Request', email_send: 'Send Email', slack: 'Slack',
    database: 'Database', google_sheets: 'Google Sheets', api_response: 'API Response', output: 'Output',
    set_variable: 'Variable', code: 'Code', json_parse: 'JSON', text_template: 'Template', math: 'Math',
    sms: 'SMS', push_notification: 'Push Notify', discord: 'Discord',
    file_upload: 'Upload', pdf_generate: 'PDF', csv_parse: 'CSV Parse',
    logger: 'Logger', cache: 'Cache',
    ...(catalogApp ? { [nodeType]: catalogApp.name } : {}),
  };

  return (
    <div className="w-80 bg-card border-l border-border/50 overflow-y-auto flex flex-col animate-slide-in-right">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-border/50">
        <div>
          <h3 className="font-semibold text-foreground text-sm">Configure Node</h3>
          <p className="text-[10px] text-zinc-600 mt-0.5">{NODE_TYPE_LABELS[nodeType] || nodeType}</p>
        </div>
        <button onClick={onClose} className="p-1 hover:bg-accent/50 rounded-lg text-zinc-500 hover:text-foreground transition-colors" aria-label="Close config panel">
          <X size={14} aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 p-4 space-y-4">
        {configError && (
          <div role="alert" className="flex items-center justify-between px-3 py-2 rounded-lg bg-destructive/10 border border-destructive/20 text-xs text-destructive">
            <span>{configError}</span>
            <button onClick={() => setConfigError(null)} aria-label="Dismiss error" className="p-0.5 hover:bg-destructive/20 rounded"><X size={10} aria-hidden="true" /></button>
          </div>
        )}
        {/* Common: Label + Description */}
        <div>
          <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Label</label>
          <input value={label} onChange={(e) => setLabel(e.target.value)}
            className="w-full px-3 py-2 bg-muted/50 border border-border rounded-xl text-sm text-foreground focus:ring-2 focus:ring-zinc-500 outline-none" />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Description</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2}
            className="w-full px-3 py-2 bg-muted/50 border border-border rounded-xl text-sm text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none"
            placeholder="What does this step do?" />
        </div>

        {/* ── Trigger Fields ── */}
        {nodeType === 'trigger' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400">
              <Zap size={12} aria-hidden="true" /> Trigger Type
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
                      ? 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30'
                      : 'bg-muted/50 text-zinc-500 border-border hover:text-foreground')}>
                  <t.icon size={10} aria-hidden="true" /> {t.label}
                </button>
              ))}
            </div>

            {/* Manual trigger info */}
            {triggerType === 'manual' && (
              <div className="space-y-2">
                <p className="text-[10px] text-zinc-500/60">
                  Triggered via the <strong>Run</strong> button in the editor or workflow list.
                </p>
                <p className="text-[9px] text-zinc-500/40">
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
                      <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Webhook URL</label>
                      <div className="flex items-center gap-1">
                        <code className="flex-1 text-[10px] bg-muted/50 border border-zinc-500/20 rounded-lg px-2 py-1.5 text-foreground font-mono truncate">
                          {window.location.origin}/hooks/{webhookEndpoint.slug}
                        </code>
                        <button
                          onClick={() => copyToClipboard(`${window.location.origin}/hooks/${webhookEndpoint.slug}`, 'url')}
                          className="p-1.5 hover:bg-zinc-500/10 rounded-lg text-zinc-400 transition-colors shrink-0"
                          title="Copy URL"
                        >
                          {copiedField === 'url' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                        </button>
                      </div>
                    </div>
                    <div>
                      <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">HMAC Secret</label>
                      <div className="flex items-center gap-1">
                        <code className="flex-1 text-[10px] bg-muted/50 border border-zinc-500/20 rounded-lg px-2 py-1.5 text-foreground/50 font-mono truncate">
                          {webhookEndpoint.secret.slice(0, 12)}...
                        </code>
                        <button
                          onClick={() => copyToClipboard(webhookEndpoint.secret, 'secret')}
                          className="p-1.5 hover:bg-zinc-500/10 rounded-lg text-zinc-400 transition-colors shrink-0"
                          title="Copy secret"
                        >
                          {copiedField === 'secret' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                        </button>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[10px] text-zinc-500/50">
                      <Link2 size={9} aria-hidden="true" />
                      {webhookEndpoint.events_count} events received
                      {webhookEndpoint.last_triggered_at && <> &middot; Last: {new Date(webhookEndpoint.last_triggered_at).toLocaleDateString()}</>}
                    </div>
                    <p className="text-[9px] text-zinc-500/40">
                      External services POST JSON to this URL. The payload becomes the trigger context passed to subsequent nodes. Add header <code className="bg-muted/50 px-1 rounded">x-stryda-signature</code> for HMAC verification.
                    </p>
                  </>
                ) : (
                  <div className="text-center py-2">
                    <p className="text-[10px] text-zinc-500/60 mb-2">Generate a unique webhook URL for this workflow</p>
                    <button
                      onClick={handleCreateWebhook}
                      disabled={creatingWebhook}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-zinc-500/20 text-zinc-400 border border-zinc-500/30 rounded-lg text-[11px] font-medium hover:bg-zinc-500/30 transition-colors disabled:opacity-50"
                    >
                      {creatingWebhook ? <><Loader2 size={10} className="animate-spin" aria-hidden="true" /> Creating...</> : <><Globe size={10} aria-hidden="true" /> Generate Webhook URL</>}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* API trigger */}
            {triggerType === 'api' && (
              <div className="space-y-2.5">
                <p className="text-[10px] text-zinc-500/60">
                  Trigger this workflow programmatically with a Platform API Key.
                </p>
                <div>
                  <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">API Endpoint</label>
                  <div className="flex items-center gap-1">
                    <code className="flex-1 text-[10px] bg-muted/50 border border-zinc-500/20 rounded-lg px-2 py-1.5 text-foreground font-mono truncate">
                      POST /api/v1/workflows/{'{ID}'}/run
                    </code>
                    <button
                      onClick={() => copyToClipboard(`POST ${window.location.origin}/api/v1/workflows/${nodeId.replace('node-', '')}/run`, 'api')}
                      className="p-1.5 hover:bg-zinc-500/10 rounded-lg text-zinc-400 transition-colors shrink-0"
                      title="Copy"
                    >
                      {copiedField === 'api' ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Example cURL</label>
                  <div className="bg-muted/50 border border-zinc-500/20 rounded-lg p-2">
                    <code className="text-[9px] text-foreground/70 font-mono whitespace-pre-wrap break-all">
{`curl -X POST \\
  ${window.location.origin}/api/v1/workflows/YOUR_ID/run \\
  -H "Authorization: Bearer YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"input": "data"}'`}
                    </code>
                  </div>
                </div>
                <p className="text-[9px] text-zinc-500/40">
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
                <Bot size={11} aria-hidden="true" /> AI Model
              </label>
              <select value={model} onChange={(e) => setModel(e.target.value)}
                className="w-full px-3 py-2 bg-muted/50 border border-border rounded-xl text-sm text-foreground focus:ring-2 focus:ring-zinc-500 outline-none">
                {MODELS.map((m) => <option key={m.value} value={m.value}>{m.label} ({m.cost})</option>)}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">System Prompt</label>
              <textarea value={systemPrompt} onChange={(e) => setSystemPrompt(e.target.value)} rows={3}
                className="w-full px-3 py-2 bg-muted/50 border border-border rounded-xl text-sm text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none"
                placeholder="You are a helpful AI assistant..." />
              <p className="text-[9px] text-zinc-600 mt-1">Sets the AI's role and behavior. Example: "You are a customer support agent. Be concise and helpful."</p>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Prompt</label>
              <textarea value={prompt} onChange={(e) => setPrompt(e.target.value)} rows={4}
                className="w-full px-3 py-2 bg-muted/50 border border-border rounded-xl text-sm text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none"
                placeholder="What should this AI step do? Use {{nodeId}} to reference previous outputs." />
              <p className="text-[9px] text-zinc-600 mt-1">The instruction for this step. Use <code className="text-[9px] bg-zinc-500/10 px-1 rounded">{'{{nodeId.output}}'}</code> to reference data from previous nodes.</p>
            </div>

            <div>
              <label className="flex items-center gap-1.5 text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">
                <DollarSign size={11} aria-hidden="true" /> Max Tokens
              </label>
              <input type="number" value={maxTokens} onChange={(e) => setMaxTokens(Number(e.target.value))} min={100} max={4096}
                className="w-full px-3 py-2 bg-muted/50 border border-border rounded-xl text-sm text-foreground focus:ring-2 focus:ring-zinc-500 outline-none" />
              <p className="text-[9px] text-zinc-600 mt-0.5">Maximum length of the AI's response. 1 token ≈ 4 characters. 2048 is good for most tasks.</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5 block">Temperature</label>
                <input type="number" value={temperature ?? ''} onChange={(e) => setTemperature(e.target.value ? Number(e.target.value) : undefined)}
                  min={0} max={1} step={0.1} placeholder="Default"
                  className="w-full px-3 py-2 bg-muted/50 border border-border rounded-xl text-sm text-foreground focus:ring-2 focus:ring-zinc-500 outline-none" />
                <p className="text-[9px] text-zinc-600 mt-0.5">0 = factual & consistent. 1 = creative & varied. Default is best for most tasks.</p>
              </div>
              <div>
                <label className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5 block">Top P</label>
                <input type="number" value={topP ?? ''} onChange={(e) => setTopP(e.target.value ? Number(e.target.value) : undefined)}
                  min={0} max={1} step={0.1} placeholder="Default"
                  className="w-full px-3 py-2 bg-muted/50 border border-border rounded-xl text-sm text-foreground focus:ring-2 focus:ring-zinc-500 outline-none" />
                <p className="text-[9px] text-zinc-600 mt-0.5">Controls response diversity. Leave as default unless you know what you're doing.</p>
              </div>
            </div>
          </>
        )}

        {/* ── Condition Fields ── */}
        {nodeType === 'condition' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400">
              <GitBranch size={12} aria-hidden="true" /> Condition Logic
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Field / Variable</label>
              <input value={conditionField} onChange={(e) => setConditionField(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono"
                placeholder="e.g. ai-1.text, trigger-1.amount" />
              <p className="text-[9px] text-zinc-500/50 mt-0.5">Reference a value from a previous node. Format: nodeId.field</p>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Operator</label>
              <select value={conditionOp} onChange={(e) => setConditionOp(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none">
                {CONDITION_OPS.map(op => <option key={op.value} value={op.value}>{op.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Value</label>
              <input value={conditionValue} onChange={(e) => setConditionValue(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none"
                placeholder="Expected value to compare against" />
            </div>
            <p className="text-[9px] text-zinc-500/50">If true, continues to the next connected node. If false, the branch is skipped.</p>
          </div>
        )}

        {/* ── Webhook Fields ── */}
        {nodeType === 'webhook' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400">
              <Globe size={12} aria-hidden="true" /> HTTP Request
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">URL</label>
              <input value={url} onChange={(e) => setUrl(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono"
                placeholder="https://api.example.com/endpoint" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Method</label>
              <div className="flex gap-1">
                {HTTP_METHODS.map(m => (
                  <button key={m} onClick={() => setMethod(m)}
                    className={clsx('px-2 py-1 text-[10px] font-mono rounded-lg border transition-colors',
                      method === m ? 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30' : 'bg-muted/50 text-zinc-500 border-border hover:text-foreground')}>
                    {m}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[9px] text-zinc-500/50">Request body is automatically populated with context from previous nodes.</p>
          </div>
        )}

        {/* ── Delay Fields ── */}
        {nodeType === 'delay' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400">
              <Clock size={12} aria-hidden="true" /> Wait Duration
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Seconds</label>
              <input type="number" value={seconds} onChange={(e) => setSeconds(Math.max(1, Number(e.target.value)))} min={1} max={300}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none" />
            </div>
            <div className="flex gap-1.5">
              {[5, 15, 30, 60, 120, 300].map(s => (
                <button key={s} onClick={() => setSeconds(s)}
                  className={clsx('px-2 py-1 text-[10px] rounded-lg border transition-colors',
                    seconds === s ? 'bg-zinc-500/20 text-foreground border-zinc-500/30' : 'bg-muted/50 text-zinc-600 border-border hover:text-zinc-400')}>
                  {s < 60 ? `${s}s` : `${s / 60}m`}
                </button>
              ))}
            </div>
            <p className="text-[9px] text-zinc-500/50">Maximum 300 seconds (5 minutes). Longer delays should use a webhook callback pattern.</p>
          </div>
        )}

        {/* ── Output Fields ── */}
        {nodeType === 'output' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400">
              <ArrowRight size={12} aria-hidden="true" /> Output Configuration
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Completion Message</label>
              <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none"
                placeholder="Workflow completed successfully" />
            </div>
            <p className="text-[9px] text-zinc-500/50">All accumulated context from previous nodes will be included in the output.</p>
          </div>
        )}

        {/* ── Schedule Fields ── */}
        {nodeType === 'schedule' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><CalendarClock size={12} aria-hidden="true" /> Schedule</div>
            <ScheduleBuilder value={cronExpression} onChange={setCronExpression} />
          </div>
        )}

        {/* ── Switch Fields ── */}
        {nodeType === 'switch' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Split size={12} aria-hidden="true" /> Switch Logic</div>
            <p className="text-[9px] text-zinc-500/50">Route data to different branches based on a field value. Each case creates a separate output path.</p>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Field to switch on</label>
              <input value={switchField} onChange={(e) => setSwitchField(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono"
                placeholder="e.g. status, category" />
              <p className="text-[9px] text-zinc-500/50 mt-0.5">Use <code className="text-[9px] bg-zinc-500/10 px-1 rounded">{'{{nodeId.output.field}}'}</code> to reference a field from a previous node.</p>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Cases (comma-separated)</label>
              <input value={switchCases} onChange={(e) => setSwitchCases(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none"
                placeholder="approved, rejected, pending" />
              <p className="text-[9px] text-zinc-500/50 mt-0.5">One output port is created per case. Unmatched values go to the default output.</p>
            </div>
          </div>
        )}

        {/* ── Loop Fields ── */}
        {nodeType === 'loop' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Repeat size={12} aria-hidden="true" /> Loop</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Source array / field</label>
              <input value={loopSource} onChange={(e) => setLoopSource(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono"
                placeholder="e.g. items, records" />
            </div>
            <p className="text-[9px] text-zinc-500/50">Each item in the array will be processed by the connected nodes.</p>
          </div>
        )}

        {/* ── Filter Fields ── */}
        {nodeType === 'filter' && (
          <div className="bg-lime-500/5 border border-lime-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-lime-400"><Filter size={12} aria-hidden="true" /> Filter</div>
            <div>
              <label className="block text-[10px] font-medium text-lime-400/70 mb-1">Field</label>
              <input value={filterField} onChange={(e) => setFilterField(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-lime-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-lime-500 outline-none font-mono"
                placeholder="e.g. status, amount" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-lime-400/70 mb-1">Operator</label>
              <select value={filterOp} onChange={(e) => setFilterOp(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-lime-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-lime-500 outline-none">
                {CONDITION_OPS.map(op => <option key={op.value} value={op.value}>{op.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-lime-400/70 mb-1">Value</label>
              <input value={filterValue} onChange={(e) => setFilterValue(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-lime-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-lime-500 outline-none" placeholder="Value to match" />
            </div>
          </div>
        )}

        {/* ── Error Handler Fields ── */}
        {nodeType === 'error_handler' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><ShieldAlert size={12} aria-hidden="true" /> Error Handler</div>
            <p className="text-[9px] text-zinc-500/50">Controls what happens when a connected node fails. Attach this to any node that might error.</p>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">On error</label>
              <div className="flex gap-1">
                {['retry', 'skip', 'stop', 'fallback'].map(a => (
                  <button key={a} onClick={() => setErrorAction(a)}
                    className={clsx('px-2 py-1 text-[10px] rounded-lg border transition-colors capitalize flex-1',
                      errorAction === a ? 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30' : 'bg-muted/50 text-zinc-500 border-border hover:text-foreground')}>{a}</button>
                ))}
              </div>
              <p className="text-[9px] text-zinc-500/50 mt-1">
                {errorAction === 'retry' && 'Automatically retry the failed step up to N times with exponential backoff.'}
                {errorAction === 'skip' && 'Skip the failed step and continue to the next node in the pipeline.'}
                {errorAction === 'stop' && 'Halt the entire workflow and mark the run as failed.'}
                {errorAction === 'fallback' && 'Run a fallback path instead of the failed step.'}
              </p>
            </div>
            {errorAction === 'retry' && (
              <div>
                <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Retry count</label>
                <input type="number" value={retryCount} onChange={(e) => setRetryCount(Number(e.target.value))} min={1} max={10}
                  className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none" />
              </div>
            )}
          </div>
        )}

        {/* ── Email Send Fields ── */}
        {nodeType === 'email_send' && (
          <div className="bg-sky-500/5 border border-sky-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-400"><Send size={12} aria-hidden="true" /> Email</div>
            <div>
              <label className="block text-[10px] font-medium text-sky-400/70 mb-1">To</label>
              <input value={emailTo} onChange={(e) => setEmailTo(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-sky-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-sky-500 outline-none" placeholder="recipient@example.com" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-sky-400/70 mb-1">Subject</label>
              <input value={emailSubject} onChange={(e) => setEmailSubject(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-sky-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-sky-500 outline-none" placeholder="Email subject" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-sky-400/70 mb-1">Body</label>
              <textarea value={emailBody} onChange={(e) => setEmailBody(e.target.value)} rows={3}
                className="w-full px-2 py-1.5 bg-muted/50 border border-sky-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-sky-500 outline-none resize-none" placeholder="Email body..." />
            </div>
          </div>
        )}

        {/* ── Slack Fields ── */}
        {nodeType === 'slack' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Hash size={12} aria-hidden="true" /> Slack</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Channel</label>
              <input value={slackChannel} onChange={(e) => setSlackChannel(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono" placeholder="#general" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Message</label>
              <textarea value={slackMessage} onChange={(e) => setSlackMessage(e.target.value)} rows={3}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none" placeholder="Message text..." />
            </div>
          </div>
        )}

        {/* ── Database Fields ── */}
        {nodeType === 'database' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Database size={12} aria-hidden="true" /> Database</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Operation</label>
              <div className="flex gap-1">
                {['select', 'insert', 'update', 'delete'].map(op => (
                  <button key={op} onClick={() => setDbOperation(op)}
                    className={clsx('px-2 py-1 text-[10px] rounded-lg border transition-colors uppercase flex-1 font-mono',
                      dbOperation === op ? 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30' : 'bg-muted/50 text-zinc-500 border-border hover:text-foreground')}>{op}</button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Table</label>
              <input value={dbTable} onChange={(e) => setDbTable(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono" placeholder="users" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Query / Filter</label>
              <textarea value={dbQuery} onChange={(e) => setDbQuery(e.target.value)} rows={2}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none font-mono" placeholder="WHERE status = 'active'" />
            </div>
          </div>
        )}

        {/* ── Google Sheets Fields ── */}
        {nodeType === 'google_sheets' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Table2 size={12} aria-hidden="true" /> Google Sheets</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Action</label>
              <select value={sheetAction} onChange={(e) => setSheetAction(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none">
                <option value="read_rows">Read Rows</option><option value="append_row">Append Row</option>
                <option value="update_row">Update Row</option><option value="clear">Clear Range</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Sheet ID</label>
              <input value={sheetId} onChange={(e) => setSheetId(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono" placeholder="1BxiMVs0XRA..." />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Range</label>
              <input value={sheetRange} onChange={(e) => setSheetRange(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono" placeholder="Sheet1!A1:D10" />
            </div>
            {(sheetAction === 'append_row' || sheetAction === 'update_row') && (
              <div>
                <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Values</label>
                <textarea value={sheetValues} onChange={(e) => setSheetValues(e.target.value)}
                  rows={3}
                  className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono"
                  placeholder={'foo, bar, baz  — or  [["a","b"],["c","d"]]  — or  {{input.data}}'} />
                <p className="text-[10px] text-zinc-500 mt-1">Comma-separated for one row, JSON for multiple rows, or leave blank to use piped input.</p>
              </div>
            )}
          </div>
        )}

        {/* ── API Response Fields ── */}
        {nodeType === 'api_response' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Reply size={12} aria-hidden="true" /> API Response</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Status Code</label>
              <input type="number" value={statusCode} onChange={(e) => setStatusCode(Number(e.target.value))} min={100} max={599}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Response Body Template</label>
              <textarea value={responseBody} onChange={(e) => setResponseBody(e.target.value)} rows={3}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none font-mono" placeholder='{"status": "ok", "data": {{result}}}' />
            </div>
          </div>
        )}

        {/* ── Set Variable Fields ── */}
        {nodeType === 'set_variable' && (
          <div className="bg-sky-500/5 border border-sky-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-sky-400"><Variable size={12} aria-hidden="true" /> Variable</div>
            <div>
              <label className="block text-[10px] font-medium text-sky-400/70 mb-1">Name</label>
              <input value={variableName} onChange={(e) => setVariableName(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-sky-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-sky-500 outline-none font-mono" placeholder="myVariable" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-sky-400/70 mb-1">Value</label>
              <input value={variableValue} onChange={(e) => setVariableValue(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-sky-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-sky-500 outline-none" placeholder="Value or expression" />
            </div>
          </div>
        )}

        {/* ── Code Fields ── */}
        {nodeType === 'code' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Code2 size={12} aria-hidden="true" /> Code</div>
              <select value={codeLanguage} onChange={(e) => setCodeLanguage(e.target.value)}
                className="text-[10px] bg-muted/50 border border-border rounded-lg px-2 py-1 text-foreground outline-none">
                <option value="javascript">JavaScript</option>
                <option value="python">Python</option>
              </select>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Code</label>
              <textarea value={codeBody} onChange={(e) => setCodeBody(e.target.value)} rows={8}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none font-mono"
                placeholder="// input contains previous node data&#10;return input;" spellCheck={false} />
            </div>
            <p className="text-[9px] text-zinc-500/50">Access previous node output via <code className="bg-muted/50 px-1 rounded">input</code>. Return the result.</p>
          </div>
        )}

        {/* ── JSON Parse Fields ── */}
        {nodeType === 'json_parse' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Braces size={12} aria-hidden="true" /> JSON</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">JSONPath or Expression</label>
              <textarea value={jsonExpression} onChange={(e) => setJsonExpression(e.target.value)} rows={3}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none font-mono"
                placeholder="$.data.items or build JSON here" />
            </div>
          </div>
        )}

        {/* ── Text Template Fields ── */}
        {nodeType === 'text_template' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Type size={12} aria-hidden="true" /> Template</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Template Body</label>
              <textarea value={templateBody} onChange={(e) => setTemplateBody(e.target.value)} rows={4}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none"
                placeholder="Hello {{name}}, your order {{orderId}} is ready." />
            </div>
            <p className="text-[9px] text-zinc-500/50">Use {'{{variable}}'} to insert values from previous nodes.</p>
          </div>
        )}

        {/* ── Math Fields ── */}
        {nodeType === 'math' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Calculator size={12} aria-hidden="true" /> Math</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Expression</label>
              <input value={mathExpression} onChange={(e) => setMathExpression(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono"
                placeholder="price * quantity * 1.08" />
            </div>
            <p className="text-[9px] text-zinc-500/50">Supports +, -, *, /, %, and references to variables.</p>
          </div>
        )}

        {/* ── SMS Fields ── */}
        {nodeType === 'sms' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Smartphone size={12} aria-hidden="true" /> SMS</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">To (phone number)</label>
              <input value={smsTo} onChange={(e) => setSmsTo(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono" placeholder="+1234567890" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Message</label>
              <textarea value={smsBody} onChange={(e) => setSmsBody(e.target.value)} rows={2}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none" placeholder="SMS message..." />
            </div>
          </div>
        )}

        {/* ── Discord Fields ── */}
        {nodeType === 'discord' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><MessageCircle size={12} aria-hidden="true" /> Discord</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Webhook URL</label>
              <input value={discordWebhookUrl} onChange={(e) => setDiscordWebhookUrl(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono" placeholder="https://discord.com/api/webhooks/..." />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Message</label>
              <textarea value={discordMessage} onChange={(e) => setDiscordMessage(e.target.value)} rows={2}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none" placeholder="Discord message..." />
            </div>
          </div>
        )}

        {/* ── Push Notification Fields ── */}
        {nodeType === 'push_notification' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Bell size={12} aria-hidden="true" /> Push Notification</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Title</label>
              <input value={pushTitle} onChange={(e) => setPushTitle(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none" placeholder="Notification title" />
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Body</label>
              <textarea value={pushBody} onChange={(e) => setPushBody(e.target.value)} rows={2}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none" placeholder="Notification body..." />
            </div>
          </div>
        )}

        {/* ── File Upload Fields ── */}
        {nodeType === 'file_upload' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><Upload size={12} aria-hidden="true" /> File Upload</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Destination Path</label>
              <input value={uploadPath} onChange={(e) => setUploadPath(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none font-mono" placeholder="uploads/documents/" />
            </div>
          </div>
        )}

        {/* ── PDF Generate Fields ── */}
        {nodeType === 'pdf_generate' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><FileDown size={12} aria-hidden="true" /> PDF Generator</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">HTML Template</label>
              <textarea value={pdfTemplate} onChange={(e) => setPdfTemplate(e.target.value)} rows={4}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none font-mono"
                placeholder="<h1>Invoice</h1><p>{{details}}</p>" />
            </div>
          </div>
        )}

        {/* ── CSV Parse Fields ── */}
        {nodeType === 'csv_parse' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><FileSpreadsheet size={12} aria-hidden="true" /> CSV Parse</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Delimiter</label>
              <div className="flex gap-1">
                {[',', ';', '\\t', '|'].map(d => (
                  <button key={d} onClick={() => setCsvDelimiter(d)}
                    className={clsx('px-3 py-1 text-[10px] rounded-lg border transition-colors font-mono',
                      csvDelimiter === d ? 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30' : 'bg-muted/50 text-zinc-500 border-border hover:text-foreground')}>{d === '\\t' ? 'TAB' : d}</button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* ── Logger Fields ── */}
        {nodeType === 'logger' && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400"><ScrollText size={12} aria-hidden="true" /> Logger</div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Level</label>
              <div className="flex gap-1">
                {['debug', 'info', 'warn', 'error'].map(l => (
                  <button key={l} onClick={() => setLogLevel(l)}
                    className={clsx('px-2 py-1 text-[10px] rounded-lg border transition-colors capitalize flex-1',
                      logLevel === l ? 'bg-zinc-500/20 text-foreground border-zinc-500/30' : 'bg-muted/50 text-zinc-600 border-border hover:text-zinc-400')}>{l}</button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Message</label>
              <textarea value={logMessage} onChange={(e) => setLogMessage(e.target.value)} rows={2}
                className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none resize-none" placeholder="Log message or expression..." />
            </div>
          </div>
        )}

        {/* ── Cache Fields ── */}
        {nodeType === 'cache' && (
          <div className="bg-slate-500/5 border border-slate-500/20 rounded-xl p-3 space-y-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-400"><Archive size={12} aria-hidden="true" /> Cache</div>
            <div>
              <label className="block text-[10px] font-medium text-slate-400/70 mb-1">Action</label>
              <div className="flex gap-1">
                {['get', 'set', 'delete'].map(a => (
                  <button key={a} onClick={() => setCacheAction(a)}
                    className={clsx('px-3 py-1 text-[10px] rounded-lg border transition-colors capitalize flex-1',
                      cacheAction === a ? 'bg-slate-500/20 text-slate-300 border-slate-500/30' : 'bg-muted/50 text-zinc-600 border-border hover:text-zinc-400')}>{a}</button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[10px] font-medium text-slate-400/70 mb-1">Key</label>
              <input value={cacheKey} onChange={(e) => setCacheKey(e.target.value)}
                className="w-full px-2 py-1.5 bg-muted/50 border border-slate-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-slate-500 outline-none font-mono" placeholder="cache_key" />
            </div>
          </div>
        )}

        {/* ── Dynamic Integration Config ── */}
        {catalogApp && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3 space-y-3">
            <IntegrationActionConfig
              app={catalogApp}
              selectedAction={integrationAction}
              actionData={actionData}
              onActionChange={(key) => setIntegrationAction(key)}
              onFieldChange={(key, value) => setActionData(prev => ({ ...prev, [key]: value }))}
            />
          </div>
        )}

        {/* ── HITL Approval Gate ── */}
        {!isTrigger && (
          <div className="bg-zinc-500/5 border border-zinc-500/20 rounded-xl p-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={requiresApproval} onChange={(e) => setRequiresApproval(e.target.checked)}
                className="rounded border-zinc-500/30 text-zinc-500 focus:ring-zinc-500 bg-muted" />
              <Shield size={13} className="text-zinc-400" aria-hidden="true" />
              <span className="text-xs font-semibold text-zinc-400">Require Human Approval</span>
            </label>
            <p className="text-[10px] text-zinc-500/60 mt-1.5 ml-7">
              Pauses execution and waits for approval before continuing. Creates an approval request with full context.
            </p>
            {requiresApproval && (
              <div className="mt-3 space-y-3">
                <div>
                  <label className="block text-[10px] font-medium text-zinc-400/70 mb-1">Review Message</label>
                  <input value={approvalMessage} onChange={(e) => setApprovalMessage(e.target.value)}
                    className="w-full px-2 py-1.5 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none"
                    placeholder="Review before proceeding..." />
                </div>

                {/* Timeout configuration */}
                <div className="bg-muted/30 rounded-lg p-2.5 space-y-2">
                  <label className="block text-[10px] font-medium text-zinc-400/60">
                    Auto-expire after (0 = never)
                  </label>
                  <div className="flex items-center gap-2">
                    <input type="number" value={timeoutMinutes} onChange={(e) => setTimeoutMinutes(Math.max(0, Number(e.target.value)))} min={0}
                      className="w-20 px-2 py-1 bg-muted/50 border border-zinc-500/20 rounded-lg text-xs text-foreground focus:ring-2 focus:ring-zinc-500 outline-none" />
                    <span className="text-[10px] text-zinc-500">minutes</span>
                  </div>
                  {timeoutMinutes > 0 && (
                    <div>
                      <label className="block text-[10px] font-medium text-zinc-400/60 mb-1">On timeout</label>
                      <div className="flex gap-1">
                        {(['reject', 'approve', 'skip'] as const).map(action => (
                          <button key={action} onClick={() => setTimeoutAction(action)}
                            className={clsx('px-2 py-1 text-[10px] rounded-lg border transition-colors capitalize',
                              timeoutAction === action
                                ? 'bg-zinc-500/20 text-zinc-400 border-zinc-500/30'
                                : 'bg-muted/50 text-zinc-500 border-border hover:text-foreground')}>
                            {action === 'skip' ? 'Skip step' : `Auto-${action}`}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <p className="text-[9px] text-zinc-500/40">
                  The reviewer will see all context accumulated up to this point, including AI outputs and costs.
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer: Save + Delete */}
      <div className="p-4 border-t border-border/50 space-y-2">
        <button onClick={save}
          className="w-full bg-gradient-to-r from-zinc-500 to-zinc-500 text-foreground py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-zinc-500/25 transition-all">
          Save Changes
        </button>
        <button onClick={handleDelete}
          className={clsx(
            'w-full flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-medium transition-all',
            confirmDelete
              ? 'bg-zinc-500 text-foreground'
              : 'text-zinc-600 hover:text-zinc-400 hover:bg-zinc-500/10',
          )}>
          <Trash2 size={12} aria-hidden="true" />
          {confirmDelete ? 'Click again to confirm delete' : 'Delete Node'}
        </button>
      </div>
    </div>
  );
}
