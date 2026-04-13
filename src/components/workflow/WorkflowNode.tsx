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
  trigger:        { border: 'border-amber-500/30',  bg: 'bg-card',  iconBg: 'bg-amber-500/15',  iconText: 'text-amber-500' },
  schedule:       { border: 'border-amber-500/30',  bg: 'bg-card',  iconBg: 'bg-amber-500/15',  iconText: 'text-amber-500' },
  email_trigger:  { border: 'border-amber-500/30',  bg: 'bg-card',  iconBg: 'bg-amber-500/15',  iconText: 'text-amber-500' },
  form_trigger:   { border: 'border-amber-500/30',  bg: 'bg-card',  iconBg: 'bg-amber-500/15',  iconText: 'text-amber-500' },
  // AI
  ai_action:      { border: 'border-violet-500/30', bg: 'bg-card', iconBg: 'bg-violet-500/15', iconText: 'text-violet-500' },
  ai_decision:    { border: 'border-violet-500/30', bg: 'bg-card', iconBg: 'bg-violet-500/15', iconText: 'text-violet-500' },
  ai_transform:   { border: 'border-violet-500/30', bg: 'bg-card', iconBg: 'bg-violet-500/15', iconText: 'text-violet-500' },
  ai_summarize:   { border: 'border-violet-500/30', bg: 'bg-card', iconBg: 'bg-violet-500/15', iconText: 'text-violet-500' },
  ai_classify:    { border: 'border-violet-500/30', bg: 'bg-card', iconBg: 'bg-violet-500/15', iconText: 'text-violet-500' },
  ai_extract:     { border: 'border-violet-500/30', bg: 'bg-card', iconBg: 'bg-violet-500/15', iconText: 'text-violet-500' },
  ai_generate_image: { border: 'border-violet-500/30', bg: 'bg-card', iconBg: 'bg-violet-500/15', iconText: 'text-violet-500' },
  ai_sentiment:   { border: 'border-violet-500/30', bg: 'bg-card', iconBg: 'bg-violet-500/15', iconText: 'text-violet-500' },
  // Logic
  condition:      { border: 'border-blue-500/30',   bg: 'bg-card', iconBg: 'bg-blue-500/15',   iconText: 'text-blue-500' },
  switch:         { border: 'border-blue-500/30',   bg: 'bg-card', iconBg: 'bg-blue-500/15',   iconText: 'text-blue-500' },
  loop:           { border: 'border-blue-500/30',   bg: 'bg-card', iconBg: 'bg-blue-500/15',   iconText: 'text-blue-500' },
  filter:         { border: 'border-blue-500/30',   bg: 'bg-card', iconBg: 'bg-blue-500/15',   iconText: 'text-blue-500' },
  merge:          { border: 'border-blue-500/30',   bg: 'bg-card', iconBg: 'bg-blue-500/15',   iconText: 'text-blue-500' },
  delay:          { border: 'border-blue-500/30',   bg: 'bg-card', iconBg: 'bg-blue-500/15',   iconText: 'text-blue-500' },
  error_handler:  { border: 'border-blue-500/30',   bg: 'bg-card', iconBg: 'bg-blue-500/15',   iconText: 'text-blue-500' },
  // Integrations
  webhook:        { border: 'border-cyan-500/30',   bg: 'bg-card', iconBg: 'bg-cyan-500/15',   iconText: 'text-cyan-500' },
  email_send:     { border: 'border-cyan-500/30',   bg: 'bg-card', iconBg: 'bg-cyan-500/15',   iconText: 'text-cyan-500' },
  slack:          { border: 'border-cyan-500/30',   bg: 'bg-card', iconBg: 'bg-cyan-500/15',   iconText: 'text-cyan-500' },
  database:       { border: 'border-cyan-500/30',   bg: 'bg-card', iconBg: 'bg-cyan-500/15',   iconText: 'text-cyan-500' },
  google_sheets:  { border: 'border-border',   bg: 'bg-card',   iconBg: 'bg-cyan-500/20',   iconText: 'text-cyan-400' },
  api_response:   { border: 'border-zinc-500/40',    bg: 'bg-zinc-500/[0.03]',    iconBg: 'bg-cyan-500/20',    iconText: 'text-cyan-400' },
  output:         { border: 'border-zinc-500/40', bg: 'bg-zinc-500/[0.03]', iconBg: 'bg-emerald-500/20', iconText: 'text-emerald-400' },
  // Data
  set_variable:   { border: 'border-zinc-500/40',     bg: 'bg-zinc-500/[0.03]',     iconBg: 'bg-zinc-500/20',     iconText: 'text-muted-foreground' },
  code:           { border: 'border-zinc-500/40',  bg: 'bg-zinc-500/[0.03]',  iconBg: 'bg-zinc-500/20',  iconText: 'text-muted-foreground' },
  json_parse:     { border: 'border-border',   bg: 'bg-card',   iconBg: 'bg-zinc-500/20',   iconText: 'text-muted-foreground' },
  text_template:  { border: 'border-zinc-500/40',  bg: 'bg-zinc-500/[0.03]',  iconBg: 'bg-zinc-500/20',  iconText: 'text-muted-foreground' },
  math:           { border: 'border-zinc-500/40',    bg: 'bg-zinc-500/[0.03]',    iconBg: 'bg-zinc-500/20',    iconText: 'text-muted-foreground' },
  // Communication
  sms:            { border: 'border-border',   bg: 'bg-card',   iconBg: 'bg-zinc-500/20',   iconText: 'text-muted-foreground' },
  push_notification: { border: 'border-zinc-500/40', bg: 'bg-zinc-500/[0.03]', iconBg: 'bg-zinc-500/20', iconText: 'text-muted-foreground' },
  discord:        { border: 'border-zinc-500/40',  bg: 'bg-zinc-500/[0.03]',  iconBg: 'bg-zinc-500/20',  iconText: 'text-muted-foreground' },
  // Files
  file_upload:    { border: 'border-zinc-500/40',    bg: 'bg-zinc-500/[0.03]',    iconBg: 'bg-zinc-500/20',    iconText: 'text-muted-foreground' },
  pdf_generate:   { border: 'border-zinc-500/40',     bg: 'bg-zinc-500/[0.03]',     iconBg: 'bg-zinc-500/20',     iconText: 'text-muted-foreground' },
  csv_parse:      { border: 'border-border',   bg: 'bg-card',   iconBg: 'bg-zinc-500/20',   iconText: 'text-muted-foreground' },
  // Utilities
  logger:         { border: 'border-zinc-500/40',    bg: 'bg-zinc-500/[0.03]',    iconBg: 'bg-zinc-500/20',    iconText: 'text-muted-foreground' },
  cache:          { border: 'border-border',   bg: 'bg-card',   iconBg: 'bg-zinc-500/20',   iconText: 'text-muted-foreground' },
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
        'rounded-2xl border shadow-md w-[260px] transition-all group',
        colors.border, colors.bg,
        selected && 'ring-2 ring-violet-500 shadow-violet-500/10 scale-[1.02]'
      )}
      role="group"
      aria-label={`${TYPE_LABELS[nodeType] || nodeType} node: ${d.label || 'Untitled'}${selected ? ' (selected)' : ''}`}
    >
      {/* Target handle (top) */}
      {!isTrigger && (
        <Handle
          type="target"
          position={Position.Top}
          className="!w-3 !h-3 !bg-muted-foreground !border-2 !border-card hover:!bg-foreground !transition-colors"
          aria-label="Input connection"
        />
      )}

      <div className="p-3">
        {/* Header row */}
        <div className="flex items-center gap-2.5 mb-2">
          <div className={clsx('p-1.5 rounded-lg', colors.iconBg)}>
            <Icon size={14} className={colors.iconText} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-foreground truncate">{d.label || 'Untitled'}</p>
            <p className="text-[10px] text-muted-foreground">{TYPE_LABELS[nodeType] || nodeType}</p>
          </div>
        </div>

        {/* Description */}
        {d.description && (
          <p className="text-[11px] text-muted-foreground mb-2 line-clamp-2 leading-relaxed">{d.description}</p>
        )}

        {/* Trigger type badge */}
        {nodeType === 'trigger' && d.triggerType && d.triggerType !== 'manual' && (
          <div className="flex items-center gap-1.5 mt-1.5 mb-1">
            <div className="text-[10px] px-2 py-0.5 rounded-lg inline-flex items-center gap-1 font-medium text-muted-foreground bg-zinc-500/10 border border-zinc-500/20">
              {d.triggerType === 'webhook' ? <Globe size={9} /> : <Key size={9} />}
              {d.triggerType === 'webhook' ? 'Webhook' : 'API'} trigger
            </div>
          </div>
        )}

        {/* Schedule preview */}
        {nodeType === 'schedule' && d.cronExpression && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.cronExpression)}
          </div>
        )}

        {/* AI model badge */}
        {isAI && d.model && (
          <div className="flex items-center gap-1.5 mt-1.5 mb-1">
            <div className="text-[10px] text-muted-foreground bg-muted/70 px-2 py-0.5 rounded-lg inline-flex items-center gap-1 font-mono">
              <Bot size={9} className="text-zinc-600" />
              {d.model.includes('claude') ? 'Claude' : d.model.includes('dall') ? 'DALL-E' : 'GPT'}
              <span className="text-zinc-600">·</span>
              <span className="text-muted-foreground">${d.model.includes('haiku') || d.model.includes('mini') ? '0.002' : '0.015'}</span>
            </div>
          </div>
        )}

        {/* Condition preview */}
        {nodeType === 'condition' && d.conditionField && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {d.conditionField} {d.conditionOp} {d.conditionValue}
          </div>
        )}

        {/* Switch preview */}
        {nodeType === 'switch' && d.switchField && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            switch({String(d.switchField)}) · {String(d.switchCases || '0')} cases
          </div>
        )}

        {/* Loop preview */}
        {nodeType === 'loop' && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 inline-flex items-center gap-1">
            <Repeat size={9} /> {d.loopSource ? `over ${String(d.loopSource)}` : 'Configure loop source'}
          </div>
        )}

        {/* Filter preview */}
        {nodeType === 'filter' && d.filterField && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            keep {String(d.filterField)} {String(d.filterOp)} {String(d.filterValue)}
          </div>
        )}

        {/* Webhook URL preview */}
        {nodeType === 'webhook' && d.url && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.method || 'POST')} {String(d.url)}
          </div>
        )}

        {/* Email preview */}
        {nodeType === 'email_send' && d.emailTo && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            To: {String(d.emailTo)}
          </div>
        )}

        {/* Slack preview */}
        {nodeType === 'slack' && d.slackChannel && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            #{String(d.slackChannel)}
          </div>
        )}

        {/* Database preview */}
        {nodeType === 'database' && d.dbOperation && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.dbOperation).toUpperCase()} {d.dbTable ? `→ ${String(d.dbTable)}` : ''}
          </div>
        )}

        {/* Google Sheets preview */}
        {nodeType === 'google_sheets' && d.sheetAction && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.sheetAction)} {d.sheetId ? `· ${String(d.sheetId).slice(0, 12)}...` : ''}
          </div>
        )}

        {/* Code preview */}
        {nodeType === 'code' && d.codeLanguage && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.codeLanguage).toUpperCase()} · {d.codeBody ? `${String(d.codeBody).split('\n').length} lines` : 'empty'}
          </div>
        )}

        {/* Variable preview */}
        {nodeType === 'set_variable' && d.variableName && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.variableName)} = {String(d.variableValue || '...')}
          </div>
        )}

        {/* Math preview */}
        {nodeType === 'math' && d.mathExpression && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.mathExpression)}
          </div>
        )}

        {/* Text template preview */}
        {nodeType === 'text_template' && d.templateBody && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 truncate">
            {String(d.templateBody).slice(0, 50)}{String(d.templateBody).length > 50 ? '...' : ''}
          </div>
        )}

        {/* Error handler preview */}
        {nodeType === 'error_handler' && d.errorAction && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 inline-flex items-center gap-1">
            <ShieldAlert size={9} /> On error: {String(d.errorAction)}
          </div>
        )}

        {/* SMS preview */}
        {nodeType === 'sms' && d.smsTo && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            To: {String(d.smsTo)}
          </div>
        )}

        {/* Discord preview */}
        {nodeType === 'discord' && d.discordWebhookUrl && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            Webhook configured
          </div>
        )}

        {/* Delay preview */}
        {nodeType === 'delay' && d.seconds && (
          <div className="text-[10px] text-muted-foreground bg-muted/70 px-2 py-1 rounded-lg mt-1.5 inline-flex items-center gap-1">
            <Clock size={9} /> {Number(d.seconds) >= 60 ? `${Number(d.seconds) / 60}m` : `${d.seconds}s`} wait
          </div>
        )}

        {/* Cache preview */}
        {nodeType === 'cache' && d.cacheAction && (
          <div className="text-[10px] text-muted-foreground/70 bg-zinc-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.cacheAction)} · key: {String(d.cacheKey || '...')}
          </div>
        )}

        {/* Logger preview */}
        {nodeType === 'logger' && d.logLevel && (
          <div className="text-[10px] text-muted-foreground bg-muted/70 px-2 py-1 rounded-lg mt-1.5 inline-flex items-center gap-1">
            <ScrollText size={9} /> {String(d.logLevel).toUpperCase()}
          </div>
        )}

        {/* HITL badge */}
        {d.requiresApproval && (
          <div className="flex items-center gap-1.5 bg-zinc-500/10 text-muted-foreground border border-zinc-500/20 px-2 py-1 rounded-lg text-[10px] font-semibold mt-2">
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
          className="!w-3 !h-3 !bg-zinc-500 !border-2 !border-card hover:!bg-zinc-400 !transition-colors"
          aria-label="Output connection"
        />
      )}
    </div>
  );
}

export default memo(WorkflowNode);
