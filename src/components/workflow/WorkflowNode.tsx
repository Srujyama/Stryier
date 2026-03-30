import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import {
  Bot, Zap, GitBranch, Shield, MessageSquare, Clock, ArrowRight, Globe, Key,
  CalendarClock, Mail, FileText, Brain, Tags, Sparkles, ImageIcon, Heart,
  Split, Repeat, Filter, Merge as MergeIcon, ShieldAlert,
  Send, Hash, Database, Table2, Reply,
  Variable, Code2, Braces, Type, Calculator,
  Smartphone, Bell, MessageCircle,
  Upload, FileDown, FileSpreadsheet,
  ScrollText, Archive,
} from 'lucide-react';
import clsx from 'clsx';
import type { NodeData } from '../../api/types';

// ── Icon lookup ──
const NODE_ICONS: Record<string, typeof Bot> = {
  // Triggers
  trigger: Zap, schedule: CalendarClock, email_trigger: Mail, form_trigger: FileText,
  // AI
  ai_action: Bot, ai_decision: GitBranch, ai_transform: MessageSquare,
  ai_summarize: Brain, ai_classify: Tags, ai_extract: Sparkles,
  ai_generate_image: ImageIcon, ai_sentiment: Heart,
  // Logic
  condition: GitBranch, switch: Split, loop: Repeat, filter: Filter,
  merge: MergeIcon, delay: Clock, error_handler: ShieldAlert,
  // Integrations
  webhook: Globe, email_send: Send, slack: Hash, database: Database,
  google_sheets: Table2, api_response: Reply, output: ArrowRight,
  // Data
  set_variable: Variable, code: Code2, json_parse: Braces,
  text_template: Type, math: Calculator,
  // Communication
  sms: Smartphone, push_notification: Bell, discord: MessageCircle,
  // Files
  file_upload: Upload, pdf_generate: FileDown, csv_parse: FileSpreadsheet,
  // Utilities
  logger: ScrollText, cache: Archive,
};

