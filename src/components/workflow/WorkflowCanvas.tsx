import { useState, useCallback, useMemo, useRef, type DragEvent } from 'react';
import {
  ReactFlow,
  Controls,
  Background,
  MiniMap,
  addEdge,
  useNodesState,
  useEdgesState,
  type Connection,
  type Edge,
  type Node,
  type OnSelectionChangeParams,
  BackgroundVariant,
  MarkerType,
  ConnectionMode,
  ConnectionLineType,
} from '@xyflow/react';
import Dagre from '@dagrejs/dagre';
import { AlignCenter } from 'lucide-react';
import WorkflowNode from './WorkflowNode';
import NodeConfigPanel from './NodeConfigPanel';
import NodePalette from './NodePalette';
import CostMeter from './CostMeter';
import type { NodeData, CanvasNode, CanvasEdge } from '../../api/client';
import clsx from 'clsx';

interface Props {
  initialNodes: CanvasNode[];
  initialEdges: CanvasEdge[];
  budgetLimit: number;
  onSave: (nodes: CanvasNode[], edges: CanvasEdge[], budgetLimit: number) => void;
  saving: boolean;
}

let nodeIdCounter = 100;

const defaultEdgeOptions = {
  type: 'smoothstep',
  animated: true,
  style: { stroke: '#6366f1', strokeWidth: 2 },
  markerEnd: { type: MarkerType.ArrowClosed, width: 14, height: 14, color: '#6366f1' },
};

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
    ...defaultEdgeOptions,
  }));

  const [nodes, setNodes, onNodesChange] = useNodesState(rfNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(rfEdges);
  const [selectedNode, setSelectedNode] = useState<string | null>(null);
  const [selectedEdges, setSelectedEdges] = useState<string[]>([]);
  const [budget, setBudget] = useState(initBudget);
  const [hasChanges, setHasChanges] = useState(false);
  const [reactFlowInstance, setReactFlowInstance] = useState<{ screenToFlowPosition: (pos: { x: number; y: number }) => { x: number; y: number } } | null>(null);
  const reactFlowWrapper = useRef<HTMLDivElement>(null);

  const nodeTypes = useMemo(() => ({ custom: WorkflowNode }), []);

  // Track changes for save indicator
  const markChanged = useCallback(() => setHasChanges(true), []);

  const onConnect = useCallback(
    (params: Connection) => {
      setEdges((eds) =>
        addEdge({ ...params, ...defaultEdgeOptions, id: `e-${params.source}-${params.target}` }, eds)
      );
      markChanged();
    },
    [setEdges, markChanged]
  );

  const onNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    setSelectedNode(node.id);
  }, []);

  const onPaneClick = useCallback(() => {
    setSelectedNode(null);
    setSelectedEdges([]);
  }, []);

  const onSelectionChange = useCallback(({ edges: selEdges }: OnSelectionChangeParams) => {
    setSelectedEdges(selEdges.map(e => e.id));
  }, []);

  // Delete selected edges via keyboard
  const onEdgesDelete = useCallback(() => {
    markChanged();
  }, [markChanged]);

  const onNodesDelete = useCallback(() => {
    setSelectedNode(null);
    markChanged();
  }, [markChanged]);

  const autoLayout = useCallback(() => {
    if (nodes.length === 0) return;

    const NODE_WIDTH = 280;
    const NODE_HEIGHT = 160;

    const g = new Dagre.graphlib.Graph().setDefaultEdgeLabel(() => ({}));
    g.setGraph({
      rankdir: 'TB',   // Top to bottom (vertical)
      nodesep: 60,      // Horizontal space between nodes on the same rank
      ranksep: 80,      // Vertical space between ranks
      marginx: 40,
      marginy: 40,
    });

    nodes.forEach((node) => {
      g.setNode(node.id, { width: NODE_WIDTH, height: NODE_HEIGHT });
    });
    edges.forEach((edge) => {
      g.setEdge(edge.source, edge.target);
    });

    Dagre.layout(g);

    const layoutedNodes = nodes.map((node) => {
      const pos = g.node(node.id);
      return {
        ...node,
        position: {
          x: pos.x - NODE_WIDTH / 2,
          y: pos.y - NODE_HEIGHT / 2,
        },
      };
    });

    setNodes(layoutedNodes);
    markChanged();

    // Fit view after layout
    setTimeout(() => {
      const rfInstance = reactFlowInstance;
      if (rfInstance && 'fitView' in rfInstance) {
        (rfInstance as unknown as { fitView: (opts?: { padding?: number }) => void }).fitView({ padding: 0.25 });
      }
    }, 50);
  }, [nodes, edges, setNodes, markChanged, reactFlowInstance]);

  const handleAddNodeAtPosition = useCallback(
    (type: string, position: { x: number; y: number }) => {
      const id = `node-${++nodeIdCounter}`;
      const labels: Record<string, string> = {
        trigger: 'New Trigger', ai_action: 'AI Action', ai_decision: 'AI Decision',
        ai_transform: 'AI Transform', condition: 'Condition', output: 'Output',
        webhook: 'Webhook Call', delay: 'Delay',
      };
      const descriptions: Record<string, string> = {
        trigger: 'Starts the workflow execution', ai_action: 'AI processes data and generates output',
        ai_decision: 'AI makes a classification or routing decision', ai_transform: 'AI transforms or reformats data',
        condition: 'Branch based on a field value', output: 'Send result or end workflow',
        webhook: 'Call an external API endpoint', delay: 'Wait before continuing',
      };
      const newNode: Node = {
        id,
        type: 'custom',
        position,
        data: {
          type, label: labels[type] || 'New Node', description: descriptions[type] || '',
          prompt: '', model: type.startsWith('ai') ? 'claude-sonnet-4-20250514' : undefined,
          systemPrompt: type.startsWith('ai') ? 'You are a helpful AI assistant processing a workflow step.' : '',
          maxTokens: 2048, requiresApproval: false, approvalMessage: '', timeoutMinutes: 0, timeoutAction: 'reject',
          conditionField: type === 'condition' ? '' : undefined, conditionOp: type === 'condition' ? 'equals' : undefined,
          conditionValue: type === 'condition' ? '' : undefined,
          url: type === 'webhook' ? '' : undefined, method: type === 'webhook' ? 'POST' : undefined,
          headers: type === 'webhook' ? {} : undefined,
          seconds: type === 'delay' ? 30 : undefined,
          message: type === 'output' ? 'Workflow completed' : undefined,
        } satisfies NodeData,
      };
      setNodes((nds) => [...nds, newNode]);
      setSelectedNode(id);
      markChanged();
    },
    [setNodes, markChanged],
  );

  const handleAddNode = useCallback(
    (type: string) => {
      handleAddNodeAtPosition(type, { x: 250 + Math.random() * 100, y: (nodes.length + 1) * 180 });
    },
    [nodes.length, handleAddNodeAtPosition]
  );

  const onDragOver = useCallback((event: DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const onDrop = useCallback(
    (event: DragEvent) => {
      event.preventDefault();
      const type = event.dataTransfer.getData('application/stryda-node-type');
      if (!type || !reactFlowInstance) return;

      const position = reactFlowInstance.screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });

      handleAddNodeAtPosition(type, position);
    },
    [reactFlowInstance, handleAddNodeAtPosition],
  );

  const handleDeleteNode = useCallback(
    (nodeId: string) => {
      setNodes((nds) => nds.filter((n) => n.id !== nodeId));
      setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId));
      if (selectedNode === nodeId) setSelectedNode(null);
      markChanged();
    },
    [setNodes, setEdges, selectedNode, markChanged]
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
      markChanged();
    },
    [setNodes, markChanged]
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
    setHasChanges(false);
  };

  const selectedNodeData = selectedNode
    ? nodes.find((n) => n.id === selectedNode)
    : null;

  return (
    <div className="flex h-full" ref={reactFlowWrapper}>
      <div className="flex-1 relative">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={(changes) => { onNodesChange(changes); markChanged(); }}
          onEdgesChange={(changes) => { onEdgesChange(changes); markChanged(); }}
          onConnect={onConnect}
          onNodeClick={onNodeClick}
          onPaneClick={onPaneClick}
          onEdgesDelete={onEdgesDelete}
          onNodesDelete={onNodesDelete}
          onSelectionChange={onSelectionChange}
          onDragOver={onDragOver}
          onDrop={onDrop}
          onInit={(instance) => setReactFlowInstance(instance as unknown as typeof reactFlowInstance)}
          nodeTypes={nodeTypes}
          defaultEdgeOptions={defaultEdgeOptions}
          connectionMode={ConnectionMode.Loose}
          fitView
          deleteKeyCode={['Backspace', 'Delete']}
          selectionKeyCode={null}
          multiSelectionKeyCode="Shift"
          snapToGrid
          snapGrid={[20, 20]}
          connectionLineStyle={{ stroke: '#8b5cf6', strokeWidth: 2 }}
          connectionLineType={ConnectionLineType.SmoothStep}
          proOptions={{ hideAttribution: true }}
        >
          <Background variant={BackgroundVariant.Dots} gap={20} size={1} color="#1a1a2e" />
          <Controls position="bottom-left" showInteractive={false} />
          <MiniMap
            nodeColor={() => '#6366f1'}
            maskColor="rgba(0,0,0,0.7)"
            style={{ background: '#0c0c14', border: '1px solid rgba(255,255,255,0.05)', borderRadius: 12 }}
            position="bottom-right"
          />
        </ReactFlow>

        <NodePalette onAddNode={handleAddNode} />
        <CostMeter
          nodes={nodes as unknown as CanvasNode[]}
          budgetLimit={budget}
          onBudgetChange={setBudget}
        />

        {/* Bottom toolbar */}
        <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 flex items-center gap-2">
          <button
            onClick={autoLayout}
            className="flex items-center gap-2 px-4 py-3 bg-zinc-800/90 backdrop-blur-sm text-zinc-300 rounded-xl text-sm font-medium border border-white/10 hover:bg-zinc-700/90 transition-all shadow-xl"
            title="Auto-align nodes"
          >
            <AlignCenter size={14} /> Auto Layout
          </button>
          <button
            onClick={handleSave}
            disabled={saving}
            className={clsx(
              'px-8 py-3 rounded-xl font-semibold shadow-xl transition-all',
              hasChanges
                ? 'bg-gradient-to-r from-violet-600 to-indigo-600 text-white shadow-violet-600/25 hover:shadow-2xl hover:shadow-violet-600/30'
                : 'bg-zinc-800/80 text-zinc-400 shadow-none',
              saving && 'opacity-50 cursor-not-allowed',
            )}
          >
            {saving ? 'Saving...' : hasChanges ? 'Save Workflow' : 'Saved'}
          </button>
        </div>

        {/* Selection hint */}
        {selectedEdges.length > 0 && (
          <div className="absolute top-4 left-1/2 -translate-x-1/2 z-10 bg-zinc-900/90 backdrop-blur-sm border border-white/10 rounded-xl px-4 py-2 text-xs text-zinc-400">
            {selectedEdges.length} edge{selectedEdges.length > 1 ? 's' : ''} selected — press <kbd className="bg-zinc-800 px-1.5 py-0.5 rounded text-zinc-300 font-mono">Delete</kbd> to remove
          </div>
        )}
      </div>

      {/* Config panel */}
      {selectedNodeData && (
        <NodeConfigPanel
          nodeId={selectedNodeData.id}
          data={selectedNodeData.data as unknown as NodeData}
          onUpdate={handleUpdateNode}
          onDelete={handleDeleteNode}
          onClose={() => setSelectedNode(null)}
        />
      )}
    </div>
  );
}
