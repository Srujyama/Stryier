import { useState, useEffect } from 'react';
import { X, Shield, Bot, DollarSign } from 'lucide-react';
import type { NodeData } from '../../api/client';

interface Props {
  nodeId: string;
  data: NodeData;
  onUpdate: (nodeId: string, data: Partial<NodeData>) => void;
  onClose: () => void;
}

const MODELS = [
  { value: 'claude-sonnet-4-20250514', label: 'Claude Sonnet 4', cost: '~$0.015/call' },
  { value: 'claude-3-haiku-20240307', label: 'Claude 3 Haiku', cost: '~$0.002/call' },
  { value: 'gpt-4o', label: 'GPT-4o', cost: '~$0.012/call' },
  { value: 'gpt-4o-mini', label: 'GPT-4o Mini', cost: '~$0.001/call' },
];

export default function NodeConfigPanel({ nodeId, data, onUpdate, onClose }: Props) {
  const [label, setLabel] = useState(data.label || '');
  const [description, setDescription] = useState(data.description || '');
  const [prompt, setPrompt] = useState(data.prompt || '');
  const [systemPrompt, setSystemPrompt] = useState(data.systemPrompt || '');
  const [model, setModel] = useState(data.model || 'claude-sonnet-4-20250514');
  const [maxTokens, setMaxTokens] = useState(data.maxTokens || 2048);
  const [requiresApproval, setRequiresApproval] = useState(data.requiresApproval || false);
  const [approvalMessage, setApprovalMessage] = useState(data.approvalMessage || '');

  const isAINode = ['ai_action', 'ai_decision', 'ai_transform'].includes(data.type);

  useEffect(() => {
    setLabel(data.label || ''); setDescription(data.description || ''); setPrompt(data.prompt || '');
    setSystemPrompt(data.systemPrompt || ''); setModel(data.model || 'claude-sonnet-4-20250514');
    setMaxTokens(data.maxTokens || 2048); setRequiresApproval(data.requiresApproval || false);
    setApprovalMessage(data.approvalMessage || '');
  }, [nodeId, data]);

  const save = () => {
    onUpdate(nodeId, { label, description, prompt, systemPrompt, model, maxTokens, requiresApproval, approvalMessage });
  };

  return (
    <div className="w-80 bg-[#0c0c14] border-l border-white/5 overflow-y-auto flex flex-col animate-slide-in-right">
      <div className="flex items-center justify-between p-4 border-b border-white/5">
        <h3 className="font-semibold text-white text-sm">Configure Node</h3>
        <button onClick={onClose} className="p-1 hover:bg-white/5 rounded-lg text-zinc-500 hover:text-white transition-colors">
          <X size={14} />
        </button>
      </div>

      <div className="flex-1 p-4 space-y-4">
        <div>
          <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Label</label>
          <input value={label} onChange={(e) => setLabel(e.target.value)}
            className="w-full px-3 py-2 bg-zinc-800/50 border border-white/10 rounded-xl text-sm text-white focus:ring-2 focus:ring-violet-500 outline-none" />
        </div>

        <div>
          <label className="block text-[11px] font-medium text-zinc-500 uppercase tracking-wider mb-1.5">Description</label>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2}
            className="w-full px-3 py-2 bg-zinc-800/50 border border-white/10 rounded-xl text-sm text-white focus:ring-2 focus:ring-violet-500 outline-none resize-none" />
        </div>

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
                placeholder="What should this AI step do?" />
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

        {data.type !== 'trigger' && (
          <div className="bg-amber-500/5 border border-amber-500/20 rounded-xl p-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={requiresApproval} onChange={(e) => setRequiresApproval(e.target.checked)}
                className="rounded border-amber-500/30 text-amber-600 focus:ring-amber-500 bg-zinc-800" />
              <Shield size={13} className="text-amber-400" />
              <span className="text-xs font-semibold text-amber-300">Require Human Approval</span>
            </label>
            <p className="text-[10px] text-amber-500/60 mt-1.5 ml-7">
              Pauses here and waits for approval before continuing
            </p>
            {requiresApproval && (
              <div className="mt-3">
                <label className="block text-[10px] font-medium text-amber-400/70 mb-1">Message</label>
                <input value={approvalMessage} onChange={(e) => setApprovalMessage(e.target.value)}
                  className="w-full px-2 py-1.5 bg-zinc-800/50 border border-amber-500/20 rounded-lg text-xs text-amber-200 focus:ring-2 focus:ring-amber-500 outline-none"
                  placeholder="Review before proceeding..." />
              </div>
            )}
          </div>
        )}
      </div>

      <div className="p-4 border-t border-white/5">
        <button onClick={save}
          className="w-full bg-gradient-to-r from-violet-600 to-indigo-600 text-white py-2.5 rounded-xl text-sm font-semibold hover:shadow-lg hover:shadow-violet-600/25 transition-all">
          Save Changes
        </button>
      </div>
    </div>
  );
}
