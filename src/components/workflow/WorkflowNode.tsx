import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Bot, Zap, GitBranch, Shield, MessageSquare, Clock, ArrowRight, Globe, Key } from 'lucide-react';
import clsx from 'clsx';
import type { NodeData } from '../../api/client';

const NODE_ICONS: Record<string, typeof Bot> = {
  trigger: Zap, ai_action: Bot, ai_decision: GitBranch, ai_transform: MessageSquare,
  condition: GitBranch, output: ArrowRight, webhook: Globe, delay: Clock,
};

const NODE_COLORS: Record<string, { border: string; bg: string; iconBg: string; iconText: string }> = {
  trigger: { border: 'border-amber-500/40', bg: 'bg-amber-500/[0.03]', iconBg: 'bg-amber-500/20', iconText: 'text-amber-400' },
  ai_action: { border: 'border-indigo-500/40', bg: 'bg-indigo-500/[0.03]', iconBg: 'bg-indigo-500/20', iconText: 'text-indigo-400' },
  ai_decision: { border: 'border-purple-500/40', bg: 'bg-purple-500/[0.03]', iconBg: 'bg-purple-500/20', iconText: 'text-purple-400' },
  ai_transform: { border: 'border-cyan-500/40', bg: 'bg-cyan-500/[0.03]', iconBg: 'bg-cyan-500/20', iconText: 'text-cyan-400' },
  condition: { border: 'border-orange-500/40', bg: 'bg-orange-500/[0.03]', iconBg: 'bg-orange-500/20', iconText: 'text-orange-400' },
  output: { border: 'border-emerald-500/40', bg: 'bg-emerald-500/[0.03]', iconBg: 'bg-emerald-500/20', iconText: 'text-emerald-400' },
  webhook: { border: 'border-blue-500/40', bg: 'bg-blue-500/[0.03]', iconBg: 'bg-blue-500/20', iconText: 'text-blue-400' },
  delay: { border: 'border-zinc-500/40', bg: 'bg-zinc-500/[0.03]', iconBg: 'bg-zinc-500/20', iconText: 'text-zinc-400' },
};

const TYPE_LABELS: Record<string, string> = {
  trigger: 'Trigger', ai_action: 'AI Action', ai_decision: 'AI Decision',
  ai_transform: 'Transform', condition: 'Condition', output: 'Output',
  webhook: 'Webhook', delay: 'Delay',
};

function WorkflowNode({ data, selected }: NodeProps) {
  const d = data as unknown as NodeData;
  const nodeType = d.type || 'ai_action';
  const Icon = NODE_ICONS[nodeType] || Bot;
  const colors = NODE_COLORS[nodeType] || NODE_COLORS.ai_action;

  const isAI = ['ai_action', 'ai_decision', 'ai_transform'].includes(nodeType);

  return (
    <div
      className={clsx(
        'rounded-2xl border-2 shadow-lg w-[260px] transition-all backdrop-blur-sm group',
        colors.border, colors.bg,
        selected && 'ring-2 ring-violet-500 shadow-violet-600/20 scale-[1.02]'
      )}
    >
      {/* Target handle (top) */}
      {nodeType !== 'trigger' && (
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
            <div className={clsx(
              'text-[10px] px-2 py-0.5 rounded-lg inline-flex items-center gap-1 font-medium',
              d.triggerType === 'webhook' ? 'text-amber-400 bg-amber-500/10 border border-amber-500/20' : 'text-amber-400 bg-amber-500/10 border border-amber-500/20',
            )}>
              {d.triggerType === 'webhook' ? <Globe size={9} /> : <Key size={9} />}
              {d.triggerType === 'webhook' ? 'Webhook' : 'API'} trigger
            </div>
          </div>
        )}

        {/* AI model badge */}
        {isAI && d.model && (
          <div className="flex items-center gap-1.5 mt-1.5 mb-1">
            <div className="text-[10px] text-zinc-500 bg-zinc-800/70 px-2 py-0.5 rounded-lg inline-flex items-center gap-1 font-mono">
              <Bot size={9} className="text-zinc-600" />
              {d.model.includes('claude') ? 'Claude' : 'GPT'}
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

        {/* Webhook URL preview */}
        {nodeType === 'webhook' && d.url && (
          <div className="text-[10px] text-blue-400/70 bg-blue-500/10 px-2 py-1 rounded-lg mt-1.5 font-mono truncate">
            {String(d.method || 'POST')} {String(d.url)}
          </div>
        )}

        {/* Delay preview */}
        {nodeType === 'delay' && d.seconds && (
          <div className="text-[10px] text-zinc-400 bg-zinc-800/70 px-2 py-1 rounded-lg mt-1.5 inline-flex items-center gap-1">
            <Clock size={9} /> {Number(d.seconds) >= 60 ? `${Number(d.seconds) / 60}m` : `${d.seconds}s`} wait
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
      {nodeType !== 'output' && (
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