// ── Color/style lookup ──
const NODE_COLORS: Record<string, { border: string; bg: string; iconBg: string; iconText: string }> = {
  // Triggers
  trigger:        { border: 'border-amber-500/40',   bg: 'bg-amber-500/[0.03]',   iconBg: 'bg-amber-500/20',   iconText: 'text-amber-400' },
  schedule:       { border: 'border-amber-500/40',   bg: 'bg-amber-500/[0.03]',   iconBg: 'bg-amber-500/20',   iconText: 'text-amber-400' },
  email_trigger:  { border: 'border-amber-500/40',   bg: 'bg-amber-500/[0.03]',   iconBg: 'bg-amber-500/20',   iconText: 'text-amber-400' },
  form_trigger:   { border: 'border-amber-500/40',   bg: 'bg-amber-500/[0.03]',   iconBg: 'bg-amber-500/20',   iconText: 'text-amber-400' },
  // AI
  ai_action:      { border: 'border-indigo-500/40',  bg: 'bg-indigo-500/[0.03]',  iconBg: 'bg-indigo-500/20',  iconText: 'text-indigo-400' },
  ai_decision:    { border: 'border-purple-500/40',  bg: 'bg-purple-500/[0.03]',  iconBg: 'bg-purple-500/20',  iconText: 'text-purple-400' },
  ai_transform:   { border: 'border-cyan-500/40',    bg: 'bg-cyan-500/[0.03]',    iconBg: 'bg-cyan-500/20',    iconText: 'text-cyan-400' },
  ai_summarize:   { border: 'border-violet-500/40',  bg: 'bg-violet-500/[0.03]',  iconBg: 'bg-violet-500/20',  iconText: 'text-violet-400' },
  ai_classify:    { border: 'border-fuchsia-500/40', bg: 'bg-fuchsia-500/[0.03]', iconBg: 'bg-fuchsia-500/20', iconText: 'text-fuchsia-400' },
  ai_extract:     { border: 'border-rose-500/40',    bg: 'bg-rose-500/[0.03]',    iconBg: 'bg-rose-500/20',    iconText: 'text-rose-400' },
  ai_generate_image: { border: 'border-pink-500/40', bg: 'bg-pink-500/[0.03]',    iconBg: 'bg-pink-500/20',    iconText: 'text-pink-400' },
  ai_sentiment:   { border: 'border-red-500/40',     bg: 'bg-red-500/[0.03]',     iconBg: 'bg-red-500/20',     iconText: 'text-red-400' },
  // Logic
  condition:      { border: 'border-orange-500/40',  bg: 'bg-orange-500/[0.03]',  iconBg: 'bg-orange-500/20',  iconText: 'text-orange-400' },
  switch:         { border: 'border-orange-500/40',  bg: 'bg-orange-500/[0.03]',  iconBg: 'bg-orange-500/20',  iconText: 'text-orange-400' },
  loop:           { border: 'border-yellow-500/40',  bg: 'bg-yellow-500/[0.03]',  iconBg: 'bg-yellow-500/20',  iconText: 'text-yellow-400' },
  filter:         { border: 'border-lime-500/40',    bg: 'bg-lime-500/[0.03]',    iconBg: 'bg-lime-500/20',    iconText: 'text-lime-400' },
  merge:          { border: 'border-teal-500/40',    bg: 'bg-teal-500/[0.03]',    iconBg: 'bg-teal-500/20',    iconText: 'text-teal-400' },
  delay:          { border: 'border-zinc-500/40',    bg: 'bg-zinc-500/[0.03]',    iconBg: 'bg-zinc-500/20',    iconText: 'text-zinc-400' },
  error_handler:  { border: 'border-red-500/40',     bg: 'bg-red-500/[0.03]',     iconBg: 'bg-red-500/20',     iconText: 'text-red-400' },
  // Integrations
  webhook:        { border: 'border-blue-500/40',    bg: 'bg-blue-500/[0.03]',    iconBg: 'bg-blue-500/20',    iconText: 'text-blue-400' },
  email_send:     { border: 'border-sky-500/40',     bg: 'bg-sky-500/[0.03]',     iconBg: 'bg-sky-500/20',     iconText: 'text-sky-400' },
  slack:          { border: 'border-violet-500/40',  bg: 'bg-violet-500/[0.03]',  iconBg: 'bg-violet-500/20',  iconText: 'text-violet-400' },
  database:       { border: 'border-emerald-500/40', bg: 'bg-emerald-500/[0.03]', iconBg: 'bg-emerald-500/20', iconText: 'text-emerald-400' },
  google_sheets:  { border: 'border-green-500/40',   bg: 'bg-green-500/[0.03]',   iconBg: 'bg-green-500/20',   iconText: 'text-green-400' },
  api_response:   { border: 'border-blue-500/40',    bg: 'bg-blue-500/[0.03]',    iconBg: 'bg-blue-500/20',    iconText: 'text-blue-400' },
  output:         { border: 'border-emerald-500/40', bg: 'bg-emerald-500/[0.03]', iconBg: 'bg-emerald-500/20', iconText: 'text-emerald-400' },
  // Data
  set_variable:   { border: 'border-sky-500/40',     bg: 'bg-sky-500/[0.03]',     iconBg: 'bg-sky-500/20',     iconText: 'text-sky-400' },
  code:           { border: 'border-yellow-500/40',  bg: 'bg-yellow-500/[0.03]',  iconBg: 'bg-yellow-500/20',  iconText: 'text-yellow-400' },
  json_parse:     { border: 'border-amber-500/40',   bg: 'bg-amber-500/[0.03]',   iconBg: 'bg-amber-500/20',   iconText: 'text-amber-400' },
  text_template:  { border: 'border-indigo-500/40',  bg: 'bg-indigo-500/[0.03]',  iconBg: 'bg-indigo-500/20',  iconText: 'text-indigo-400' },
  math:           { border: 'border-cyan-500/40',    bg: 'bg-cyan-500/[0.03]',    iconBg: 'bg-cyan-500/20',    iconText: 'text-cyan-400' },
  // Communication
  sms:            { border: 'border-green-500/40',   bg: 'bg-green-500/[0.03]',   iconBg: 'bg-green-500/20',   iconText: 'text-green-400' },
  push_notification: { border: 'border-orange-500/40', bg: 'bg-orange-500/[0.03]', iconBg: 'bg-orange-500/20', iconText: 'text-orange-400' },
  discord:        { border: 'border-indigo-500/40',  bg: 'bg-indigo-500/[0.03]',  iconBg: 'bg-indigo-500/20',  iconText: 'text-indigo-400' },
  // Files
  file_upload:    { border: 'border-blue-500/40',    bg: 'bg-blue-500/[0.03]',    iconBg: 'bg-blue-500/20',    iconText: 'text-blue-400' },
  pdf_generate:   { border: 'border-red-500/40',     bg: 'bg-red-500/[0.03]',     iconBg: 'bg-red-500/20',     iconText: 'text-red-400' },
  csv_parse:      { border: 'border-green-500/40',   bg: 'bg-green-500/[0.03]',   iconBg: 'bg-green-500/20',   iconText: 'text-green-400' },
  // Utilities
  logger:         { border: 'border-zinc-500/40',    bg: 'bg-zinc-500/[0.03]',    iconBg: 'bg-zinc-500/20',    iconText: 'text-zinc-400' },
  cache:          { border: 'border-slate-500/40',   bg: 'bg-slate-500/[0.03]',   iconBg: 'bg-slate-500/20',   iconText: 'text-slate-400' },
};

