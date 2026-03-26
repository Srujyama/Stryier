import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Bot, Zap, GitBranch, Shield, MessageSquare, Clock, Webhook, ArrowRight } from 'lucide-react';
import clsx from 'clsx';
import type { NodeData } from '../../api/client';

const NODE_ICONS: Record<string, typeof Bot> = {
  trigger: Zap, ai_action: Bot, ai_decision: GitBranch, ai_transform: MessageSquare,
  condition: GitBranch, output: ArrowRight, webhook: Webhook, delay: Clock,
};

const NODE_COLORS: Record<string, string> = {
  trigger: 'border-amber-500/40 bg-amber-500/5',
  ai_action: 'border-indigo-500/40 bg-indigo-500/5',
  ai_decision: 'border-purple-500/40 bg-purple-500/5',
  ai_transform: 'border-cyan-500/40 bg-cyan-500/5',
  condition: 'border-orange-500/40 bg-orange-500/5',
  output: 'border-emerald-500/40 bg-emerald-500/5',
  webhook: 'border-blue-500/40 bg-blue-500/5',
  delay: 'border-zinc-500/40 bg-zinc-500/5',
};

const ICON_COLORS: Record<string, string> = {
  trigger: 'text-amber-400 bg-amber-500/20',
  ai_action: 'text-indigo-400 bg-indigo-500/20',
  ai_decision: 'text-purple-400 bg-purple-500/20',
  ai_transform: 'text-cyan-400 bg-cyan-500/20',
  condition: 'text-orange-400 bg-orange-500/20',
  output: 'text-emerald-400 bg-emerald-500/20',
  webhook: 'text-blue-400 bg-blue-500/20',
  delay: 'text-zinc-400 bg-zinc-500/20',
};

function WorkflowNode({ data, selected }: NodeProps) {
  const d = data as unknown as NodeData;
  const nodeType = d.type || 'ai_action';
  const Icon = NODE_ICONS[nodeType] || Bot;
  const colorClass = NODE_COLORS[nodeType] || 'border-zinc-500/40 bg-zinc-900';
  const iconColor = ICON_COLORS[nodeType] || 'text-zinc-400 bg-zinc-500/20';

  return (
    <div
      className={clsx(
        'rounded-2xl border-2 shadow-lg w-[260px] transition-all backdrop-blur-sm',
        colorClass,
        selected && 'ring-2 ring-violet-500 shadow-violet-600/20 scale-[1.02]'
      )}
    >
      {nodeType !== 'trigger' && (
        <Handle type="target" position={Position.Top} className="!w-3 !h-3 !bg-zinc-500 !border-2 !border-zinc-800" />
      )}

      <div className="p-3">
        <div className="flex items-center gap-2 mb-2">
          <div className={clsx('p-1.5 rounded-lg', iconColor)}>
            <Icon size={14} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-white truncate">{d.label || 'Untitled'}</p>
            <p className="text-[10px] text-zinc-500 capitalize">{nodeType.replace('_', ' ')}</p>
          </div>
        </div>

        {d.description && (
          <p className="text-[11px] text-zinc-400 mb-2 line-clamp-2 leading-relaxed">{d.description}</p>
        )}

        {d.requiresApproval && (
          <div className="flex items-center gap-1.5 bg-amber-500/10 text-amber-400 border border-amber-500/20 px-2 py-1 rounded-lg text-[10px] font-semibold">
            <Shield size={10} />
            Human Approval Required
          </div>
        )}

        {d.model && (
          <div className="mt-1.5 text-[10px] text-zinc-600 bg-zinc-800/50 px-2 py-0.5 rounded-lg inline-block font-mono">
            {d.model.includes('claude') ? 'Claude' : 'GPT'} · ~${d.model.includes('haiku') || d.model.includes('mini') ? '0.002' : '0.015'}
          </div>
        )}
      </div>

      {nodeType !== 'output' && (
        <Handle type="source" position={Position.Bottom} className="!w-3 !h-3 !bg-violet-500 !border-2 !border-zinc-800" />
      )}
    </div>
  );
}

export default memo(WorkflowNode);
