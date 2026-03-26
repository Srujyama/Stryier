import { useState, useCallback, useMemo } from 'react';
import {
  ReactFlow,
  Controls,
  Background,
  addEdge,
  useNodesState,
  useEdgesState,
  type Connection,
  type Edge,
  type Node,
  BackgroundVariant,
} from '@xyflow/react';
import WorkflowNode from './WorkflowNode';
import NodeConfigPanel from './NodeConfigPanel';
import NodePalette from './NodePalette';
import CostMeter from './CostMeter';
import type { NodeData, CanvasNode, CanvasEdge } from '../../api/client';

interface Props {
  initialNodes: CanvasNode[];
  initialEdges: CanvasEdge[];
  budgetLimit: number;
  onSave: (nodes: CanvasNode[], edges: CanvasEdge[], budgetLimit: number) => void;
  saving: boolean;
}

let nodeIdCounter = 100;

export default function WorkflowCanvas({ initialNodes, initialEdges, budgetLimit: initBudget, onSave, saving }: Props) {
  const rfNodes: Node[] = initialNodes.map((n) => ({
    id: n.id,
    type: 'custom',
    position: n.position,
    data: n.data,
  }));

  const rfEdges: Edge[] = initialEdges.map((e) => ({
    id: e.id,
    source: e.source,
    target: e.target,
    animated: true,
    style: { stroke: '#6366f1', strokeWidth: 2 },
  }));

  const [nodes, setNodes, onNodesChange] = useNodesState(rfNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(rfEdges);
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [budget, setBudget] = useState(initBudget);

  const nodeTypes = useMemo(() => ({ custom: WorkflowNode }), []);

  const onConnect = useCallback(
    (params: Connection) =>
      setEdges((eds) =>
        addEdge({ ...params, animated: true, style: { stroke: '#6366f1', strokeWidth: 2 } }, eds)
      ),
    [setEdges]
  );

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    setSelectedNode(node.id);
  }, []);

  const onPaneClick = useCallback(() => {
    setSelectedNode(null);
  }, []);

  const handleAddNode = useCallback(
    (type: string) => {
      const id = `node-${++nodeIdCounter}`;
      const labels: Record<string, string> = {
        trigger: 'New Trigger',
        ai_action: 'AI Action',
        ai_decision: 'AI Decision',
        ai_transform: 'AI Transform',
        condition: 'Condition',
        output: 'Output',
        webhook: 'Webhook',
        delay: 'Delay',
      };
      const newNode: Node = {
        id,
        type: 'custom',
        position: { x: 250, y: (nodes.length + 1) * 180 },
        data: {
          type,
          label: labels[type] || 'New Node',
          description: '',
          prompt: '',
          model: 'claude-sonnet-4-20250514',
          systemPrompt: '',
          maxTokens: 2048,
          requiresApproval: false,
        } satisfies NodeData,
      };
      setNodes((nds) => [...nds, newNode]);
    },
    [nodes.length, setNodes]
  );

  const handleUpdateNode = useCallback(
    (nodeId: string, updates: Partial<NodeData>) => {
      setNodes((nds) =>
        nds.map((n) =>
          n.id === nodeId
            ? { ...n, data: { ...n.data, ...updates } }
            : n
        )
      );
    },
    [setNodes]
  );

  const handleSave = () => {
    const canvasNodes: CanvasNode[] = nodes.map((n) => ({
      id: n.id,
      type: n.type || 'custom',
      position: n.position,
      data: n.data as unknown as NodeData,
    }));
    const canvasEdges: CanvasEdge[] = edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
    }));
    onSave(canvasNodes, canvasEdges, budget);
  };

  const selectedNodeData = selectedNode
    ? nodes.find((n) => n.id === selectedNode)
    : null;

  return (
    <div className="flex h-full">
      <div className="flex-1 relative">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onNodeClick={onNodeClick}
          onPaneClick={onPaneClick}
          nodeTypes={nodeTypes}
          fitView
          deleteKeyCode={['Backspace', 'Delete']}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#1e1e2e" />
          <Controls />
        </ReactFlow>

        <NodePalette onAddNode={handleAddNode} />
        <CostMeter
          nodes={nodes as unknown as CanvasNode[]}
          budgetLimit={budget}
          onBudgetChange={setBudget}
        />

        {/* Save button */}
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10">
          <button
            onClick={handleSave}
            disabled={saving}
            className="bg-gradient-to-r from-violet-600 to-indigo-600 text-white px-8 py-3 rounded-xl font-semibold shadow-xl shadow-violet-600/25 hover:shadow-2xl hover:shadow-violet-600/30 disabled:opacity-50 transition-all"
          >
            {saving ? 'Saving...' : 'Save Workflow'}
          </button>
        </div>
      </div>

      {/* Config panel */}
      {selectedNodeData && (
        <NodeConfigPanel
          nodeId={selectedNodeData.id}
          data={selectedNodeData.data as unknown as NodeData}
          onUpdate={handleUpdateNode}
          onClose={() => setSelectedNode(null)}
        />
      )}
    </div>
  );
}
