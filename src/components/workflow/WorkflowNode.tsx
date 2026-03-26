import { memo } from 'react';
import { Handle, Position, type NodeProps } from '@xyflow/react';
import { Bot, Zap, GitBranch, Shield, MessageSquare, Clock, Webhook, ArrowRight } from 'lucide-react';
import clsx from 'clsx';
import type { NodeData } from '../../api/client';

const NODE_ICONS: Record<string, typeof Bot> = {
  trigger: Zap,
  ai_action: Bot,
  ai_decision: GitBranch,
  ai_transform: MessageSquare,
  condition: GitBranch,
  output: ArrowRight,
  webhook: Webhook,
  delay: Clock,
};

const NODE_COLORS: Record<string, string> = {
  trigger: 'border-amber-400 bg-amber-50',
  ai_action: 'border-indigo-400 bg-indigo-50',
  ai_decision: 'border-purple-400 bg-purple-50',
  ai_transform: 'border-cyan-400 bg-cyan-50',
  condition: 'border-orange-400 bg-orange-50',
  output: 'border-emerald-400 bg-emerald-50',
  webhook: 'border-blue-400 bg-blue-50',
  delay: 'border-slate-400 bg-slate-50',
};

const ICON_COLORS: Record<string, string> = {
  trigger: 'text-amber-600 bg-amber-100',
  ai_action: 'text-indigo-600 bg-indigo-100',
  ai_decision: 'text-purple-600 bg-purple-100',
  ai_transform: 'text-cyan-600 bg-cyan-100',
  condition: 'text-orange-600 bg-orange-100',
  output: 'text-emerald-600 bg-emerald-100',
  webhook: 'text-blue-600 bg-blue-100',
  delay: 'text-slate-600 bg-slate-100',
};

function WorkflowNode({ data, selected }: NodeProps) {
  const d = data as unknown as NodeData;
  const nodeType = d.type || 'ai_action';
  const Icon = NODE_ICONS[nodeType] || Bot;
  const colorClass = NODE_COLORS[nodeType] || 'border-slate-400 bg-white';
  const iconColor = ICON_COLORS[nodeType] || 'text-slate-600 bg-slate-100';

  return (
    <div
      className={clsx(
        'rounded-xl border-2 shadow-sm w-[260px] transition-shadow',
        colorClass,
        selected && 'ring-2 ring-indigo-500 shadow-lg'
      )}
    >
      {/* Input handle */}
      {nodeType !== 'trigger' && (
        <Handle type="target" position={Position.Top} className="!w-3 !h-3 !bg-slate-400 !border-2 !border-white" />
      )}

      <div className="p-3">
        {/* Header */}
        <div className="flex items-center gap-2 mb-2">
          <div className={clsx('p-1.5 rounded-lg', iconColor)}>
            <Icon size={14} />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-slate-900 truncate">{d.label || 'Untitled'}</p>
            <p className="text-xs text-slate-500 capitalize">{nodeType.replace('_', ' ')}</p>
          </div>
        </div>

        {/* Description */}
        {d.description && (
          <p className="text-xs text-slate-600 mb-2 line-clamp-2">{d.description}</p>
        )}

        {/* HITL Badge */}
        {d.requiresApproval && (
          <div className="flex items-center gap-1.5 bg-amber-100 text-amber-800 px-2 py-1 rounded-md text-xs font-medium">
            <Shield size={12} />
            Human Approval Required
          </div>
        )}

        {/* Model badge for AI nodes */}
        {d.model && (
          <div className="mt-1.5 text-xs text-slate-500 bg-white/60 px-2 py-0.5 rounded inline-block">
            {d.model.includes('claude') ? 'Claude' : 'GPT'} · ~$
            {d.model.includes('haiku') || d.model.includes('mini') ? '0.002' : '0.015'}/call
          </div>
        )}
      </div>

      {/* Output handle */}
      {nodeType !== 'output' && (
        <Handle type="source" position={Position.Bottom} className="!w-3 !h-3 !bg-indigo-500 !border-2 !border-white" />
      )}
    </div>
  );
}

export default memo(WorkflowNode);
