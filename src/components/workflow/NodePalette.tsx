import { Bot, Zap, GitBranch, MessageSquare, ArrowRight, Webhook, Clock } from 'lucide-react';
import clsx from 'clsx';

interface NodeTemplate {
  type: string;
  label: string;
  icon: typeof Bot;
  color: string;
  description: string;
}

const NODE_TEMPLATES: NodeTemplate[] = [
  { type: 'trigger', label: 'Trigger', icon: Zap, color: 'text-amber-600 bg-amber-100 border-amber-200', description: 'Start the workflow' },
  { type: 'ai_action', label: 'AI Action', icon: Bot, color: 'text-indigo-600 bg-indigo-100 border-indigo-200', description: 'Claude/GPT processes data' },
  { type: 'ai_decision', label: 'AI Decision', icon: GitBranch, color: 'text-purple-600 bg-purple-100 border-purple-200', description: 'AI makes a decision' },
  { type: 'ai_transform', label: 'AI Transform', icon: MessageSquare, color: 'text-cyan-600 bg-cyan-100 border-cyan-200', description: 'AI transforms data' },
  { type: 'condition', label: 'Condition', icon: GitBranch, color: 'text-orange-600 bg-orange-100 border-orange-200', description: 'Branch based on value' },
  { type: 'output', label: 'Output', icon: ArrowRight, color: 'text-emerald-600 bg-emerald-100 border-emerald-200', description: 'End / send result' },
  { type: 'webhook', label: 'Webhook', icon: Webhook, color: 'text-blue-600 bg-blue-100 border-blue-200', description: 'Call external URL' },
  { type: 'delay', label: 'Delay', icon: Clock, color: 'text-slate-600 bg-slate-100 border-slate-200', description: 'Wait before next step' },
];

interface Props {
  onAddNode: (type: string) => void;
}

export default function NodePalette({ onAddNode }: Props) {
  return (
    <div className="absolute top-4 left-4 z-10 bg-white rounded-xl shadow-lg border border-slate-200 p-3 w-56">
      <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2 px-1">Add Node</p>
      <div className="space-y-1">
        {NODE_TEMPLATES.map((t) => (
          <button
            key={t.type}
            onClick={() => onAddNode(t.type)}
            className={clsx(
              'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-left transition-colors hover:shadow-sm border',
              t.color
            )}
          >
            <t.icon size={16} />
            <div>
              <p className="text-xs font-semibold">{t.label}</p>
              <p className="text-[10px] opacity-70">{t.description}</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