// ── Human-readable type labels ──
const TYPE_LABELS: Record<string, string> = {
  trigger: 'Trigger', schedule: 'Schedule', email_trigger: 'Email Trigger', form_trigger: 'Form Trigger',
  ai_action: 'AI Action', ai_decision: 'AI Decision', ai_transform: 'Transform',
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
};

// All trigger types (no target handle)
const TRIGGER_TYPES = ['trigger', 'schedule', 'email_trigger', 'form_trigger'];
// All terminal types (no source handle)
const TERMINAL_TYPES = ['output', 'api_response'];
// All AI types (show model badge)
const AI_TYPES = ['ai_action', 'ai_decision', 'ai_transform', 'ai_summarize', 'ai_classify', 'ai_extract', 'ai_generate_image', 'ai_sentiment'];

function WorkflowNode({ data, selected }: NodeProps) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const d = data as any;
  const nodeType: string = d.type || 'ai_action';
  const Icon = NODE_ICONS[nodeType] || Bot;
  const colors = NODE_COLORS[nodeType] || NODE_COLORS.ai_action;

  const isAI = AI_TYPES.includes(nodeType);
  const isTrigger = TRIGGER_TYPES.includes(nodeType);
  const isTerminal = TERMINAL_TYPES.includes(nodeType);

  return (
    <div
      className={clsx(
        'rounded-2xl border-2 shadow-lg w-[260px] transition-all backdrop-blur-sm group',
        colors.border, colors.bg,
        selected && 'ring-2 ring-violet-500 shadow-violet-600/20 scale-[1.02]'
      )}
    >
      {/* Target handle (top) */}
      {!isTrigger && (
        <Handle
          type="target"
          position={Position.Top}
          className="!w-3 !h-3 !bg-zinc-500 !border-2 !border-card hover:!bg-violet-500 !transition-colors"
        />
      )}

      <div className="p-3">
        {/* Header row */}
        <div className="flex items-center gap-2.5 mb-2">
          <div className={clsx('p-1.5 rounded-lg', colors.iconBg)}>
            <Icon size={14} className={colors.iconText} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-white truncate">{d.label || 'Untitled'}</p>
            <p className="text-[10px] text-zinc-500">{TYPE_LABELS[nodeType] || nodeType}</p>
          </div>
        </div>

        {/* Description */}
        {d.description && (
          <p className="text-[11px] text-zinc-400 mb-2 line-clamp-2 leading-relaxed">{d.description}</p>
        )}

        {/* Trigger type badge */}
        {nodeType === 'trigger' && d.triggerType && d.triggerType !== 'manual' && (
          <div className="flex items-center gap-1.5 mt-1.5 mb-1">
            <div className="text-[10px] px-2 py-0.5 rounded-lg inline-flex items-center gap-1 font-medium text-amber-400 bg-amber-500/10 border border-amber-500/20">
              {d.triggerType === 'webhook' ? <Globe size={9} /> : <Key size={9} />}
              {d.triggerType === 'webhook' ? 'Webhook' : 'API'} trigger
            </div>
          </div>
        )}

        {/* Schedule preview */}
        {nodeType === 'schedule' && d.cronExpression && (
          <div className="text-[10px] text-amber-400/70 bg-amber-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.cronExpression)}
          </div>
        )}

        {/* AI model badge */}
        {isAI && d.model && (
          <div className="flex items-center gap-1.5 mt-1.5 mb-1">
            <div className="text-[10px] text-zinc-500 bg-zinc-800/70 px-2 py-0.5 rounded-lg inline-flex items-center gap-1 font-mono">
              <Bot size={9} className="text-zinc-600" />
              {d.model.includes('claude') ? 'Claude' : d.model.includes('dall') ? 'DALL-E' : 'GPT'}
              <span className="text-zinc-600">·</span>
              <span className="text-zinc-400">${d.model.includes('haiku') || d.model.includes('mini') ? '0.002' : '0.015'}</span>
            </div>
          </div>
        )}

        {/* Condition preview */}
        {nodeType === 'condition' && d.conditionField && (
          <div className="text-[10px] text-orange-400/70 bg-orange-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {d.conditionField} {d.conditionOp} {d.conditionValue}
          </div>
        )}

        {/* Switch preview */}
        {nodeType === 'switch' && d.switchField && (
          <div className="text-[10px] text-orange-400/70 bg-orange-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            switch({String(d.switchField)}) · {String(d.switchCases || '0')} cases
          </div>
        )}

        {/* Loop preview */}
        {nodeType === 'loop' && (
          <div className="text-[10px] text-yellow-400/70 bg-yellow-500/10 px-2 py-1 rounded-lg mt-1.5 inline-flex items-center gap-1">
            <Repeat size={9} /> {d.loopSource ? `over ${String(d.loopSource)}` : 'Configure loop source'}
          </div>
        )}

        {/* Filter preview */}
        {nodeType === 'filter' && d.filterField && (
          <div className="text-[10px] text-lime-400/70 bg-lime-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            keep {String(d.filterField)} {String(d.filterOp)} {String(d.filterValue)}
          </div>
        )}

        {/* Webhook URL preview */}
        {nodeType === 'webhook' && d.url && (
          <div className="text-[10px] text-blue-400/70 bg-blue-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.method || 'POST')} {String(d.url)}
          </div>
        )}

        {/* Email preview */}
        {nodeType === 'email_send' && d.emailTo && (
          <div className="text-[10px] text-sky-400/70 bg-sky-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            To: {String(d.emailTo)}
          </div>
        )}

        {/* Slack preview */}
        {nodeType === 'slack' && d.slackChannel && (
          <div className="text-[10px] text-violet-400/70 bg-violet-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            #{String(d.slackChannel)}
          </div>
        )}

        {/* Database preview */}
        {nodeType === 'database' && d.dbOperation && (
          <div className="text-[10px] text-emerald-400/70 bg-emerald-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.dbOperation).toUpperCase()} {d.dbTable ? `→ ${String(d.dbTable)}` : ''}
          </div>
        )}

        {/* Google Sheets preview */}
        {nodeType === 'google_sheets' && d.sheetAction && (
          <div className="text-[10px] text-green-400/70 bg-green-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.sheetAction)} {d.sheetId ? `· ${String(d.sheetId).slice(0, 12)}...` : ''}
          </div>
        )}

        {/* Code preview */}
        {nodeType === 'code' && d.codeLanguage && (
          <div className="text-[10px] text-yellow-400/70 bg-yellow-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.codeLanguage).toUpperCase()} · {d.codeBody ? `${String(d.codeBody).split('\n').length} lines` : 'empty'}
          </div>
        )}

        {/* Variable preview */}
        {nodeType === 'set_variable' && d.variableName && (
          <div className="text-[10px] text-sky-400/70 bg-sky-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.variableName)} = {String(d.variableValue || '...')}
          </div>
        )}

        {/* Math preview */}
        {nodeType === 'math' && d.mathExpression && (
          <div className="text-[10px] text-cyan-400/70 bg-cyan-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.mathExpression)}
          </div>
        )}

        {/* Text template preview */}
        {nodeType === 'text_template' && d.templateBody && (
          <div className="text-[10px] text-indigo-400/70 bg-indigo-500/10 px-2 py-1 rounded-lg mt-1.5 truncate">
            {String(d.templateBody).slice(0, 50)}{String(d.templateBody).length > 50 ? '...' : ''}
          </div>
        )}

        {/* Error handler preview */}
        {nodeType === 'error_handler' && d.errorAction && (
          <div className="text-[10px] text-red-400/70 bg-red-500/10 px-2 py-1 rounded-lg mt-1.5 inline-flex items-center gap-1">
            <ShieldAlert size={9} /> On error: {String(d.errorAction)}
          </div>
        )}

        {/* SMS preview */}
        {nodeType === 'sms' && d.smsTo && (
          <div className="text-[10px] text-green-400/70 bg-green-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            To: {String(d.smsTo)}
          </div>
        )}

        {/* Discord preview */}
        {nodeType === 'discord' && d.discordWebhookUrl && (
          <div className="text-[10px] text-indigo-400/70 bg-indigo-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            Webhook configured
          </div>
        )}

        {/* Delay preview */}
        {nodeType === 'delay' && d.seconds && (
          <div className="text-[10px] text-zinc-400 bg-zinc-800/70 px-2 py-1 rounded-lg mt-1.5 inline-flex items-center gap-1">
            <Clock size={9} /> {Number(d.seconds) >= 60 ? `${Number(d.seconds) / 60}m` : `${d.seconds}s`} wait
          </div>
        )}

        {/* Cache preview */}
        {nodeType === 'cache' && d.cacheAction && (
          <div className="text-[10px] text-slate-400/70 bg-slate-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.cacheAction)} · key: {String(d.cacheKey || '...')}
          </div>
        )}

        {/* Logger preview */}
        {nodeType === 'logger' && d.logLevel && (
          <div className="text-[10px] text-zinc-400 bg-zinc-800/70 px-2 py-1 rounded-lg mt-1.5 inline-flex items-center gap-1">
            <ScrollText size={9} /> {String(d.logLevel).toUpperCase()}
          </div>
        )}

        {/* HITL badge */}
        {d.requiresApproval && (
          <div className="flex items-center gap-1.5 bg-amber-500/10 text-amber-400 border border-amber-500/20 px-2 py-1 rounded-lg text-[10px] font-semibold mt-2">
            <Shield size={10} />
            Human Approval Required
          </div>
        )}
      </div>

      {/* Source handle (bottom) */}
      {!isTerminal && (
        <Handle
          type="source"
          position={Position.Bottom}
          className="!w-3 !h-3 !bg-violet-500 !border-2 !border-card hover:!bg-violet-400 !transition-colors"
        />
      )}
    </div>
  );
}

export default memo(WorkflowNode);
