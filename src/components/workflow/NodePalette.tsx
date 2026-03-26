import { Bot, Zap, GitBranch, MessageSquare, ArrowRight, Webhook, Clock } from 'lucide-react';

interface NodeTemplate {
  type: string;
  label: string;
  icon: typeof Bot;
  color: string;
  description: string;
}

const NODE_TEMPLATES: NodeTemplate[] = [
  { type: 'trigger', label: 'Trigger', icon: Zap, color: 'text-amber-400 bg-amber-500/10 border-amber-500/30 hover:bg-amber-500/20', description: 'Start the workflow' },
  { type: 'ai_action', label: 'AI Action', icon: Bot, color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30 hover:bg-indigo-500/20', description: 'Claude/GPT processes data' },
  { type: 'ai_decision', label: 'AI Decision', icon: GitBranch, color: 'text-purple-400 bg-purple-500/10 border-purple-500/30 hover:bg-purple-500/20', description: 'AI makes a decision' },
  { type: 'ai_transform', label: 'AI Transform', icon: MessageSquare, color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30 hover:bg-cyan-500/20', description: 'AI transforms data' },
  { type: 'condition', label: 'Condition', icon: GitBranch, color: 'text-orange-400 bg-orange-500/10 border-orange-500/30 hover:bg-orange-500/20', description: 'Branch on value' },
  { type: 'output', label: 'Output', icon: ArrowRight, color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30 hover:bg-emerald-500/20', description: 'End / send result' },
  { type: 'webhook', label: 'Webhook', icon: Webhook, color: 'text-blue-400 bg-blue-500/10 border-blue-500/30 hover:bg-blue-500/20', description: 'Call external URL' },
  { type: 'delay', label: 'Delay', icon: Clock, color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Wait before next step' },
];

interface Props {
  onAddNode: (type: string) => void;
}

export default function NodePalette({ onAddNode }: Props) {
  return (
    <div className="absolute top-4 left-4 z-10 bg-zinc-900/90 backdrop-blur-sm rounded-2xl shadow-2xl border border-white/10 p-3 w-52">
      <p className="text-[10px] text-zinc-600 uppercase tracking-widest font-semibold px-1 mb-2">Add Node</p>
      <div className="space-y-1">
        {NODE_TEMPLATES.map((t) => (
          <button
            key={t.type}
            onClick={() => onAddNode(t.type)}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-all border ${t.color}`}
          >
            <t.icon size={14} />
            <div>
              <p className="text-[11px] font-semibold">{t.label}</p>
              <p className="text-[9px] opacity-60">{t.description}</p>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
