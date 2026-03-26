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
    setLabel(data.label || '');
    setDescription(data.description || '');
    setPrompt(data.prompt || '');
    setSystemPrompt(data.systemPrompt || '');
    setModel(data.model || 'claude-sonnet-4-20250514');
    setMaxTokens(data.maxTokens || 2048);
    setRequiresApproval(data.requiresApproval || false);
    setApprovalMessage(data.approvalMessage || '');
  }, [nodeId, data]);

  const save = () => {
    onUpdate(nodeId, {
      label,
      description,
      prompt,
      systemPrompt,
      model,
      maxTokens,
      requiresApproval,
      approvalMessage,
    });
  };

  return (
    <div className="w-80 bg-white border-l border-slate-200 overflow-y-auto flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b border-slate-200">
        <h3 className="font-semibold text-slate-900">Configure Node</h3>
        <button onClick={onClose} className="p-1 hover:bg-slate-100 rounded">
          <X size={16} />
        </button>
      </div>

      <div className="flex-1 p-4 space-y-4">
        {/* Label */}
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Label</label>
          <input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
          />
        </div>

        {/* Description */}
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-1">Description</label>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={2}
            className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
          />
        </div>

        {/* AI-specific config */}
        {isAINode && (
          <>
            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700 mb-1">
                <Bot size={14} /> AI Model
              </label>
              <select
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              >
                {MODELS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label} ({m.cost})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">System Prompt</label>
              <textarea
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                rows={3}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                placeholder="You are a helpful AI assistant..."
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">Prompt</label>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={4}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
                placeholder="What should this AI step do?"
              />
            </div>

            <div>
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700 mb-1">
                <DollarSign size={14} /> Max Tokens
              </label>
              <input
                type="number"
                value={maxTokens}
                onChange={(e) => setMaxTokens(Number(e.target.value))}
                min={100}
                max={4096}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
            </div>
          </>
        )}

        {/* HITL Toggle — available on all non-trigger nodes */}
        {data.type !== 'trigger' && (
          <div className="border border-amber-200 bg-amber-50 rounded-lg p-3">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={requiresApproval}
                onChange={(e) => setRequiresApproval(e.target.checked)}
                className="rounded border-amber-300 text-amber-600 focus:ring-amber-500"
              />
              <Shield size={14} className="text-amber-600" />
              <span className="text-sm font-medium text-amber-800">Require Human Approval</span>
            </label>
            <p className="text-xs text-amber-600 mt-1 ml-6">
              Workflow will pause here and wait for a human to approve before continuing.
            </p>
            {requiresApproval && (
              <div className="mt-3">
                <label className="block text-xs font-medium text-amber-700 mb-1">Approval Message</label>
                <input
                  value={approvalMessage}
                  onChange={(e) => setApprovalMessage(e.target.value)}
                  className="w-full px-2 py-1.5 border border-amber-300 rounded text-xs focus:ring-2 focus:ring-amber-500 outline-none"
                  placeholder="Please review before proceeding..."
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Save */}
      <div className="p-4 border-t border-slate-200">
        <button
          onClick={save}
          className="w-full bg-indigo-600 text-white py-2 rounded-lg text-sm font-medium hover:bg-indigo-700 transition-colors"
        >
          Save Changes
        </button>
      </div>
    </div>
  );
}
