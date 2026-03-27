import { useState } from 'react';
import { Bot, Zap, GitBranch, MessageSquare, ArrowRight, Globe, Clock, ChevronDown, ChevronUp, GripVertical } from 'lucide-react';
import clsx from 'clsx';

interface NodeTemplate {
  type: string;
  label: string;
  icon: typeof Bot;
  color: string;
  category: 'triggers' | 'ai' | 'logic' | 'integrations';
  description: string;
}

const NODE_TEMPLATES: NodeTemplate[] = [
  // Triggers
  { type: 'trigger', label: 'Trigger', icon: Zap, category: 'triggers', color: 'text-amber-400 bg-amber-500/10 border-amber-500/30 hover:bg-amber-500/20', description: 'Start the workflow' },
  // AI
  { type: 'ai_action', label: 'AI Action', icon: Bot, category: 'ai', color: 'text-indigo-400 bg-indigo-500/10 border-indigo-500/30 hover:bg-indigo-500/20', description: 'AI processes data' },
  { type: 'ai_decision', label: 'AI Decision', icon: GitBranch, category: 'ai', color: 'text-purple-400 bg-purple-500/10 border-purple-500/30 hover:bg-purple-500/20', description: 'AI classifies / routes' },
  { type: 'ai_transform', label: 'AI Transform', icon: MessageSquare, category: 'ai', color: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/30 hover:bg-cyan-500/20', description: 'AI reformats data' },
  // Logic
  { type: 'condition', label: 'Condition', icon: GitBranch, category: 'logic', color: 'text-orange-400 bg-orange-500/10 border-orange-500/30 hover:bg-orange-500/20', description: 'Branch on value' },
  { type: 'delay', label: 'Delay', icon: Clock, category: 'logic', color: 'text-zinc-400 bg-zinc-500/10 border-zinc-500/30 hover:bg-zinc-500/20', description: 'Wait before next step' },
  // Integrations
  { type: 'webhook', label: 'HTTP Request', icon: Globe, category: 'integrations', color: 'text-blue-400 bg-blue-500/10 border-blue-500/30 hover:bg-blue-500/20', description: 'Call external API' },
  { type: 'output', label: 'Output', icon: ArrowRight, category: 'integrations', color: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/30 hover:bg-emerald-500/20', description: 'End / send result' },
];

const CATEGORIES = [
  { key: 'triggers' as const, label: 'Triggers' },
  { key: 'ai' as const, label: 'AI Nodes' },
  { key: 'logic' as const, label: 'Logic' },
  { key: 'integrations' as const, label: 'Integrations' },
];

interface Props {
  onAddNode: (type: string) => void;
}

export default function NodePalette({ onAddNode }: Props) {
  const [collapsed, setCollapsed] = useState(false);
  const [expandedCategory, setExpandedCategory] = useState<string | null>(null);

  const toggleCategory = (key: string) => {
    setExpandedCategory(expandedCategory === key ? null : key);
  };

  const handleDragStart = (event: React.DragEvent, type: string) => {
    event.dataTransfer.setData('application/stryda-node-type', type);
    event.dataTransfer.effectAllowed = 'move';
  };

  if (collapsed) {
    return (
      <div className="absolute top-4 left-4 z-10">
        <button
          onClick={() => setCollapsed(false)}
          className="bg-zinc-900/90 backdrop-blur-sm rounded-xl shadow-2xl border border-white/10 p-2.5 text-zinc-400 hover:text-white transition-colors"
          title="Show node palette"
        >
          <ChevronDown size={16} />
        </button>
      </div>
    );
  }

  return (
    <div className="absolute top-4 left-4 z-10 bg-zinc-900/90 backdrop-blur-sm rounded-2xl shadow-2xl border border-white/10 w-56">
      <div className="flex items-center justify-between px-3 py-2.5 border-b border-white/5">
        <p className="text-[10px] text-zinc-500 uppercase tracking-widest font-semibold">Add Node</p>
        <button onClick={() => setCollapsed(true)} className="text-zinc-600 hover:text-zinc-300 transition-colors">
          <ChevronUp size={12} />
        </button>
      </div>

      <div className="p-2 space-y-1 max-h-[calc(100vh-200px)] overflow-y-auto">
        {CATEGORIES.map(cat => {
          const items = NODE_TEMPLATES.filter(t => t.category === cat.key);
          const isExpanded = expandedCategory === cat.key || expandedCategory === null;
          return (
            <div key={cat.key}>
              <button
                onClick={() => toggleCategory(cat.key)}
                className="w-full flex items-center justify-between px-2 py-1.5 text-[10px] font-semibold text-zinc-500 uppercase tracking-wider hover:text-zinc-300 transition-colors"
              >
                {cat.label}
                <ChevronDown size={10} className={clsx('transition-transform', isExpanded && 'rotate-180')} />
              </button>
              {isExpanded && (
                <div className="space-y-0.5">
                  {items.map((t) => (
                    <button
                      key={t.type}
                      onClick={() => onAddNode(t.type)}
                      draggable
                      onDragStart={(e) => handleDragStart(e, t.type)}
                      className={clsx(
                        'w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition-all border cursor-grab active:cursor-grabbing',
                        t.color,
                      )}
                    >
                      <GripVertical size={10} className="text-zinc-600 shrink-0" />
                      <t.icon size={14} />
                      <div className="min-w-0">
                        <p className="text-[11px] font-semibold truncate">{t.label}</p>
                        <p className="text-[9px] opacity-60 truncate">{t.description}</p>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
